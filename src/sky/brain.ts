// The neighbourhood lane grid and the brain that schedules every pod on it.
//
// Geometry, in a flat local frame (x east, y north, metres):
//   - Lanes run along grid lines CELL apart. Each line carries two lanes, one per direction.
//   - Each compass heading has its own altitude band, so lanes never cross at the same height.
//   - Every lane is a conveyor of slots SLOT metres long that move at lane speed. A pod on a lane
//     sits in exactly one slot, which keeps pods on the same lane at least SLOT apart.
//   - Turns happen on quarter-circle ramps beside each crossing. Left and right turns use different
//     radii, and a ramp takes exactly as long as the lane distance it replaces, so a pod leaving a
//     slot centre on one lane lands on a slot centre of the next.
//   - A pod joins a lane like a car on a slip road: it accelerates on a curve to a staging track
//     beside the lane, arrives there level with its slot and at lane speed, then slides sideways
//     into the slot. Leaving is the same in reverse.
//
// The brain grants a trip only if its lane slots are free for the whole time it needs them and every
// off-lane moment (lift, joining curve, ramps, leaving curve, descent) keeps clear of all other pods.
// If not, the pod waits on the ground for the next slot. tests/brain.test.ts checks the result by
// brute force.

import { LIFT_ACCEL, LIFT_SPEED, liftTime, restToRestDistance } from '../trip/timeModel';

export const CELL = 720;
export const SLOT = 60;
export const BAND_GAP = 15;
/** Pods fly beside their slot at this distance before sliding into it, and after sliding out. */
export const STAGING_OFFSET = 20;
export const SLIDE_TIME = 6;
export const R_RIGHT = 120;
export const R_LEFT = 200;
/** Pods must stay this far from each other, centre to centre. */
export const MIN_SEPARATION = 10;
const LINE_CLEARANCE = 16;
const MERGE_RUN = 230;
const SAMPLE_DT = 0.4;
const SLOT_PAD_M = 30;
const GRID_CELL = 40;
/** Numbers stored per reserved sample: t, x, y, z, vx, vy, vz, id. */
const ENTRY = 8;
const BETA = 2 * (1 - Math.PI / 4);

/** 0 north, 1 east, 2 south, 3 west. */
export type Dir = 0 | 1 | 2 | 3;
export const DIR_X = [0, 1, 0, -1];
export const DIR_Y = [1, 0, -1, 0];
export const DIR_NAMES = ['northbound', 'eastbound', 'southbound', 'westbound'];

export interface LatticeConfig {
  /** Altitude of the lowest band, metres. */
  base: number;
  /** Lane speed, m/s. */
  speed: number;
}

export function bandAltitude(cfg: LatticeConfig, d: Dir): number {
  return cfg.base + BAND_GAP * d;
}

/** Altitude for short hops that never join a lane: below every band. */
export function hopAltitude(cfg: LatticeConfig): number {
  return cfg.base - 30;
}

export type Phase = 'hold' | 'lift' | 'join' | 'lane' | 'turn' | 'leave' | 'hop' | 'descend';

/** A fully timed flight: flat keyframes [t, x, y, z, ...], linear between them. */
export interface PodPath {
  keys: Float64Array;
  /** Index into `keys` (in keyframes) where each phase starts, with its name. */
  phases: { at: number; phase: Phase; dir?: Dir }[];
  tStart: number;
  tEnd: number;
  /** Seconds the pod waited on the ground for a free slot. */
  hold: number;
  /** Metres flown. */
  length: number;
}

interface Leg {
  d: Dir;
  n: number;
  sIn: number;
  sOut: number;
}

interface Candidate {
  kind: 'lanes' | 'hop';
  pad0: [number, number];
  pad1: [number, number];
  legs: Leg[];
  /** Flight time once moving, seconds, without any hold. */
  duration: number;
}

/** Move a coordinate just clear of the nearest lane line, so a vertical climb never passes through a lane. */
export function nudgePad(v: number): number {
  return nudgeFromLines(v);
}

function nudgeFromLines(v: number): number {
  const nearest = Math.round(v / CELL) * CELL;
  const off = v - nearest;
  if (Math.abs(off) >= LINE_CLEARANCE) return v;
  return nearest + (off >= 0 ? LINE_CLEARANCE : -LINE_CLEARANCE);
}

