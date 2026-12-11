// The throw as a heads-up display (the owner, 2026-12-04, of the hidden bar: "I don't
// want to use that same visual because it's really heavy. Think more like a heads up
// display, something that's kind of transparent and light that appears when you start
// pulling down"). The same bar as render/linear.js, on its geometry (linearGeometry,
// armY), so the pull, the sweep and the tap read the same, but drawn as light marks over
// the pitch: a thin rail, the power band as a few light stripes, the release band as one
// bright solid mark, a small knob, and the words beside it with no plate.
//
// st is the dial's state as the timed release fills it (game.js timedDial): arm, back,
// phase, powerLo/Hi, releaseLo/Hi, prompt, distance. mono: Black & White, where every
// pixel is black or white, so nothing is see-through there.
import { FONT } from "./palette.js";
import { armY } from "./linear.js";

export const hudTune = {
  rail: 6, // px: the rail's width
  band: 28, // px: the bands' width, centred on the rail
  knob: 14, // px: the knob's radius
  // px from the finger to the rail on touch, toward the screen's middle (the owner,
  // 2026-12-04: "It's good but it appears right under your finger. I imagine it being
  // wider so your finger doesn't hide it."): the hand comes from the edge the finger
  // is nearer, so the bar stands on the other side of it, clear of a thumb's pad
  offset: 64,
  railAlpha: 0.45,
  stripeAlpha: 0.7,
  // px past the knob's edge on each side that the power band's two end marks reach, so a
  // narrow band (4 degrees at 8 m on the Standard throw, a few px) still shows round the
  // knob pulled into it (the iPhone port, 2026-12-04); the knob is also a ring while
  // pulling, so the stripes show through it
  wing: 7,
  shadow: "rgba(0, 0, 0, 0.35)", // the soft shadow under every mark, for light ground
  light: "#ffffff",
  release: "#ffd23f", // the solid mark: the game's go colour, marigold
  text: 19, // px: the prompt's size
};

