// The sky at planet scale: every large city, the corridors between them, and the pods on those
// corridors. Pods here are animated on the GPU, so tens of thousands cost nothing per frame.

import citiesRaw from '../data/cities.json';
import { haversine, rng, toUnit, destination, type LngLat } from '../geo';
import { ARC_STRIDE, type ArcBatch, type SegBatch } from './skyLayer';
import { TIERS, tierFor, type WorldRules } from '../trip/timeModel';

export interface City {
  name: string;
  country: string;
  lngLat: LngLat;
  /** Population in thousands. */
  pop: number;
}

export const CITIES: City[] = (citiesRaw as [string, string, number, number, number][]).map((c) => ({
  name: c[0],
  country: c[1],
  lngLat: [c[2], c[3]],
  pop: c[4],
}));

export interface Corridor {
  a: number;
  b: number;
  dist: number;
  weight: number;
}

/** Colours per tier: warm for city traffic, cool for long-haul. */
export const TIER_COLORS: Record<string, [number, number, number]> = {
  local: [1.0, 0.72, 0.36],
  metro: [1.0, 0.72, 0.36],
  continental: [0.36, 0.82, 1.0],
  strato: [0.8, 0.86, 1.0],
};

let corridorsCache: Corridor[] | null = null;

/** Which cities are linked: each to its nearest neighbours, and the biggest hubs to each other. */
export function corridors(): Corridor[] {
  if (corridorsCache) return corridorsCache;
  const n = CITIES.length;
  const seen = new Set<number>();
  const out: Corridor[] = [];
  const add = (i: number, j: number) => {
    if (i === j) return;
    const a = Math.min(i, j);
    const b = Math.max(i, j);
    const key = a * 4096 + b;
    if (seen.has(key)) return;
    seen.add(key);
    const dist = haversine(CITIES[a].lngLat, CITIES[b].lngLat);
    if (dist < 15000) return;
    const gravity = Math.sqrt(CITIES[a].pop * CITIES[b].pop) / 1000;
    out.push({ a, b, dist, weight: gravity * Math.min(4, Math.max(0.5, dist / 400000)) ** 0.6 });
  };
  const units = CITIES.map((c) => toUnit(c.lngLat));
  for (let i = 0; i < n; i++) {
    // Three nearest cities.
    const best: { j: number; d: number }[] = [];
    for (let j = 0; j < n; j++) {
      if (j === i) continue;
      const d = units[i][0] * units[j][0] + units[i][1] * units[j][1] + units[i][2] * units[j][2];
      if (best.length < 3) {
        best.push({ j, d });
        best.sort((p, q) => q.d - p.d);
      } else if (d > best[2].d) {
        best[2] = { j, d };
        best.sort((p, q) => q.d - p.d);
      }
    }
    for (const b of best) add(i, b.j);
  }
  // Hubs: the largest cities link to each other across continents and oceans.
  const HUBS = 170;
  for (let i = 0; i < HUBS; i++) {
    const scored: { j: number; score: number; d: number }[] = [];
    for (let j = 0; j < HUBS; j++) {
      if (j === i) continue;
      const d = haversine(CITIES[i].lngLat, CITIES[j].lngLat);
      if (d < 600000) continue;
      scored.push({ j, d, score: CITIES[j].pop / (d / 1e6) ** 1.1 });
    }
    scored.sort((p, q) => q.score - p.score);
    let near = 0;
    let far = 0;
    for (const sct of scored) {
      if (sct.d < 4.5e6 && near < 4) {
        add(i, sct.j);
        near++;
      } else if (sct.d >= 4.5e6 && far < 3) {
        add(i, sct.j);
        far++;
      }
      if (near >= 4 && far >= 3) break;
    }
  }
  corridorsCache = out;
  return out;
}

function gaussian(rand: () => number): number {
  return Math.sqrt(-2 * Math.log(Math.max(1e-9, rand()))) * Math.cos(2 * Math.PI * rand());
}

/** Roughly how far a city's built-up area reaches from its centre, in metres. */
export function citySpread(city: City): number {
  return 2600 * (city.pop / 1000) ** 0.42 + 1500;
}

function jitter(p: LngLat, sigma: number, rand: () => number): LngLat {
  return destination(p, rand() * 360, Math.abs(gaussian(rand)) * sigma);
}

const INTERCITY_PODS = 17000;
const METRO_PODS = 26000;