function lanePoint(d: Dir, n: number, s: number): [number, number] {
  return [DIR_X[d] * s + Math.abs(DIR_Y[d]) * n * CELL, DIR_Y[d] * s + Math.abs(DIR_X[d]) * n * CELL];
}

function along(d: Dir, x: number, y: number): number {
  return DIR_X[d] * x + DIR_Y[d] * y;
}

function bezier(p0: number[], p1: number[], p2: number[], p3: number[], u: number): [number, number] {
  const a = (1 - u) ** 3;
  const b = 3 * (1 - u) ** 2 * u;
  const c = 3 * (1 - u) * u * u;
  const d = u ** 3;
  return [a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0], a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1]];
}

/** A planar curve sampled finely enough to look up position by distance travelled. */
class Curve {
  readonly pts: [number, number][] = [];
  readonly cum: number[] = [0];
  constructor(p0: number[], p1: number[], p2: number[], p3: number[]) {
    const N = 40;
    for (let i = 0; i <= N; i++) {
      const p = bezier(p0, p1, p2, p3, i / N);
      if (i > 0) {
        const q = this.pts[i - 1];
        this.cum.push(this.cum[i - 1] + Math.hypot(p[0] - q[0], p[1] - q[1]));
      }
      this.pts.push(p);
    }
  }
  get length(): number {
    return this.cum[this.cum.length - 1];
  }
  at(dist: number): [number, number] {
    const d = Math.max(0, Math.min(this.length, dist));
    let lo = 0;
    let hi = this.cum.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (this.cum[mid] <= d) lo = mid;
      else hi = mid;
    }
    const span = this.cum[hi] - this.cum[lo] || 1;
    const f = (d - this.cum[lo]) / span;
    const a = this.pts[lo];
    const b = this.pts[hi];
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
  }
}

/** Which side of a lane a pad is on (+1 or -1 along the lane's left-hand normal), and how far. */
function sideOf(pad: [number, number], d: Dir, n: number): { side: number; offset: number; nx: number; ny: number } {
  const nx = -DIR_Y[d];
  const ny = DIR_X[d];
  const foot = lanePoint(d, n, along(d, pad[0], pad[1]));
  const lat = (pad[0] - foot[0]) * nx + (pad[1] - foot[1]) * ny;
  return { side: lat >= 0 ? 1 : -1, offset: Math.min(STAGING_OFFSET, Math.abs(lat)), nx, ny };
}

/** Point beside a lane: s metres along it, `lat` metres to the left of it. */
function besideLane(d: Dir, n: number, s: number, lat: number): [number, number] {
  const p = lanePoint(d, n, s);
  return [p[0] - DIR_Y[d] * lat, p[1] + DIR_X[d] * lat];
}

/** Accelerating curve from a pad to the staging track beside the lane, ending level with s = sStage. */
function joinCurve(pad: [number, number], d: Dir, n: number, sStage: number): Curve {
  const sd = sideOf(pad, d, n);
  const end = besideLane(d, n, sStage, sd.side * sd.offset);
  const sPad = along(d, pad[0], pad[1]);
  const foot = besideLane(d, n, sPad, sd.side * sd.offset);
  const lt = Math.min(140, (sStage - sPad) * 0.5);
  const p1 = [pad[0] + (foot[0] - pad[0]) * 0.55, pad[1] + (foot[1] - pad[1]) * 0.55];
  const p2 = [end[0] - DIR_X[d] * lt, end[1] - DIR_Y[d] * lt];
  return new Curve(pad, p1, p2, end);
}

/** Decelerating curve from the staging track (level with s = sStage) to a pad. */
function leaveCurve(pad: [number, number], d: Dir, n: number, sStage: number): Curve {
  const sd = sideOf(pad, d, n);
  const start = besideLane(d, n, sStage, sd.side * sd.offset);
  const sPad = along(d, pad[0], pad[1]);
  const foot = besideLane(d, n, sPad, sd.side * sd.offset);
  const lt = Math.min(140, (sPad - sStage) * 0.5);
  const p1 = [start[0] + DIR_X[d] * lt, start[1] + DIR_Y[d] * lt];
  const p2 = [pad[0] + (foot[0] - pad[0]) * 0.55, pad[1] + (foot[1] - pad[1]) * 0.55];
  return new Curve(start, p1, p2, pad);
}

