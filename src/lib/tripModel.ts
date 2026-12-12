// The comparison at the heart of the simulator: the same trip in 2090 and in a city of 2026.
// The 2090 figure is not estimated; it is the flight the traffic mind actually schedules.
// The 2026 figure is a stated model of rush-hour driving over the same ground.

import { METRES_PER_UNIT, type Node } from './districts';
import { TIME_WARP } from './lanes';
import type { Plan } from './riders';

/** Roads wind; the straight-line distance is multiplied by this. */
export const ROAD_DETOUR = 1.45;
/** Average rush-hour speed across a large city in the 2020s, km/h. */
export const RUSH_KMH = 24;
/** Walk to the car, find parking, walk from the car: minutes. */
export const PARK_WALK_MIN = 9;
/** Lifts and ramps in a tall structure: minutes per kilometre of height. */
export const VERTICAL_MIN_PER_KM = 3;

export interface TodayEstimate {
  roadKm: number;
  driveMin: number;
  parkWalkMin: number;
  verticalMin: number;
  totalMin: number;
}

export function today(from: Node, to: Node): TodayEstimate {
  const flat = Math.hypot(to.pad[0] - from.pad[0], to.pad[2] - from.pad[2]) * (METRES_PER_UNIT / 1000);
  const heightKm = ((from.pad[1] + to.pad[1]) * METRES_PER_UNIT) / 1000;
  const roadKm = flat * ROAD_DETOUR;
  const driveMin = (roadKm / RUSH_KMH) * 60;
  const verticalMin = heightKm * VERTICAL_MIN_PER_KM;
  return { roadKm, driveMin, parkWalkMin: PARK_WALK_MIN, verticalMin, totalMin: driveMin + PARK_WALK_MIN + verticalMin };
}

export interface SkyEstimate {
  holdS: number;
  liftS: number;
  joinS: number;
  laneS: number;
  leaveS: number;
  totalMin: number;
  km: number;
  laneName: string;
  laneKmh: number;
}

/** World-clock seconds to seconds in the world itself. */
export const simSeconds = (worldClock: number): number => worldClock * TIME_WARP;

export function sky(plan: Plan): SkyEstimate {
  const s = simSeconds;
  const holdS = s(plan.tDepart - plan.tRequest);
  const liftS = s(plan.tClimb - plan.tDepart) + s(plan.tArrive - plan.tLand);
  const joinS = s(plan.tMerge - plan.tClimb);
  const laneS = s(plan.tExit - plan.tMerge);
  const leaveS = s(plan.tLand - plan.tExit);
  return {
    holdS,
    liftS,
    joinS,
    laneS,
    leaveS,
    totalMin: (holdS + liftS + joinS + laneS + leaveS) / 60,
    km: (plan.distance * METRES_PER_UNIT) / 1000,
    laneName: plan.lane.name,
    laneKmh: plan.lane.kmh,
  };
}

export function formatMinutes(min: number): string {
  if (min < 1) return `${Math.max(1, Math.round(min * 60))} s`;
  if (min < 10) {
    const m = Math.floor(min);
    const sec = Math.round((min - m) * 60);
    return sec === 60 ? `${m + 1} min` : sec ? `${m} min ${String(sec).padStart(2, '0')} s` : `${m} min`;
  }
  if (min < 60) return `${Math.round(min)} min`;
  const h = Math.floor(min / 60);
  const m = Math.round(min - h * 60);
  return m === 60 ? `${h + 1} h` : m ? `${h} h ${m} min` : `${h} h`;
}
