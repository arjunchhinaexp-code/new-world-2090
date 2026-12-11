// Small geodesy helpers. Angles in degrees at the API surface, metres for distances.

export const EARTH_RADIUS = 6371008.8;
export const EARTH_CIRCUMFERENCE = 2 * Math.PI * EARTH_RADIUS;
const RAD = Math.PI / 180;

export type LngLat = [number, number];

export function haversine(a: LngLat, b: LngLat): number {
  const dLat = (b[1] - a[1]) * RAD;
  const dLng = (b[0] - a[0]) * RAD;
  const s =
    Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * RAD) * Math.cos(b[1] * RAD) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS * Math.asin(Math.min(1, Math.sqrt(s)));
}

export function mercX(lng: number): number {
  return (lng + 180) / 360;
}

export function mercY(lat: number): number {
  const c = Math.max(-85.0511, Math.min(85.0511, lat));
  return 0.5 - Math.log(Math.tan(Math.PI / 4 + (c * RAD) / 2)) / (2 * Math.PI);
}

export function latFromMercY(y: number): number {
  return (2 * Math.atan(Math.exp((0.5 - y) * 2 * Math.PI)) - Math.PI / 2) / RAD;
}

/** Unit vector with y up through the north pole; matches the sky shader's convention. */
export function toUnit(p: LngLat): [number, number, number] {
  const lng = p[0] * RAD;
  const lat = p[1] * RAD;
  return [Math.cos(lat) * Math.sin(lng), Math.sin(lat), Math.cos(lat) * Math.cos(lng)];
}

export function fromUnit(v: [number, number, number]): LngLat {
  return [Math.atan2(v[0], v[2]) / RAD, Math.asin(Math.max(-1, Math.min(1, v[1]))) / RAD];
}

/** Point a fraction t of the way along the great circle from a to b. */
export function greatCircle(a: LngLat, b: LngLat, t: number): LngLat {
  const u = toUnit(a);
  const v = toUnit(b);
  const dot = Math.max(-1, Math.min(1, u[0] * v[0] + u[1] * v[1] + u[2] * v[2]));
  const omega = Math.acos(dot);
  if (omega < 1e-9) return [a[0], a[1]];
  const s = Math.sin(omega);
  const ka = Math.sin((1 - t) * omega) / s;
  const kb = Math.sin(t * omega) / s;
  return fromUnit([ka * u[0] + kb * v[0], ka * u[1] + kb * v[1], ka * u[2] + kb * v[2]]);
}

/** Initial compass bearing from a to b, degrees clockwise from north. */
export function bearing(a: LngLat, b: LngLat): number {
  const p1 = a[1] * RAD;
  const p2 = b[1] * RAD;
  const dl = (b[0] - a[0]) * RAD;
  const y = Math.sin(dl) * Math.cos(p2);
  const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
  return (Math.atan2(y, x) / RAD + 360) % 360;
}

/** Point reached by travelling `dist` metres from `p` on bearing `brg`. */
export function destination(p: LngLat, brg: number, dist: number): LngLat {
  const d = dist / EARTH_RADIUS;
  const b = brg * RAD;
  const p1 = p[1] * RAD;
  const l1 = p[0] * RAD;
  const p2 = Math.asin(Math.sin(p1) * Math.cos(d) + Math.cos(p1) * Math.sin(d) * Math.cos(b));
  const l2 =
    l1 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(p1), Math.cos(d) - Math.sin(p1) * Math.sin(p2));
  return [(((l2 / RAD + 540) % 360) + 360) % 360 - 180, p2 / RAD];
}

/**
 * A flat local chart around an anchor: x east, y north, in metres. It is a linear map of
 * web-mercator space, so converting there and back is exact; distances are right to a
 * fraction of a percent within a few tens of kilometres of the anchor.
 */
export class LocalFrame {
  readonly mx0: number;
  readonly my0: number;
  /** Mercator units per metre at the anchor latitude. */
  readonly mercPerMetre: number;

  constructor(readonly anchor: LngLat) {
    this.mx0 = mercX(anchor[0]);
    this.my0 = mercY(anchor[1]);
    this.mercPerMetre = 1 / (EARTH_CIRCUMFERENCE * Math.cos(anchor[1] * RAD));
  }

  toLocal(p: LngLat): [number, number] {
    let dx = mercX(p[0]) - this.mx0;
    if (dx > 0.5) dx -= 1;
    if (dx < -0.5) dx += 1;
    return [dx / this.mercPerMetre, -(mercY(p[1]) - this.my0) / this.mercPerMetre];
  }

  toLngLat(x: number, y: number): LngLat {
    const mx = this.mx0 + x * this.mercPerMetre;
    const my = this.my0 - y * this.mercPerMetre;
    return [mx * 360 - 180, latFromMercY(my)];
  }
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function smoothstep(a: number, b: number, x: number): number {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Deterministic PRNG (mulberry32) so the world looks the same on every visit. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