function isLeftTurn(d1: Dir, d2: Dir): boolean {
  return DIR_X[d1] * DIR_Y[d2] - DIR_Y[d1] * DIR_X[d2] > 0;
}

function turnRadius(d1: Dir, d2: Dir): number {
  return isLeftTurn(d1, d2) ? R_LEFT : R_RIGHT;
}

/** Candidate routes from O to D, quickest first. */
function candidates(o: [number, number], dst: [number, number], cfg: LatticeConfig): Candidate[] {
  const V = cfg.speed;
  const pad0: [number, number] = [nudgeFromLines(o[0]), nudgeFromLines(o[1])];
  const pad1: [number, number] = [nudgeFromLines(dst[0]), nudgeFromLines(dst[1])];
  const out: Candidate[] = [];
  const dx = pad1[0] - pad0[0];
  const dy = pad1[1] - pad0[1];
  const ew: Dir = dx >= 0 ? 1 : 3;
  const ns: Dir = dy >= 0 ? 0 : 2;

  const curveTime = (c: Curve) => (2 * c.length) / V;

  const tryRoute = (first: Dir, second: Dir | null) => {
    const firstIsEW = first === 1 || first === 3;
    // Line of the first lane: the one nearest the origin.
    const n1 = Math.round((firstIsEW ? pad0[1] : pad0[0]) / CELL);
    const sPad0 = along(first, pad0[0], pad0[1]);
    const slide = V * SLIDE_TIME;
    const sIn1 = sPad0 + MERGE_RUN;
    if (second == null) {
      const sPad1 = along(first, pad1[0], pad1[1]);
      const sOut1 = sPad1 - MERGE_RUN;
      if (sOut1 - sIn1 < 2 * slide + 60) return;
      // A one-lane route only works if this is also the lane nearest the destination; otherwise
      // the curve down to the doorstep would cross a neighbouring lane of the same band.
      if (Math.round((firstIsEW ? pad1[1] : pad1[0]) / CELL) !== n1) return;
      const leg: Leg = { d: first, n: n1, sIn: sIn1, sOut: sOut1 };
      const tJoin = curveTime(joinCurve(pad0, first, n1, sIn1));
      const tLeave = curveTime(leaveCurve(pad1, first, n1, sOut1));
      const z = bandAltitude(cfg, first);
      out.push({
        kind: 'lanes',
        pad0,
        pad1,
        legs: [leg],
        duration: 2 * liftTime(z) + tJoin + (sOut1 - sIn1) / V + tLeave,
      });
      return;
    }
    // Line of the second lane: the one nearest the destination.
    const n2 = Math.round((firstIsEW ? pad1[0] : pad1[1]) / CELL);
    const node: [number, number] = firstIsEW ? [n2 * CELL, n1 * CELL] : [n1 * CELL, n2 * CELL];
    const r = turnRadius(first, second);
    const s1n = along(first, node[0], node[1]);
    const s2n = along(second, node[0], node[1]);
    const sOut1 = s1n - r;
    const sIn2 = s2n + r;
    const sPad1 = along(second, pad1[0], pad1[1]);
    const sOut2 = sPad1 - MERGE_RUN;
    if (sOut1 - sIn1 < slide + 40 || sOut2 - sIn2 < slide + 40) return;
    const tJoin = curveTime(joinCurve(pad0, first, n1, sIn1));
    const tLeave = curveTime(leaveCurve(pad1, second, n2, sOut2));
    out.push({
      kind: 'lanes',
      pad0,
      pad1,
      legs: [
        { d: first, n: n1, sIn: sIn1, sOut: sOut1 },
        { d: second, n: n2, sIn: sIn2, sOut: sOut2 },
      ],
      duration:
        liftTime(bandAltitude(cfg, first)) +
        liftTime(bandAltitude(cfg, second)) +
        tJoin +
        (sOut1 - sIn1) / V +
        (2 * r) / V +
        (sOut2 - sIn2) / V +
        tLeave,
    });
  };

  tryRoute(ew, ns);
  tryRoute(ns, ew);
  tryRoute(ew, null);
  tryRoute(ns, null);

  // Straight hop under the lanes: always possible, but every hop shares one level, so it is only
  // preferred for trips too short to be worth a lane. Otherwise it is the last resort.
  const hopDist = Math.hypot(dx, dy);
  const hopV = Math.min(V, 30);
  const hopT = 2 * liftTime(hopAltitude(cfg)) + hopRunTime(hopDist, hopV);
  const hop: Candidate = { kind: 'hop', pad0, pad1, legs: [], duration: hopT };
  out.sort((a, b) => a.duration - b.duration);
  if (hopDist <= HOP_MAX && (!out.length || hopT < out[0].duration)) out.unshift(hop);
  else out.push(hop);
  return out;
}