/** Fill the arc batch with pods. The order is shuffled so drawing a prefix thins the sky evenly. */
export function buildGlobalPods(arcs: ArcBatch, rules: WorldRules): void {
  const rand = rng(2090);
  const cors = corridors();
  const total = INTERCITY_PODS + METRO_PODS;
  const rows: number[][] = [];

  const push = (from: LngLat, to: LngLat, dist: number, kmh: number, altitude: number, color: number[], width: number) => {
    const a = toUnit(from);
    const b = toUnit(to);
    const dot = Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]));
    const omega = Math.acos(dot);
    if (omega < 1e-6) return;
    const period = dist / (kmh / 3.6);
    rows.push([a[0], a[1], a[2], b[0], b[1], b[2], omega, rand(), 1 / period, altitude, color[0], color[1], color[2], width]);
  };

  // Intercity: pods per corridor in proportion to its weight.
  const weightSum = cors.reduce((s, c) => s + c.weight, 0);
  for (const c of cors) {
    const want = (c.weight / weightSum) * INTERCITY_PODS;
    const count = Math.floor(want) + (rand() < want % 1 ? 1 : 0);
    const tier = tierFor(c.dist);
    const color = TIER_COLORS[tier.id];
    const ca = CITIES[c.a];
    const cb = CITIES[c.b];
    for (let k = 0; k < count; k++) {
      const from = jitter(ca.lngLat, citySpread(ca) * 0.5, rand);
      const to = jitter(cb.lngLat, citySpread(cb) * 0.5, rand);
      const shade = 0.75 + rand() * 0.25;
      const col = [color[0] * shade, color[1] * shade, color[2] * shade];
      const altitude = tier.altitude * (0.85 + rand() * 0.3);
      if (k % 2 === 0) push(from, to, c.dist, rules.speeds[tier.id], altitude, col, tier.id === 'strato' ? 1.5 : 1.25);
      else push(to, from, c.dist, rules.speeds[tier.id], altitude, col, tier.id === 'strato' ? 1.5 : 1.25);
    }
  }

  // Inside each metro area: short hops that make cities glow with movement.
  const popSum = CITIES.reduce((s, c) => s + c.pop ** 0.85, 0);
  for (const city of CITIES) {
    const want = (city.pop ** 0.85 / popSum) * METRO_PODS;
    const count = Math.floor(want) + (rand() < want % 1 ? 1 : 0);
    const spread = citySpread(city);
    for (let k = 0; k < count; k++) {
      const from = jitter(city.lngLat, spread, rand);
      const to = jitter(city.lngLat, spread, rand);
      const dist = haversine(from, to);
      if (dist < 1500) continue;
      const tier = dist < 8000 ? TIERS[0] : TIERS[1];
      const shade = 0.6 + rand() * 0.4;
      const col = [TIER_COLORS.metro[0] * shade, TIER_COLORS.metro[1] * shade, TIER_COLORS.metro[2] * shade];
      push(from, to, dist * 1.15, rules.speeds[tier.id], tier.altitude, col, 1.0);
    }
  }

  // Shuffle so a prefix is a fair sample.
  for (let i = rows.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = rows[i];
    rows[i] = rows[j];
    rows[j] = tmp;
  }
  const data = new Float32Array(rows.length * ARC_STRIDE);
  rows.forEach((r, i) => data.set(r, i * ARC_STRIDE));
  arcs.data = data;
  arcs.count = rows.length;
  arcs.drawCount = Math.round(rows.length * rules.population);
  arcs.dirty = true;
  void total;
}

/** The corridors themselves, as faint lines for the brain view. Coordinates are mercator, unwrapped. */
export function buildCorridorLines(batch: SegBatch): void {
  batch.clear();
  const cors = corridors();
  const R = Math.PI / 180;
  for (const c of cors) {
    const tier = tierFor(c.dist);
    const col = TIER_COLORS[tier.id];
    const a = toUnit(CITIES[c.a].lngLat);
    const b = toUnit(CITIES[c.b].lngLat);
    const omega = Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])));
    const steps = Math.max(2, Math.min(40, Math.ceil(omega / (1.5 * R))));
    let px = 0;
    let py = 0;
    let pz = 0;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const ka = Math.sin((1 - t) * omega) / Math.sin(omega);
      const kb = Math.sin(t * omega) / Math.sin(omega);
      const v = [ka * a[0] + kb * b[0], ka * a[1] + kb * b[1], ka * a[2] + kb * b[2]];
      const lng = Math.atan2(v[0], v[2]);
      const lat = Math.asin(Math.max(-1, Math.min(1, v[1])));
      let x = lng / (2 * Math.PI) + 0.5;
      const y = 0.5 - Math.log(Math.tan(Math.PI / 4 + lat / 2)) / (2 * Math.PI);
      const z = tier.altitude * Math.sin(Math.PI * t) ** 0.55;
      if (i > 0) {
        // Keep x continuous across the antimeridian.
        while (x - px > 0.5) x -= 1;
        while (x - px < -0.5) x += 1;
        const alpha = Math.min(1, 0.25 + c.weight * 0.08);
        batch.add(px, py, pz, x, y, z, col[0], col[1], col[2], alpha, 0.8);
      }
      px = x;
      py = y;
      pz = z;
    }
  }
}
