import { describe, expect, it } from 'vitest';
import {
  DEFAULT_RULES,
  driveToday,
  flyToday,
  formatDuration,
  podsAloft,
  restToRest,
  restToRestDistance,
  sky2090,
  tierFor,
  todayBest,
  yearlyHoursSaved,
} from '../src/trip/timeModel';

describe('2090 trip times', () => {
  it('picks the lane tier from the distance', () => {
    expect(tierFor(3_000).id).toBe('local');
    expect(tierFor(40_000).id).toBe('metro');
    expect(tierFor(900_000).id).toBe('continental');
    expect(tierFor(9_000_000).id).toBe('strato');
  });

  it('gives sane door-to-door times for familiar trips', () => {
    const mins = (m: number) => sky2090(m).seconds / 60;
    expect(mins(5_500)).toBeGreaterThan(2); // across Paris
    expect(mins(5_500)).toBeLessThan(5);
    expect(mins(30_000)).toBeLessThan(8); // Heathrow to Canary Wharf
    expect(mins(400_000)).toBeLessThan(35); // Tokyo to Osaka
    expect(mins(5_570_000)).toBeGreaterThan(80); // New York to London
    expect(mins(5_570_000)).toBeLessThan(110);
  });

  it('takes longer the further you go, within one kind of lane', () => {
    // Crossing into a faster kind of lane can make a slightly longer trip quicker (8.1 km on the
    // express beats 7.9 km on neighbourhood lanes); within a kind, time only ever goes up.
    let last = 0;
    let lastTier = '';
    for (let d = 200; d < 19_000_000; d *= 1.07) {
      const est = sky2090(d);
      if (est.tier.id === lastTier) expect(est.seconds).toBeGreaterThan(last);
      last = est.seconds;
      lastTier = est.tier.id;
    }
  });

  it('does not depend on how many people there are', () => {
    const quiet = { ...DEFAULT_RULES, population: 0.6 };
    expect(sky2090(12_000, quiet).seconds).toBe(sky2090(12_000, DEFAULT_RULES).seconds);
    expect(podsAloft(quiet)).toBeLessThan(podsAloft(DEFAULT_RULES));
  });

  it('accelerates and brakes within the distance', () => {
    const d = 5000;
    const T = restToRest(d, 100, 3);
    expect(restToRestDistance(0, d, 100, 3)).toBe(0);
    expect(restToRestDistance(T, d, 100, 3)).toBeCloseTo(d, 3);
    expect(restToRestDistance(T / 2, d, 100, 3)).toBeCloseTo(d / 2, 3);
    // Too short to reach cruise speed: still arrives exactly.
    const T2 = restToRest(100, 100, 3);
    expect(restToRestDistance(T2, 100, 100, 3)).toBeCloseTo(100, 3);
  });
});

describe('today', () => {
  it('slows a city drive at rush hour and adds parking', () => {
    const free = 20 * 60;
    expect(driveToday(free, 'night')).toBe(free + 6 * 60);
    expect(driveToday(free, 'rush')).toBeGreaterThan(driveToday(free, 'day'));
    expect(driveToday(free, 'rush')).toBe(free * 1.6 + 6 * 60);
  });

  it('only slows the urban part of a long drive', () => {
    const free = 6 * 3600;
    expect(driveToday(free, 'rush') - driveToday(free, 'night')).toBe(75 * 60 * 0.6);
  });

  it('drives short trips and flies long ones', () => {
    expect(todayBest(8_000, 900, 'rush', false).mode).toBe('drive');
    // 400 km with a 5 h drive: the door-to-door flight is still quicker.
    expect(todayBest(400_000, 5 * 3600, 'day', false).mode).toBe('fly');
    // No road at all across an ocean.
    const ocean = todayBest(5_570_000, null, 'day', false);
    expect(ocean.mode).toBe('fly');
    expect(ocean.seconds).toBe(flyToday(5_570_000));
    expect(ocean.seconds / 3600).toBeGreaterThan(9);
    expect(ocean.seconds / 3600).toBeLessThan(12);
    // A short trip the router could not solve falls back to an estimate, and says so.
    const island = todayBest(6_000, null, 'day', false);
    expect(island.mode).toBe('drive');
    expect(island.estimated).toBe(true);
  });

  it('2090 always beats today on the preset trips', () => {
    for (const [dist, free] of [[5_500, 14 * 60], [30_000, 40 * 60], [20_000, 25 * 60]] as const) {
      expect(sky2090(dist).seconds).toBeLessThan(todayBest(dist, free, 'night', false).seconds);
    }
  });
});

describe('what it adds up to', () => {
  it('counts a commute as 460 trips a year', () => {
    expect(yearlyHoursSaved(3600, 600)).toBeCloseTo((3000 * 460) / 3600, 6);
    expect(yearlyHoursSaved(100, 600)).toBe(0);
  });
  it('formats durations for people', () => {
    expect(formatDuration(45)).toMatch(/45/);
    expect(formatDuration(37 * 60)).toBe('37 min');
    expect(formatDuration(4 * 3600 + 28 * 60)).toBe('4 h 28 min');
  });
});
