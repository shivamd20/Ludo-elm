/** Small synthesised sound set: wooden knocks, chimes and phone vibration. */
let ctx: AudioContext | null = null;
let muted = false;

export function setMuted(value: boolean) {
  muted = value;
}

/** Browsers only allow audio after a gesture. */
export function unlock() {
  ctx ??= new AudioContext();
  if (ctx.state === "suspended") void ctx.resume();
}

function voice(freq: number, type: OscillatorType, gain: number, decay: number, delay = 0, slideTo?: number) {
  if (!ctx || muted || ctx.state !== "running") return;
  const t = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + decay);
  amp.gain.setValueAtTime(0, t);
  amp.gain.linearRampToValueAtTime(gain, t + 0.003);
  amp.gain.exponentialRampToValueAtTime(0.0001, t + decay);
  osc.connect(amp).connect(ctx.destination);
  osc.start(t);
  osc.stop(t + decay + 0.02);
}

let noise: AudioBuffer | null = null;
function click(freq: number, gain: number, decay: number) {
  if (!ctx || muted || ctx.state !== "running") return;
  if (!noise) {
    noise = ctx.createBuffer(1, ctx.sampleRate * 0.2, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  const t = ctx.currentTime;
  const src = ctx.createBufferSource();
  const filter = ctx.createBiquadFilter();
  const amp = ctx.createGain();
  src.buffer = noise;
  filter.type = "bandpass";
  filter.frequency.value = freq;
  filter.Q.value = 1.4;
  amp.gain.setValueAtTime(gain, t);
  amp.gain.exponentialRampToValueAtTime(0.0001, t + decay);
  src.connect(filter).connect(amp).connect(ctx.destination);
  src.start(t);
  src.stop(t + decay);
}

const buzz = (pattern: number | number[]) => {
  if (!muted) navigator.vibrate?.(pattern);
};

export const sfx = {
  die(strength: number) {
    click(1900, 0.5 * strength, 0.06);
    voice(260 + Math.random() * 60, "triangle", 0.28 * strength, 0.09);
    if (strength > 0.7) buzz(12);
  },
  step(i: number) {
    click(900, 0.22, 0.04);
    voice(210 + i * 14, "sine", 0.26, 0.1);
  },
  capture() {
    voice(420, "square", 0.12, 0.35, 0, 90);
    click(500, 0.6, 0.12);
    buzz([30, 40, 60]);
  },
  lost() {
    voice(190, "sine", 0.2, 0.18);
    voice(150, "sine", 0.2, 0.24, 0.12);
  },
  home() {
    [523, 659, 784].forEach((f, i) => voice(f, "triangle", 0.18, 0.4, i * 0.08));
    buzz(30);
  },
  win() {
    [523, 659, 784, 1047, 1319].forEach((f, i) => voice(f, "triangle", 0.2, 0.7, i * 0.12));
    buzz([40, 60, 40, 60, 120]);
  },
  yourTurn() {
    voice(660, "sine", 0.12, 0.2);
    voice(880, "sine", 0.12, 0.28, 0.1);
    buzz(20);
  },
};
