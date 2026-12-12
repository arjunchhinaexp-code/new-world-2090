// Cars that make a whole trip: lift off a pad, climb to a lane, ride a slot, come down and land.
// This is the part of the traffic mind that has to think. For every trip it picks a lane, finds
// an empty slot that will pass the joining point at the right moment, and checks the whole flight
// against every lane car and every other trip in the air. If anything would come within the
// minimum separation it tries the next gap. The car waits on its pad until its gap is due.

import { Vector3 } from 'three';
import type { Node } from './districts';
import { LANES, MIN_SEPARATION, laneAt, laneTangent, nearestU, slotU, type Lane } from './lanes';

/** Height of the vertical part of take-off and landing, world units (250 m). */
export const LIFT_H = 2.5;
/** World-clock seconds the vertical part takes. */
export const LIFT_T = 2.0;
const CONNECTOR_POINTS = 40;
const CHECK_STEP = 0.02;
/** Margin the planner keeps: the minimum separation plus how far two cars can close in one step. */
const CLEARANCE = MIN_SEPARATION + 0.22;

export type Phase = 'hold' | 'lift' | 'climb' | 'lane' | 'descend' | 'land' | 'done';

interface Connector {
  /** Points at equal arc length, x y z. */
  pts: Float32Array;
  length: number;
}

export interface Plan {
  from: Node;
  to: Node;
  lane: Lane;
  slot: number;
  tRequest: number;
  tDepart: number;
  tClimb: number;
  tMerge: number;
  tExit: number;
  tLand: number;
  tArrive: number;
  uMerge: number;
  uExit: number;
  climb: Connector;
  descend: Connector;
  /** Distance flown, world units. */
  distance: number;
}

const v0 = new Vector3();
const v1 = new Vector3();
const v2 = new Vector3();

function bezier(p0: Vector3, p1: Vector3, p2: Vector3, p3: Vector3): Connector {
  const N = 160;
  const fine: Vector3[] = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const a = (1 - t) ** 3;
    const b = 3 * (1 - t) ** 2 * t;
    const c = 3 * (1 - t) * t * t;
    const d = t ** 3;
    fine.push(new Vector3(a * p0.x + b * p1.x + c * p2.x + d * p3.x, a * p0.y + b * p1.y + c * p2.y + d * p3.y, a * p0.z + b * p1.z + c * p2.z + d * p3.z));
  }
  const cum = [0];
  for (let i = 1; i <= N; i++) cum.push(cum[i - 1] + fine[i].distanceTo(fine[i - 1]));
  const length = cum[N];
  const pts = new Float32Array((CONNECTOR_POINTS + 1) * 3);
  let j = 1;
  for (let i = 0; i <= CONNECTOR_POINTS; i++) {
    const s = (i / CONNECTOR_POINTS) * length;
    while (j < N && cum[j] < s) j++;
    const k = (s - cum[j - 1]) / (cum[j] - cum[j - 1] || 1);
    v0.lerpVectors(fine[j - 1], fine[j], Math.min(1, Math.max(0, k)));
    pts.set([v0.x, v0.y, v0.z], i * 3);
  }
  return { pts, length };
}

function connectorAt(c: Connector, f: number, out: Vector3): Vector3 {
  const x = Math.min(1, Math.max(0, f)) * CONNECTOR_POINTS;
  const i = Math.min(CONNECTOR_POINTS - 1, Math.floor(x));
  const k = x - i;
  const p = c.pts;
  const a = i * 3;
  return out.set(p[a] + (p[a + 3] - p[a]) * k, p[a + 1] + (p[a + 4] - p[a + 1]) * k, p[a + 2] + (p[a + 5] - p[a + 2]) * k);
}

function ease(x: number): number {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
}

export function phaseAt(plan: Plan, t: number): Phase {
  if (t < plan.tDepart) return 'hold';
  if (t < plan.tClimb) return 'lift';
  if (t < plan.tMerge) return 'climb';
  if (t < plan.tExit) return 'lane';
  if (t < plan.tLand) return 'descend';
  if (t < plan.tArrive) return 'land';
  return 'done';
}

