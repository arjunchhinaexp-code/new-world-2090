// Ties everything together: the clock, the sky, the planner, the ride and the missions.

import { decodeTrip, encodeTrip } from './trip/shareLink';
import { Marker, type GeoJSONSource, type Map as MlMap } from 'maplibre-gl';
import { createMap } from './map/createMap';
import { SkyLayer, SegBatch, MeshBatch, type Space } from './sky/skyLayer';
import { buildCorridorLines, buildGlobalPods } from './sky/globalTraffic';
import { LocalTraffic } from './sky/localTraffic';
import { nudgePad } from './sky/brain';
import {
  EARTH_CIRCUMFERENCE,
  clamp,
  destination,
  greatCircle,
  haversine,
  mercX,
  mercY,
  smoothstep,
  type LngLat,
} from './geo';
import { describePoint, searchPlaces, type Place } from './trip/geocode';
import { buildToday, fetchRoadRoute, ghostAt, type RoadRoute, type TodayTrip } from './trip/todayRoute';
import { buildDirectRoute, buildLaneRoute, type HeroState, type SkyRoute } from './trip/skyRoute';
import {
  LIFT_ACCEL,
  LIFT_SPEED,
  TIERS,
  formatDistance,
  formatDuration,
  liftTime,
  podsAloft,
  restToRestDistance,
  type TimeOfDay,
  type WorldRules,
} from './trip/timeModel';
import { loadSave, storeSave, type LogEntry, type Save } from './game/store';
import { onRideFinished } from './game/missions';
import { runGuessGame } from './game/guessGame';
import { runBrainGame } from './game/brainGameModal';
import { UI, esc, type CameraMode, type End, type Preset, type RideSpeed } from './ui/ui';

export interface Trip {
  a: Place;
  b: Place;
  tod: TimeOfDay;
  distM: number;
  road: RoadRoute | null;
  today: TodayTrip;
  sky: SkyRoute;
}

interface Ride {
  route: SkyRoute;
  /** Simulation time at lift-off. */
  t0: number;
  paused: boolean;
  speed: RideSpeed;
  cam: CameraMode;
  finished: boolean;
  camHeading: number;
  orbit: number;
  lastState: HeroState | null;
}

const HERO: [number, number, number] = [0.49, 0.94, 0.77];
const RAD = Math.PI / 180;

const place = (label: string, detail: string, lng: number, lat: number): Place => ({ label, detail, lngLat: [lng, lat] });

export const PRESETS: Preset[] = [
  { label: 'Across Paris', a: place('Eiffel Tower', 'Paris, France', 2.2945, 48.8584), b: place('Bastille', 'Paris, France', 2.3692, 48.8532) },
  { label: 'Heathrow → Canary Wharf', a: place('Heathrow Airport', 'London, UK', -0.4543, 51.47), b: place('Canary Wharf', 'London, UK', -0.0235, 51.5054) },
  { label: 'Santa Monica → Downtown LA', a: place('Santa Monica', 'California, USA', -118.4912, 34.0195), b: place('Downtown Los Angeles', 'California, USA', -118.2437, 34.0522) },
  { label: 'Tokyo → Osaka', a: place('Tokyo Station', 'Tokyo, Japan', 139.7671, 35.6812), b: place('Osaka Station', 'Osaka, Japan', 135.4959, 34.7025) },
  { label: 'New York → London', a: place('Times Square', 'New York, USA', -73.9855, 40.758), b: place('Trafalgar Square', 'London, UK', -0.1281, 51.508) },
  { label: 'Sydney → Madrid', a: place('Sydney Opera House', 'Sydney, Australia', 151.2153, -33.8568), b: place('Puerta del Sol', 'Madrid, Spain', -3.7038, 40.4168) },
];

export class App {
  readonly map: MlMap;
  readonly sky = new SkyLayer();
  readonly local: LocalTraffic;
  readonly ui: UI;
  save: Save;
  rules: WorldRules;

  simT = 0;
  timeScale = 1;
  private lastNow = performance.now();
  private brainOn = false;
  private brainAmt = 0;

  private places: Record<End, Place | null> = { a: null, b: null };
  private tod: TimeOfDay = 'rush';
  private picking: End | null = null;
  private tripSeq = 0;
  trip: Trip | null = null;
  private ride: Ride | null = null;

  private corridorLines = new SegBatch(60000, { widthScale: 1, alpha: 0, depthTest: false });
  private ribbon = new SegBatch(512, { widthScale: 2.4, alpha: 0.9, depthTest: false });
  private heroGlow = new SegBatch(64, { widthScale: 1, minLenPx: 0, depthTest: false });
  private heroBody = new MeshBatch(64);
  private markers: Record<End, Marker | null> = { a: null, b: null };
  private ghostMarker: Marker | null = null;
  private lastHud = 0;
  private lastTicker = 0;
  private ready = false;

