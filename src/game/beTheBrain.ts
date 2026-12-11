// A one-minute game: you are the brain for a single junction. Pods queue on three slip lanes;
// release each one so that it meets an empty slot on the main lane. The real brain plays the same
// traffic alongside you, and at the end you see both scores.

export interface BrainGameResult {
  you: number;
  brain: number;
  overrides: number;
}

const W = 760;
const H = 400;
const LANE_Y = 96;
const SLOT_PX = 64;
const RAMP_TIME = 1.5;
const DURATION = 60;
const MAX_QUEUE = 6;
const MERGE_X = [250, 450, 650];
const PAD_Y = 330;

function hash(n: number): number {
  let x = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b);
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

interface Flying {
  ramp: number;
  t0: number;
  slot: number;
  ok: boolean;
}

export class BrainGame {
  private ctx: CanvasRenderingContext2D;
  private raf = 0;
  private t = 0;
  private last = 0;
  private offset = 0;
  private seed = Math.floor(Math.random() * 1e6);
  private queues = [2, 2, 2];
  private brainQueues = [2, 2, 2];
  private nextArrival = [1.2, 1.9, 2.6];
  private cooldown = [0, 0, 0];
  private flash = [0, 0, 0];
  private flying: Flying[] = [];
  private mine = new Set<number>();
  private theirs = new Set<number>();
  private brainBusy = [0, 0, 0];
  private you = 0;
  private brain = 0;
  private overrides = 0;
  private running = false;
  private onKey = (e: KeyboardEvent) => {
    const i = ['1', '2', '3'].indexOf(e.key);
    if (i >= 0) {
      e.preventDefault();
      this.release(i);
    }
  };

