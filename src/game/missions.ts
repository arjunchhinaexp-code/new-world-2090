import type { LogEntry, Medal, Save } from './store';

export interface Mission {
  id: string;
  title: string;
  brief: string;
  /** What bronze, silver and gold take. */
  tiers: [string, string, string];
  /** 'ride' missions are earned by flying; 'play' missions open their own game. */
  kind: 'ride' | 'play';
}

export const MISSIONS: Mission[] = [
  {
    id: 'first-flight',
    title: 'First flight',
    brief: 'Pick two places and ride the whole way. Then try the other kinds of lane.',
    tiers: ['Finish any ride', 'Ride two kinds of lane', 'Ride all four kinds of lane'],
    kind: 'ride',
  },
  {
    id: 'time-thief',
    title: 'Time thief',
    brief: 'Find a trip of 50 km or less that gives back the most time, and ride it. Rush hour is your friend.',
    tiers: ['30 minutes back', '60 minutes back', '90 minutes back'],
    kind: 'ride',
  },
  {
    id: 'ocean-hop',
    title: 'Ocean hop',
    brief: 'Ride a stratolane a long way round the planet.',
    tiers: ['5,000 km', '10,000 km', '16,000 km'],
    kind: 'ride',
  },
  {
    id: 'guess-the-future',
    title: 'Guess the future',
    brief: 'Five notorious commutes. You see what they take today; guess what they take in 2090.',
    tiers: ['Average score 50', 'Average score 70', 'Average score 85'],
    kind: 'play',
  },
  {
    id: 'be-the-brain',
    title: 'Be the brain',
    brief: 'Run one junction by hand for a minute. Then see what the brain did with the same traffic.',
    tiers: ['Half the brain’s throughput', '70% of it', '85% of it'],
    kind: 'play',
  },
];

export const MEDAL_NAMES = ['', 'Bronze', 'Silver', 'Gold'];

function raise(save: Save, id: string, medal: Medal): Medal | null {
  if (medal > (save.medals[id] ?? 0)) {
    save.medals[id] = medal;
    return medal;
  }
  return null;
}

export interface Award {
  mission: Mission;
  medal: Medal;
}

function award(save: Save, id: string, medal: Medal, out: Award[]): void {
  const got = raise(save, id, medal);
  if (got) out.push({ mission: MISSIONS.find((m) => m.id === id)!, medal: got });
}

/** Call when a ride finishes. Updates the save and returns any medals just earned. */
export function onRideFinished(save: Save, entry: LogEntry): Award[] {
  const out: Award[] = [];
  if (!save.tiersRidden.includes(entry.tier)) save.tiersRidden.push(entry.tier);
  const kinds = save.tiersRidden.length;
  award(save, 'first-flight', kinds >= 4 ? 3 : kinds >= 2 ? 2 : 1, out);

  const backMin = (entry.todaySeconds - entry.skySeconds) / 60;
  if (entry.distM <= 50_000) {
    if (backMin >= 90) award(save, 'time-thief', 3, out);
    else if (backMin >= 60) award(save, 'time-thief', 2, out);
    else if (backMin >= 30) award(save, 'time-thief', 1, out);
  }

  const km = entry.distM / 1000;
  if (km >= 16000) award(save, 'ocean-hop', 3, out);
  else if (km >= 10000) award(save, 'ocean-hop', 2, out);
  else if (km >= 5000) award(save, 'ocean-hop', 1, out);
  return out;
}

/** Score for one guess: 100 for exact, falling off with the ratio between guess and truth. */
export function guessScore(guessSeconds: number, actualSeconds: number): number {
  const ratio = Math.abs(Math.log(Math.max(1, guessSeconds) / Math.max(1, actualSeconds)));
  return Math.max(0, Math.round(100 - ratio * 110));
}

export function onGuessFinished(save: Save, average: number): Award[] {
  const out: Award[] = [];
  if (average >= 85) award(save, 'guess-the-future', 3, out);
  else if (average >= 70) award(save, 'guess-the-future', 2, out);
  else if (average >= 50) award(save, 'guess-the-future', 1, out);
  return out;
}

export function onBrainFinished(save: Save, ratio: number): Award[] {
  const out: Award[] = [];
  if (ratio >= 0.85) award(save, 'be-the-brain', 3, out);
  else if (ratio >= 0.7) award(save, 'be-the-brain', 2, out);
  else if (ratio >= 0.5) award(save, 'be-the-brain', 1, out);
  return out;
}

export interface Commute {
  city: string;
  from: string;
  to: string;
  a: [number, number];
  b: [number, number];
}

/** Real commutes that are famously slow at rush hour. */
export const COMMUTES: Commute[] = [
  { city: 'Los Angeles', from: 'Santa Monica', to: 'Downtown LA', a: [-118.4912, 34.0195], b: [-118.2437, 34.0522] },
  { city: 'London', from: 'Heathrow Airport', to: 'Canary Wharf', a: [-0.4543, 51.47], b: [-0.0235, 51.5054] },
  { city: 'Bengaluru', from: 'Whitefield', to: 'Electronic City', a: [77.75, 12.9698], b: [77.677, 12.8399] },
  { city: 'Lagos', from: 'Ikeja', to: 'Victoria Island', a: [3.3515, 6.6018], b: [3.4219, 6.4281] },
  { city: 'São Paulo', from: 'Guarulhos Airport', to: 'Avenida Paulista', a: [-46.4731, -23.4356], b: [-46.6566, -23.5614] },
  { city: 'Jakarta', from: 'Soekarno–Hatta Airport', to: 'Blok M', a: [106.6559, -6.1256], b: [106.799, -6.2443] },
  { city: 'Mexico City', from: 'Santa Fe', to: 'the Zócalo', a: [-99.261, 19.36], b: [-99.1332, 19.4326] },
  { city: 'Manila', from: 'Quezon City', to: 'Makati', a: [121.0437, 14.676], b: [121.0244, 14.5547] },
  { city: 'Istanbul', from: 'Kadıköy', to: 'Levent', a: [29.026, 40.99], b: [29.011, 41.082] },
  { city: 'Paris', from: 'La Défense', to: 'Gare de Lyon', a: [2.2399, 48.8918], b: [2.3735, 48.8443] },
];