/** Longest trip for which a direct hop is chosen ahead of the lanes, metres. */
export const HOP_MAX = 800;
const HOP_ACCEL = 2.5;
function hopRunTime(dist: number, v: number): number {
  const dAcc = (v * v) / (2 * HOP_ACCEL);
  if (dist >= 2 * dAcc) return (2 * v) / HOP_ACCEL + (dist - 2 * dAcc) / v;
  return 2 * Math.sqrt(dist / HOP_ACCEL);
}

class KeyWriter {
  data: number[] = [];
  phases: PodPath['phases'] = [];
  length = 0;
  mark(phase: Phase, dir?: Dir): void {
    this.phases.push({ at: this.data.length / 4, phase, dir });
  }
  push(t: number, x: number, y: number, z: number): void {
    const n = this.data.length;
    if (n >= 4) {
      this.length += Math.hypot(x - this.data[n - 3], y - this.data[n - 2], z - this.data[n - 1]);
    }
    this.data.push(t, x, y, z);
  }
}

/** Off-lane samples of a planned flight, used for the clearance check: flat [t, x, y, z, speed]. */
type Samples = number[];

function writeVertical(w: KeyWriter, s: Samples, t0: number, x: number, y: number, z0: number, z1: number): number {
  const h = Math.abs(z1 - z0);
  const T = liftTime(h);
  const steps = Math.max(2, Math.ceil(T / SAMPLE_DT));
  for (let i = 0; i <= steps; i++) {
    const tau = (T * i) / steps;
    const d = restToRestDistance(tau, h, LIFT_SPEED, LIFT_ACCEL);
    const z = z0 + Math.sign(z1 - z0) * d;
    w.push(t0 + tau, x, y, z);
    s.push(t0 + tau, x, y, z, LIFT_SPEED);
  }
  return t0 + T;
}

function writeSlide(
  w: KeyWriter,
  samples: Samples,
  t0: number,
  d: Dir,
  n: number,
  s0: number,
  lat0: number,
  lat1: number,
  z: number,
  V: number,
): void {
  const steps = Math.ceil(SLIDE_TIME / SAMPLE_DT);
  for (let i = 1; i <= steps; i++) {
    const tau = (SLIDE_TIME * i) / steps;
    const u = tau / SLIDE_TIME;
    const lat = lat0 + (lat1 - lat0) * u * u * (3 - 2 * u);
    const p = besideLane(d, n, s0 + V * tau, lat);
    w.push(t0 + tau, p[0], p[1], z);
    samples.push(t0 + tau, p[0], p[1], z, V);
  }
}

