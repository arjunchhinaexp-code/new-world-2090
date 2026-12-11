// The player's own flight in 2090: either a slot on the neighbourhood lane grid (short trips)
// or a direct corridor at altitude (everything longer).

import { LocalFrame, bearing, greatCircle, haversine, smoothstep, type LngLat } from '../geo';
import { Brain, DIR_NAMES, phaseAt, samplePath, type PodPath } from '../sky/brain';
import {
  ACCEL,
  CORRIDOR_FACTOR,
  LIFT_ACCEL,
  LIFT_SPEED,
  TIERS,
  liftTime,
  restToRest,
  restToRestDistance,
  tierFor,
  type Tier,
  type WorldRules,
} from './timeModel';

export interface HeroState {
  lngLat: LngLat;
  /** Metres above ground. */
  alt: number;
  /** Radians clockwise from north. */
  heading: number;
  /** Metres per second. */
  speed: number;
  phase: string;
  /** 0 to 1 along the whole flight, by time. */
  progress: number;
  /** True while the pod is in the cruise part of a direct corridor. */
  cruising: boolean;
}

export interface SkyRoute {
  kind: 'lanes' | 'direct';
  tier: Tier;
  a: LngLat;
  b: LngLat;
  /** Seconds from lift-off to touchdown. */
  duration: number;
  /** Seconds held on the ground waiting for a slot (only known once the brain has scheduled it). */
  hold: number;
  pathM: number;
  cruiseKmh: number;
  cruiseAlt: number;
  stateAt(tau: number): HeroState;
  /** Points along the route for drawing: [lng, lat, altitude]. */
  ribbon(): [number, number, number][];
  /** Lane routes only: the scheduled path and the time it starts. */
  path?: PodPath;
  frame?: LocalFrame;
}

const RAD = Math.PI / 180;

export function buildDirectRoute(a: LngLat, b: LngLat, rules: WorldRules, liftTop: number): SkyRoute {
  const dist = haversine(a, b);
  const natural = tierFor(dist);
  const tier = natural.id === 'local' ? TIERS[1] : natural;
  const v = rules.speeds[tier.id] / 3.6;
  const pathM = dist * CORRIDOR_FACTOR;
  const tLift = liftTime(liftTop);
  const cruiseT = restToRest(pathM, v, ACCEL);
  const duration = 2 * tLift + cruiseT;
  const dAcc = (v * v) / (2 * ACCEL);
  let cruiseAlt = Math.max(tier.altitude, liftTop + 200);
  const SLOPE = 3.2;
  let dClimb = Math.max(SLOPE * (cruiseAlt - liftTop), Math.min(dAcc, pathM / 2));
  if (dClimb > pathM / 2) {
    dClimb = pathM / 2;
    cruiseAlt = liftTop + dClimb / SLOPE;
  }
  const brg0 = bearing(a, b) * RAD;

  const ground = (s: number): LngLat => greatCircle(a, b, Math.max(0, Math.min(1, s / pathM)));
  const altAt = (s: number): number =>
    liftTop + (cruiseAlt - liftTop) * smoothstep(0, dClimb, s) * smoothstep(0, dClimb, pathM - s);

  const stateAt = (tau: number): HeroState => {
    const progress = Math.max(0, Math.min(1, tau / duration));
    if (tau <= tLift) {
      const h = restToRestDistance(Math.max(0, tau), liftTop, LIFT_SPEED, LIFT_ACCEL);
      return { lngLat: a, alt: h, heading: brg0, speed: 0, phase: 'Lifting off', progress, cruising: false };
    }
    if (tau >= duration - tLift) {
      const h = liftTop - restToRestDistance(Math.min(tLift, tau - (duration - tLift)), liftTop, LIFT_SPEED, LIFT_ACCEL);
      const back = ground(pathM * 0.999);
      return {
        lngLat: b,
        alt: Math.max(0, h),
        heading: bearing(back, b) * RAD,
        speed: 0,
        phase: tau >= duration ? 'Arrived' : 'Landing',
        progress,
        cruising: false,
      };
    }
    const tc = tau - tLift;
    const s = restToRestDistance(tc, pathM, v, ACCEL);
    const s2 = restToRestDistance(tc + 0.5, pathM, v, ACCEL);
    const pos = ground(s);
    const ahead = ground(Math.min(pathM, s + Math.max(50, pathM * 0.0005)));
    const heading = s < pathM * 0.9995 ? bearing(pos, ahead) * RAD : bearing(ground(pathM * 0.999), b) * RAD;
    const alt = altAt(s);
    let phase = `Cruising the ${tier.name.toLowerCase()}`;
    if (s < dClimb) phase = `Climbing to the ${tier.name.toLowerCase()}`;
    else if (s > pathM - dClimb) phase = 'Descending';
    return {
      lngLat: pos,
      alt,
      heading,
      speed: (s2 - s) / 0.5,
      phase,
      progress,
      cruising: alt > liftTop + 40,
    };
  };

  const ribbon = (): [number, number, number][] => {
    const pts: [number, number, number][] = [[a[0], a[1], 0]];
    const N = 220;
    for (let i = 0; i <= N; i++) {
      // Denser near the ends, where the path climbs and descends.
      const u = i / N;
      const e = 0.5 - 0.5 * Math.cos(Math.PI * u);
      const s = pathM * (0.35 * u + 0.65 * e);
      const g = ground(s);
      pts.push([g[0], g[1], altAt(s)]);
    }
    pts.push([b[0], b[1], 0]);
    return pts;
  };

  return {
    kind: 'direct',
    tier,
    a,
    b,
    duration,
    hold: 0,
    pathM,
    cruiseKmh: rules.speeds[tier.id],
    cruiseAlt,
    stateAt,
    ribbon,
  };
}

