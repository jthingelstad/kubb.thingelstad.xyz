// HOW TO THROW: the one throw (the timed release, src/game/timed.js) in four short
// steps, with a small bar that throws by itself: pull back for distance, let go to
// start the swing, tap on the solid mark. Shown on the first visit and from the menu;
// remembered once dismissed. The words follow the input: a finger, a mouse, or keys.
import { h, button } from "./dom.js";
import { drawLinear } from "../render/linear.js";
import { prefs } from "../game/prefs.js";
import { nextControl } from "./cards.js";

// The picture's swing: pulled to 120, swept up at the game's 400 degrees a second.
const BACK = 120;
const swept = (t) => -BACK + 400 * Math.max(0, t);

export const STEPS = [
  {
    touch: [
      "Pull back for distance",
      "Press anywhere on the pitch and pull down. A light bar comes up under your finger: pull the knob into the stripes. A deeper pull throws farther.",
    ],
    mouse: [
      "Pull back for distance",
      "Press on the bar’s knob and pull down into the stripes, or hold Space. A deeper pull throws farther. A sideways scroll moves where you stand.",
    ],
    arm: (t) => -BACK * ease(Math.min(1, t)),
    prompt: "PULL DOWN ↓",
    phase: "winding",
  },
  {
    touch: [
      "Let go to swing",
      "Lift your finger and the knob swings up the bar by itself, always at the same pace.",
    ],
    mouse: [
      "Let go to swing",
      "Let go of the mouse button (or Space) and the knob swings up the bar by itself, always at the same pace.",
    ],
    arm: (t) => (t < 0.3 ? -BACK : Math.min(160, swept(t - 0.3))),
    prompt: "LET GO TO SWING!",
    phase: "winding",
  },
  {
    touch: [
      "Tap on the solid mark",
      "Tap anywhere as the knob crosses the solid mark. That is the release: tap early and the throw goes low, late and it goes high.",
    ],
    mouse: [
      "Tap on the solid mark",
      "Click anywhere, or press Space, as the knob crosses the solid mark. That is the release: early throws low, late throws high.",
    ],
    arm: (t) => Math.min(90, swept(t - 0.3)),
    prompt: "TAP ON THE SOLID MARK!",
    phase: "winding",
    release: true,
  },
  {
    touch: [
      "Aim if you like",
      "Tap the pitch to put the target circle there, or drag to move it. Tap ARC or TILT at the side to slide it, and drag two fingers to move where you stand. Close to a kubb, slide ARC down into DRIVE to throw low and hard. Or just throw: the circle starts on a good target.",
    ],
    mouse: [
      "Aim if you like",
      "Click the pitch to put the target circle there, or drag to move it. Click ARC or TILT at the side to slide it. Close to a kubb, slide ARC down into DRIVE to throw low and hard. Or just throw: the circle starts on a good target.",
    ],
    arm: () => 0,
    prompt: null,
    phase: "idle",
  },
];

function ease(t) {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}

export function shouldShowHowto() {
  return !prefs.get("howtoSeen", false);
}

export function showHowto(root, game = null, onDone = null) {
  let i = 0;
  let raf = 0;
  // where the keyboard was, to go back to when the guide closes
  const opener = document.activeElement;
  let t0 = performance.now();
  // the bar at the side it is on (Settings, Throw side): its prompt hangs inward
  const left = game?.meterSide === "left";
  const touch = !!game?.coarse;
  const [cw, ch] = [180, 250];
  const canvas = h("canvas.howto-dial.linear", { width: cw, height: ch });
  const title = h("h3.display");
  const text = h("p");
  const count = h("p.kicker");
  const next = button("NEXT", () => go(i + 1), "go", {
    "data-default": true,
    "data-test": "howto-next",
  });
  const back = button("BACK", () => go(i - 1));
  const card = h(
    "div.card.howto",
    { "data-test": "howto", role: "dialog", "aria-label": "How to throw" },
    h("h2.display", "How to throw"),
    h("div.howto-body", canvas, h("div", count, title, text)),
    h(
      "div.row.howto-row",
      button("CLOSE", () => done(), "quiet", { "data-test": "howto-close" }),
      back,
      next,
    ),
  );
  const scrim = h("div.scrim.howto-scrim", card);
  root.append(scrim);
  if (game) game.modal++;

  const dpr = Math.min(3, window.devicePixelRatio || 1);
  canvas.width = cw * dpr;
  canvas.height = ch * dpr;
  const ctx = canvas.getContext("2d");
  const frame = (now) => {
    raf = requestAnimationFrame(frame);
    const s = STEPS[i];
    const t = ((now - t0) / 1000) % 2.2;
    const arm = s.arm(Math.min(1.6, t));
    // the release step holds the knob where the tap stopped it
    const tapped = s.release && arm >= 90;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cw, ch);
    drawLinear(
      ctx,
      // (the prompt's plate is on the meter's inner side: the room is for it)
      { x: left ? 4 : 104, y: 0, width: 72, height: ch },
      {
        phase: s.phase,
        arm,
        crank: arm,
        back: i === 0 ? Math.max(0, -arm) : i < 3 ? BACK : 0,
        powerLo: 112,
        powerHi: 128,
        releaseLo: 72,
        releaseHi: 108,
        deadDeg: 30,
        overDeg: 150,
        lastBack: tapped ? BACK : null,
        lastStop: tapped ? 90 : null,
        prompt: tapped ? "ON TIME" : s.prompt,
        grabbed: i === 0,
      },
      left ? "left" : "right",
    );
  };
  function go(n) {
    i = Math.max(0, Math.min(STEPS.length - 1, n));
    if (n >= STEPS.length) return done();
    t0 = performance.now();
    count.textContent = `${i + 1} OF ${STEPS.length}`;
    const words = touch ? STEPS[i].touch : STEPS[i].mouse;
    title.textContent = words[0];
    text.textContent = words[1];
    back.disabled = i === 0;
    next.textContent = i === STEPS.length - 1 ? "PLAY" : "NEXT";
  }
  function done() {
    cancelAnimationFrame(raf);
    scrim.remove();
    prefs.set("howtoSeen", true);
    if (game) game.modal = Math.max(0, game.modal - 1);
    window.removeEventListener("keydown", esc);
    onDone?.();
    // the keyboard goes to a card the guide stood over, else back where it was,
    // else (a first visit's match, whose hand-off is a cue with nothing to focus)
    // to the throw's own control
    requestAnimationFrame(() => {
      const under = root.querySelector(".card-layer [data-default]");
      const back =
        opener && opener !== document.body && opener.isConnected
          ? opener
          : null;
      const to = under ?? back;
      if (to) to.focus({ preventScroll: true });
      else nextControl(root);
    });
  }
  const esc = (e) => {
    if (e.key === "Escape") done();
  };
  window.addEventListener("keydown", esc);
  go(0);
  raf = requestAnimationFrame(frame);
  requestAnimationFrame(() => next.focus({ preventScroll: true }));
  return done;
}