/** Build the timed path for a lane route that draws level with its first slot at time tM. */
function buildLanePath(c: Candidate, cfg: LatticeConfig, tM: number): { w: KeyWriter; samples: Samples; t0: number } {
  const V = cfg.speed;
  const w = new KeyWriter();
  const samples: Samples = [];
  const leg1 = c.legs[0];
  const z1 = bandAltitude(cfg, leg1.d);
  const join = joinCurve(c.pad0, leg1.d, leg1.n, leg1.sIn);
  const tJoin = (2 * join.length) / V;
  const tLift = liftTime(z1);
  const t0 = tM - tJoin - tLift;

  w.mark('lift');
  writeVertical(w, samples, t0, c.pad0[0], c.pad0[1], 0, z1);

  w.mark('join', leg1.d);
  {
    const steps = Math.max(4, Math.ceil(tJoin / SAMPLE_DT));
    for (let i = 1; i <= steps; i++) {
      const tau = (tJoin * i) / steps;
      const p = join.at(join.length * (tau / tJoin) ** 2);
      w.push(tM - tJoin + tau, p[0], p[1], z1);
      samples.push(tM - tJoin + tau, p[0], p[1], z1, (V * tau) / tJoin);
    }
    const sd = sideOf(c.pad0, leg1.d, leg1.n);
    writeSlide(w, samples, tM, leg1.d, leg1.n, leg1.sIn, sd.side * sd.offset, 0, z1, V);
  }

  let t = tM + SLIDE_TIME;
  let s = leg1.sIn + V * SLIDE_TIME;
  let z = z1;
  for (let li = 0; li < c.legs.length; li++) {
    const leg = c.legs[li];
    const next = c.legs[li + 1];
    w.mark('lane', leg.d);
    // The last leg ends with a slide out of the lane; earlier legs end where the turn ramp starts.
    const sLaneEnd = next ? leg.sOut : leg.sOut - V * SLIDE_TIME;
    const end = lanePoint(leg.d, leg.n, sLaneEnd);
    t += (sLaneEnd - s) / V;
    w.push(t, end[0], end[1], z);
    if (next) {
      w.mark('turn', next.d);
      const r = turnRadius(leg.d, next.d);
      const Tr = (2 * r) / V;
      const zNext = bandAltitude(cfg, next.d);
      const cx = end[0] + DIR_X[next.d] * r;
      const cy = end[1] + DIR_Y[next.d] * r;
      const steps = Math.max(8, Math.ceil(Tr / SAMPLE_DT));
      for (let i = 1; i <= steps; i++) {
        const tau = (Tr * i) / steps;
        const dist = V * (tau * (1 - BETA / 2) + ((BETA * Tr) / (4 * Math.PI)) * Math.sin((2 * Math.PI * tau) / Tr));
        const phi = Math.min(Math.PI / 2, dist / r);
        const x = cx + r * (-DIR_X[next.d] * Math.cos(phi) + DIR_X[leg.d] * Math.sin(phi));
        const y = cy + r * (-DIR_Y[next.d] * Math.cos(phi) + DIR_Y[leg.d] * Math.sin(phi));
        const k = Math.max(0, Math.min(1, (phi - Math.PI / 6) / (Math.PI / 6)));
        const zz = z + (zNext - z) * k * k * (3 - 2 * k);
        w.push(t + tau, x, y, zz);
        const speed = V * (1 - BETA * Math.sin((Math.PI * tau) / Tr) ** 2);
        samples.push(t + tau, x, y, zz, speed);
      }
      t += Tr;
      z = zNext;
      s = next.sIn;
    }
  }

  const last = c.legs[c.legs.length - 1];
  const sd = sideOf(c.pad1, last.d, last.n);
  w.mark('leave', last.d);
  writeSlide(w, samples, t, last.d, last.n, last.sOut - V * SLIDE_TIME, 0, sd.side * sd.offset, z, V);
  t += SLIDE_TIME;
  const leave = leaveCurve(c.pad1, last.d, last.n, last.sOut);
  const tLeave = (2 * leave.length) / V;
  {
    const steps = Math.max(4, Math.ceil(tLeave / SAMPLE_DT));
    for (let i = 1; i <= steps; i++) {
      const tau = (tLeave * i) / steps;
      const p = leave.at(leave.length * (1 - (1 - tau / tLeave) ** 2));
      w.push(t + tau, p[0], p[1], z);
      samples.push(t + tau, p[0], p[1], z, V * (1 - tau / tLeave));
    }
  }
  t += tLeave;
  w.mark('descend');
  writeVertical(w, samples, t, c.pad1[0], c.pad1[1], z, 0);
  return { w, samples, t0 };
}

