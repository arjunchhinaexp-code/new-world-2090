// The skylanes and the cars on them.
//
// A lane is a closed loop with a fixed number of slots that move round it at lane speed. A car on
// a lane sits in exactly one slot, so cars on the same lane can never close on each other. Lanes
// are kept apart from each other by height and radius. That is the whole of the "traffic mind"
// for lane traffic; cars that take off and land are scheduled in riders.ts.

import { CatmullRomCurve3, Vector3 } from 'three';
import { METRES_PER_UNIT } from './districts';

/** The world clock runs this many times faster than real time, so trips are watchable. */
export const TIME_WARP = 8;
/** Smallest distance the mind ever allows between two cars, in world units (30 m). */
export const MIN_SEPARATION = 0.3;

const TABLE = 720;

export interface Lane {
  id: string;
  name: string;
  /** Cruise speed, km/h. */
  kmh: number;
  /** World units per second of world-clock time. */
  speed: number;
  length: number;
  slots: number;
  /** Which slots carry a car; the empty ones are gaps a joining car can be given. */
  filled: Uint8Array;
  /** Points along the loop at equal arc length, x y z, with one repeat at the end. */
  table: Float32Array;
  /** 0 amber, 1 titanium, 2 emerald: which accent the lane's cars carry. */
  tint: 0 | 1 | 2;
}

function hash(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

function build(
  id: string,
  name: string,
  points: Vector3[],
  kmh: number,
  slotGap: number,
  fill: number,
  tint: 0 | 1 | 2,
): Lane {
  const curve = new CatmullRomCurve3(points, true, 'centripetal');
  curve.arcLengthDivisions = 2400;
  const length = curve.getLength();
  const table = new Float32Array((TABLE + 1) * 3);
  const p = new Vector3();
  for (let i = 0; i <= TABLE; i++) {
    curve.getPointAt((i % TABLE) / TABLE, p);
    table.set([p.x, p.y, p.z], i * 3);
  }
  const slots = Math.floor(length / slotGap);
  const filled = new Uint8Array(slots);
  const seed = id.length * 31 + id.charCodeAt(0) * 7 + id.charCodeAt(id.length - 1);
  for (let i = 0; i < slots; i++) filled[i] = hash(i * 1.37 + seed) < fill ? 1 : 0;
  return {
    id,
    name,
    kmh,
    speed: ((kmh / 3.6) * TIME_WARP) / METRES_PER_UNIT,
    length,
    slots,
    filled,
    table,
    tint,
  };
}

function circle(radius: number, y: number, clockwise: boolean, n = 48, wobble = 0): Vector3[] {
  const pts: Vector3[] = [];
  for (let i = 0; i < n; i++) {
    const a = ((clockwise ? -i : i) / n) * Math.PI * 2;
    pts.push(new Vector3(Math.cos(a) * radius, y + Math.sin(a * 3) * wobble, Math.sin(a) * radius));
  }
  return pts;
}

/** The loop that links the basin, the dock side and both outposts, seen from above. */
const ARTERIAL: [number, number][] = [
  [-64, 46],
  [-22, 70],
  [30, 62],
  [66, 22],
  [72, -34],
  [58, -80],
  [8, -104],
  [-40, -92],
  [-84, -52],
  [-92, 2],
];

function arterial(y: number, scale: number, reverse: boolean): Vector3[] {
  const pts = ARTERIAL.map(([x, z]) => new Vector3(x * scale, y, z * scale));
  return reverse ? pts.reverse() : pts;
}

export const LANES: Lane[] = [
  build('ring-inner', 'Inner ring', circle(19, 12.5, false), 180, 1.5, 0.74, 0),
  build('ring-mid', 'Middle ring', circle(27, 16.5, true), 220, 1.6, 0.74, 1),
  build('ring-outer', 'Outer ring', circle(36, 20.5, false), 260, 1.7, 0.72, 0),
  build('crown-halo', 'Crown halo', circle(9.5, 43.5, true, 32), 160, 1.5, 0.6, 2),
  build('dock-run', 'Dock run', circle(52.5, 25.6, true, 64), 320, 2.0, 0.7, 1),
  build('arterial-east', 'Eastbound arterial', arterial(8.5, 1, false), 340, 2.2, 0.72, 0),
  build('arterial-west', 'Westbound arterial', arterial(12.5, 1.05, true), 340, 2.2, 0.72, 1),
];

/** Position at loop fraction u (any real number), written into out. */
export function laneAt(lane: Lane, u: number, out: Vector3): Vector3 {
  const f = (u - Math.floor(u)) * TABLE;
  const i = Math.floor(f);
  const k = f - i;
  const t = lane.table;
  const a = i * 3;
  return out.set(t[a] + (t[a + 3] - t[a]) * k, t[a + 1] + (t[a + 4] - t[a + 1]) * k, t[a + 2] + (t[a + 5] - t[a + 2]) * k);
}

/** Loop fraction of a slot at world-clock time t. */
export function slotU(lane: Lane, slot: number, t: number): number {
  return (slot + 0.5) / lane.slots + (t * lane.speed) / lane.length;
}

/** Loop fraction of the point on the lane closest to p. */
export function nearestU(lane: Lane, p: Vector3): number {
  let best = 0;
  let bestD = Infinity;
  const t = lane.table;
  for (let i = 0; i < TABLE; i++) {
    const dx = t[i * 3] - p.x;
    const dy = t[i * 3 + 1] - p.y;
    const dz = t[i * 3 + 2] - p.z;
    const d = dx * dx + dy * dy + dz * dz;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best / TABLE;
}

export function laneTangent(lane: Lane, u: number, out: Vector3): Vector3 {
  const a = laneAt(lane, u - 0.5 / TABLE, new Vector3());
  return laneAt(lane, u + 0.5 / TABLE, out).sub(a).normalize();
}

export function carCount(): number {
  let n = 0;
  for (const l of LANES) for (let i = 0; i < l.slots; i++) n += l.filled[i];
  return n;
}
