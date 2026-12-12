// Ambient sound, synthesised with the Web Audio API: a low two-voice drone, a slow filtered
// wind, and a high shimmer. Nothing is downloaded. It only starts when the visitor asks for it.

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let filter: BiquadFilterNode | null = null;
let windGain: GainNode | null = null;

function build(): void {
  ctx = new AudioContext();
  master = ctx.createGain();
  master.gain.value = 0;
  master.connect(ctx.destination);

  // Drone: two detuned saws an octave and a fifth apart, through a slowly breathing low-pass.
  filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 240;
  filter.Q.value = 5;
  filter.connect(master);
  for (const [freq, detune, level] of [
    [55, -6, 0.22],
    [55, 7, 0.22],
    [82.41, 0, 0.12],
    [110, 3, 0.05],
  ] as const) {
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = freq;
    osc.detune.value = detune;
    const g = ctx.createGain();
    g.gain.value = level;
    osc.connect(g).connect(filter);
    osc.start();
  }
  const lfo = ctx.createOscillator();
  lfo.frequency.value = 0.07;
  const lfoGain = ctx.createGain();
  lfoGain.gain.value = 90;
  lfo.connect(lfoGain).connect(filter.frequency);
  lfo.start();

  // Wind: looped noise through a band-pass.
  const len = ctx.sampleRate * 3;
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < len; i++) {
    last = last * 0.97 + (Math.random() * 2 - 1) * 0.03;
    data[i] = last * 6;
  }
  const noise = ctx.createBufferSource();
  noise.buffer = buf;
  noise.loop = true;
  const band = ctx.createBiquadFilter();
  band.type = 'bandpass';
  band.frequency.value = 520;
  band.Q.value = 0.6;
  windGain = ctx.createGain();
  windGain.gain.value = 0.1;
  noise.connect(band).connect(windGain).connect(master);
  noise.start();

  // Shimmer: two high sines beating slowly.
  for (const freq of [1318.5, 1321.2]) {
    const osc = ctx.createOscillator();
    osc.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.value = 0.006;
    osc.connect(g).connect(master);
    osc.start();
  }
}

export function setAmbient(on: boolean): void {
  if (on && !ctx) build();
  if (!ctx || !master) return;
  if (on) void ctx.resume();
  master.gain.cancelScheduledValues(ctx.currentTime);
  master.gain.setTargetAtTime(on ? 0.5 : 0, ctx.currentTime, on ? 0.8 : 0.25);
}

/** 0 at rest, 1 at full lane speed: the wind rises and the drone opens up. */
export function setMotion(amount: number): void {
  if (!ctx || !filter || !windGain) return;
  const a = Math.min(1, Math.max(0, amount));
  filter.frequency.setTargetAtTime(240 + a * 520, ctx.currentTime, 0.4);
  windGain.gain.setTargetAtTime(0.1 + a * 0.5, ctx.currentTime, 0.4);
}

/** A short confirmation tone for HUD actions. Silent unless ambient sound is on. */
export function blip(freq = 660): void {
  if (!ctx || !master || master.gain.value < 0.05) return;
  const osc = ctx.createOscillator();
  osc.type = 'triangle';
  osc.frequency.value = freq;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, ctx.currentTime);
  g.gain.exponentialRampToValueAtTime(0.12, ctx.currentTime + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.22);
  osc.connect(g).connect(master);
  osc.start();
  osc.stop(ctx.currentTime + 0.25);
}