function buildHopPath(c: Candidate, cfg: LatticeConfig, t0: number): { w: KeyWriter; samples: Samples; t0: number } {
  const w = new KeyWriter();
  const samples: Samples = [];
  const z = hopAltitude(cfg);
  const v = Math.min(cfg.speed, 30);
  const dx = c.pad1[0] - c.pad0[0];
  const dy = c.pad1[1] - c.pad0[1];
  const dist = Math.hypot(dx, dy);
  w.mark('lift');
  let t = writeVertical(w, samples, t0, c.pad0[0], c.pad0[1], 0, z);
  w.mark('hop');
  const T = hopRunTime(dist, v);
  const steps = Math.max(2, Math.ceil(T / SAMPLE_DT));
  for (let i = 1; i <= steps; i++) {
    const tau = (T * i) / steps;
    const d = restToRestDistance(tau, dist, v, HOP_ACCEL);
    const f = dist > 0 ? d / dist : 1;
    w.push(t + tau, c.pad0[0] + dx * f, c.pad0[1] + dy * f, z);
    samples.push(t + tau, c.pad0[0] + dx * f, c.pad0[1] + dy * f, z, v);
  }
  t += T;
  w.mark('descend');
  writeVertical(w, samples, t, c.pad1[0], c.pad1[1], z, 0);
  return { w, samples, t0 };
}

export interface BrainStats {
  granted: number;
  refused: number;
  holdTotal: number;
  held: number;
  slotChecks: number;
}

export class Brain {
  /** laneKey:slot -> flat [t0, t1, ...] of the times the slot is taken. */
  private lanes = new Map<string, number[]>();
  /** Space-time cells -> flat [t, x, y, z, vx, vy, vz, id, ...] of off-lane pod positions. */
  private cells = new Map<number, number[]>();
  private cellBuckets = new Map<number, number[]>();
  private purgedTo = -Infinity;
  private nextId = 1;
  readonly stats: BrainStats = { granted: 0, refused: 0, holdTotal: 0, held: 0, slotChecks: 0 };

  constructor(public cfg: LatticeConfig) {}

  /** The route the brain would give this trip, with its flight time before any hold. */
  preview(o: [number, number], d: [number, number]): { kind: 'lanes' | 'hop'; duration: number; legs: number } {
    const c = candidates(o, d, this.cfg)[0];
    return { kind: c.kind, duration: c.duration, legs: c.legs.length };
  }

  /**
   * Plan a flight from o to d leaving no earlier than tEarliest. Returns null if the brain could
   * not find a free route within a couple of minutes of holding (the caller just tries another trip).
   */
  plan(o: [number, number], d: [number, number], tEarliest: number, lanesOnly = false): PodPath | null {
    const cands = candidates(o, d, this.cfg);
    for (const c of cands) {
      if (lanesOnly && c.kind === 'hop' && cands.length > 1) continue;
      const path = c.kind === 'lanes' ? this.scheduleLanes(c, tEarliest) : this.scheduleHop(c, tEarliest);
      if (path) {
        this.stats.granted++;
        if (path.hold > 0.05) {
          this.stats.held++;
          this.stats.holdTotal += path.hold;
        }
        return path;
      }
    }
    this.stats.refused++;
    return null;
  }

  private scheduleLanes(c: Candidate, tEarliest: number): PodPath | null {
    const V = this.cfg.speed;
    const leg1 = c.legs[0];
    const join = joinCurve(c.pad0, leg1.d, leg1.n, leg1.sIn);
    const lead = liftTime(bandAltitude(this.cfg, leg1.d)) + (2 * join.length) / V;
    const pad = SLOT_PAD_M / V;
    // Slot k has its centre at s = k * SLOT + V * t, so it passes the merge point at t = (sIn - k * SLOT) / V.
    const k0 = Math.floor((leg1.sIn - V * (tEarliest + lead)) / SLOT);
    for (let attempt = 0; attempt < 80; attempt++) {
      const k1 = k0 - attempt;
      const tM = (leg1.sIn - k1 * SLOT) / V;
      // Lane slot reservations, leg by leg.
      const wanted: { key: string; t0: number; t1: number }[] = [];
      let t = tM;
      let k = k1;
      let ok = true;
      for (let li = 0; li < c.legs.length && ok; li++) {
        const leg = c.legs[li];
        const tOut = t + (leg.sOut - leg.sIn) / V;
        const key = `${leg.d}:${leg.n}:${k}`;
        this.stats.slotChecks++;
        if (!this.slotFree(key, t - pad, tOut + pad)) ok = false;
        wanted.push({ key, t0: t - pad, t1: tOut + pad });
        const next = c.legs[li + 1];
        if (next) {
          const r = turnRadius(leg.d, next.d);
          const node = lanePoint(leg.d, leg.n, leg.sOut + r);
          const s1n = leg.sOut + r;
          const s2n = along(next.d, node[0], node[1]);
          k += Math.round((s2n - s1n) / SLOT);
          t = tOut + (2 * r) / V;
        }
      }
      if (!ok) continue;
      const built = buildLanePath(c, this.cfg, tM);
      if (!this.clear(built.samples)) continue;
      const id = this.nextId++;
      for (const wnt of wanted) this.takeSlot(wnt.key, wnt.t0, wnt.t1);
      this.occupy(built.samples, id);
      return finish(built.w, built.t0, tEarliest);
    }
    return null;
  }

