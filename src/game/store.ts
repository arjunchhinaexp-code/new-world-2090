// Everything the game remembers lives in this browser's local storage. Nothing is sent anywhere.

import { DEFAULT_RULES, type TierId, type TimeOfDay, type WorldRules } from '../trip/timeModel';

export interface LogEntry {
  from: string;
  to: string;
  a: [number, number];
  b: [number, number];
  tod: TimeOfDay;
  distM: number;
  todaySeconds: number;
  todayMode: 'drive' | 'fly';
  skySeconds: number;
  tier: TierId;
  when: number;
}

export type Medal = 0 | 1 | 2 | 3;

export interface Save {
  v: 1;
  medals: Record<string, Medal>;
  logbook: LogEntry[];
  tiersRidden: TierId[];
  seenIntro: boolean;
  rules: WorldRules;
}

const KEY = 'new-world-2090.v1';

function fresh(): Save {
  return {
    v: 1,
    medals: {},
    logbook: [],
    tiersRidden: [],
    seenIntro: false,
    rules: structuredClone(DEFAULT_RULES),
  };
}

export function loadSave(): Save {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return fresh();
    const parsed = JSON.parse(raw) as Partial<Save>;
    if (parsed.v !== 1) return fresh();
    const base = fresh();
    return {
      ...base,
      ...parsed,
      rules: { population: parsed.rules?.population ?? base.rules.population, speeds: { ...base.rules.speeds, ...parsed.rules?.speeds } },
    };
  } catch {
    return fresh();
  }
}

export function storeSave(save: Save): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(save));
  } catch {
    // Private browsing or storage full: the game still works, it just forgets.
  }
}

export function reclaimedSeconds(save: Save): number {
  return save.logbook.reduce((s, e) => s + Math.max(0, e.todaySeconds - e.skySeconds), 0);
}
