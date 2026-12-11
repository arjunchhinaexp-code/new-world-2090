// The numbers behind the game, as pure functions. Everything here is a stated assumption
// the player can inspect (and partly change) in the World Rules panel.

export const G = 9.81;

export type TierId = 'local' | 'metro' | 'continental' | 'strato';

export interface WorldRules {
  /** Share of today's population, 0.6 to 1. Changes how busy the sky is, never how fast you get there. */
  population: number;
  /** Cruise speed per lane tier, km/h. */
  speeds: Record<TierId, number>;
}

export const DEFAULT_RULES: WorldRules = {
  population: 0.9,
  speeds: { local: 150, metro: 350, continental: 1000, strato: 4000 },
};

export interface Tier {
  id: TierId;
  name: string;
  /** Straight-line trips up to this many km use the tier. */
  maxKm: number;
  /** Cruise altitude in metres above ground. */
  altitude: number;
  blurb: string;
}

export const TIERS: Tier[] = [
  { id: 'local', name: 'Neighbourhood lanes', maxKm: 8, altitude: 200, blurb: 'a grid of lanes just above the rooftops' },
  { id: 'metro', name: 'Metro express', maxKm: 120, altitude: 700, blurb: 'direct corridors across a metro area' },
  { id: 'continental', name: 'Continental corridor', maxKm: 2500, altitude: 10000, blurb: 'pressurised cruise at airliner height' },
  { id: 'strato', name: 'Stratolane', maxKm: Infinity, altitude: 30000, blurb: 'above the weather, at several times the speed of sound' },
];

export function tierFor(distM: number): Tier {
  const km = distM / 1000;
  return TIERS.find((t) => km <= t.maxKm) ?? TIERS[TIERS.length - 1];
}

/** Comfort limit for speeding up and slowing down along the lane. */
export const ACCEL = 0.3 * G;
/** Vertical lift: about as fast as the quickest lifts of the 2020s. */
export const LIFT_SPEED = 20;
export const LIFT_ACCEL = 2.5;
/** Height a pod rises straight up before it starts moving forward on the longer tiers. */
export const LIFT_CLEAR = 150;
/** Corridors bend a little around each other, so a routed path is slightly longer than the great circle. */
export const CORRIDOR_FACTOR = 1.03;
/** Lanes in the neighbourhood grid run north-south and east-west; the average detour for that is 4/pi. */
export const GRID_FACTOR = 4 / Math.PI;

/** Time to move a distance from rest to rest with a speed cap and a fixed acceleration. */
export function restToRest(dist: number, vMax: number, accel: number): number {
  if (dist <= 0) return 0;
  const dAcc = (vMax * vMax) / (2 * accel);
  if (dist >= 2 * dAcc) return (2 * vMax) / accel + (dist - 2 * dAcc) / vMax;
  return 2 * Math.sqrt(dist / accel);
}

/** Distance covered after `t` seconds of a rest-to-rest move (see restToRest). */
export function restToRestDistance(t: number, dist: number, vMax: number, accel: number): number {
  const total = restToRest(dist, vMax, accel);
  if (t <= 0) return 0;
  if (t >= total) return dist;
  const dAcc = (vMax * vMax) / (2 * accel);
  if (dist >= 2 * dAcc) {
    const tAcc = vMax / accel;
    if (t < tAcc) return 0.5 * accel * t * t;
    if (t > total - tAcc) return dist - 0.5 * accel * (total - t) ** 2;
    return dAcc + vMax * (t - tAcc);
  }
  const half = total / 2;
  if (t < half) return 0.5 * accel * t * t;
  return dist - 0.5 * accel * (total - t) ** 2;
}

export function liftTime(height: number): number {
  return restToRest(height, LIFT_SPEED, LIFT_ACCEL);
}

export interface SkyEstimate {
  tier: Tier;
  seconds: number;
  /** Length of the lane path in metres. */
  pathM: number;
  cruiseKmh: number;
  liftSeconds: number;
  cruiseSeconds: number;
}

/**
 * Door-to-door time in 2090 for a straight-line distance. There is no walking, parking or waiting:
 * the pod lifts from the doorstep, joins its lane, and lands at the destination.
 * For neighbourhood trips the game replaces this estimate with the exact lane path it plans.
 */
export function sky2090(distM: number, rules: WorldRules = DEFAULT_RULES): SkyEstimate {
  const tier = tierFor(distM);
  const v = rules.speeds[tier.id] / 3.6;
  const local = tier.id === 'local';
  const pathM = distM * (local ? GRID_FACTOR : CORRIDOR_FACTOR);
  const liftSeconds = liftTime(local ? tier.altitude : LIFT_CLEAR);
  const cruiseSeconds = restToRest(pathM, v, ACCEL);
  return {
    tier,
    seconds: 2 * liftSeconds + cruiseSeconds,
    pathM,
    cruiseKmh: rules.speeds[tier.id],
    liftSeconds,
    cruiseSeconds,
  };
}