  private scheduleHop(c: Candidate, tEarliest: number): PodPath | null {
    for (let attempt = 0; attempt < 60; attempt++) {
      const t0 = tEarliest + attempt * 2;
      const built = buildHopPath(c, this.cfg, t0);
      if (!this.clear(built.samples)) continue;
      this.occupy(built.samples, this.nextId++);
      return finish(built.w, t0, tEarliest);
    }
    return null;
  }

  /**
   * Reserve airspace for a path planned elsewhere (the player's express climb-out, for example),
   * so that everything planned afterwards keeps clear of it. Samples are flat [t, x, y, z, speed].
   */
  reserve(samples: number[]): void {
    this.occupy(samples, this.nextId++);
  }

  /** Whether a path's samples (flat [t, x, y, z, speed]) keep clear of everything reserved so far. */
  isClear(samples: number[]): boolean {
    return this.clear(samples);
  }

  private slotFree(key: string, t0: number, t1: number): boolean {
    const list = this.lanes.get(key);
    if (!list) return true;
    for (let i = 0; i < list.length; i += 2) {
      if (t0 < list[i + 1] && list[i] < t1) return false;
    }
    return true;
  }

  private takeSlot(key: string, t0: number, t1: number): void {
    const list = this.lanes.get(key);
    if (list) list.push(t0, t1);
    else this.lanes.set(key, [t0, t1]);
  }

  private cellKey(cx: number, cy: number, cz: number, tb: number): number {
    return (((cx & 1023) * 1024 + (cy & 1023)) * 64 + (cz & 63)) * 4096 + (tb & 4095);
  }

  /** Velocity of sample i, from its neighbour on the same path. */
  private velocity(samples: Samples, i: number, out: number[]): void {
    let a = i;
    let b = i + 5;
    if (b >= samples.length) {
      a = i - 5;
      b = i;
    }
    if (a < 0) {
      out[0] = out[1] = out[2] = 0;
      return;
    }
    const dt = samples[b] - samples[a];
    if (dt <= 1e-6) {
      out[0] = out[1] = out[2] = 0;
      return;
    }
    out[0] = (samples[b + 1] - samples[a + 1]) / dt;
    out[1] = (samples[b + 2] - samples[a + 2]) / dt;
    out[2] = (samples[b + 3] - samples[a + 3]) / dt;
  }

  private vel = [0, 0, 0];

  /**
   * True if every sample keeps its distance from everything already reserved. Each stored sample
   * is moved along its own velocity to the time of the sample being tested, so two pods are
   * compared where they are at the same instant; the margin then covers how far they can close
   * on each other before the next sample.
   */
  private clear(samples: Samples): boolean {
    const vel = this.vel;
    const window = SAMPLE_DT + 0.05;
    for (let i = 0; i < samples.length; i += 5) {
      const t = samples[i];
      const x = samples[i + 1];
      const y = samples[i + 2];
      const z = samples[i + 3];
      this.velocity(samples, i, vel);
      const vx = vel[0];
      const vy = vel[1];
      const vz = vel[2];
      const reach = 34;
      const x0 = Math.floor((x - reach) / GRID_CELL);
      const x1 = Math.floor((x + reach) / GRID_CELL);
      const y0 = Math.floor((y - reach) / GRID_CELL);
      const y1 = Math.floor((y + reach) / GRID_CELL);
      const z0 = Math.floor((z - reach) / GRID_CELL);
      const z1 = Math.floor((z + reach) / GRID_CELL);
      const b0 = Math.floor(t - window);
      const b1 = Math.floor(t + window);
      for (let b = b0; b <= b1; b++) {
        for (let cx = x0; cx <= x1; cx++) {
          for (let cy = y0; cy <= y1; cy++) {
            for (let cz = z0; cz <= z1; cz++) {
              const list = this.cells.get(this.cellKey(cx, cy, cz, b));
              if (!list) continue;
              for (let j = 0; j < list.length; j += ENTRY) {
                const dt = t - list[j];
                if (dt > window || dt < -window) continue;
                const ox = list[j + 4];
                const oy = list[j + 5];
                const oz = list[j + 6];
                const dx = list[j + 1] + ox * dt - x;
                const dy = list[j + 2] + oy * dt - y;
                const dz = list[j + 3] + oz * dt - z;
                const closing = Math.hypot(vx - ox, vy - oy, vz - oz);
                const need = MIN_SEPARATION + 3 + closing * (SAMPLE_DT / 2) + 12 * dt * dt;
                if (dx * dx + dy * dy + dz * dz < need * need) return false;
              }
            }
          }
        }
      }
    }
    return true;
  }