/** Where the car is at world-clock time t. */
export function positionAt(plan: Plan, t: number, out: Vector3): Vector3 {
  const a = plan.from.pad;
  const b = plan.to.pad;
  if (t <= plan.tDepart) return out.set(a[0], a[1], a[2]);
  if (t < plan.tClimb) return out.set(a[0], a[1] + LIFT_H * ease((t - plan.tDepart) / LIFT_T), a[2]);
  if (t < plan.tMerge) {
    // Constant acceleration from rest to lane speed.
    const f = (t - plan.tClimb) / (plan.tMerge - plan.tClimb);
    return connectorAt(plan.climb, f * f, out);
  }
  if (t < plan.tExit) {
    const u = plan.uMerge + ((t - plan.tMerge) * plan.lane.speed) / plan.lane.length;
    return laneAt(plan.lane, u, out);
  }
  if (t < plan.tLand) {
    const f = (t - plan.tExit) / (plan.tLand - plan.tExit);
    return connectorAt(plan.descend, 1 - (1 - f) * (1 - f), out);
  }
  if (t < plan.tArrive) return out.set(b[0], b[1] + LIFT_H * (1 - ease((t - plan.tLand) / LIFT_T)), b[2]);
  return out.set(b[0], b[1], b[2]);
}

/** Speed in world units per world-clock second. */
export function speedAt(plan: Plan, t: number): number {
  const d = 0.02;
  return positionAt(plan, t + d, v1).distanceTo(positionAt(plan, t - d, v2)) / (2 * d);
}

interface Route {
  lane: Lane;
  uMerge: number;
  uExit: number;
  climb: Connector;
  descend: Connector;
  cost: number;
}

function routeOn(lane: Lane, from: Node, to: Node): Route | null {
  const top0 = new Vector3(from.pad[0], from.pad[1] + LIFT_H, from.pad[2]);
  const top1 = new Vector3(to.pad[0], to.pad[1] + LIFT_H, to.pad[2]);
  const near0 = nearestU(lane, top0);
  const near1 = nearestU(lane, top1);
  const d0 = laneAt(lane, near0, new Vector3()).distanceTo(top0);
  const d1 = laneAt(lane, near1, new Vector3()).distanceTo(top1);
  // Join a little downstream of the nearest point and leave a little upstream, so the curves are gentle.
  const lead0 = Math.min(16, Math.max(4, d0 * 0.7));
  const lead1 = Math.min(16, Math.max(4, d1 * 0.7));
  const uMerge = near0 + lead0 / lane.length;
  let uExit = near1 - lead1 / lane.length;
  while (uExit <= uMerge) uExit += 1;
  while (uExit - uMerge > 1) uExit -= 1;
  const laneDist = (uExit - uMerge) * lane.length;
  if (laneDist < 5) return null;

  const m = laneAt(lane, uMerge, new Vector3());
  const tm = laneTangent(lane, uMerge, new Vector3());
  const reach0 = m.distanceTo(top0);
  const out0 = new Vector3(m.x - top0.x, 0, m.z - top0.z).normalize();
  const climb = bezier(
    top0,
    top0.clone().addScaledVector(out0, reach0 * 0.3).add(new Vector3(0, 0.4, 0)),
    m.clone().addScaledVector(tm, -reach0 * 0.45),
    m,
  );
  const x = laneAt(lane, uExit, new Vector3());
  const tx = laneTangent(lane, uExit, new Vector3());
  const reach1 = x.distanceTo(top1);
  const in1 = new Vector3(top1.x - x.x, 0, top1.z - x.z).normalize();
  const descend = bezier(
    x,
    x.clone().addScaledVector(tx, reach1 * 0.45),
    top1.clone().addScaledVector(in1, -reach1 * 0.3).add(new Vector3(0, 0.4, 0)),
    top1,
  );
  const cost = (2 * climb.length + laneDist + 2 * descend.length) / lane.speed;
  return { lane, uMerge, uExit, climb, descend, cost };
}

const routeCache = new Map<string, Route[]>();

/** Every lane that can carry this trip, quickest first. */
function routes(from: Node, to: Node): Route[] {
  const key = `${from.id}>${to.id}`;
  let r = routeCache.get(key);
  if (!r) {
    r = LANES.map((l) => routeOn(l, from, to))
      .filter((x): x is Route => !!x)
      .sort((a, b) => a.cost - b.cost);
    routeCache.set(key, r);
  }
  return r;
}

export interface MindStats {
  planned: number;
  /** Gaps the mind looked at and turned down because something would have come too close. */
  rejected: number;
  heldSeconds: number;
}

export class Mind {
  /** Trips in the air or waiting on a pad. */
  readonly active: Plan[] = [];
  readonly stats: MindStats = { planned: 0, rejected: 0, heldSeconds: 0 };
  /** lane id : slot -> times the gap is promised to someone. */
  private taken = new Map<string, [number, number][]>();

