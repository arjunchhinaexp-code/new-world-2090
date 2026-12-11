// All of the game's interface that is not the map: planner, trip card, ride HUD, side sheets.

import { MEDAL_NAMES, MISSIONS, type Award } from '../game/missions';
import { reclaimedSeconds, type Save } from '../game/store';
import type { Place } from '../trip/geocode';
import {
  CONGESTION, CONGESTED_PART_S,
  COMMUTE_TRIPS_PER_YEAR,
  DEFAULT_RULES,
  DRIVE_OVERHEAD_S,
  FLIGHT,
  PODS_PER_PERSON,
  SHARE_ALOFT,
  TIERS,
  formatDistance,
  formatDuration,
  podsAloft,
  yearlyHoursSaved,
  type TierId,
  type TimeOfDay,
  type WorldRules,
} from '../trip/timeModel';
import type { Trip } from '../app';

export type End = 'a' | 'b';
export type SheetName = 'missions' | 'logbook' | 'rules' | 'about';
export type RideSpeed = 'real' | 'auto' | 'fast';
export type CameraMode = 'chase' | 'orbit' | 'free';

export interface Preset {
  label: string;
  a: Place;
  b: Place;
}

export interface UIHandlers {
  search(q: string): Promise<Place[]>;
  place(end: End, place: Place): void;
  pickOnMap(end: End | null): void;
  swap(): void;
  tod(tod: TimeOfDay): void;
  preset(p: Preset): void;
  ride(): void;
  endRide(): void;
  pause(): void;
  rideSpeed(s: RideSpeed): void;
  camera(m: CameraMode): void;
  brainView(on: boolean): void;
  rules(r: WorldRules): void;
  playMission(id: string): void;
  replay(index: number): void;
  share(): void;
  clearTrip(): void;
  findGhost(): void;
  enter(): void;
}

export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

function el<T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document): T {
  const n = root.querySelector<T>(sel);
  if (!n) throw new Error(`Missing element ${sel}`);
  return n;
}

const TOD_LABEL: Record<TimeOfDay, string> = { rush: 'Rush hour', day: 'Midday', night: 'Night' };