  constructor() {
    this.save = loadSave();
    this.rules = this.save.rules;
    const { map } = createMap(document.getElementById('map')!);
    this.map = map;
    this.local = new LocalTraffic(map);

    this.ui = new UI(
      {
        search: (q) => {
          const c = map.getCenter();
          return searchPlaces(q, map.getZoom() > 7 ? [c.lng, c.lat] : null);
        },
        place: (end, p) => this.setPlace(end, p),
        pickOnMap: (end) => this.setPicking(end),
        swap: () => this.swap(),
        tod: (t) => this.setTod(t),
        preset: (p) => this.usePreset(p),
        ride: () => this.startRide(),
        endRide: () => this.endRide(true),
        pause: () => this.togglePause(),
        rideSpeed: (s) => this.setRideSpeed(s),
        camera: (m) => this.setCamera(m),
        brainView: (on) => (this.brainOn = on),
        rules: (r) => this.setRules(r),
        playMission: (id) => this.playMission(id),
        replay: (i) => this.replay(i),
        share: () => this.share(),
        clearTrip: () => this.clearTrip(),
        findGhost: () => this.findGhost(),
        enter: () => this.enter(),
      },
      PRESETS,
    );
    this.ui.setSave(this.save);
    this.ui.setTod(this.tod);

    map.on('load', () => this.onMapLoad());
    map.on('click', (e) => {
      if (!this.picking) return;
      const end = this.picking;
      this.setPicking(null);
      const p: LngLat = [e.lngLat.lng, e.lngLat.lat];
      this.setPlace(end, { label: 'Pinned spot', detail: '', lngLat: p });
      void describePoint(p).then((named) => {
        if (this.places[end]?.lngLat === p) {
          this.places[end] = named;
          this.ui.setPlace(end, named);
          this.updateMarker(end);
          if (this.trip && this.trip[end].lngLat === p) {
            this.trip[end] = named;
            if (!this.ride) this.ui.showResult(this.trip);
          }
        }
      });
    });
    // Grabbing the map during a ride hands the camera back to the player.
    const grab = () => {
      if (this.ride && this.ride.cam !== 'free') this.setCamera('free');
    };
    map.getCanvas().addEventListener('pointerdown', grab);
    map.getCanvas().addEventListener('wheel', grab, { passive: true });

    const shared = this.readHash();
    if (this.save.seenIntro || shared) {
      this.ui.skipIntro();
      if (!shared) window.setTimeout(() => this.idleFly(), 400);
    }
  }

  private onMapLoad(): void {
    const map = this.map;
    buildGlobalPods(this.sky.arcs, this.rules);
    buildCorridorLines(this.corridorLines);
    this.sky.segBatches.push(this.corridorLines, this.local.lanes, this.ribbon, this.local.glows, this.local.streaks, this.heroGlow);
    this.sky.meshBatches.push(this.local.bodies, this.heroBody);

    map.addSource('today-line', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    const firstLabel = map.getStyle().layers.find((l) => l.type === 'symbol')?.id;
    map.addLayer(
      {
        id: 'today-line-glow',
        type: 'line',
        source: 'today-line',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#ff5a3c', 'line-width': 9, 'line-opacity': 0.22, 'line-blur': 6 },
      },
      firstLabel,
    );
    map.addLayer(
      {
        id: 'today-line',
        type: 'line',
        source: 'today-line',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#ff7a59', 'line-width': 2.6, 'line-opacity': 0.95 },
      },
      firstLabel,
    );
    map.addLayer(this.sky, firstLabel);
    this.ready = true;
    this.lastNow = performance.now();
    const loop = () => {
      this.frame();
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
    if (this.places.a && this.places.b) void this.computeTrip(true);
  }

  // ---------------------------------------------------------------- frame

  private exaggeration(zoom: number): number {
    return 1 + 13 * (1 - smoothstep(2.5, 7, zoom));
  }

  private frame(): void {
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.lastNow) / 1000);
    this.lastNow = now;
    const map = this.map;
    const zoom = map.getZoom();
    const center = map.getCenter();

    // ---- clock
    const ride = this.ride;
    let scale: number;
    if (ride && !ride.finished) {
      scale = ride.paused ? 0 : this.rideScale(ride);
    } else {
      // Seen from orbit nothing appears to move in real time, so the clock runs faster the further out you are.
      scale = Math.max(1, 240 ** (1 - clamp((zoom - 3) / 8.6, 0, 1)));
    }
    this.timeScale += (scale - this.timeScale) * Math.min(1, dt * 4);
    if (scale === 0) this.timeScale = 0;
    this.simT += dt * this.timeScale;

    // ---- global sky
    const sky = this.sky;
    const mpp = (EARTH_CIRCUMFERENCE * Math.cos(center.lat * RAD)) / (512 * 2 ** zoom);
    const exag = this.exaggeration(zoom);
    const localShow = smoothstep(11.3, 12.3, zoom);
    sky.time = this.simT;
    sky.arcTrailMetres = mpp * (zoom < 4 ? 9 : 15);
    sky.arcExaggeration = exag;
    sky.arcSizeScale = 0.85 + 0.6 * smoothstep(3, 10, zoom);
    sky.arcMinLen = 2.2;
    sky.arcs.alpha = (0.42 + 0.5 * smoothstep(1.5, 6, zoom)) * (1 - 0.8 * localShow);
    this.brainAmt += ((this.brainOn ? 1 : 0) - this.brainAmt) * Math.min(1, dt * 5);
    this.corridorLines.style.alpha = this.brainAmt * 0.5 * (1 - smoothstep(8.5, 11, zoom));
    this.corridorLines.style.elevScale = exag;

    // ---- city sky
    this.local.locked = !!ride && ride.route.kind === 'lanes';
    this.local.update(this.simT, this.rules, localShow, this.brainAmt, this.timeScale);

    // ---- the player's pod
    this.heroGlow.clear();
    this.heroBody.count = 0;
    this.ribbon.style.elevScale = exag;
    this.ribbon.style.depthTest = zoom > 11;
    this.local.hero = null;
    if (ride) this.updateRide(ride, dt, exag, zoom);
    else if (this.trip) this.drawHero(this.trip.sky.stateAt(0), exag, zoom, 0.6 + 0.4 * Math.sin(now / 350));

    // ---- text
    if (now - this.lastTicker > 500) {
      this.lastTicker = now;
      this.updateTicker(zoom, localShow);
    }
    if (this.ready) map.triggerRepaint();
  }

