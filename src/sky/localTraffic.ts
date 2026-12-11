// City-scale sky: real pods flying the lane grid, each one scheduled by the brain.

import type { Map as MlMap } from 'maplibre-gl';
import { LocalFrame, haversine, rng, type LngLat } from '../geo';
import {
  Brain,
  CELL,
  DIR_X,
  DIR_Y,
  SLOT,
  bandAltitude,
  phaseAt,
  samplePath,
  type Dir,
  type PodPath,
} from './brain';
import { MeshBatch, SegBatch, type Space } from './skyLayer';
import type { WorldRules } from '../trip/timeModel';

/** One colour per heading, so the stacked bands read at a glance. */
export const DIR_COLORS: [number, number, number][] = [
  [0.42, 0.84, 1.0], // north: cyan
  [1.0, 0.76, 0.4], // east: amber
  [1.0, 0.52, 0.68], // south: rose
  [0.6, 1.0, 0.62], // west: green
];
const HOP_COLOR: [number, number, number] = [0.85, 0.88, 1.0];

interface Pod {
  path: PodPath;
  hint: number;
  heading: number;
  seed: number;
}

export interface LocalStats {
  active: boolean;
  pods: number;
  waiting: number;
  closestPair: number;
  meanHold: number;
  granted: number;
  base: number;
}

// Roughly what today's population would put in the air over a dense city if 1 in 110 people were aloft.
const DENSITY_PER_KM2 = 120;
const MAX_PODS = 6000;
const RESET_DISTANCE = 150_000;

export class LocalTraffic {
  frame: LocalFrame | null = null;
  brain: Brain | null = null;
  readonly streaks = new SegBatch(4096, {
    physical: true,
    widthScale: 3.4,
    minPx: 1.8,
    maxPx: 16,
    minLenPx: 2.5,
    tail: 0.0,
  });
  /** A soft point of light at each pod, so the sky reads as full of traffic from far above. */
  readonly glows = new SegBatch(4096, { physical: true, widthScale: 8, minPx: 3.4, maxPx: 30, round: true });
  readonly bodies = new MeshBatch(4096);
  readonly lanes = new SegBatch(2048, { physical: true, widthScale: 3.2, minPx: 1.0, maxPx: 7, alpha: 0, dashLen: SLOT, depthTest: true });
  stats: LocalStats = { active: false, pods: 0, waiting: 0, closestPair: Infinity, meanHold: 0, granted: 0, base: 180 };

  private pods: Pod[] = [];
  private endpoints: number[] = [];
  private endpointsAt: LngLat | null = null;
  private endpointsZoom = 0;
  private base = 180;
  private baseFromBuildings = false;
  private rand = rng(4242);
  private lanesKey = '';
  private lastStats = -1;
  private nearCount = 0;
  private p = [0, 0, 0];
  private q = [0, 0, 0];

  constructor(private map: MlMap) {}

  get space(): Space | null {
    const f = this.frame;
    if (!f) return null;
    return { ox: f.mx0, oy: f.my0, sx: f.mercPerMetre, sy: -f.mercPerMetre };
  }

  /** Make sure a lane grid exists and covers this place; returns it. */
  ensureFrame(at: LngLat, rules: WorldRules): { frame: LocalFrame; brain: Brain } {
    const speed = rules.speeds.local / 3.6;
    const far = this.frame && haversine(this.frame.anchor, at) > RESET_DISTANCE;
    if (!this.frame || !this.brain || far || Math.abs(this.brain.cfg.speed - speed) > 0.01) {
      if (far) this.baseFromBuildings = false;
      this.reset(at, speed);
    }
    return { frame: this.frame!, brain: this.brain! };
  }

  private reset(at: LngLat, speed: number): void {
    this.frame = new LocalFrame(at);
    this.brain = new Brain({ base: this.base, speed });
    this.pods = [];
    this.endpoints = [];
    this.endpointsAt = null;
    this.lanesKey = '';
    const sp = this.space!;
    this.streaks.space = sp;
    this.bodies.space = sp;
    this.glows.space = sp;
    this.lanes.space = sp;
    this.stats.base = this.base;
  }

