// Toppling the king (web 3.1.29; Jamie, 2026-12-15: "a short hit when the king falls,
// with a camera shake, the word KING! and a haptic on the phone, so the winning throw
// feels like the win"). When a throw's playback reaches the king's burst (the engine's
// recording: a burst of kind "king" not taken back), for everyone who watches that
// throw, the thrower, the other side, watchers and replays alike:
//
//   - the pitch shakes: the canvas, a few small steps over `shakeMs`, growing a little
//     so no edge shows; the controls over it stay still
//   - KING! stands over the pitch for `wordMs`, as the verdict's flag does but larger:
//     it pops in and fades at the end
//   - a phone that can vibrate (navigator.vibrate) gives `buzz` when Haptics is on
//     (Settings; the iPhone's .king pulses: one at 0 ms, one at 85 ms)
//
// Under Reduce Motion nothing moves: no shake, and KING! simply shows for `wordMs`.
// Not in the throw to go (there the king falling loses it).
//
//   kingMoment({ canvas, host, reduced, haptics }) -> plays it; returns the word's
//                                                   element (or null)
//   hapticsOn(store) / canVibrate()                 the device's Haptics setting
import { prefs } from "./prefs.js";

export const KING_MOMENT = {
  word: "KING!",
  wordMs: 1000,
  shakeMs: 320,
  // the canvas's offsets in px, one step each (about two frames), easing off
  shake: [
    [0, 0],
    [6, -4],
    [-5, 3],
    [4, 3],
    [-3, -2],
    [2, 1],
    [0, 0],
  ],
  // grown by this while it shakes, so the page under it never shows at an edge
  shakeScale: 1.03,
  // navigator.vibrate's pattern: buzz, pause, buzz (ms)
  buzz: [35, 50, 25],
};

export function canVibrate(nav = globalThis.navigator) {
  return typeof nav?.vibrate === "function";
}

// Haptics: on unless the player turned it off (prefs "haptics": "on" | "off")
export function hapticsOn(store = prefs) {
  return store.get("haptics", "on") !== "off";
}

export function kingMoment({
  canvas = null,
  host = null,
  reduced = false,
  haptics = hapticsOn,
  nav = globalThis.navigator,
} = {}) {
  const K = KING_MOMENT;
  if (!reduced && typeof canvas?.animate === "function") {
    const n = K.shake.length - 1;
    canvas.animate(
      K.shake.map(([x, y], i) => ({
        transform:
          i === 0 || i === n
            ? "none"
            : `translate(${x}px, ${y}px) scale(${K.shakeScale})`,
      })),
      { duration: K.shakeMs, easing: "linear" },
    );
  }
  if (canVibrate(nav) && haptics()) {
    try {
      nav.vibrate(K.buzz);
    } catch {
      // a browser that refuses (no tap on the page yet) just stays still
    }
  }
  const doc = host?.ownerDocument ?? globalThis.document;
  if (!host || !doc) return null;
  host.querySelector?.(".king-word")?.remove();
  const el = doc.createElement("div");
  el.className = reduced ? "king-word still" : "king-word";
  el.setAttribute("aria-hidden", "true");
  el.dataset.test = "king-word";
  el.textContent = K.word;
  el.style.animationDuration = `${K.wordMs}ms`;
  host.append(el);
  setTimeout(() => el.remove(), K.wordMs);
  return el;
}
