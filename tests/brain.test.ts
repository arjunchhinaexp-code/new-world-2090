import { describe, expect, it } from 'vitest';
import { Brain, MIN_SEPARATION, samplePath, type PodPath } from '../src/sky/brain';
import { rng } from '../src/geo';

/** Smallest distance between any two airborne pods, checked every `dt` seconds. */
function closestApproach(paths: PodPath[], t0: number, t1: number, dt: number): { dist: number; at: number } {
  const hints = new Int32Array(paths.length);
  const pos = new Float64Array(paths.length * 3);
  const p = [0, 0, 0];
  let best = Infinity;
  let at = 0;
  const cell = 40;
  for (let t = t0; t <= t1; t += dt) {
    const buckets = new Map<number, number[]>();
    for (let i = 0; i < paths.length; i++) {
      const path = paths[i];
      if (t < path.tStart || t > path.tEnd) {
        pos[i * 3 + 2] = NaN;
        continue;
      }
      hints[i] = samplePath(path, t, p, hints[i]);
      pos[i * 3] = p[0];
      pos[i * 3 + 1] = p[1];
      pos[i * 3 + 2] = p[2];
      const key = (Math.floor(p[0] / cell) + 5000) * 10007 + (Math.floor(p[1] / cell) + 5000);
      const b = buckets.get(key);
      if (b) b.push(i);
      else buckets.set(key, [i]);
    }
    for (let i = 0; i < paths.length; i++) {
      const z = pos[i * 3 + 2];
      if (Number.isNaN(z)) continue;
      const cx = Math.floor(pos[i * 3] / cell) + 5000;
      const cy = Math.floor(pos[i * 3 + 1] / cell) + 5000;
      for (let ox = -1; ox <= 1; ox++) {
        for (let oy = -1; oy <= 1; oy++) {
          const b = buckets.get((cx + ox) * 10007 + (cy + oy));
          if (!b) continue;
          for (const j of b) {
            if (j <= i) continue;
            const d = Math.hypot(pos[i * 3] - pos[j * 3], pos[i * 3 + 1] - pos[j * 3 + 1], z - pos[j * 3 + 2]);
            if (d < best) {
              best = d;
              at = t;
            }
          }
        }
      }
    }
  }
  return { dist: best, at };
}

function busySky(seed: number, count: number, span: number, window: number, speed: number) {
  const rand = rng(seed);
  const brain = new Brain({ base: 180, speed });
  const paths: PodPath[] = [];
  let refused = 0;
  for (let i = 0; i < count; i++) {
    const o: [number, number] = [(rand() - 0.5) * span, (rand() - 0.5) * span];
    const far = rand() < 0.85;
    const reach = far ? 1200 + rand() * 5000 : 60 + rand() * 700;
    const ang = rand() * Math.PI * 2;
    const d: [number, number] = [o[0] + Math.cos(ang) * reach, o[1] + Math.sin(ang) * reach];
    const path = brain.plan(o, d, rand() * window);
    if (path) paths.push(path);
    else refused++;
  }
  return { brain, paths, refused };
}

describe('the brain', () => {
  it('keeps every pod clear of every other in a crowded sky', () => {
    const { brain, paths, refused } = busySky(7, 4000, 5000, 240, 150 / 3.6);
    expect(paths.length).toBeGreaterThan(3600);
    expect(refused).toBeLessThan(400);
    const tEnd = Math.max(...paths.map((p) => p.tEnd));
    const { dist, at } = closestApproach(paths, 0, tEnd, 0.1);
    console.log(
      `pods ${paths.length}, refused ${refused}, closest approach ${dist.toFixed(1)} m at t=${at.toFixed(1)}s, ` +
        `mean hold ${(brain.stats.holdTotal / paths.length).toFixed(2)} s`,
    );
    expect(dist).toBeGreaterThanOrEqual(MIN_SEPARATION);
  }, 120_000);

  it('still holds at other lane speeds and when the same doorsteps are reused', () => {
    const rand = rng(99);
    for (const kmh of [90, 220]) {
      const brain = new Brain({ base: 150, speed: kmh / 3.6 });
      const pads: [number, number][] = Array.from({ length: 200 }, () => [(rand() - 0.5) * 3000, (rand() - 0.5) * 3000]);
      const paths: PodPath[] = [];
      for (let i = 0; i < 1500; i++) {
        const o = pads[Math.floor(rand() * pads.length)];
        const d = pads[Math.floor(rand() * pads.length)];
        if (o === d) continue;
        const path = brain.plan(o, d, rand() * 120);
        if (path) paths.push(path);
      }
      expect(paths.length).toBeGreaterThan(700);
      const tEnd = Math.max(...paths.map((p) => p.tEnd));
      const { dist } = closestApproach(paths, 0, tEnd, 0.1);
      expect(dist).toBeGreaterThanOrEqual(MIN_SEPARATION);
    }
  }, 120_000);

  it('never sends a pod backwards in time or below the ground', () => {
    const { paths } = busySky(3, 300, 4000, 60, 150 / 3.6);
    for (const p of paths) {
      for (let i = 4; i < p.keys.length; i += 4) {
        expect(p.keys[i]).toBeGreaterThanOrEqual(p.keys[i - 4] - 1e-9);
        expect(p.keys[i + 3]).toBeGreaterThanOrEqual(-1e-6);
      }
      expect(p.keys[3]).toBeCloseTo(0);
      expect(p.keys[p.keys.length - 1]).toBeCloseTo(0);
    }
  });

  it('lets a pod through at once when the sky is empty', () => {
    const brain = new Brain({ base: 180, speed: 150 / 3.6 });
    const path = brain.plan([100, 100], [3100, 2500], 10)!;
    expect(path).not.toBeNull();
    // The only wait is for the next slot to come past: under two slot periods.
    expect(path.hold).toBeLessThan((2 * 60) / (150 / 3.6));
    expect(path.tEnd - path.tStart).toBeLessThan(240);
  });
});