  private occupy(samples: Samples, id: number): void {
    const vel = this.vel;
    for (let i = 0; i < samples.length; i += 5) {
      const tb = Math.floor(samples[i]);
      const key = this.cellKey(
        Math.floor(samples[i + 1] / GRID_CELL),
        Math.floor(samples[i + 2] / GRID_CELL),
        Math.floor(samples[i + 3] / GRID_CELL),
        tb,
      );
      this.velocity(samples, i, vel);
      const list = this.cells.get(key);
      if (list) list.push(samples[i], samples[i + 1], samples[i + 2], samples[i + 3], vel[0], vel[1], vel[2], id);
      else this.cells.set(key, [samples[i], samples[i + 1], samples[i + 2], samples[i + 3], vel[0], vel[1], vel[2], id]);
      const bucket = this.cellBuckets.get(tb);
      if (bucket) bucket.push(key);
      else this.cellBuckets.set(tb, [key]);
    }
  }

  /** Forget reservations that ended before `t`. Call now and then with the current time. */
  purge(t: number): void {
    const upTo = Math.floor(t) - 4;
    if (upTo <= this.purgedTo) return;
    for (const [tb, keys] of this.cellBuckets) {
      if (tb < upTo) {
        for (const k of keys) this.cells.delete(k);
        this.cellBuckets.delete(tb);
      }
    }
    this.purgedTo = upTo;
    for (const [key, list] of this.lanes) {
      let w = 0;
      for (let i = 0; i < list.length; i += 2) {
        if (list[i + 1] >= t - 4) {
          list[w++] = list[i];
          list[w++] = list[i + 1];
        }
      }
      if (w === 0) this.lanes.delete(key);
      else list.length = w;
    }
  }

  get reservations(): number {
    return this.lanes.size;
  }
}

function finish(w: KeyWriter, t0: number, tEarliest: number): PodPath {
  const keys = Float64Array.from(w.data);
  return {
    keys,
    phases: w.phases,
    tStart: t0,
    tEnd: keys[keys.length - 4],
    hold: Math.max(0, t0 - tEarliest),
    length: w.length,
  };
}

/** Position on a path at time t. `hint` is the keyframe to start searching from; returns the one used. */
export function samplePath(path: PodPath, t: number, out: Float64Array | number[], hint = 0): number {
  const k = path.keys;
  const n = k.length / 4;
  let i = Math.min(hint, n - 2);
  if (i < 0) i = 0;
  while (i > 0 && k[i * 4] > t) i--;
  while (i < n - 2 && k[(i + 1) * 4] <= t) i++;
  const a = i * 4;
  const b = a + 4;
  const span = k[b] - k[a];
  let f = span > 0 ? (t - k[a]) / span : 0;
  if (f < 0) f = 0;
  else if (f > 1) f = 1;
  out[0] = k[a + 1] + (k[b + 1] - k[a + 1]) * f;
  out[1] = k[a + 2] + (k[b + 2] - k[a + 2]) * f;
  out[2] = k[a + 3] + (k[b + 3] - k[a + 3]) * f;
  return i;
}

export function phaseAt(path: PodPath, keyIndex: number): { phase: Phase; dir?: Dir } {
  let cur = path.phases[0];
  for (const p of path.phases) {
    if (p.at <= keyIndex + 1) cur = p;
    else break;
  }
  return cur;
}