  /** Doorsteps to fly between: real building positions where the map has them, else street corners. */
  private refreshEndpoints(center: LngLat, radius: number): void {
    const frame = this.frame!;
    const map = this.map;
    const pts: number[] = [];
    const heights: number[] = [];
    const c = frame.toLocal(center);
    const take = (lng: number, lat: number) => {
      const l = frame.toLocal([lng, lat]);
      if (Math.hypot(l[0] - c[0], l[1] - c[1]) <= radius * 1.3) pts.push(l[0], l[1]);
    };
    try {
      const buildings = map.querySourceFeatures('omt', { sourceLayer: 'building' });
      const step = Math.max(1, Math.floor(buildings.length / 5000));
      for (let i = 0; i < buildings.length; i += step) {
        const f = buildings[i];
        const g = f.geometry;
        const ring = g.type === 'Polygon' ? g.coordinates[0] : g.type === 'MultiPolygon' ? g.coordinates[0][0] : null;
        if (!ring || !ring.length) continue;
        take(ring[0][0], ring[0][1]);
        const h = Number(f.properties?.render_height);
        if (h > 0) heights.push(h);
      }
      if (pts.length < 600) {
        const roads = map.querySourceFeatures('omt', { sourceLayer: 'transportation' });
        const rstep = Math.max(1, Math.floor(roads.length / 3000));
        for (let i = 0; i < roads.length; i += rstep) {
          const f = roads[i];
          const cls = f.properties?.class;
          if (cls !== 'minor' && cls !== 'tertiary' && cls !== 'secondary' && cls !== 'service') continue;
          const g = f.geometry;
          const line = g.type === 'LineString' ? g.coordinates : g.type === 'MultiLineString' ? g.coordinates[0] : null;
          if (!line || !line.length) continue;
          const v = line[Math.floor(line.length / 2)];
          take(v[0], v[1]);
        }
      }
    } catch {
      // Source not ready yet: fall through to scattered points.
    }
    if (pts.length < 120) {
      for (let i = 0; i < 400; i++) {
        const r = radius * Math.sqrt(this.rand());
        const a = this.rand() * Math.PI * 2;
        pts.push(c[0] + r * Math.cos(a), c[1] + r * Math.sin(a));
      }
    }
    this.endpoints = pts;
    this.endpointsAt = center;
    this.endpointsZoom = map.getZoom();

    // Lanes sit above the skyline: tall cities get a higher grid.
    if (heights.length > 300 && !this.baseFromBuildings) {
      heights.sort((a, b) => a - b);
      const tall = heights[Math.floor(heights.length * 0.985)];
      const want = Math.max(150, Math.min(600, Math.round((tall + 60) / 10) * 10));
      this.baseFromBuildings = true;
      if (Math.abs(want - this.base) > 35 && !this.locked) {
        this.base = want;
        this.reset(center, this.brain!.cfg.speed);
        this.refreshEndpoints(center, radius);
      }
    }
  }

  /** While the player is riding the grid, it must not be rebuilt under them. */
  locked = false;
  /** The player's pod in grid coordinates, so it counts in the closest-pair figure. */
  hero: [number, number, number] | null = null;

