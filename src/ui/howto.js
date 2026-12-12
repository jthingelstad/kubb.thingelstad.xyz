// HOW TO THROW: the one throw (the timed release, src/game/timed.js) in four short
// steps: pull back, let go, tap on the solid mark, aim if you like. Shown on the first
// visit and from the menu; remembered once dismissed. The words follow the input: a
// finger, a mouse or keys, and One key's three presses.
//
// The picture is the game's own: the heads-up bar and the idle ghost of the gesture
// (render/throw-hud.js drawThrowGhost, ghostAt), drawn on a patch of the pitch's
// green, with the player's bands and Throw side when the game has them. Each step
// plays its part of the ghost's timeline (`ghostWindow`); the last plays it all. So
// when the throw's display changes, this picture changes with it (Jamie, 2026-12-11:
// "this dialog shows the OLD 1.x throwing controls"; a test holds the two together).
import { h, button } from "./dom.js";
import { linearGeometry } from "../render/linear.js";
import {
  drawThrowGhost,
  ghostAt,
  ghostLength,
  ghostTune,
} from "../render/throw-hud.js";
import { GROUND } from "../render/palette.js";
import { sweepFor } from "../game/timed.js";
import { prefs } from "../game/prefs.js";
import { nextControl } from "./cards.js";

export const STEPS = [
  {
    touch: [
      "Pull back",
      "Put a finger on the pitch and pull down. A light bar pops up beside it. Pull the ring into the stripes. The more you pull, the farther it goes.",
    ],
    mouse: [
      "Pull back",
      "Press on the bar and pull down, or hold Space. Pull the ring into the stripes. The more you pull, the farther it goes.",
    ],
    oneKey: [
      "Pull back",
      "Press Space. The ring slides down the bar by itself. The farther it slides, the farther it goes.",
    ],
    part: "pull",
  },
  {
    touch: [
      "Let go",
      "Lift your finger. The ring swings up the bar by itself, at the same speed every time.",
    ],
    mouse: [
      "Let go",
      "Let go of the mouse button (or Space). The ring swings up the bar by itself, at the same speed every time.",
    ],
    oneKey: [
      "Let go",
      "Press Space again when the ring is in the stripes. It swings up the bar by itself, at the same speed every time.",
    ],
    part: "let",
  },
  {
    touch: [
      "Tap on the solid mark",
      "Tap anywhere as the ring crosses the solid mark. Too early throws low. Too late throws high.",
    ],
    mouse: [
      "Tap on the solid mark",
      "Click anywhere, or press Space, as the ring crosses the solid mark. Too early throws low. Too late throws high.",
    ],
    oneKey: [
      "Tap on the solid mark",
      "Press Space one more time as the ring crosses the solid mark. Too early throws low. Too late throws high.",
    ],
    part: "tap",
  },
  {
    touch: [
      "Aim if you like",
      "Tap the pitch to move the target, or drag it. Tap ARC or TILT to change the throw. Drag two fingers to step along your line. Or just throw: the target starts on a good spot.",
    ],
    mouse: [
      "Aim if you like",
      "Click the pitch to move the target, or drag it. Click ARC or TILT to change the throw. Scroll sideways to step along your line. Or just throw: the target starts on a good spot.",
    ],
    oneKey: [
      "Aim if you like",
      "The arrow keys move the target. R and F change the arc, Q and E the tilt, A and D where you stand. Or just throw: the target starts on a good spot.",
    ],
    part: "all",
  },
];

// The bands the picture shows when the game has none yet (the Standard throw at about
// 8 m): the game's own, from the last frame it drew, replace them (Game.throwBands).
export const HOWTO_BANDS = {
  powerLo: 100,
  powerHi: 116,
  releaseLo: 52,
  releaseHi: 66,
};

// The part of the ghost's timeline (ghostAt) a step plays, in seconds: [from, to].
// It plays that span, holds its last frame a moment, and starts again.
export function ghostWindow(part, st, sweep) {
  const g = ghostTune;
  const back = (st.powerLo + st.powerHi) / 2;
  const rel = (st.releaseLo + st.releaseHi) / 2;
  const swing = (back + rel) / sweep;
  const pulled = g.in + g.pull;
  if (part === "pull") return [0, pulled + 0.1];
  if (part === "let") return [pulled, pulled + g.hold + swing * 0.5];
  if (part === "tap")
    // from just before the swing to the tap's ring: the knob at rest on the mark
    // after it would hide the mark
    return [pulled + g.hold - 0.2, pulled + g.hold + swing + 0.45];
  return [0, ghostLength(st, sweep)];
}
export const FINGER_BESIDE = 36; // px: the fingertip outside the bar, on touch
export const HOLD = 0.6; // s: the step's last frame, before it plays again

// The ghost's time for a step `t` seconds after it opened.
export function ghostTime(part, t, st, sweep) {
  const [a, b] = ghostWindow(part, st, sweep);
  if (part === "all") return a + (t % (b - a));
  const u = t % (b - a + HOLD);
  return Math.min(b, a + u);
}

