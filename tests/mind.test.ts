import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { NODES } from '../src/lib/districts';
import { LANES, MIN_SEPARATION, laneAt, slotU } from '../src/lib/lanes';
import { Mind, positionAt, type Plan } from '../src/lib/riders';
import { formatMinutes, sky, today } from '../src/lib/tripModel';

function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

describe('lanes', () => {
  it('keep cars on the same lane well apart', () => {
    for (const lane of LANES) {
      expect(lane.length / lane.slots).toBeGreaterThan(MIN_SEPARATION * 4);
      const a = laneAt(lane, slotU(lane, 0, 12.3), new Vector3());
      const b = laneAt(lane, slotU(lane, 1, 12.3), new Vector3());
      expect(a.distanceTo(b)).toBeGreaterThan(MIN_SEPARATION * 3);
    }
  });

  it('never pass within the minimum separation of another lane', () => {
    const p = new Vector3();
    const q = new Vector3();
    for (let i = 0; i < LANES.length; i++) {
      for (let j = i + 1; j < LANES.length; j++) {
        let best = Infinity;
        for (let a = 0; a < 720; a++) {
          laneAt(LANES[i], a / 720, p);
          for (let b = 0; b < 720; b += 2) best = Math.min(best, laneAt(LANES[j], b / 720, q).distanceTo(p));
        }
        expect(best).toBeGreaterThan(2);
      }
    }
  });
});

describe('the traffic mind', () => {
  it('finds a flight between every pair of places', () => {
    const mind = new Mind();
    for (const a of NODES) {
      for (const b of NODES) {
        if (a === b) continue;
        const plan = mind.plan(a, b, 5, false);
        expect(plan, `${a.id} to ${b.id}`).not.toBeNull();
        expect(plan!.tArrive).toBeGreaterThan(plan!.tDepart);
        expect(sky(plan!).totalMin).toBeLessThan(today(a, b).totalMin);
      }
    }
  });

  it('keeps every trip clear of every lane car and every other trip', { timeout: 120000 }, () => {
    const mind = new Mind();
    const rand = rng(11);
    const plans: Plan[] = [];
    let t = 0;
    while (plans.length < 160) {
      t += 0.35 + rand() * 0.5;
      mind.sweep(t);
      if (mind.active.length >= 26) continue;
      const a = NODES[Math.floor(rand() * NODES.length)];
      const b = NODES[Math.floor(rand() * NODES.length)];
      if (a === b) continue;
      // A pad holds one car at a time.
      if (mind.active.some((p) => (p.from === a && p.tDepart > t - 1) || (p.to === b && p.tArrive > t - 1))) continue;
      const plan = mind.plan(a, b, t);
      if (plan) plans.push(plan);
    }
    expect(plans.length).toBe(160);

    // Brute force: step through time and measure every trip against everything else in the sky.
    const end = Math.max(...plans.map((p) => p.tArrive));
    const p = new Vector3();
    const q = new Vector3();
    let closest = Infinity;
    for (let now = 0; now < end; now += 0.01) {
      const flying = plans.filter((pl) => now > pl.tDepart && now < pl.tArrive);
      for (let i = 0; i < flying.length; i++) {
        positionAt(flying[i], now, p);
        for (let j = i + 1; j < flying.length; j++) {
          closest = Math.min(closest, positionAt(flying[j], now, q).distanceTo(p));
        }
        for (const lane of LANES) {
          if (Math.abs(lane.table[1] - p.y) > 1.2) continue;
          for (let s = 0; s < lane.slots; s++) {
            if (!lane.filled[s]) continue;
            closest = Math.min(closest, laneAt(lane, slotU(lane, s, now), q).distanceTo(p));
          }
        }
      }
    }
    console.log(`trips ${plans.length}, closest approach ${(closest * 100).toFixed(0)} m, gaps turned down ${mind.stats.rejected}, mean hold ${(mind.stats.heldSeconds / mind.stats.planned * 8).toFixed(0)} s`);
    expect(closest).toBeGreaterThanOrEqual(MIN_SEPARATION);
  });
});

describe('the comparison', () => {
  it('formats minutes for people', () => {
    expect(formatMinutes(0.5)).toBe('30 s');
    expect(formatMinutes(3.5)).toBe('3 min 30 s');
    expect(formatMinutes(42.4)).toBe('42 min');
    expect(formatMinutes(125)).toBe('2 h 5 min');
  });
  it('adds up the 2026 trip from its parts', () => {
    const e = today(NODES[3], NODES[4]);
    expect(e.totalMin).toBeCloseTo(e.driveMin + e.parkWalkMin + e.verticalMin, 6);
    expect(e.roadKm).toBeGreaterThan(15);
  });
});