  /** Advance the simulation to time t and refill the draw batches. */
  update(t: number, rules: WorldRules, show: number, brainView: number, timeScale: number): void {
    const map = this.map;
    const zoom = map.getZoom();
    const active = show > 0.01;
    this.stats.active = active;
    this.streaks.count = 0;
    this.glows.count = 0;
    this.bodies.count = 0;
    this.streaks.dirty = true;
    this.glows.dirty = true;
    if (!active) {
      this.lanes.style.alpha = 0;
      if (!this.locked && this.pods.length) this.pods = [];
      this.stats.pods = 0;
      return;
    }
    const centerLL = map.getCenter();
    const center: LngLat = [centerLL.lng, centerLL.lat];
    const { frame, brain } = this.ensureFrame(center, rules);
    const mpp = (40075016.686 * Math.cos((center[1] * Math.PI) / 180)) / (512 * 2 ** zoom);
    const viewRadius = mpp * Math.max(map.getCanvas().clientWidth, map.getCanvas().clientHeight) * 0.6;
    // A tilted camera sees much further than the ground under the centre of the screen.
    const tilt = map.getPitch() / 75;
    const radius = Math.max(1400, Math.min(6000, viewRadius * (1 + 3 * tilt * tilt)));
    const c = frame.toLocal(center);

    if (
      !this.endpointsAt ||
      haversine(this.endpointsAt, center) > radius * 0.5 ||
      Math.abs(this.endpointsZoom - zoom) > 0.8 ||
      (this.endpoints.length < 900 && Math.floor(t * 0.5) !== Math.floor((t - 0.1) * 0.5) && map.areTilesLoaded())
    ) {
      this.refreshEndpoints(center, radius);
    }

    // ---- spawn
    const area = (Math.PI * radius * radius) / 1e6;
    const target = Math.min(MAX_PODS, Math.round(area * DENSITY_PER_KM2)) * rules.population;
    const eps = this.endpoints;
    const nEp = eps.length / 2;
    if (nEp > 20) {
      const filling = this.nearCount < target * 0.55;
      let budget = filling ? 200 : Math.max(2, Math.min(28, Math.ceil(timeScale * 3)));
      const cutoff = performance.now() + (filling ? 7 : 4);
      while (this.nearCount < target && budget-- > 0 && performance.now() < cutoff) {
        const i = Math.floor(this.rand() * nEp);
        const ox = eps[i * 2];
        const oy = eps[i * 2 + 1];
        if (Math.hypot(ox - c[0], oy - c[1]) > radius) continue;
        let dx = 0;
        let dy = 0;
        let ok = false;
        for (let tries = 0; tries < 5 && !ok; tries++) {
          const j = Math.floor(this.rand() * nEp);
          dx = eps[j * 2];
          dy = eps[j * 2 + 1];
          const d = Math.hypot(dx - ox, dy - oy);
          ok = d > 900 && d < 7000;
        }
        if (!ok) {
          // Not enough spread in the doorsteps we know: aim somewhere within reach.
          const a = this.rand() * Math.PI * 2;
          const r = 1200 + this.rand() * 3500;
          dx = ox + Math.cos(a) * r;
          dy = oy + Math.sin(a) * r;
        }
        const tEarliest = filling ? t - this.rand() * 110 : t + this.rand() * 3;
        const path = brain.plan([ox, oy], [dx, dy], tEarliest);
        if (path && path.tEnd > t) {
          this.pods.push({ path, hint: 0, heading: 0, seed: this.rand() });
          this.nearCount++;
        }
      }
    }

    // ---- fly
    const p = this.p;
    const q = this.q;
    const pods = this.pods;
    const drawBodies = zoom >= 13.6;
    // Beyond this a pod is only a point of light, so its body is not worth drawing.
    const bodyReach = Math.max(900, mpp * 2600);
    // Light trails stay about the same length on screen however far out the camera is.
    const trail = Math.max(0.45, Math.min(3.2, (mpp * 15) / brain.cfg.speed));
    const glowAlpha = show * (0.42 + 0.3 * (1 - Math.min(1, Math.max(0, (zoom - 13) / 3))));
    let w = 0;
    let waiting = 0;
    let near = 0;
    for (let i = 0; i < pods.length; i++) {
      const pod = pods[i];
      const path = pod.path;
      if (t > path.tEnd) continue;
      pods[w++] = pod;
      if (t < path.tStart) {
        waiting++;
        continue;
      }
      pod.hint = samplePath(path, t, p, pod.hint);
      samplePath(path, Math.max(path.tStart, t - trail), q, pod.hint);
      if (Math.hypot(p[0] - c[0], p[1] - c[1]) < radius) near++;
      const hx = p[0] - q[0];
      const hy = p[1] - q[1];
      if (hx * hx + hy * hy > 0.25) pod.heading = Math.atan2(hx, hy);
      const ph = phaseAt(path, pod.hint);
      const col = ph.dir != null ? DIR_COLORS[ph.dir] : HOP_COLOR;
      const b = 0.7 + pod.seed * 0.3;
      this.streaks.add(q[0], q[1], q[2], p[0], p[1], p[2], col[0] * b, col[1] * b, col[2] * b, show, 1);
      this.glows.add(p[0], p[1], p[2], p[0], p[1], p[2], col[0], col[1], col[2], glowAlpha, 1);
      if (drawBodies && Math.abs(p[0] - c[0]) + Math.abs(p[1] - c[1]) < bodyReach) this.bodies.add(p[0], p[1], p[2], pod.heading, col[0], col[1], col[2], 1);
    }
    pods.length = w;
    this.nearCount = near + waiting;
    this.bodies.alpha = show;
    this.stats.pods = w - waiting;
    this.stats.waiting = waiting;

    // ---- lanes (brain view)
    this.lanes.style.alpha = brainView * show * 0.8;
    if (brainView > 0.01) {
      const ci = Math.round(c[0] / CELL);
      const cj = Math.round(c[1] / CELL);
      const span = Math.ceil(radius / CELL) + 1;
      const key = `${ci}:${cj}:${span}`;
      if (key !== this.lanesKey) {
        this.lanesKey = key;
        this.lanes.clear();
        for (let d = 0 as Dir; d < 4; d = (d + 1) as Dir) {
          const col = DIR_COLORS[d];
          const z = bandAltitude(brain.cfg, d);
          const ew = d === 1 || d === 3;
          for (let line = -span; line <= span; line++) {
            const n = (ew ? cj : ci) + line;
            for (let k = -span; k < span; k++) {
              const m = (ew ? ci : cj) + k;
              // Segment runs in the direction of travel so the slot dashes move the right way.
              const s0 = (DIR_X[d] + DIR_Y[d]) * (m + (DIR_X[d] + DIR_Y[d] > 0 ? 0 : 1)) * CELL;
              const x0 = DIR_X[d] * s0 + Math.abs(DIR_Y[d]) * n * CELL;
              const y0 = DIR_Y[d] * s0 + Math.abs(DIR_X[d]) * n * CELL;
              this.lanes.add(x0, y0, z, x0 + DIR_X[d] * CELL, y0 + DIR_Y[d] * CELL, z, col[0], col[1], col[2], 1, 1, s0);
            }
          }
        }
      }
      this.lanes.style.dashOffset = (brain.cfg.speed * t) % (SLOT * 4096);
    }

    // ---- once a second: housekeeping and the proof-of-claim number
    const sec = Math.floor(t);
    if (sec !== this.lastStats) {
      this.lastStats = sec;
      brain.purge(t - 115);
      this.stats.closestPair = this.closestPair(t);
      this.stats.meanHold = brain.stats.held ? brain.stats.holdTotal / brain.stats.granted : 0;
      this.stats.granted = brain.stats.granted;
    }
  }