  /** Forget trips that have landed. */
  sweep(t: number): void {
    for (let i = this.active.length - 1; i >= 0; i--) {
      if (t > this.active[i].tArrive + 1.5) this.active.splice(i, 1);
    }
    if (this.taken.size > 400) {
      for (const [k, list] of this.taken) {
        const keep = list.filter((iv) => iv[1] > t);
        if (keep.length) this.taken.set(k, keep);
        else this.taken.delete(k);
      }
    }
  }

  /**
   * Schedule a trip asked for at time t. With `commit` false nothing is reserved: it only reports
   * what the mind would do, for a quote.
   */
  plan(from: Node, to: Node, t: number, commit = true): Plan | null {
    if (from.id === to.id) return null;
    for (const route of routes(from, to).slice(0, 3)) {
      const plan = this.planOn(route, from, to, t);
      if (plan) {
        if (commit) {
          this.active.push(plan);
          const key = `${plan.lane.id}:${plan.slot}`;
          const list = this.taken.get(key) ?? [];
          list.push([plan.tMerge - 1, plan.tExit + 1]);
          this.taken.set(key, list);
          this.stats.planned++;
          this.stats.heldSeconds += plan.tDepart - t;
        }
        return plan;
      }
    }
    return null;
  }

  private planOn(route: Route, from: Node, to: Node, t: number): Plan | null {
    const { lane, climb, descend } = route;
    const climbT = (2 * climb.length) / lane.speed;
    const descT = (2 * descend.length) / lane.speed;
    const laneT = ((route.uExit - route.uMerge) * lane.length) / lane.speed;
    const period = lane.length / lane.speed;
    const earliest = t + 0.4 + LIFT_T + climbT;

    // Every empty slot, with the first time it passes the joining point after `earliest`.
    const options: { slot: number; tMerge: number }[] = [];
    for (let s = 0; s < lane.slots; s++) {
      if (lane.filled[s]) continue;
      const frac = route.uMerge - (s + 0.5) / lane.slots;
      const first = (frac - Math.floor(frac)) * period;
      const tMerge = first + Math.ceil((earliest - first) / period) * period;
      options.push({ slot: s, tMerge });
    }
    options.sort((a, b) => a.tMerge - b.tMerge);

    for (const opt of options.slice(0, 14)) {
      const tExit = opt.tMerge + laneT;
      const promised = this.taken.get(`${lane.id}:${opt.slot}`);
      if (promised?.some((iv) => opt.tMerge - 1 < iv[1] && iv[0] < tExit + 1)) continue;
      const plan: Plan = {
        from,
        to,
        lane,
        slot: opt.slot,
        tRequest: t,
        tDepart: opt.tMerge - climbT - LIFT_T,
        tClimb: opt.tMerge - climbT,
        tMerge: opt.tMerge,
        tExit,
        tLand: tExit + descT,
        tArrive: tExit + descT + LIFT_T,
        uMerge: route.uMerge,
        uExit: route.uExit,
        climb,
        descend,
        distance: 2 * LIFT_H + climb.length + laneT * lane.speed + descend.length,
      };
      if (this.isClear(plan)) return plan;
      this.stats.rejected++;
    }
    return null;
  }

  /** True if the flight keeps its distance from every lane car and every other trip. */
  private isClear(plan: Plan): boolean {
    const p = new Vector3();
    const q = new Vector3();
    const need2 = CLEARANCE * CLEARANCE;
    for (let t = plan.tDepart; t <= plan.tArrive; t += CHECK_STEP) {
      positionAt(plan, t, p);
      const onLane = t >= plan.tMerge && t < plan.tExit;
      // Other trips: checked for the whole flight, because their gaps look empty in the lane tables.
      for (const other of this.active) {
        if (t < other.tDepart - 0.5 || t > other.tArrive + 0.5) {
          // Parked cars still take up their pad.
          const pad = t < other.tDepart ? other.from.pad : other.to.pad;
          if ((p.x - pad[0]) ** 2 + (p.y - pad[1]) ** 2 + (p.z - pad[2]) ** 2 < need2) return false;
          continue;
        }
        if (positionAt(other, t, q).distanceToSquared(p) < need2) return false;
      }
      // Lane cars: only matter while this car is off its lane, and only near a lane's height.
      if (onLane) continue;
      for (const lane of LANES) {
        if (Math.abs(lane.table[1] - p.y) > 0.9) continue;
        const base = (t * lane.speed) / lane.length;
        for (let s = 0; s < lane.slots; s++) {
          if (!lane.filled[s]) continue;
          laneAt(lane, (s + 0.5) / lane.slots + base, q);
          const dx = q.x - p.x;
          if (dx > 0.9 || dx < -0.9) continue;
          if (q.distanceToSquared(p) < need2) return false;
        }
      }
    }
    return true;
  }
}

export { slotU };