const PHASE_TEXT: Record<string, (dir: string) => string> = {
  hold: () => 'Waiting for a slot',
  lift: () => 'Lifting off',
  join: (d) => `Joining the ${d} lane`,
  lane: (d) => `In the ${d} lane`,
  turn: (d) => `Turning onto the ${d} lane`,
  leave: (d) => `Leaving the ${d} lane`,
  hop: () => 'Hopping below the lanes',
  descend: () => 'Landing',
};

/**
 * A route on the neighbourhood grid. With `commit` false the brain is only asked what it would do
 * (for the trip card); with `commit` true the slots are actually reserved, starting no earlier
 * than `tEarliest`.
 */
export function buildLaneRoute(
  a: LngLat,
  b: LngLat,
  rules: WorldRules,
  frame: LocalFrame,
  brain: Brain,
  tEarliest: number,
  commit: boolean,
): SkyRoute | null {
  const planner = commit ? brain : new Brain(brain.cfg);
  const path = planner.plan(frame.toLocal(a), frame.toLocal(b), tEarliest);
  if (!path) return null;
  const duration = path.tEnd - path.tStart;
  const p = [0, 0, 0];
  const q = [0, 0, 0];
  let hint = 0;
  let lastHeading = bearing(a, b) * RAD;

  const stateAt = (tau: number): HeroState => {
    const t = path.tStart + Math.max(0, Math.min(duration, tau));
    hint = samplePath(path, t, p, hint);
    samplePath(path, Math.max(path.tStart, t - 0.4), q, Math.max(0, hint - 3));
    const dx = p[0] - q[0];
    const dy = p[1] - q[1];
    const horiz = Math.hypot(dx, dy);
    if (horiz > 0.3) lastHeading = Math.atan2(dx, dy);
    const ph = phaseAt(path, hint);
    const text = tau >= duration ? 'Arrived' : PHASE_TEXT[ph.phase](ph.dir != null ? DIR_NAMES[ph.dir] : '');
    return {
      lngLat: frame.toLngLat(p[0], p[1]),
      alt: p[2],
      heading: lastHeading,
      speed: Math.hypot(dx, dy, p[2] - q[2]) / 0.4,
      phase: text,
      progress: Math.max(0, Math.min(1, tau / duration)),
      cruising: false,
    };
  };

  const ribbon = (): [number, number, number][] => {
    const pts: [number, number, number][] = [];
    const k = path.keys;
    for (let i = 0; i < k.length; i += 4) {
      const ll = frame.toLngLat(k[i + 1], k[i + 2]);
      pts.push([ll[0], ll[1], k[i + 3]]);
    }
    return pts;
  };

  let top = 0;
  for (let i = 3; i < path.keys.length; i += 4) top = Math.max(top, path.keys[i]);

  return {
    kind: 'lanes',
    tier: TIERS[0],
    a,
    b,
    duration,
    hold: path.hold,
    pathM: path.length,
    cruiseKmh: rules.speeds.local,
    cruiseAlt: top,
    stateAt,
    ribbon,
    path,
    frame,
  };
}
