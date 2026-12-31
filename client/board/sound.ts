/**
 * Small synthesised sound set: ivory on stone, tabla, temple bells and a plucked string.
 * Nothing is downloaded, so sounds work on slow connections.
 */
let ctx: AudioContext | null = null;
let out: AudioNode | null = null;
let muted = false;

export function setMuted(value: boolean) {
  muted = value;
}

/** Browsers only allow audio after a gesture. */
export function unlock() {
  if (!ctx) {
    ctx = new AudioContext();
    const limiter = ctx.createDynamicsCompressor();
    limiter.connect(ctx.destination);
    out = limiter;
  }
  if (ctx.state === "suspended") void ctx.resume();
}

const ready = () => ctx !== null && !muted && ctx.state === "running";

function voice(freq: number, type: OscillatorType, gain: number, decay: number, delay = 0, slideTo?: number) {
  if (!ready()) return;
  const t = ctx!.currentTime + delay;
  const osc = ctx!.createOscillator();
  const amp = ctx!.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + decay * 0.6);
  amp.gain.setValueAtTime(0, t);
  amp.gain.linearRampToValueAtTime(gain, t + 0.004);
  amp.gain.exponentialRampToValueAtTime(0.0001, t + decay);
  osc.connect(amp).connect(out!);
  osc.start(t);
  osc.stop(t + decay + 0.02);
}

let noise: AudioBuffer | null = null;
function click(freq: number, gain: number, decay: number, delay = 0) {
  if (!ready()) return;
  if (!noise) {
    noise = ctx!.createBuffer(1, ctx!.sampleRate * 0.4, ctx!.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  const t = ctx!.currentTime + delay;
  const src = ctx!.createBufferSource();
  const filter = ctx!.createBiquadFilter();
  const amp = ctx!.createGain();
  src.buffer = noise;
  filter.type = "bandpass";
  filter.frequency.value = freq;
  filter.Q.value = 1.4;
  amp.gain.setValueAtTime(gain, t);
  amp.gain.exponentialRampToValueAtTime(0.0001, t + decay);
  src.connect(filter).connect(amp).connect(out!);
  src.start(t);
  src.stop(t + decay);
}

/** Karplus-Strong plucked string. */
const strings = new Map<number, AudioBuffer>();
function pluck(freq: number, gain: number, delay = 0) {
  if (!ready()) return;
  let buffer = strings.get(freq);
  if (!buffer) {
    const rate = ctx!.sampleRate;
    const period = Math.round(rate / freq);
    buffer = ctx!.createBuffer(1, Math.round(rate * 1.6), rate);
    const d = buffer.getChannelData(0);
    for (let i = 0; i < period; i++) d[i] = Math.random() * 2 - 1;
    for (let i = period; i < d.length; i++) d[i] = 0.4985 * (d[i - period] + (d[i - period - 1] ?? 0));
    strings.set(freq, buffer);
  }
  const src = ctx!.createBufferSource();
  const amp = ctx!.createGain();
  src.buffer = buffer;
  amp.gain.value = gain;
  src.connect(amp).connect(out!);
  src.start(ctx!.currentTime + delay);
}

const bell = (freq: number, gain: number, delay = 0) =>
  [[1, 1, 1.6], [2.01, 0.5, 1.1], [2.98, 0.32, 0.8], [4.2, 0.2, 0.45]].forEach(([k, g, d]) =>
    voice(freq * k, "sine", gain * g, d, delay));

/** Tabla strokes: the ringing treble drum and the sliding bass drum. */
const na = (gain: number, delay = 0) => {
  voice(392, "sine", gain, 0.22, delay);
  voice(784, "sine", gain * 0.4, 0.12, delay);
  click(2400, gain * 0.6, 0.03, delay);
};
const ge = (gain: number, delay = 0) => {
  voice(82, "sine", gain, 0.42, delay, 128);
  click(300, gain * 0.5, 0.05, delay);
};
const dha = (gain: number, delay = 0) => {
  na(gain * 0.7, delay);
  ge(gain, delay);
};

const buzz = (pattern: number | number[]) => {
  if (!muted) navigator.vibrate?.(pattern);
};

// Sa re ga ma pa dha ni sa, in D.
const SCALE = [293.66, 329.63, 369.99, 392, 440, 493.88, 554.37, 587.33, 659.26, 739.99];

export const sfx = {
  rattle() {
    for (let i = 0; i < 5; i++) click(1500 + Math.random() * 900, 0.22, 0.035, i * 0.055);
  },
  die(strength: number) {
    click(1700, 0.6 * strength, 0.07);
    voice(230 + Math.random() * 50, "triangle", 0.34 * strength, 0.1);
    if (strength > 0.7) buzz(12);
  },
  six() {
    dha(0.4);
    bell(880, 0.16, 0.06);
    buzz([20, 40, 20]);
  },
  step(i: number) {
    na(0.13);
    if (i % 4 === 0) ge(0.14);
  },
  leap() {
    voice(200, "sine", 0.16, 0.5, 0, 620);
  },
  capture() {
    dha(0.6);
    dha(0.5, 0.14);
    click(420, 0.9, 0.22);
    voice(520, "triangle", 0.16, 0.9, 0.12, 110);
    buzz([40, 50, 90]);
  },
  lost() {
    voice(190, "sine", 0.2, 0.18);
    voice(150, "sine", 0.2, 0.24, 0.12);
  },
  home() {
    [0, 2, 4, 7].forEach((n, i) => pluck(SCALE[n], 0.4, i * 0.09));
    bell(1174, 0.13, 0.36);
    buzz(30);
  },
  win() {
    [0, 2, 4, 7, 4, 7, 8, 9].forEach((n, i) => pluck(SCALE[n], 0.42, i * 0.14));
    [0, 0.28, 0.42, 0.56, 0.84, 0.98, 1.12].forEach((d, i) => (i % 3 ? na(0.24, d) : dha(0.42, d)));
    [1174, 1480, 1760].forEach((f, i) => bell(f, 0.14, 1.1 + i * 0.12));
    buzz([40, 60, 40, 60, 120]);
  },
  yourTurn() {
    bell(740, 0.13);
    bell(988, 0.13, 0.13);
    buzz(20);
  },
};