  constructor(
    canvas: HTMLCanvasElement,
    private onEnd: (r: BrainGameResult) => void,
    private onScore: (you: number, left: number) => void,
  ) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    this.ctx = canvas.getContext('2d')!;
    this.ctx.scale(dpr, dpr);
    canvas.addEventListener('pointerdown', (e) => {
      const r = canvas.getBoundingClientRect();
      const x = ((e.clientX - r.left) / r.width) * W;
      let best = 0;
      for (let i = 1; i < 3; i++) if (Math.abs(x - MERGE_X[i] + 60) < Math.abs(x - MERGE_X[best] + 60)) best = i;
      this.release(best);
    });
    this.draw();
  }

  start(): void {
    this.running = true;
    this.last = performance.now();
    window.addEventListener('keydown', this.onKey);
    const loop = (now: number) => {
      if (!this.running) return;
      // Small fixed-size steps, so the minute lasts a minute even on a slow machine.
      let left = Math.min(0.3, (now - this.last) / 1000);
      this.last = now;
      while (left > 1e-4 && this.running) {
        const dt = Math.min(0.04, left);
        this.step(dt);
        left -= dt;
      }
      this.draw();
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
    window.removeEventListener('keydown', this.onKey);
  }

  /** Lane speed in pixels per second; it picks up over the minute. */
  private speed(): number {
    return 84 + 44 * Math.min(1, this.t / DURATION);
  }

  private through(k: number): boolean {
    // Through traffic comes in clumps, like real traffic.
    return hash(k + this.seed) * 0.6 + hash(Math.floor(k / 5) + this.seed * 7) * 0.4 < 0.44;
  }

  /** Index of the slot whose centre is nearest x right now, and how far off it is (in slots). */
  private slotAt(x: number, offset: number): { k: number; err: number } {
    const f = (x - offset) / SLOT_PX;
    const k = Math.round(f);
    return { k, err: f - k };
  }

  private release(i: number): void {
    if (!this.running || this.queues[i] <= 0 || this.cooldown[i] > 0) return;
    // Where the lane will be when this pod gets there.
    const future = this.offset + this.speed() * RAMP_TIME;
    const { k, err } = this.slotAt(MERGE_X[i], future);
    const free = !this.through(k) && !this.mine.has(k) && Math.abs(err) < 0.36;
    this.queues[i]--;
    if (free) this.mine.add(k);
    this.flying.push({ ramp: i, t0: this.t, slot: k, ok: free });
    this.cooldown[i] = 0.25;
  }

  private step(dt: number): void {
    this.t += dt;
    this.offset += this.speed() * dt;
    for (let i = 0; i < 3; i++) {
      this.cooldown[i] = Math.max(0, this.cooldown[i] - dt);
      this.flash[i] = Math.max(0, this.flash[i] - dt);
      this.brainBusy[i] = Math.max(0, this.brainBusy[i] - dt);
      if (this.t >= this.nextArrival[i]) {
        const gap = 2.5 - 1.1 * Math.min(1, this.t / DURATION);
        this.nextArrival[i] = this.t + gap * (0.6 + hash(Math.floor(this.t * 97) + i * 31 + this.seed) * 0.8);
        if (this.queues[i] < MAX_QUEUE) this.queues[i]++;
        if (this.brainQueues[i] < MAX_QUEUE) this.brainQueues[i]++;
      }
      // The brain: release whenever the slot that will arrive is free and well aligned.
      if (this.brainQueues[i] > 0 && this.brainBusy[i] <= 0) {
        const future = this.offset + this.speed() * RAMP_TIME;
        const { k, err } = this.slotAt(MERGE_X[i], future);
        if (!this.through(k) && !this.theirs.has(k) && Math.abs(err) < 0.2) {
          this.theirs.add(k);
          this.brainQueues[i]--;
          this.brain++;
          this.brainBusy[i] = 0.25;
        }
      }
    }
    for (let j = this.flying.length - 1; j >= 0; j--) {
      const f = this.flying[j];
      if (this.t - f.t0 >= RAMP_TIME) {
        this.flying.splice(j, 1);
        if (f.ok) this.you++;
        else {
          // The brain steps in: no collision, the pod goes back to the queue, and the slip lane pauses.
          this.overrides++;
          this.queues[f.ramp] = Math.min(MAX_QUEUE, this.queues[f.ramp] + 1);
          this.cooldown[f.ramp] = 1.3;
          this.flash[f.ramp] = 1.3;
        }
      }
    }
    this.onScore(this.you, Math.max(0, DURATION - this.t));
    if (this.t >= DURATION) {
      this.stop();
      this.draw();
      this.onEnd({ you: this.you, brain: this.brain, overrides: this.overrides });
    }
  }

  private rampPoint(i: number, u: number): [number, number] {
    // Quadratic curve from the pad up to the merge point, arriving level with the lane.
    const x0 = MERGE_X[i] - 150;
    const x1 = MERGE_X[i];
    const cx = MERGE_X[i] - 70;
    const a = (1 - u) * (1 - u);
    const b = 2 * (1 - u) * u;
    const c = u * u;
    return [a * x0 + b * cx + c * x1, a * PAD_Y + b * LANE_Y + c * LANE_Y];
  }

  private draw(): void {
    const g = this.ctx;
    g.clearRect(0, 0, W, H);
    g.fillStyle = '#060b16';
    g.fillRect(0, 0, W, H);

    // Main lane.
    g.strokeStyle = 'rgba(126,240,197,0.16)';
    g.lineWidth = 34;
    g.beginPath();
    g.moveTo(0, LANE_Y);
    g.lineTo(W, LANE_Y);
    g.stroke();

    // Slots.
    const first = Math.floor((-SLOT_PX - this.offset) / SLOT_PX);
    const lastK = Math.ceil((W + SLOT_PX - this.offset) / SLOT_PX);
    for (let k = first; k <= lastK; k++) {
      const x = k * SLOT_PX + this.offset;
      const through = this.through(k);
      const mine = this.mine.has(k);
      g.beginPath();
      g.roundRect(x - 22, LANE_Y - 11, 44, 22, 11);
      if (through) {
        g.fillStyle = '#ffc266';
        g.fill();
      } else if (mine && !this.flying.some((f) => f.slot === k)) {
        g.fillStyle = '#7ef0c5';
        g.fill();
      } else {
        g.strokeStyle = 'rgba(160,190,235,0.28)';
        g.lineWidth = 1.5;
        g.setLineDash([4, 4]);
        g.stroke();
        g.setLineDash([]);
      }
    }

    for (let i = 0; i < 3; i++) {
      // Slip lane.
      g.strokeStyle = this.flash[i] > 0 ? 'rgba(255,122,89,0.75)' : 'rgba(140,170,220,0.3)';
      g.lineWidth = 3;
      g.beginPath();
      for (let s = 0; s <= 20; s++) {
        const p = this.rampPoint(i, s / 20);
        if (s === 0) g.moveTo(p[0], p[1]);
        else g.lineTo(p[0], p[1]);
      }
      g.stroke();

      // Gate: the spot on the lane that a pod released now will meet.
      const gateX = MERGE_X[i] - this.speed() * RAMP_TIME;
      const { k, err } = this.slotAt(MERGE_X[i], this.offset + this.speed() * RAMP_TIME);
      const open = !this.through(k) && !this.mine.has(k) && Math.abs(err) < 0.36;
      g.strokeStyle = open ? '#7ef0c5' : 'rgba(255,122,89,0.7)';
      g.lineWidth = 2.5;
      g.beginPath();
      g.moveTo(gateX - 26, LANE_Y - 30);
      g.lineTo(gateX - 26, LANE_Y - 22);
      g.moveTo(gateX - 26, LANE_Y - 30);
      g.lineTo(gateX + 26, LANE_Y - 30);
      g.lineTo(gateX + 26, LANE_Y - 22);
      g.stroke();
      g.fillStyle = open ? '#7ef0c5' : 'rgba(255,160,140,0.9)';
      g.font = '600 12px system-ui, sans-serif';
      g.textAlign = 'center';
      g.fillText(`gate ${i + 1}`, gateX, LANE_Y - 38);

      // Pad and queue.
      const px = MERGE_X[i] - 150;
      g.fillStyle = 'rgba(140,170,220,0.14)';
      g.beginPath();
      g.roundRect(px - 34, PAD_Y - 18, 68, 36, 10);
      g.fill();
      g.strokeStyle = this.cooldown[i] > 0.3 ? 'rgba(255,122,89,0.8)' : 'rgba(160,190,235,0.5)';
      g.lineWidth = 1.5;
      g.stroke();
      g.fillStyle = '#e8eefb';
      g.font = '700 15px system-ui, sans-serif';
      g.fillText(String(i + 1), px, PAD_Y + 5);
      for (let qn = 0; qn < this.queues[i]; qn++) {
        g.fillStyle = qn === 0 ? '#e8eefb' : 'rgba(232,238,251,0.55)';
        g.beginPath();
        g.roundRect(px - 58 - qn * 20, PAD_Y - 7, 15, 14, 6);
        g.fill();
      }
      if (this.flash[i] > 0) {
        g.fillStyle = '#ff9a82';
        g.font = '600 12px system-ui, sans-serif';
        g.fillText('brain override', px + 8, PAD_Y + 38);
      }
    }

    // Pods on their way up.
    for (const f of this.flying) {
      const u = (this.t - f.t0) / RAMP_TIME;
      const e = u * u * (3 - 2 * u);
      const p = this.rampPoint(f.ramp, e);
      g.fillStyle = f.ok ? '#7ef0c5' : '#ff7a59';
      g.beginPath();
      g.roundRect(p[0] - 11, p[1] - 8, 22, 16, 8);
      g.fill();
    }

    // Arrow of travel.
    g.fillStyle = 'rgba(160,190,235,0.5)';
    g.font = '500 12px system-ui, sans-serif';
    g.textAlign = 'right';
    g.fillText('lane moves this way →', W - 14, LANE_Y + 40);
    g.textAlign = 'left';
  }
}