// g: linearGeometry of the box (with the summon's offset); alpha: the fade.
export function drawThrowHud(
  ctx,
  g,
  st,
  { alpha = 1, mono = false, width = Infinity, keepOff = null } = {},
) {
  const t = hudTune;
  const x = g.chanX + g.chanW / 2;
  const top = armY(g, Math.min(180, (st.releaseHi ?? 90) + 50));
  const bottom = armY(
    g,
    -Math.min(180, Math.max(st.powerHi ?? 120, st.back ?? 0) + 20),
  );
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.lineCap = "round";
  const soft = (fn) => {
    if (!mono) {
      ctx.shadowColor = t.shadow;
      ctx.shadowBlur = 4;
      ctx.shadowOffsetY = 1;
    }
    fn();
    ctx.shadowColor = "transparent";
  };
  const light = mono ? "#ffffff" : t.light;
  const dark = "#000000";
  // the rail
  soft(() => {
    ctx.globalAlpha = alpha * (mono ? 1 : t.railAlpha);
    ctx.strokeStyle = light;
    ctx.lineWidth = t.rail;
    ctx.beginPath();
    ctx.moveTo(x, top);
    ctx.lineTo(x, bottom);
    ctx.stroke();
  });
  if (mono) {
    // a black edge on each side so the white rail reads on white snow too
    ctx.strokeStyle = dark;
    ctx.lineWidth = 1;
    for (const dx of [-t.rail / 2 - 0.5, t.rail / 2 + 0.5]) {
      ctx.beginPath();
      ctx.moveTo(x + dx, top);
      ctx.lineTo(x + dx, bottom);
      ctx.stroke();
    }
  }
  // home: a short cross tick where the pull starts
  ctx.globalAlpha = alpha * (mono ? 1 : 0.8);
  ctx.strokeStyle = light;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x - t.band / 2, g.y0);
  ctx.lineTo(x + t.band / 2, g.y0);
  ctx.stroke();
  // the power band: light stripes across the rail
  if (st.powerLo != null && st.powerHi != null) {
    const y1 = armY(g, -st.powerLo);
    const y2 = armY(g, -st.powerHi);
    const reached = (st.back ?? 0) >= st.powerLo;
    soft(() => {
      ctx.globalAlpha = alpha * (mono ? 1 : reached ? 1 : t.stripeAlpha);
      ctx.strokeStyle = light;
      ctx.lineWidth = 2;
      const n = Math.max(2, Math.round(Math.abs(y2 - y1) / 5));
      const wing = t.knob + t.wing;
      for (let i = 0; i <= n; i++) {
        const y = y1 + ((y2 - y1) * i) / n;
        // the two ends reach past the knob, the stripes between them the band's width
        const w = i === 0 || i === n ? wing : t.band / 2;
        ctx.beginPath();
        ctx.moveTo(x - w, y);
        ctx.lineTo(x + w, y);
        ctx.stroke();
      }
    });
  }
  // the release band: one solid mark
  if (st.releaseLo != null && st.releaseHi != null) {
    const y1 = armY(g, st.releaseLo);
    const y2 = armY(g, st.releaseHi);
    soft(() => {
      ctx.globalAlpha = alpha;
      ctx.fillStyle = mono ? light : t.release;
      const w = t.band + 2;
      ctx.beginPath();
      ctx.roundRect(x - w / 2, Math.min(y1, y2), w, Math.abs(y2 - y1), 3);
      ctx.fill();
      if (mono) {
        ctx.strokeStyle = dark;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    });
  }
  // how far it was pulled, once it swings: a small notch on the rail
  if (st.phase === "swinging" && st.back) {
    ctx.globalAlpha = alpha * (mono ? 1 : 0.7);
    ctx.strokeStyle = light;
    ctx.lineWidth = 2;
    const y = armY(g, -st.back);
    ctx.beginPath();
    ctx.moveTo(x - t.band / 2 - 3, y);
    ctx.lineTo(x + t.band / 2 + 3, y);
    ctx.stroke();
  }
  // the knob
  // the knob: solid as it swings; a ring while it is pulled, so the power band under it
  // shows through
  const ky = armY(g, st.arm ?? 0);
  const ring = st.phase !== "swinging";
  soft(() => {
    ctx.globalAlpha = alpha * (mono ? 1 : 0.95);
    ctx.beginPath();
    ctx.arc(x, ky, ring ? t.knob - 2 : t.knob, 0, Math.PI * 2);
    if (ring) {
      ctx.strokeStyle = light;
      ctx.lineWidth = 4;
      ctx.stroke();
    } else {
      ctx.fillStyle = light;
      ctx.fill();
    }
  });
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = dark;
  ctx.lineWidth = mono ? 2 : 1.5;
  ctx.beginPath();
  ctx.arc(x, ky, t.knob, 0, Math.PI * 2);
  ctx.stroke();
  if (ring) {
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(x, ky, t.knob - 4, 0, Math.PI * 2);
    ctx.stroke();
  }
  // the words beside the knob, toward the screen's middle, with no plate; where that
  // side has no room for them, the other side; where neither has, two lines (the
  // prompt over the distance) on the roomier side, smaller if they must be (width: the
  // canvas's, in the same px), so they never cover the bar or run off the screen.
  // keepOff: a box the page draws over the canvas at the words' height (the tray's ARC
  // and TILT plates, layout.js L.tray) ends that side's room at its edge (QA 2.0: on a
  // phone held upright "TAP ON THE SOLID MARK! · 8 M" ran under the ARC plate)
  const lines = [st.prompt, st.distance].filter(Boolean);
  if (lines.length) {
    const gap = t.band + 10;
    let roomL = x - gap - 8;
    let roomR = width - 8 - (x + gap);
    const reach = t.text * 1.2;
    if (
      keepOff &&
      keepOff.y < ky + reach &&
      keepOff.y + keepOff.height > ky - reach
    ) {
      if (keepOff.x + keepOff.width <= x)
        roomL = Math.min(roomL, x - gap - 8 - (keepOff.x + keepOff.width));
      else if (keepOff.x >= x)
        roomR = Math.min(roomR, keepOff.x - 8 - (x + gap));
    }
    let size = t.text;
    ctx.font = `${size}px ${FONT.display}`;
    const one = ctx.measureText(lines.join(" · ")).width;
    const want = g.tabDir < 0 ? "left" : "right";
    let left;
    let rows;
    if ((want === "left" ? roomL : roomR) >= one) {
      left = want === "left";
      rows = [lines.join(" · ")];
    } else if (Math.max(roomL, roomR) >= one) {
      left = roomL >= one;
      rows = [lines.join(" · ")];
    } else {
      left = roomL > roomR;
      rows = lines;
      const widest = Math.max(...rows.map((r) => ctx.measureText(r).width));
      const room = Math.max(roomL, roomR);
      if (widest > room)
        size = Math.max(13, Math.floor((size * room) / widest));
      ctx.font = `${size}px ${FONT.display}`;
    }
    const tx = left ? x - gap : x + gap;
    const lh = size * 1.15;
    const mid = Math.max(top + 10, Math.min(bottom - 10, ky));
    ctx.textAlign = left ? "right" : "left";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    // the words at full strength on a faded display: a watched turn's WATCH, light on
    // its dark edge like every word here (QA 2026-12-10: faded, on the thrower's team
    // colour, the purple WATCH could not be read on Snow); the header names the team
    ctx.globalAlpha = Math.max(alpha, 0.95);
    rows.forEach((row, i) => {
      const ty = mid + (i - (rows.length - 1) / 2) * lh;
      ctx.strokeStyle = dark;
      ctx.lineWidth = 3.5;
      ctx.strokeText(row, tx, ty);
      ctx.fillStyle = light;
      ctx.fillText(row, tx, ty);
    });
  }
  ctx.restore();
}