  private updateTicker(zoom: number, localShow: number): void {
    const aloft = podsAloft(this.rules);
    const lines = [`<b>${(aloft / 1e6).toFixed(0)} million</b> pods aloft · <b>0</b> collisions`];
    const st = this.local.stats;
    if (localShow > 0.5 && st.pods > 0) {
      const gap = Number.isFinite(st.closestPair) ? `${Math.round(st.closestPair)} m` : '—';
      lines.push(`In view: <b>${st.pods.toLocaleString('en-US')}</b> pods · closest pair <b>${gap}</b> · mean hold <b>${st.meanHold.toFixed(1)} s</b>`);
      this.ui.setLegend(st.base);
    } else {
      this.ui.setLegend(null);
      if (!this.ride) lines.push(zoom < 9 ? 'Zoom into any city to see its lanes' : 'Closer: the neighbourhood lanes appear');
    }
    this.ui.setTicker(lines);
    this.ui.setTimescale(this.timeScale);
  }

  private heroSpace(ll: LngLat): Space {
    const mpm = 1 / (EARTH_CIRCUMFERENCE * Math.cos(ll[1] * RAD));
    return { ox: mercX(ll[0]), oy: mercY(ll[1]), sx: mpm, sy: -mpm };
  }

  /** Draw the player's pod: body, beacon, and a faint line down to the ground. */
  private drawHero(s: HeroState, exag: number, zoom: number, pulse: number, camDist = 0): void {
    const space = this.heroSpace(s.lngLat);
    this.heroGlow.space = space;
    this.heroBody.space = space;
    const z = s.alt * exag;
    const mpp = (EARTH_CIRCUMFERENCE * Math.cos(s.lngLat[1] * RAD)) / (512 * 2 ** zoom);
    // Keep the pod readable however far the camera is.
    const scale = Math.max(1.25, camDist > 0 ? camDist / 95 : (mpp * 9) / 2.6);
    this.heroBody.add(0, 0, z + 0.9 * scale, s.heading, HERO[0], HERO[1], HERO[2], scale);
    this.heroBody.alpha = 1;
    this.heroGlow.style.minLenPx = 0;
    this.heroGlow.add(0, 0, z, 0, 0, z, HERO[0], HERO[1], HERO[2], 0.55 * pulse, 13);
    this.heroGlow.add(0, 0, z, 0, 0, z, 1, 1, 1, 0.8, 3.2);
    if (z > 8) this.heroGlow.add(0, 0, 0, 0, 0, z, HERO[0], HERO[1], HERO[2], 0.28, 1.1);
  }

  // ---------------------------------------------------------------- planner

  private setPicking(end: End | null): void {
    this.picking = end;
    this.ui.setPicking(end);
  }

  private setTod(t: TimeOfDay): void {
    this.tod = t;
    this.ui.setTod(t);
    if (this.trip && !this.ride) {
      this.trip.tod = t;
      this.trip.today = buildToday(this.trip.a.lngLat, this.trip.b.lngLat, this.trip.road, t);
      this.showTodayLine(this.trip.today);
      this.ui.showResult(this.trip);
      this.writeHash();
    }
  }