const TEMPLATE = /* html */ `
<header id="brand">
  <div class="logo">NEW WORLD <b>2090</b></div>
  <div id="ticker" aria-live="off"></div>
</header>

<nav id="tools" aria-label="Game menu">
  <button data-sheet="missions">Missions</button>
  <button data-sheet="logbook">Logbook</button>
  <button data-sheet="rules">World rules</button>
  <button id="brain-toggle" aria-pressed="false" title="Show the lanes and slots the brain is managing">Brain view</button>
  <button data-sheet="about" aria-label="About and help">?</button>
</nav>

<section id="planner" class="panel" aria-label="Trip planner">
  <button class="panel-head" id="planner-head" aria-expanded="true"><span>Where to?</span><i></i></button>
  <div class="panel-body">
    <div class="field" data-end="a">
      <span class="dot a" aria-hidden="true"></span>
      <input type="text" autocomplete="off" spellcheck="false" placeholder="From: any address or place" aria-label="From" />
      <button class="pick" title="Pick on the map" aria-label="Pick the start on the map">◎</button>
      <ul class="suggest" role="listbox"></ul>
    </div>
    <div class="field" data-end="b">
      <span class="dot b" aria-hidden="true"></span>
      <input type="text" autocomplete="off" spellcheck="false" placeholder="To: any address or place" aria-label="To" />
      <button class="pick" title="Pick on the map" aria-label="Pick the destination on the map">◎</button>
      <ul class="suggest" role="listbox"></ul>
    </div>
    <div class="row">
      <div class="seg" id="tod" role="group" aria-label="When would you leave today?">
        <button data-tod="rush">Rush hour</button><button data-tod="day">Midday</button><button data-tod="night">Night</button>
      </div>
      <button id="swap" title="Swap start and destination" aria-label="Swap start and destination">⇅</button>
    </div>
    <div id="pick-hint" hidden></div>
    <div id="result"></div>
    <div id="presets"><span>Try</span></div>
  </div>
</section>

<section id="hud" class="panel" hidden aria-label="Ride">
  <div class="hud-phase" id="hud-phase"></div>
  <div class="race">
    <div class="race-row you"><label>You, 2090</label><div class="bar"><i id="bar-you"></i></div><span id="pct-you"></span></div>
    <div class="race-row ghost"><label>You, 2026</label><div class="bar"><i id="bar-ghost"></i></div><span id="pct-ghost"></span></div>
    <div class="ghost-status" id="ghost-status"></div>
  </div>
  <div class="hud-stats">
    <div><b id="hud-time"></b><small>elapsed</small></div>
    <div><b id="hud-eta"></b><small>to go</small></div>
    <div><b id="hud-speed"></b><small>km/h</small></div>
    <div><b id="hud-alt"></b><small>altitude</small></div>
  </div>
  <div class="hud-controls">
    <button id="hud-pause">Pause</button>
    <div class="seg" id="hud-speedsel" role="group" aria-label="Playback speed">
      <button data-speed="real">Real time</button><button data-speed="auto">Time-lapse</button><button data-speed="fast">Fast</button>
    </div>
    <div class="seg" id="hud-cam" role="group" aria-label="Camera">
      <button data-cam="chase">Chase</button><button data-cam="orbit">Orbit</button><button data-cam="free">Free</button>
    </div>
    <button id="hud-end">End ride</button>
  </div>
</section>

<div id="legend" hidden></div>
<div id="timescale" hidden></div>
<aside id="sheet" class="panel" hidden aria-label="Panel"><button class="close" aria-label="Close">×</button><div id="sheet-body"></div></aside>
<div id="modal" hidden><div class="modal-card panel" role="dialog" aria-modal="true"><div id="modal-body"></div></div></div>
<div id="toasts" aria-live="polite"></div>

<div id="intro">
  <div class="intro-card">
    <div class="logo big">NEW WORLD <b>2090</b></div>
    <p class="lead">Nobody drives any more. You step into your pod at your own front door, it lifts, joins an invisible lane in the sky, and one brain flies every vehicle on Earth so that none of them ever meet.</p>
    <ul>
      <li>Watch the planet’s traffic flow, from the globe down to a single street.</li>
      <li>Enter any two real places and see the trip today against the trip in 2090.</li>
      <li>Ride it, racing the version of you still stuck in 2026.</li>
    </ul>
    <button id="enter" class="primary">Enter 2090</button>
    <p class="fine">Same people as today, or a few fewer. The assumptions are yours to inspect under World rules.</p>
  </div>
</div>
`;

export class UI {
  private root: HTMLElement;
  private searchSeq = 0;
  private places: Record<End, Place | null> = { a: null, b: null };
  private currentSheet: SheetName | null = null;
  private save!: Save;
  private rules: WorldRules = DEFAULT_RULES;