// The idle hint for the one throw (the owner, 2026-12-04: "it will be really important
// to give the user a hint, similar to what we did before if no activity is happening"):
// a ghost of the whole gesture on the display, drawn only, never fed to the engine. A
// fingertip comes down beside the bar and pulls the knob to the stripes, lets go, the
// knob swings up at the throw's own tempo, and the fingertip taps as it crosses the
// solid mark; then a rest, and again. `ghostAt(t, st, sweep)` is the pure timeline.
export const ghostTune = {
  in: 0.45, // s: the fingertip comes down
  pull: 1.1, // s: the pull to the middle of the stripes
  hold: 0.45, // s: held there, then let go
  after: 1.0, // s: the tap's ring, the bar still
  rest: 0.9, // s: nothing, before it starts again
  alpha: 0.6, // the ghost display, under the real one's
};

export function ghostLength(st, sweep) {
  const t = ghostTune;
  const back = ((st.powerLo ?? 90) + (st.powerHi ?? 110)) / 2;
  const rel = ((st.releaseLo ?? 50) + (st.releaseHi ?? 70)) / 2;
  return t.in + t.pull + t.hold + (back + rel) / sweep + t.after + t.rest;
}

// The ghost at time t (s, looping): { arm, back, step, finger: 0..1 shown, down: the
// fingertip pressed, tap: 0..1 the tap's ring, alpha }.
export function ghostAt(t, st, sweep, { reduced = false } = {}) {
  const g = ghostTune;
  const back = ((st.powerLo ?? 90) + (st.powerHi ?? 110)) / 2;
  const rel = ((st.releaseLo ?? 50) + (st.releaseHi ?? 70)) / 2;
  const swingT = (back + rel) / sweep;
  const len = ghostLength(st, sweep);
  // reduced motion: one still picture, pulled to the stripes, the words saying the rest
  if (reduced)
    return {
      arm: -back,
      back,
      step: "pull",
      finger: 1,
      down: true,
      tap: 0,
      alpha: 1,
    };
  let u = ((t % len) + len) % len;
  const ease = (p) => p * p * (3 - 2 * p);
  if (u < g.in)
    return {
      arm: 0,
      back: 0,
      step: "pull",
      finger: u / g.in,
      down: false,
      tap: 0,
      alpha: 1,
    };
  u -= g.in;
  if (u < g.pull) {
    const a = back * ease(u / g.pull);
    return {
      arm: -a,
      back: a,
      step: "pull",
      finger: 1,
      down: true,
      tap: 0,
      alpha: 1,
    };
  }
  u -= g.pull;
  if (u < g.hold)
    return {
      arm: -back,
      back,
      step: "let",
      finger: 1,
      down: true,
      tap: 0,
      alpha: 1,
    };
  u -= g.hold;
  if (u < swingT)
    return {
      arm: -back + sweep * u,
      back,
      step: "tap",
      finger: Math.max(0, 1 - u / 0.15),
      down: false,
      tap: 0,
      alpha: 1,
    };
  u -= swingT;
  if (u < g.after)
    return {
      arm: rel,
      back,
      step: "done",
      finger: Math.max(0, 1 - u / g.after),
      down: u < 0.15,
      tap: u / g.after,
      alpha: 1,
    };
  u -= g.after;
  return {
    arm: rel,
    back,
    step: "done",
    finger: 0,
    down: false,
    tap: 0,
    alpha: Math.max(0, 1 - u / 0.3),
  };
}

export const GHOST_WORDS = {
  pull: "PULL DOWN ↓",
  let: "LET GO",
  tap: "TAP ON THE SOLID MARK!",
  done: null,
};

// Draw the ghost: the display as drawHudMeter would at the ghost's arm, fainter, and a
// fingertip beside the knob (touch: `beside` px toward the middle side, as a pull
// summons it; a mouse: on the knob itself).
export function drawThrowGhost(
  ctx,
  g,
  st,
  f,
  { alpha = 1, mono = false, width = Infinity, beside = 0 } = {},
) {
  const a = alpha * f.alpha;
  if (!(a > 0)) return;
  drawThrowHud(
    ctx,
    g,
    {
      ...st,
      arm: f.arm,
      back: f.back,
      phase: f.step === "tap" || f.step === "done" ? "swinging" : "winding",
      prompt: GHOST_WORDS[f.step],
      distance: null,
    },
    { alpha: a * ghostTune.alpha, mono, width },
  );
  const x = g.chanX + g.chanW / 2 + beside;
  // the fingertip stays where the pull left it once it lets go: the tap is anywhere
  const y = armY(g, f.step === "pull" ? f.arm : -f.back);
  ctx.save();
  if (f.tap > 0) {
    ctx.globalAlpha = a * (1 - f.tap) * 0.9;
    ctx.strokeStyle = mono ? "#ffffff" : hudTune.light;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(x, y, 18 + 26 * f.tap, 0, Math.PI * 2);
    ctx.stroke();
  }
  if (f.finger > 0) {
    ctx.globalAlpha = a * f.finger * (mono ? 1 : 0.8);
    ctx.fillStyle = mono ? "#ffffff" : "#f4e4d4";
    ctx.beginPath();
    ctx.arc(x, y, f.down ? 21 : 24, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = a * f.finger * 0.8;
    ctx.strokeStyle = "#000000";
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  ctx.restore();
}