// ---------------------------------------------------------------- today

export type TimeOfDay = 'rush' | 'day' | 'night';

/** How much slower than free-flow a road trip is. Free-flow times come from the road router. */
export const CONGESTION: Record<TimeOfDay, number> = { rush: 1.6, day: 1.25, night: 1.0 };
/** Walking to the car, parking, walking from the car. */
export const DRIVE_OVERHEAD_S = 6 * 60;

/** Congestion is a city problem: on a long drive only the urban part at each end is slowed by it. */
export const CONGESTED_PART_S = 75 * 60;

export function driveToday(freeFlowSeconds: number, tod: TimeOfDay): number {
  const slowed = Math.min(freeFlowSeconds, CONGESTED_PART_S);
  return freeFlowSeconds + slowed * (CONGESTION[tod] - 1) + DRIVE_OVERHEAD_S;
}

/** Used only when the road router cannot be reached: a rough free-flow time from straight-line distance. */
export function driveFreeFlowEstimate(distM: number): { seconds: number; roadM: number } {
  const roadM = distM * 1.3;
  const km = roadM / 1000;
  const kmh = km < 5 ? 28 : km < 30 ? 45 : km < 150 ? 70 : 90;
  return { seconds: (km / kmh) * 3600, roadM };
}

export const FLIGHT = {
  accessS: 45 * 60,
  airportS: 120 * 60,
  cruiseKmh: 850,
  taxiClimbS: 30 * 60,
  egressS: 45 * 60,
};

export interface FlightPhase {
  label: string;
  seconds: number;
}

/** Door-to-door by airliner today: getting to the airport, the airport itself, the flight, getting out. */
export function flyTodayPhases(distM: number): FlightPhase[] {
  return [
    { label: 'getting to the airport', seconds: FLIGHT.accessS },
    { label: 'check-in, security and boarding', seconds: FLIGHT.airportS },
    { label: 'in the air', seconds: (distM / 1000 / FLIGHT.cruiseKmh) * 3600 + FLIGHT.taxiClimbS },
    { label: 'getting out of the airport and into town', seconds: FLIGHT.egressS },
  ];
}

export function flyToday(distM: number): number {
  return flyTodayPhases(distM).reduce((s, p) => s + p.seconds, 0);
}

export type TodayMode = 'drive' | 'fly';

export interface TodayEstimate {
  mode: TodayMode;
  seconds: number;
  driveSeconds: number | null;
  flySeconds: number | null;
  /** True when the driving time is the fallback estimate rather than a real road route. */
  estimated: boolean;
}

/**
 * Picks what a person would do today. Short trips are driven. Long trips are flown when that is
 * quicker; trips with no road between them (across an ocean) can only be flown.
 */
export function todayBest(
  distM: number,
  driveFreeFlow: number | null,
  tod: TimeOfDay,
  estimated: boolean,
): TodayEstimate {
  const driveSeconds = driveFreeFlow == null ? null : driveToday(driveFreeFlow, tod);
  const flySeconds = distM >= 250_000 ? flyToday(distM) : null;
  if (driveSeconds != null && (flySeconds == null || driveSeconds <= flySeconds)) {
    return { mode: 'drive', seconds: driveSeconds, driveSeconds, flySeconds, estimated };
  }
  if (flySeconds != null) return { mode: 'fly', seconds: flySeconds, driveSeconds, flySeconds, estimated };
  // Short hop with no road route at all (an island, say): fall back to the distance estimate.
  const fallback = driveToday(driveFreeFlowEstimate(distM).seconds, tod);
  return { mode: 'drive', seconds: fallback, driveSeconds: fallback, flySeconds: null, estimated: true };
}

// ---------------------------------------------------------------- what it adds up to

export const COMMUTE_TRIPS_PER_YEAR = 2 * 230;

export function yearlyHoursSaved(todaySeconds: number, skySeconds: number): number {
  return (Math.max(0, todaySeconds - skySeconds) * COMMUTE_TRIPS_PER_YEAR) / 3600;
}

/** Assumptions for how many pods are in the air at once. */
export const WORLD_POPULATION_TODAY = 8.2e9;
export const PODS_PER_PERSON = 0.18;
export const SHARE_ALOFT = 0.05;

export function podsAloft(rules: WorldRules): number {
  return WORLD_POPULATION_TODAY * rules.population * PODS_PER_PERSON * SHARE_ALOFT;
}

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 90) return `${s} sec`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const rem = m % 60;
  if (h < 48) return rem ? `${h} h ${rem} min` : `${h} h`;
  return `${Math.round(h / 24)} days`;
}

export function formatDistance(m: number): string {
  if (m < 950) return `${Math.round(m / 10) * 10} m`;
  const km = m / 1000;
  if (km < 20) return `${km.toFixed(1)} km`;
  return `${Math.round(km).toLocaleString('en-US')} km`;
}