  constructor(private h: UIHandlers, presets: Preset[]) {
    this.root = el('#ui');
    this.root.innerHTML = TEMPLATE;

    // ---- planner fields
    for (const end of ['a', 'b'] as End[]) {
      const field = el(`.field[data-end="${end}"]`);
      const input = el<HTMLInputElement>('input', field);
      const list = el<HTMLUListElement>('.suggest', field);
      let timer = 0;
      let results: Place[] = [];
      let active = -1;
      const close = () => {
        list.innerHTML = '';
        list.classList.remove('open');
        active = -1;
      };
      const choose = (p: Place) => {
        close();
        input.blur();
        this.h.place(end, p);
      };
      const render = () => {
        list.innerHTML = results
          .map(
            (p, i) =>
              `<li role="option" data-i="${i}" class="${i === active ? 'active' : ''}"><b>${esc(p.label)}</b><small>${esc(p.detail)}</small></li>`,
          )
          .join('');
        list.classList.toggle('open', results.length > 0);
      };
      input.addEventListener('input', () => {
        clearTimeout(timer);
        const q = input.value;
        if (q.trim().length < 2) return close();
        timer = window.setTimeout(async () => {
          const seq = ++this.searchSeq;
          const found = await this.h.search(q);
          if (seq !== this.searchSeq || document.activeElement !== input) return;
          results = found;
          active = -1;
          render();
        }, 280);
      });
      input.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          if (!results.length) return;
          e.preventDefault();
          active = (active + (e.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length;
          render();
        } else if (e.key === 'Enter') {
          if (results.length) choose(results[Math.max(0, active)]);
        } else if (e.key === 'Escape') {
          close();
          input.blur();
        }
      });
      input.addEventListener('focus', () => input.select());
      input.addEventListener('blur', () => {
        window.setTimeout(() => {
          close();
          input.value = this.places[end]?.label ?? '';
        }, 160);
      });
      list.addEventListener('pointerdown', (e) => {
        const li = (e.target as HTMLElement).closest('li');
        if (li) {
          e.preventDefault();
          choose(results[Number(li.dataset.i)]);
        }
      });
      el('.pick', field).addEventListener('click', () => this.h.pickOnMap(end));
    }
    el('#swap').addEventListener('click', () => this.h.swap());
    el('#tod').addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button');
      if (b?.dataset.tod) this.h.tod(b.dataset.tod as TimeOfDay);
    });
    const presetBox = el('#presets');
    presets.forEach((p) => {
      const b = document.createElement('button');
      b.textContent = p.label;
      b.addEventListener('click', () => this.h.preset(p));
      presetBox.appendChild(b);
    });
    el('#planner-head').addEventListener('click', () => {
      const pl = el('#planner');
      const collapsed = pl.classList.toggle('collapsed');
      el('#planner-head').setAttribute('aria-expanded', String(!collapsed));
    });

    // ---- toolbar and sheets
    el('#tools').addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button');
      if (!b) return;
      if (b.dataset.sheet) this.toggleSheet(b.dataset.sheet as SheetName);
    });
    const brainBtn = el('#brain-toggle');
    brainBtn.addEventListener('click', () => {
      const on = brainBtn.getAttribute('aria-pressed') !== 'true';
      brainBtn.setAttribute('aria-pressed', String(on));
      this.h.brainView(on);
    });
    el('#sheet .close').addEventListener('click', () => this.closeSheet());

    // ---- ride HUD
    el('#hud-pause').addEventListener('click', () => this.h.pause());
    el('#hud-end').addEventListener('click', () => this.h.endRide());
    el('#hud-speedsel').addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button');
      if (b?.dataset.speed) this.h.rideSpeed(b.dataset.speed as RideSpeed);
    });
    el('#hud-cam').addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button');
      if (b?.dataset.cam) this.h.camera(b.dataset.cam as CameraMode);
    });

    el('#enter').addEventListener('click', () => {
      el('#intro').classList.add('gone');
      window.setTimeout(() => (el('#intro').hidden = true), 700);
      this.h.enter();
    });
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (!el('#modal').hidden && el('#modal').dataset.dismiss === 'yes') this.closeModal();
        else if (this.currentSheet) this.closeSheet();
        else this.h.pickOnMap(null);
      }
    });
  }

  skipIntro(): void {
    el('#intro').hidden = true;
  }

  setSave(save: Save): void {
    this.save = save;
    this.rules = save.rules;
    if (this.currentSheet) this.renderSheet(this.currentSheet);
  }

  setPlace(end: End, p: Place | null): void {
    this.places[end] = p;
    el<HTMLInputElement>(`.field[data-end="${end}"] input`).value = p?.label ?? '';
  }

  setTod(tod: TimeOfDay): void {
    for (const b of document.querySelectorAll<HTMLElement>('#tod button')) {
      b.classList.toggle('on', b.dataset.tod === tod);
    }
  }

  setPicking(end: End | null): void {
    const hint = el('#pick-hint');
    hint.hidden = end == null;
    hint.textContent = end == null ? '' : `Click the map to set the ${end === 'a' ? 'start' : 'destination'}. Esc to cancel.`;
    document.body.classList.toggle('picking', end != null);
    for (const f of document.querySelectorAll<HTMLElement>('.field')) {
      f.classList.toggle('picking', f.dataset.end === end);
    }
  }

  setTicker(lines: string[]): void {
    el('#ticker').innerHTML = lines.map((l) => `<div>${l}</div>`).join('');
  }

  setTimescale(scale: number): void {
    const n = el('#timescale');
    if (scale < 1.5) {
      n.hidden = true;
      return;
    }
    n.hidden = false;
    n.textContent = `Time ×${scale >= 100 ? Math.round(scale / 10) * 10 : Math.round(scale)}`;
  }

  setLegend(base: number | null): void {
    const n = el('#legend');
    if (base == null) {
      n.hidden = true;
      return;
    }
    if (n.dataset.base === String(base) && !n.hidden) return;
    n.dataset.base = String(base);
    n.hidden = false;
    const names = ['North', 'East', 'South', 'West'];
    n.innerHTML =
      `<span>Lanes by heading</span>` +
      names.map((nm, i) => `<em><i class="d${i}"></i>${nm} <small>${base + 15 * i} m</small></em>`).join('');
  }

  // ---------------------------------------------------------------- trip card

  showResultLoading(): void {
    el('#result').innerHTML = `<div class="loading"><i></i>Routing through 2026 traffic and the 2090 sky…</div>`;
  }

  showResultMessage(msg: string): void {
    el('#result').innerHTML = msg ? `<div class="note">${esc(msg)}</div>` : '';
  }

  showResult(trip: Trip): void {
    const t = trip.today.estimate;
    const sky = trip.sky;
    const factor = t.seconds / sky.duration;
    const hours = yearlyHoursSaved(t.seconds, sky.duration);
    const todayHow =
      t.mode === 'drive'
        ? `by car, ${TOD_LABEL[trip.tod].toLowerCase()}${t.estimated ? ' (estimate: road router unreachable)' : ''}`
        : 'by air, door to door';
    const wSky = Math.max(1.5, (sky.duration / t.seconds) * 100);
    const also =
      t.mode === 'fly' && t.driveSeconds != null
        ? `<div class="also">Driving it would take ${formatDuration(t.driveSeconds)}.</div>`
        : '';
    const days = hours / 24;
    const commute =
      trip.distM < 150_000
        ? `As a daily commute that is <b>${Math.round(hours).toLocaleString('en-US')} hours a year</b> back${days >= 2 ? ` (${days.toFixed(0)} whole days)` : ''}.`
        : `You get <b>${formatDuration(t.seconds - sky.duration)}</b> of your life back each way.`;
    el('#result').innerHTML = `
      <div class="card">
        <div class="card-route"><b>${esc(trip.a.label)}</b> → <b>${esc(trip.b.label)}</b><small>${formatDistance(trip.distM)} in a straight line</small></div>
        <div class="versus">
          <div class="side today"><small>TODAY</small><b>${formatDuration(t.seconds)}</b><span>${todayHow}</span></div>
          <div class="side sky"><small>2090</small><b>${formatDuration(sky.duration)}</b><span>${esc(sky.tier.name)} · ${Math.round(sky.cruiseKmh).toLocaleString('en-US')} km/h</span></div>
        </div>
        <div class="bars"><i class="today" style="width:100%"></i><i class="sky" style="width:${wSky.toFixed(1)}%"></i></div>
        <p class="punch"><b>${factor >= 10 ? Math.round(factor) : factor.toFixed(1)}× faster.</b> ${commute}</p>
        ${also}
        <div class="card-actions">
          <button id="ride-btn" class="primary">Ride it</button>
          <button id="share-btn">Copy link</button>
          <button id="clear-btn" aria-label="Clear this trip">Clear</button>
        </div>
        <details><summary>How these numbers are worked out</summary>
          <p>Today: ${
            t.mode === 'drive'
              ? `the road route’s free-flow time × ${CONGESTION[trip.tod]} for ${TOD_LABEL[trip.tod].toLowerCase()} traffic (on long drives, only the first ${CONGESTED_PART_S / 60} min of city driving is slowed), plus ${DRIVE_OVERHEAD_S / 60} min to park and walk.`
              : `${FLIGHT.accessS / 60} min to the airport, ${FLIGHT.airportS / 60} min inside it, the flight at ${FLIGHT.cruiseKmh} km/h plus ${FLIGHT.taxiClimbS / 60} min of taxi and climb, and ${FLIGHT.egressS / 60} min at the far end. Trains are not modelled.`
          }</p>
          <p>2090: lift straight up from the door, ${
            sky.kind === 'lanes'
              ? `join the lane grid at ${Math.round(sky.cruiseKmh)} km/h, and follow lanes for ${formatDistance(sky.pathM)}`
              : `climb to ${formatDistance(sky.cruiseAlt)} while speeding up at a gentle 0.3 g, cruise at ${Math.round(sky.cruiseKmh).toLocaleString('en-US')} km/h for ${formatDistance(sky.pathM)}`
          }, and land at the other door. No parking, no queue.</p>
        </details>
      </div>`;
    el('#ride-btn').addEventListener('click', () => this.h.ride());
    el('#share-btn').addEventListener('click', () => this.h.share());
    el('#clear-btn').addEventListener('click', () => this.h.clearTrip());
  }

  // ---------------------------------------------------------------- ride HUD

  showHud(on: boolean): void {
    el('#hud').hidden = !on;
    document.body.classList.toggle('riding', on);
  }

  setHudControls(paused: boolean, speed: RideSpeed, cam: CameraMode): void {
    el('#hud-pause').textContent = paused ? 'Resume' : 'Pause';
    for (const b of document.querySelectorAll<HTMLElement>('#hud-speedsel button')) b.classList.toggle('on', b.dataset.speed === speed);
    for (const b of document.querySelectorAll<HTMLElement>('#hud-cam button')) b.classList.toggle('on', b.dataset.cam === cam);
  }

  updateHud(d: {
    phase: string;
    you: number;
    ghost: number;
    ghostStatus: string;
    elapsed: number;
    remaining: number;
    kmh: number;
    alt: number;
  }): void {
    el('#hud-phase').textContent = d.phase;
    el('#bar-you').style.width = `${(d.you * 100).toFixed(1)}%`;
    el('#bar-ghost').style.width = `${(d.ghost * 100).toFixed(1)}%`;
    el('#pct-you').textContent = `${Math.round(d.you * 100)}%`;
    el('#pct-ghost').textContent = d.ghost < 0.1 ? `${(d.ghost * 100).toFixed(1)}%` : `${Math.round(d.ghost * 100)}%`;
    el('#ghost-status').textContent = `2026-you: ${d.ghostStatus}`;
    el('#hud-time').textContent = clock(d.elapsed);
    el('#hud-eta').textContent = clock(d.remaining);
    el('#hud-speed').textContent = Math.round(d.kmh).toLocaleString('en-US');
    el('#hud-alt').textContent = d.alt >= 1000 ? `${(d.alt / 1000).toFixed(1)} km` : `${Math.round(d.alt)} m`;
  }

  // ---------------------------------------------------------------- sheets

  toggleSheet(name: SheetName): void {
    if (this.currentSheet === name) this.closeSheet();
    else this.openSheet(name);
  }

  openSheet(name: SheetName): void {
    this.currentSheet = name;
    el('#sheet').hidden = false;
    this.renderSheet(name);
    for (const b of document.querySelectorAll<HTMLElement>('#tools button[data-sheet]')) {
      b.classList.toggle('on', b.dataset.sheet === name);
    }
  }

  closeSheet(): void {
    this.currentSheet = null;
    el('#sheet').hidden = true;
    for (const b of document.querySelectorAll<HTMLElement>('#tools button[data-sheet]')) b.classList.remove('on');
  }

  private renderSheet(name: SheetName): void {
    const body = el('#sheet-body');
    if (name === 'missions') this.renderMissions(body);
    else if (name === 'logbook') this.renderLogbook(body);
    else if (name === 'rules') this.renderRules(body);
    else this.renderAbout(body);
  }

  private renderMissions(body: HTMLElement): void {
    const medals = this.save.medals;
    const total = MISSIONS.reduce((s, m) => s + (medals[m.id] ?? 0), 0);
    body.innerHTML =
      `<h2>Missions</h2><p class="sub">${total} of ${MISSIONS.length * 3} medals</p>` +
      MISSIONS.map((m) => {
        const got = medals[m.id] ?? 0;
        return `<article class="mission">
          <div class="mission-top"><h3>${esc(m.title)}</h3><span class="medals m${got}" aria-label="${got ? MEDAL_NAMES[got] : 'No medal yet'}"><i></i><i></i><i></i></span></div>
          <p>${esc(m.brief)}</p>
          <ol>${m.tiers.map((t, i) => `<li class="${got > i ? 'done' : ''}">${MEDAL_NAMES[i + 1]}: ${esc(t)}</li>`).join('')}</ol>
          ${m.kind === 'play' ? `<button class="primary small" data-play="${m.id}">Play</button>` : ''}
        </article>`;
      }).join('');
    body.querySelectorAll<HTMLElement>('[data-play]').forEach((b) =>
      b.addEventListener('click', () => this.h.playMission(b.dataset.play!)),
    );
  }

  private renderLogbook(body: HTMLElement): void {
    const log = this.save.logbook;
    const back = reclaimedSeconds(this.save);
    body.innerHTML =
      `<h2>Logbook</h2>` +
      (log.length
        ? `<p class="sub">${log.length} ride${log.length === 1 ? '' : 's'} · <b>${formatDuration(back)}</b> you did not spend travelling</p>`
        : `<p class="sub">Rides you finish are kept here, on this device only.</p>`) +
      `<div class="log">` +
      log
        .map(
          (e, i) => `<button class="log-row" data-i="${i}">
            <span class="log-route"><b>${esc(e.from)}</b> → <b>${esc(e.to)}</b></span>
            <span class="log-nums"><s>${formatDuration(e.todaySeconds)}</s> ${formatDuration(e.skySeconds)} <small>${formatDistance(e.distM)}</small></span>
          </button>`,
        )
        .reverse()
        .join('') +
      `</div>`;
    body.querySelectorAll<HTMLElement>('.log-row').forEach((b) =>
      b.addEventListener('click', () => this.h.replay(Number(b.dataset.i))),
    );
  }

  private renderRules(body: HTMLElement): void {
    const r = this.rules;
    const ranges: Record<TierId, [number, number, number]> = {
      local: [80, 250, 10],
      metro: [200, 600, 10],
      continental: [600, 1500, 50],
      strato: [1500, 8000, 100],
    };
    body.innerHTML = `
      <h2>World rules</h2>
      <p class="sub">The assumptions this 2090 runs on. Change them and the whole sky follows.</p>
      <label class="slider"><span>Population <b id="pop-val"></b></span>
        <input id="pop" type="range" min="60" max="100" step="1" value="${Math.round(r.population * 100)}" />
        <small id="pop-note"></small></label>
      <h3>Cruise speeds</h3>
      ${TIERS.map((t) => {
        const [lo, hi, step] = ranges[t.id];
        return `<label class="slider"><span>${esc(t.name)} <b data-val="${t.id}"></b></span>
          <input data-tier="${t.id}" type="range" min="${lo}" max="${hi}" step="${step}" value="${r.speeds[t.id]}" />
          <small>${t.maxKm === Infinity ? 'longer trips' : `trips up to ${t.maxKm.toLocaleString('en-US')} km`} · ${esc(t.blurb)}</small></label>`;
      }).join('')}
      <button id="rules-reset">Reset to defaults</button>
      <h3>What does not change</h3>
      <ul class="facts">
        <li>Pods speed up and slow down at no more than 0.3 g, and rise at 20 m/s: about what the fastest lifts did in the 2020s.</li>
        <li>On a lane, every pod sits in its own moving slot 60 m long. Each compass heading has its own height, 15 m apart, so lanes never cross at the same level.</li>
        <li>A pod leaves the ground only once the brain has reserved its whole route. If there is no free slot it waits at the door, usually for a second or two.</li>
        <li>Pods aloft are counted as ${PODS_PER_PERSON} per person (the same as cars today) with ${SHARE_ALOFT * 100}% in the air at any moment.</li>
        <li>Today’s times: road route × ${CONGESTION.rush} at rush hour, × ${CONGESTION.day} at midday, × ${CONGESTION.night} at night, plus ${DRIVE_OVERHEAD_S / 60} min to park and walk. Flights add ${(FLIGHT.accessS + FLIGHT.airportS + FLIGHT.egressS) / 60} min on the ground.</li>
        <li>A daily commute is ${COMMUTE_TRIPS_PER_YEAR} trips a year.</li>
      </ul>`;
    const sync = () => {
      el('#pop-val', body).textContent = `${Math.round(this.rules.population * 100)}% of today`;
      el('#pop-note', body).textContent =
        `About ${Math.round(podsAloft(this.rules) / 1e6)} million pods in the air at once. Fewer people means a quieter sky; your travel time stays the same, because nothing ever queues.`;
      for (const t of TIERS) {
        el(`[data-val="${t.id}"]`, body).textContent = `${this.rules.speeds[t.id].toLocaleString('en-US')} km/h`;
      }
    };
    sync();
    el<HTMLInputElement>('#pop', body).addEventListener('input', (e) => {
      this.rules = { ...this.rules, population: Number((e.target as HTMLInputElement).value) / 100 };
      sync();
      this.h.rules(this.rules);
    });
    body.querySelectorAll<HTMLInputElement>('input[data-tier]').forEach((inp) =>
      inp.addEventListener('change', () => {
        this.rules = { ...this.rules, speeds: { ...this.rules.speeds, [inp.dataset.tier as TierId]: Number(inp.value) } };
        sync();
        this.h.rules(this.rules);
      }),
    );
    body.querySelectorAll<HTMLInputElement>('input[data-tier]').forEach((inp) =>
      inp.addEventListener('input', () => {
        el(`[data-val="${inp.dataset.tier}"]`, body).textContent = `${Number(inp.value).toLocaleString('en-US')} km/h`;
      }),
    );
    el('#rules-reset', body).addEventListener('click', () => {
      this.rules = structuredClone(DEFAULT_RULES);
      this.h.rules(this.rules);
      this.renderRules(body);
    });
  }

  private renderAbout(body: HTMLElement): void {
    body.innerHTML = `
      <h2>How to play</h2>
      <ul class="facts">
        <li><b>Look around.</b> Drag to spin the globe, scroll to zoom, right-drag (or two fingers) to tilt. Zoom into any city to see pods lifting off real rooftops.</li>
        <li><b>Plan a trip.</b> Type two places, or press ◎ and click the map. You get today’s time against 2090’s.</li>
        <li><b>Ride it.</b> Your pod is mint green; the red marker is you in 2026, on the old roads.</li>
        <li><b>Brain view</b> draws the lanes and the moving slots every pod is assigned to.</li>
        <li><b>Missions</b> has five challenges, including a minute as the brain yourself.</li>
      </ul>
      <h3>What is real here</h3>
      <p>The map, the buildings, the address search and today’s road routes are real, from OpenStreetMap. The 2090 traffic is simulated in your browser: at city scale every pod you see has a route the brain actually scheduled, and the “closest pair” figure is measured live.</p>
      <h3>Privacy</h3>
      <p>No account, no tracking. Places you search are sent to the map services below to look them up. Your logbook and medals stay in this browser.</p>
      <h3>Credits</h3>
      <p class="credits">Map tiles: OpenFreeMap, OpenMapTiles. Map data © OpenStreetMap contributors. Search: Photon by Komoot. Road routing: Project OSRM. City list: GeoNames (CC BY 4.0). Coastlines: Natural Earth. Rendering: MapLibre GL JS.</p>`;
  }

  // ---------------------------------------------------------------- modal and toasts

  openModal(html: string, dismissable = true): HTMLElement {
    const m = el('#modal');
    m.hidden = false;
    m.dataset.dismiss = dismissable ? 'yes' : 'no';
    const body = el('#modal-body');
    body.innerHTML = html;
    return body;
  }

  closeModal(): void {
    const m = el('#modal');
    m.hidden = true;
    el('#modal-body').innerHTML = '';
    this.onModalClosed?.();
    this.onModalClosed = null;
  }

  onModalClosed: (() => void) | null = null;

  toast(html: string, ms = 4200): void {
    const t = document.createElement('div');
    t.className = 'toast';
    t.innerHTML = html;
    el('#toasts').appendChild(t);
    window.setTimeout(() => t.classList.add('out'), ms);
    window.setTimeout(() => t.remove(), ms + 500);
  }

  toastAwards(awards: Award[]): void {
    for (const a of awards) {
      this.toast(`<span class="medals m${a.medal}"><i></i><i></i><i></i></span> <b>${MEDAL_NAMES[a.medal]}</b> — ${esc(a.mission.title)}`, 6000);
    }
  }
}

function clock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = s % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(ss).padStart(2, '0')}` : `${m}:${String(ss).padStart(2, '0')}`;
}