  private swap(): void {
    if (this.ride) return;
    const { a, b } = this.places;
    this.places = { a: b, b: a };
    this.ui.setPlace('a', b);
    this.ui.setPlace('b', a);
    this.updateMarker('a');
    this.updateMarker('b');
    if (a && b) void this.computeTrip(false);
  }

  private usePreset(p: Preset): void {
    if (this.ride) this.endRide(false);
    this.places = { a: p.a, b: p.b };
    this.ui.setPlace('a', p.a);
    this.ui.setPlace('b', p.b);
    this.updateMarker('a');
    this.updateMarker('b');
    void this.computeTrip(true);
  }

  setPlace(end: End, p: Place): void {
    if (this.ride) this.endRide(false);
    this.places[end] = p;
    this.ui.setPlace(end, p);
    this.updateMarker(end);
    const other = this.places[end === 'a' ? 'b' : 'a'];
    if (other) void this.computeTrip(true);
    else {
      this.map.flyTo({ center: p.lngLat, zoom: Math.max(this.map.getZoom(), 13.5), pitch: 50, duration: 2200, essential: true });
      this.ui.showResultMessage(end === 'a' ? 'Now choose where you are going.' : 'Now choose where you start.');
    }
  }

  private updateMarker(end: End): void {
    this.markers[end]?.remove();
    this.markers[end] = null;
    const p = this.places[end];
    if (!p) return;
    const node = document.createElement('div');
    node.className = `pin ${end}`;
    node.innerHTML = `<i></i><span>${esc(p.label)}</span>`;
    this.markers[end] = new Marker({ element: node, anchor: 'bottom' }).setLngLat(p.lngLat).addTo(this.map);
  }

  /** Flat lane-grid coordinates near a place, if the grid there is ready. */
  private laneContext(at: LngLat) {
    return this.local.ensureFrame(at, this.rules);
  }

  private buildSky(a: LngLat, b: LngLat): SkyRoute {
    const dist = haversine(a, b);
    const mid = greatCircle(a, b, 0.5);
    if (dist <= TIERS[0].maxKm * 1000 && dist > 30) {
      const { frame, brain } = this.laneContext(mid);
      const route = buildLaneRoute(a, b, this.rules, frame, brain, this.simT, false);
      if (route) return route;
    }
    // Longer trips rise straight up through the neighbourhood lanes before heading off.
    const liftTop = Math.max(150, this.local.stats.base + 45 + 20);
    let a2 = a;
    let b2 = b;
    if (this.local.frame && haversine(this.local.frame.anchor, a) < 120_000) {
      const f = this.local.frame;
      const la = f.toLocal(a);
      a2 = f.toLngLat(nudgePad(la[0]), nudgePad(la[1]));
      if (haversine(f.anchor, b) < 120_000) {
        const lb = f.toLocal(b);
        b2 = f.toLngLat(nudgePad(lb[0]), nudgePad(lb[1]));
      }
    }
    return buildDirectRoute(a2, b2, this.rules, liftTop);
  }

  /** Work out today's trip and the 2090 trip between two points. */
  async quote(a: Place, b: Place, tod: TimeOfDay): Promise<Trip> {
    const road = await fetchRoadRoute(a.lngLat, b.lngLat);
    const today = buildToday(a.lngLat, b.lngLat, road, tod);
    const sky = this.buildSky(a.lngLat, b.lngLat);
    return { a, b, tod, distM: haversine(a.lngLat, b.lngLat), road, today, sky };
  }

  private async computeTrip(moveCamera: boolean): Promise<void> {
    const { a, b } = this.places;
    if (!a || !b) return;
    const seq = ++this.tripSeq;
    if (haversine(a.lngLat, b.lngLat) < 30) {
      this.ui.showResultMessage('Those two places are the same spot. Pick somewhere further away.');
      return;
    }
    this.ui.showResultLoading();
    if (moveCamera) this.frameTrip(a.lngLat, b.lngLat);
    const trip = await this.quote(a, b, this.tod);
    if (seq !== this.tripSeq) return;
    this.trip = trip;
    this.ui.showResult(trip);
    this.showTodayLine(trip.today);
    this.showRibbon(trip.sky);
    this.writeHash();
  }

  private clearTrip(): void {
    if (this.ride) this.endRide(false);
    this.tripSeq++;
    this.trip = null;
    this.places = { a: null, b: null };
    for (const end of ['a', 'b'] as End[]) {
      this.ui.setPlace(end, null);
      this.updateMarker(end);
    }
    this.ui.showResultMessage('');
    this.ribbon.clear();
    this.showTodayLine(null);
    history.replaceState(null, '', location.pathname + location.search);
  }

