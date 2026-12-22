/**
 * ReqGen 6.4.5: short, soft sounds for actions (like BaResPro), made by the browser itself:
 * no sound files to download, nothing sent anywhere. Each person can switch them off
 * (My Account menu on the website, Settings in the app); the choice stays on that device.
 *
 *   sound("success")  sent, approved, signed, paid (the big tick)
 *   sound("done")     an ordinary save
 *   sound("error")    something went wrong
 *   sound("notify")   a new notification
 *   sound("tap")      a gentle tick (opening a box)
 */
export type SoundKind = "success" | "done" | "error" | "notify" | "tap";
export const SOUND_KEY = "reqgen-sound";

let ctx: AudioContext | null = null;
let last = 0;

export function soundOn(): boolean {
  try { return window.localStorage.getItem(SOUND_KEY) !== "off"; } catch { return true; }
}
export function setSoundOn(on: boolean) {
  try { window.localStorage.setItem(SOUND_KEY, on ? "on" : "off"); } catch { /* storage off */ }
}

const NOTES: Record<SoundKind, Array<[number, number, number]>> = {
  // [frequency Hz, start s, length s]
  success: [[784, 0, 0.12], [988, 0.09, 0.12], [1319, 0.18, 0.22]],
  done: [[880, 0, 0.09], [1175, 0.07, 0.14]],
  error: [[330, 0, 0.16], [262, 0.13, 0.22]],
  notify: [[1047, 0, 0.1], [1319, 0.11, 0.18]],
  tap: [[1400, 0, 0.04]],
};

export function sound(kind: SoundKind) {
  if (typeof window === "undefined" || !soundOn()) return;
  const now = Date.now();
  if (now - last < 120) return; // never pile up
  last = now;
  try {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    ctx = ctx || new AC();
    if (ctx.state === "suspended") void ctx.resume().catch(() => null);
    const t0 = ctx.currentTime + 0.01;
    const vol = kind === "tap" ? 0.05 : kind === "error" ? 0.08 : 0.07;
    for (const [f, s, len] of NOTES[kind]) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = kind === "error" ? "triangle" : "sine";
      o.frequency.setValueAtTime(f, t0 + s);
      g.gain.setValueAtTime(0.0001, t0 + s);
      g.gain.exponentialRampToValueAtTime(vol, t0 + s + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + s + len);
      o.connect(g).connect(ctx.destination);
      o.start(t0 + s);
      o.stop(t0 + s + len + 0.02);
    }
  } catch { /* sound is a nicety; never break an action */ }
}
