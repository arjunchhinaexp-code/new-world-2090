// What the trip takes today. Driving times come from a real road route (OSRM, on
// OpenStreetMap data); if that service cannot be reached, a distance-based estimate is used
// and labelled as such.

import { greatCircle, haversine, type LngLat } from '../geo';
import {
  driveFreeFlowEstimate,
  flyTodayPhases,
  todayBest,
  type FlightPhase,
  type TimeOfDay,
  type TodayEstimate,
} from './timeModel';

const OSRM = 'https://router.project-osrm.org/route/v1/driving';

export interface RoadRoute {
  /** Free-flow driving time, seconds. */
  seconds: number;
  metres: number;
  line: LngLat[];
  /** False when the router could not be reached and the line is a straight guess. */
  routed: boolean;
}

export async function fetchRoadRoute(a: LngLat, b: LngLat): Promise<RoadRoute | null> {
  const straight = haversine(a, b);
  // Nobody drives this far in one go, and the router would take a long time to answer.
  if (straight > 2_500_000) return null;
  try {
    const url = `${OSRM}/${a[0].toFixed(5)},${a[1].toFixed(5)};${b[0].toFixed(5)},${b[1].toFixed(5)}?overview=simplified&geometries=geojson`;
    const res = await fetch(url, { signal: AbortSignal.timeout(9000) });
    if (!res.ok) throw new Error(String(res.status));
    const json = (await res.json()) as {
      code: string;
      routes?: { duration: number; distance: number; geometry: { coordinates: LngLat[] } }[];
      waypoints?: { distance: number }[];
    };
    if (json.code !== 'Ok' || !json.routes?.length) return null;
    // If either end snapped to a road far away, there is no real road route (an island, open sea).
    if (json.waypoints?.some((w) => w.distance > Math.max(3000, straight * 0.2))) return null;
    const r = json.routes[0];
    return { seconds: r.duration, metres: r.distance, line: r.geometry.coordinates, routed: true };
  } catch {
    if (straight > 1_200_000) return null;
    const est = driveFreeFlowEstimate(straight);
    return { seconds: est.seconds, metres: est.roadM, line: [a, b], routed: false };
  }
}

export interface TodayTrip {
  estimate: TodayEstimate;
  road: RoadRoute | null;
  /** The path the 2026 traveller follows on the map. */
  line: LngLat[];
  cumulative: number[];
  flightPhases: FlightPhase[] | null;
  a: LngLat;
  b: LngLat;
}

export function buildToday(a: LngLat, b: LngLat, road: RoadRoute | null, tod: TimeOfDay): TodayTrip {
  const dist = haversine(a, b);
  const estimate = todayBest(dist, road ? road.seconds : null, tod, road ? !road.routed : false);
  let line: LngLat[];
  if (estimate.mode === 'drive' && road) line = road.line;
  else if (estimate.mode === 'drive') line = [a, b];
  else line = Array.from({ length: 65 }, (_, i) => greatCircle(a, b, i / 64));
  const cumulative = [0];
  for (let i = 1; i < line.length; i++) cumulative.push(cumulative[i - 1] + haversine(line[i - 1], line[i]));
  return {
    estimate,
    road,
    line,
    cumulative,
    flightPhases: estimate.mode === 'fly' ? flyTodayPhases(dist) : null,
    a,
    b,
  };
}

export interface GhostState {
  lngLat: LngLat;
  /** What the 2026 traveller is doing right now, for the HUD. */
  status: string;
  /** 0 to 1. */
  progress: number;
}

function alongLine(trip: TodayTrip, f: number): LngLat {
  const total = trip.cumulative[trip.cumulative.length - 1];
  const d = Math.max(0, Math.min(1, f)) * total;
  let i = 1;
  while (i < trip.cumulative.length - 1 && trip.cumulative[i] < d) i++;
  const span = trip.cumulative[i] - trip.cumulative[i - 1] || 1;
  const t = (d - trip.cumulative[i - 1]) / span;
  const p = trip.line[i - 1];
  const q = trip.line[i];
  return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
}

/** Where the person making this trip today has got to after `seconds`. */
export function ghostAt(trip: TodayTrip, seconds: number, tod: TimeOfDay): GhostState {
  const total = trip.estimate.seconds;
  const progress = Math.max(0, Math.min(1, seconds / total));
  if (seconds >= total) return { lngLat: trip.b, status: 'arrived', progress: 1 };
  if (trip.estimate.mode === 'drive') {
    // The six minutes of overhead: a minute to reach the car and pull out, five to park and walk.
    const out = Math.min(60, total * 0.15);
    const park = Math.min(300, total * 0.4);
    if (seconds < out) return { lngLat: trip.a, status: 'walking to the car', progress };
    if (seconds > total - park) return { lngLat: trip.b, status: 'looking for parking', progress };
    const f = (seconds - out) / (total - out - park);
    const status = tod === 'rush' ? 'in rush-hour traffic' : tod === 'day' ? 'driving' : 'driving on empty roads';
    return { lngLat: alongLine(trip, f), status, progress };
  }
  let t = seconds;
  const phases = trip.flightPhases!;
  for (let i = 0; i < phases.length; i++) {
    if (t < phases[i].seconds) {
      const f = t / phases[i].seconds;
      if (i < 2) return { lngLat: trip.a, status: phases[i].label, progress };
      if (i === 2) return { lngLat: alongLine(trip, f), status: phases[i].label, progress };
      return { lngLat: trip.b, status: phases[i].label, progress };
    }
    t -= phases[i].seconds;
  }
  return { lngLat: trip.b, status: 'arrived', progress: 1 };
}