// The game's bar, fitted to the picture: its rail (from the solid mark's top + 50
// degrees to the stripes' foot + 20, as drawThrowHud draws it) fills the height,
// toward the edge on the player's Throw side, its words toward the middle. On touch
// the fingertip stands outside it, as a pull summons it; with a mouse it is on the
// ring, as the game's idle ghost draws it (Game.drawGhostOn). { g, beside }
export function howtoGeometry({ width, height }, st, side, touch) {
  const right = side !== "left";
  const pad = 14;
  const upper = Math.min(180, st.releaseHi + 50);
  const lower = Math.min(180, Math.max(st.powerHi, st.powerLo) + 20);
  const scale = (height - 2 * pad) / (upper + lower);
  const cx = right ? width - (touch ? 62 : 40) : touch ? 62 : 40;
  const base = linearGeometry({ x: 0, y: 0, width: 72, height: 400 }, side);
  return {
    g: {
      ...base,
      chanX: base.chanX + (cx - base.cx),
      cx,
      y0: pad + upper * scale,
      scale,
    },
    beside: touch ? (right ? 1 : -1) * FINGER_BESIDE : 0,
  };
}

// The picture: the pitch's green with the game's heads-up bar and its ghost on it,
// drawn by the game's own drawThrowGhost (render/throw-hud.js). box: { width, height }
// in css px; side: Throw side; bands: the player's (Game.throwBands); level: the Throw
// setting, for the sweep.
export function drawHowto(
  ctx,
  { part, t, box, side = "right", touch = false, bands = null, level, reduced },
) {
  const st = { ...HOWTO_BANDS, ...(bands ?? {}) };
  const sweep = sweepFor(level);
  const { width, height } = box;
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = GROUND.grass.pitch;
  ctx.beginPath();
  ctx.roundRect(0, 0, width, height, 10);
  ctx.fill();
  const { g, beside } = howtoGeometry(box, st, side, touch);
  if (reduced && part === "all") {
    // The last step explains aiming. Show the target instead of another throw.
    const x = width / 2;
    const y = height / 2;
    ctx.strokeStyle = "white";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(x, y, 48, 24, 0, 0, 2 * Math.PI);
    ctx.moveTo(x - 16, y);
    ctx.lineTo(x + 16, y);
    ctx.moveTo(x, y - 12);
    ctx.lineTo(x, y + 12);
    ctx.stroke();
    return;
  }
  const time = reduced
    ? stillTime(part, st, sweep)
    : ghostTime(part, t, st, sweep);
  const f = ghostAt(time, st, sweep);
  // the ghost's own fainter look is for over a match; here it is the picture
  drawThrowGhost(ctx, g, st, f, { alpha: 1 / ghostTune.alpha, width, beside });
}

// Hold the pull just before it ends, the release during the hold and the tap at the mark.
function stillTime(part, st, sweep) {
  const pulled = ghostTune.in + ghostTune.pull;
  if (part === "pull") return pulled - 0.05;
  if (part === "let") return pulled + ghostTune.hold / 2;
  const swing =
    (st.powerLo + st.powerHi + st.releaseLo + st.releaseHi) / (2 * sweep);
  return pulled + ghostTune.hold + swing - 0.01;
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
  // the bar at the side it is on (Settings, Throw side)
  const side = game?.meterSide === "left" ? "left" : "right";
  const touch = !!game?.coarse;
  const oneKey = !touch && !!game?.oneKey;
  const reduced =
    typeof matchMedia === "function" &&
    matchMedia("(prefers-reduced-motion: reduce)").matches;
  const [cw, ch] = [240, 260];
  const canvas = h("canvas.howto-dial.hud", {
    width: cw,
    height: ch,
    "data-test": "howto-picture",
  });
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
    {
      "data-test": "howto",
      role: "dialog",
      "aria-modal": "true",
      "aria-label": "How to throw",
    },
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
  const quieted = [...root.children].filter((el) => !el.inert);
  for (const el of quieted) el.inert = true;
  root.append(scrim);
  if (game) game.modal++;
  const first = card.querySelector("[data-test=howto-close]");
  scrim.addEventListener("keydown", (event) => {
    if (event.key !== "Tab") return;
    const edge = event.shiftKey ? first : next;
    if (document.activeElement !== edge) return;
    event.preventDefault();
    (event.shiftKey ? next : first).focus();
  });

  const dpr = Math.min(3, window.devicePixelRatio || 1);
  canvas.width = cw * dpr;
  canvas.height = ch * dpr;
  const ctx = canvas.getContext("2d");
  const frame = (now) => {
    if (!reduced) raf = requestAnimationFrame(frame);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawHowto(ctx, {
      part: STEPS[i].part,
      t: (now - t0) / 1000,
      box: { width: cw, height: ch },
      side,
      touch,
      bands: game?.throwBands ?? null,
      level: game?.throwLevel,
      reduced,
    });
  };
  function go(n) {
    i = Math.max(0, Math.min(STEPS.length - 1, n));
    if (n >= STEPS.length) return done();
    t0 = performance.now();
    count.textContent = `${i + 1} OF ${STEPS.length}`;
    const words = touch
      ? STEPS[i].touch
      : oneKey
        ? STEPS[i].oneKey
        : STEPS[i].mouse;
    title.textContent = words[0];
    text.textContent = words[1];
    back.disabled = i === 0;
    next.textContent = i === STEPS.length - 1 ? "PLAY" : "NEXT";
    if (reduced) frame(t0);
  }
  function done() {
    if (!scrim.isConnected) return;
    cancelAnimationFrame(raf);
    for (const el of quieted) el.inert = false;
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
  if (!reduced) raf = requestAnimationFrame(frame);
  requestAnimationFrame(() => next.focus({ preventScroll: true }));
  return done;
}
