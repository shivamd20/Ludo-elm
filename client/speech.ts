// The phone's own voice. Browsers without one simply stay quiet.

export interface Line {
  text: string;
  lang: string;
  pitch: number;
  rate: number;
  /** Wait for whatever is being said, instead of cutting it off. */
  after: boolean;
}

const synth: SpeechSynthesis | undefined = window.speechSynthesis;

function voiceFor(lang: string): SpeechSynthesisVoice | null | undefined {
  const voices = synth!.getVoices();
  // Some browsers fill the list late. Let them choose by language meanwhile.
  if (!voices.length) return null;
  const tag = (v: SpeechSynthesisVoice) => v.lang.replace("_", "-").toLowerCase();
  const wanted = lang.toLowerCase();
  return voices.find((v) => tag(v) === wanted) ?? voices.find((v) => tag(v).startsWith(wanted.slice(0, 2)));
}

export function speak(line: Line) {
  if (!synth) return;
  // A reminder nobody has heard yet is enough.
  if (line.after && synth.pending) return;
  if (!line.after) synth.cancel();
  const voice = voiceFor(line.lang);
  if (voice === undefined) return;
  const u = new SpeechSynthesisUtterance(line.text);
  u.lang = line.lang;
  if (voice) u.voice = voice;
  u.pitch = line.pitch;
  u.rate = line.rate;
  synth.speak(u);
}

export const hush = () => synth?.cancel();

// Phones only allow speech once a tap has started some.
addEventListener("pointerup", () => {
  if (!synth || synth.speaking) return;
  const silent = new SpeechSynthesisUtterance(" ");
  silent.volume = 0;
  synth.speak(silent);
}, { once: true, passive: true });

document.addEventListener("visibilitychange", () => { if (document.hidden) hush(); });