  private frameTrip(a: LngLat, b: LngLat): void {
    const dist = haversine(a, b);
    const mid = greatCircle(a, b, 0.5);
    const canvas = this.map.getCanvas();
    const wide = canvas.clientWidth > 760;
    const usable = Math.max(240, canvas.clientWidth - (wide ? 420 : 40));
    const zoom = clamp(
      Math.log2((usable * EARTH_CIRCUMFERENCE * Math.cos(mid[1] * RAD)) / (512 * dist * 1.7)),
      1.3,
      15.6,
    );
    this.map.flyTo({
      center: mid,
      zoom,
      pitch: dist < 60_000 ? 48 : dist < 600_000 ? 25 : 0,
      bearing: 0,
      padding: wide ? { left: 380, top: 60, right: 40, bottom: 40 } : { left: 20, top: 80, right: 20, bottom: 300 },
      duration: 2600,
      essential: true,
    });
  }

  private showTodayLine(today: TodayTrip | null): void {
    const src = this.map.getSource('today-line') as GeoJSONSource | undefined;
    if (!src) return;
    if (!today) {
      src.setData({ type: 'FeatureCollection', features: [] });
      return;
    }
    // Keep longitudes continuous so a line across the Pacific is not drawn the long way round.
    const line: LngLat[] = [];
    for (const p of today.line) {
      let lng = p[0];
      if (line.length) {
        const prev = line[line.length - 1][0];
        while (lng - prev > 180) lng -= 360;
        while (lng - prev < -180) lng += 360;
      }
      line.push([lng, p[1]]);
    }
    src.setData({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: line } });
    this.map.setPaintProperty('today-line', 'line-dasharray', today.estimate.mode === 'fly' ? [2, 2] : [1, 0]);
  }

  private showRibbon(route: SkyRoute): void {
    const pts = route.ribbon();
    const rb = this.ribbon;
    rb.clear();
    const ox = mercX(route.a[0]);
    const oy = mercY(route.a[1]);
    rb.space = { ox, oy, sx: 1, sy: 1 };
    let px = 0;
    let py = 0;
    let pz = 0;
    for (let i = 0; i < pts.length; i++) {
      let x = mercX(pts[i][0]) - ox;
      const y = mercY(pts[i][1]) - oy;
      if (i > 0) {
        while (x - px > 0.5) x -= 1;
        while (x - px < -0.5) x += 1;
        rb.add(px, py, pz, x, y, pts[i][2], HERO[0], HERO[1], HERO[2], 0.75, 1);
      }
      px = x;
      py = y;
      pz = pts[i][2];
    }
  }

  // ---------------------------------------------------------------- riding

  private rideScale(ride: Ride): number {
    const auto = clamp(ride.route.duration / 55, 1, 4000);
    if (ride.speed === 'real') return 1;
    if (ride.speed === 'auto') return auto;
    return Math.max(4, auto * 4);
  }

  private startRide(): void {
    const trip = this.trip;
    if (!trip || !this.ready) return;
    if (this.ride) this.endRide(false);
    let route = trip.sky;
    let t0 = this.simT + 1.2;
    if (route.kind === 'lanes') {
      // Now the brain actually reserves the slots.
      const { frame, brain } = this.laneContext(greatCircle(trip.a.lngLat, trip.b.lngLat, 0.5));
      const live = buildLaneRoute(trip.a.lngLat, trip.b.lngLat, this.rules, frame, brain, this.simT + 1.2, true);
      if (live) {
        route = live;
        trip.sky = live;
        t0 = live.path!.tStart;
        this.showRibbon(live);
        this.ui.showResult(trip);
        if (live.hold > 1) this.ui.toast(`The brain held you at the door for ${live.hold.toFixed(1)} s to give you a free slot.`);
      }
    } else if (this.local.frame && this.local.brain && haversine(this.local.frame.anchor, route.a) < 120_000) {
      // Tell the brain about the vertical climb through the neighbourhood lanes, so nothing is routed into it.
      const f = this.local.frame;
      const top = Math.max(150, this.local.stats.base + 65);
      const column = (at: LngLat, start: number, up: boolean): number[] => {
        const l = f.toLocal(at);
        const T = liftTime(top);
        const out: number[] = [];
        for (let tau = 0; tau <= T; tau += 0.4) {
          const d = restToRestDistance(tau, top, LIFT_SPEED, LIFT_ACCEL);
          out.push(start + tau, l[0], l[1], up ? d : top - d, LIFT_SPEED);
        }
        return out;
      };
      for (let tries = 0; tries < 20; tries++) {
        const up = column(route.a, t0, true);
        if (this.local.brain.isClear(up)) {
          this.local.brain.reserve(up);
          if (haversine(f.anchor, route.b) < 120_000) {
            this.local.brain.reserve(column(route.b, t0 + route.duration - liftTime(top), false));
          }
          break;
        }
        t0 += 1;
      }
    }
    this.ride = {
      route,
      t0,
      paused: false,
      speed: 'auto',
      cam: 'chase',
      finished: false,
      camHeading: route.stateAt(0).heading,
      orbit: 0,
      lastState: null,
    };
    this.map.setCenterClampedToGround(false);
    this.ui.closeSheet();
    this.ui.showHud(true);
    this.ui.setHudControls(false, 'auto', 'chase');
    this.setPicking(null);
    this.ensureGhost(trip.a.lngLat);
  }

  private ensureGhost(at: LngLat): void {
    if (!this.ghostMarker) {
      const node = document.createElement('div');
      node.className = 'ghost-pin';
      node.innerHTML = '<i></i><span>2026 you</span>';
      this.ghostMarker = new Marker({ element: node, anchor: 'center' });
    }
    this.ghostMarker.setLngLat(at).addTo(this.map);
  }

  private updateRide(ride: Ride, dt: number, exag: number, zoom: number): void {
    const trip = this.trip!;
    const tau = this.simT - ride.t0;
    const route = ride.route;
    const s = route.stateAt(clamp(tau, 0, route.duration));
    ride.lastState = s;
    if (route.kind === 'lanes' && route.frame) {
      const l = route.frame.toLocal(s.lngLat);
      this.local.hero = [l[0], l[1], s.alt];
    }

    // ---- camera
    const camDist = 115 + s.alt * 0.13;
    let dh = s.heading - ride.camHeading;
    while (dh > Math.PI) dh -= 2 * Math.PI;
    while (dh < -Math.PI) dh += 2 * Math.PI;
    ride.camHeading += dh * Math.min(1, dt * 2.2);
    if (ride.cam !== 'free') {
      let behind = ride.camHeading / RAD + 180;
      let dist = camDist;
      // Near the ground the camera rides higher, so rooftops do not block the view of lift-off and landing.
      const slow = 1 - smoothstep(4, 32, s.speed);
      let height = camDist * (0.34 + 0.5 * slow);
      let ahead = dist * 0.45;
      let aim = ride.camHeading / RAD;
      if (ride.cam === 'orbit' || ride.finished) {
        ride.orbit += dt * 14;
        behind += ride.orbit;
        dist = camDist * 1.5;
        height = camDist * 0.55;
        ahead = 0;
        aim = behind + 180;
      }
      const camLL = destination(s.lngLat, behind, dist);
      const camAlt = Math.max(12, s.alt + height);
      const lookAlt = Math.max(0, s.alt - height * 0.25);
      // Aim along the same line of sight, but at the point where it meets the ground: the map
      // draws its horizon and haze correctly only when the view centre is at ground level.
      const reach = Math.min(((dist + ahead) * camAlt) / Math.max(1, camAlt - lookAlt), camAlt * 4.2);
      const groundLL = destination(camLL, aim, reach);
      const opts = this.map.calculateCameraOptionsFromTo(
        { lng: camLL[0], lat: camLL[1] } as never,
        camAlt,
        { lng: groundLL[0], lat: groundLL[1] } as never,
        0,
      );
      this.map.jumpTo(opts);
    }
    this.drawHero(s, exag, zoom, 1, ride.cam === 'free' ? 0 : camDist);

    // Traffic around you on the long-haul corridors.
    if (s.cruising && ride.cam !== 'free') this.drawPlatoon(route, tau, s, exag);

    // ---- 2026 you
    const ghost = ghostAt(trip.today, Math.max(0, tau), trip.tod);
    this.ghostMarker?.setLngLat(ghost.lngLat);
    // Pins far beyond the horizon would otherwise float in front of the pod.
    const reach = ride.cam === 'free' ? Infinity : Math.max(60_000, s.alt * 25);
    const pins: [Marker | null, LngLat][] = [
      [this.markers.a, trip.a.lngLat],
      [this.markers.b, trip.b.lngLat],
      [this.ghostMarker, ghost.lngLat],
    ];
    for (const [m, at] of pins) {
      if (m) m.getElement().style.visibility = haversine(at, s.lngLat) > reach ? 'hidden' : '';
    }

    const now = performance.now();
    if (now - this.lastHud > 90) {
      this.lastHud = now;
      this.ui.updateHud({
        phase: tau < 0 ? 'Waiting for a slot' : s.phase,
        you: s.progress,
        ghost: ghost.progress,
        ghostStatus: ghost.status,
        elapsed: clamp(tau, 0, route.duration),
        remaining: route.duration - clamp(tau, 0, route.duration),
        kmh: s.speed * 3.6,
        alt: s.alt,
      });
    }
    if (!ride.finished && tau >= route.duration) this.finishRide(ride);
  }

  private drawPlatoon(route: SkyRoute, tau: number, hero: HeroState, exag: number): void {
    const mPerDegLat = 111320;
    const cosLat = Math.cos(hero.lngLat[1] * RAD);
    const v = Math.max(30, hero.speed);
    for (let k = 0; k < 16; k++) {
      const side = k % 2 === 0 ? 1 : -1;
      const lane = 1 + (k % 3);
      // Mostly ahead of you, so none of them sits between the camera and your own pod.
      const along = ((k * 137) % 17) - 3.5 + Math.sin(this.simT * 0.01 * (1 + (k % 5)) + k) * 1.2;
      if (along > -1.2 && along < 1.2 && lane === 1) continue;
      const dt = (along * 55 * this.heroBody.data[7]) / v;
      const st = route.stateAt(clamp(tau + dt, 0, route.duration));
      if (!st.cruising) continue;
      const lateral = side * lane * 55 * this.heroBody.data[7] * 0.12;
      const east = (st.lngLat[0] - hero.lngLat[0]) * mPerDegLat * cosLat + Math.cos(st.heading) * lateral;
      const north = (st.lngLat[1] - hero.lngLat[1]) * mPerDegLat - Math.sin(st.heading) * lateral;
      const z = (st.alt + (lane - 2) * 2.4 * this.heroBody.data[7]) * exag;
      const scale = this.heroBody.data[7] * 0.6;
      const col = k % 4 === 0 ? [0.42, 0.84, 1.0] : [1.0, 0.76, 0.4];
      this.heroBody.add(east, north, z, st.heading, col[0], col[1], col[2], scale);
      this.heroGlow.add(east - Math.sin(st.heading) * 14 * scale, north - Math.cos(st.heading) * 14 * scale, z, east, north, z, col[0], col[1], col[2], 0.7, 2.2);
    }
  }

  private finishRide(ride: Ride): void {
    ride.finished = true;
    const trip = this.trip!;
    const entry: LogEntry = {
      from: trip.a.label,
      to: trip.b.label,
      a: trip.a.lngLat,
      b: trip.b.lngLat,
      tod: trip.tod,
      distM: trip.distM,
      todaySeconds: trip.today.estimate.seconds,
      todayMode: trip.today.estimate.mode,
      skySeconds: ride.route.duration,
      tier: ride.route.tier.id,
      when: Date.now(),
    };
    this.save.logbook.push(entry);
    if (this.save.logbook.length > 60) this.save.logbook.shift();
    const awards = onRideFinished(this.save, entry);
    storeSave(this.save);
    this.ui.setSave(this.save);

    const ghost = ghostAt(trip.today, ride.route.duration, trip.tod);
    const left = trip.today.estimate.seconds - ride.route.duration;
    const body = this.ui.openModal(`
      <h2>You have arrived.</h2>
      <p class="finish-big">${esc(trip.a.label)} → ${esc(trip.b.label)} in <b>${formatDuration(ride.route.duration)}</b></p>
      <p>Your 2026 self is still <b>${esc(ghost.status)}</b>, ${(ghost.progress * 100).toFixed(ghost.progress < 0.1 ? 1 : 0)}% of the way there, with <b>${formatDuration(left)}</b> to go.</p>
      <div class="finish-stats">
        <div><b>${formatDistance(ride.route.pathM)}</b><small>flown</small></div>
        <div><b>${Math.round(ride.route.cruiseKmh).toLocaleString('en-US')} km/h</b><small>cruise</small></div>
        <div><b>${formatDistance(ride.route.cruiseAlt)}</b><small>highest point</small></div>
      </div>
      <div class="modal-actions">
        <button id="fin-ghost" class="primary">Find 2026-you</button>
        <button id="fin-again">Ride again</button>
        <button id="fin-new">Plan another trip</button>
      </div>`);
    this.ui.onModalClosed = () => {
      if (this.ride?.finished) this.endRide(true);
    };
    body.querySelector('#fin-ghost')!.addEventListener('click', () => {
      this.ui.onModalClosed = null;
      this.ui.closeModal();
      this.findGhost();
    });
    body.querySelector('#fin-again')!.addEventListener('click', () => {
      this.ui.onModalClosed = null;
      this.ui.closeModal();
      this.endRide(false);
      this.startRide();
    });
    body.querySelector('#fin-new')!.addEventListener('click', () => {
      this.ui.onModalClosed = null;
      this.ui.closeModal();
      this.clearTrip();
      this.settleCamera(trip.b.lngLat);
    });
    this.ui.toastAwards(awards);
  }

  /** Stop riding. With `settle`, ease the camera to a normal view of where the pod is. */
  private endRide(settle: boolean): void {
    const ride = this.ride;
    if (!ride) return;
    const at = ride.lastState?.lngLat ?? ride.route.a;
    this.ride = null;
    this.ui.showHud(false);
    this.ghostMarker?.remove();
    for (const m of [this.markers.a, this.markers.b, this.ghostMarker]) if (m) m.getElement().style.visibility = '';
    this.map.setCenterClampedToGround(true);
    if (settle) this.settleCamera(at);
  }

  private settleCamera(at: LngLat): void {
    this.map.easeTo({ center: at, zoom: clamp(this.map.getZoom(), 12.5, 15), pitch: 50, duration: 1400, essential: true });
  }

  private findGhost(): void {
    const trip = this.trip;
    if (!trip) return;
    const tau = this.ride ? this.simT - this.ride.t0 : trip.sky.duration;
    const ghost = ghostAt(trip.today, clamp(tau, 0, trip.sky.duration), trip.tod);
    this.endRide(false);
    this.ensureGhost(ghost.lngLat);
    this.map.flyTo({ center: ghost.lngLat, zoom: trip.today.estimate.mode === 'fly' ? 11 : 14.5, pitch: 45, duration: 2600, essential: true });
    this.ui.toast(`This is where 2026-you is: <b>${esc(ghost.status)}</b>.`, 6000);
  }

  private togglePause(): void {
    if (!this.ride) return;
    this.ride.paused = !this.ride.paused;
    this.ui.setHudControls(this.ride.paused, this.ride.speed, this.ride.cam);
  }

  private setRideSpeed(s: RideSpeed): void {
    if (!this.ride) return;
    this.ride.speed = s;
    this.ride.paused = false;
    this.ui.setHudControls(false, s, this.ride.cam);
  }

  private setCamera(m: CameraMode): void {
    const ride = this.ride;
    if (!ride || ride.cam === m) return;
    ride.cam = m;
    if (m === 'free') {
      const s = ride.lastState;
      this.map.setCenterClampedToGround(true);
      if (s) {
        const mpp = Math.max(1.2, (s.alt * 2.6) / 400);
        const zoom = Math.log2((EARTH_CIRCUMFERENCE * Math.cos(s.lngLat[1] * RAD)) / (512 * mpp));
        this.map.jumpTo({ center: s.lngLat, zoom: clamp(zoom, 2, 16), pitch: Math.min(55, this.map.getPitch()), elevation: 0 });
      }
    } else {
      this.map.setCenterClampedToGround(false);
    }
    this.ui.setHudControls(ride.paused, ride.speed, m);
  }

  // ---------------------------------------------------------------- rules, missions, logbook

  private setRules(r: WorldRules): void {
    const speedsChanged = JSON.stringify(r.speeds) !== JSON.stringify(this.rules.speeds);
    this.rules = r;
    this.save.rules = r;
    storeSave(this.save);
    if (speedsChanged) {
      if (this.ride) this.endRide(true);
      buildGlobalPods(this.sky.arcs, r);
      if (this.trip) {
        this.trip.sky = this.buildSky(this.trip.a.lngLat, this.trip.b.lngLat);
        this.showRibbon(this.trip.sky);
        this.ui.showResult(this.trip);
      }
    } else {
      this.sky.arcs.drawCount = Math.round(this.sky.arcs.count * r.population);
    }
  }

  private playMission(id: string): void {
    if (this.ride) this.endRide(true);
    this.ui.closeSheet();
    const done = (awards: ReturnType<typeof onRideFinished>) => {
      storeSave(this.save);
      this.ui.setSave(this.save);
      this.ui.toastAwards(awards);
    };
    if (id === 'guess-the-future') runGuessGame(this, done);
    else if (id === 'be-the-brain') runBrainGame(this, done);
  }

  private replay(i: number): void {
    const e = this.save.logbook[i];
    if (!e) return;
    this.ui.closeSheet();
    if (this.ride) this.endRide(false);
    this.places = {
      a: { label: e.from, detail: '', lngLat: e.a },
      b: { label: e.to, detail: '', lngLat: e.b },
    };
    this.tod = e.tod;
    this.ui.setTod(e.tod);
    for (const end of ['a', 'b'] as End[]) {
      this.ui.setPlace(end, this.places[end]);
      this.updateMarker(end);
    }
    void this.computeTrip(true);
  }

  // ---------------------------------------------------------------- links and first run

  private writeHash(): void {
    const t = this.trip;
    if (!t) return;
    history.replaceState(null, '', `#${encodeTrip(t.a, t.b, t.tod)}`);
  }

  private readHash(): boolean {
    const shared = decodeTrip(location.hash);
    if (!shared) return false;
    const { a, b } = shared;
    if (shared.tod) {
      this.tod = shared.tod;
      this.ui.setTod(shared.tod);
    }
    this.places = { a, b };
    this.ui.setPlace('a', a);
    this.ui.setPlace('b', b);
    this.updateMarker('a');
    this.updateMarker('b');
    return true;
  }

  private share(): void {
    this.writeHash();
    const url = location.href;
    const ok = () => this.ui.toast('Link copied. Anyone who opens it sees this trip.');
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(url).then(ok, () => this.ui.toast(esc(url), 9000));
    else this.ui.toast(esc(url), 9000);
  }

  private enter(): void {
    this.save.seenIntro = true;
    storeSave(this.save);
    this.idleFly();
  }

  /** A slow drift toward the busiest side of the planet, until the player touches the map. */
  private idleFly(): void {
    if (this.trip || this.places.a || this.places.b) return;
    this.map.flyTo({ center: [72, 22], zoom: 2.5, duration: 9000, essential: true, curve: 1 });
  }
}