  /** Smallest gap between any two airborne pods right now, metres. */
  private closestPair(t: number): number {
    const cell = 60;
    const buckets = new Map<number, number[]>();
    const pos: number[] = [];
    const p = this.p;
    for (const pod of this.pods) {
      if (t < pod.path.tStart || t > pod.path.tEnd) continue;
      samplePath(pod.path, t, p, pod.hint);
      const idx = pos.length / 3;
      pos.push(p[0], p[1], p[2]);
      const key = (Math.floor(p[0] / cell) + 20000) * 40009 + Math.floor(p[1] / cell) + 20000;
      const b = buckets.get(key);
      if (b) b.push(idx);
      else buckets.set(key, [idx]);
    }
    if (this.hero) {
      const h = this.hero;
      const idx = pos.length / 3;
      pos.push(h[0], h[1], h[2]);
      const key = (Math.floor(h[0] / cell) + 20000) * 40009 + Math.floor(h[1] / cell) + 20000;
      const b = buckets.get(key);
      if (b) b.push(idx);
      else buckets.set(key, [idx]);
    }
    let best = Infinity;
    for (let i = 0; i < pos.length / 3; i++) {
      const cx = Math.floor(pos[i * 3] / cell) + 20000;
      const cy = Math.floor(pos[i * 3 + 1] / cell) + 20000;
      for (let ox = -1; ox <= 1; ox++) {
        for (let oy = -1; oy <= 1; oy++) {
          const b = buckets.get((cx + ox) * 40009 + cy + oy);
          if (!b) continue;
          for (const j of b) {
            if (j <= i) continue;
            const d = Math.hypot(pos[i * 3] - pos[j * 3], pos[i * 3 + 1] - pos[j * 3 + 1], pos[i * 3 + 2] - pos[j * 3 + 2]);
            if (d < best) best = d;
          }
        }
      }
    }
    return best;
  }
}
