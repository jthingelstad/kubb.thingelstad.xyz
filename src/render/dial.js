// The clock's box: the Playdate's crank clock (render/hud.lua hud.clock), once the
// web's throw dial. Since web 1.26.0 the timed release is the one throw and the dial
// is no longer drawn; its geometry stays, because the layout gives a screen without
// room for the throw's bar the clock's box instead (layout.js), and a press on that
// box, or beside its ring on a touchscreen, is the pull (game.js down). The linear
// bar keeps the dial's ghost knob and red zone (render/linear.js).
//
// Angles are arm degrees: 0 = 6 o'clock (the arm hanging down), the backswing
// negative and drawn up the left side (-90 = 9 o'clock), the forward swing
// positive up the right (+90 = 3), +-180 = 12.
import { HUD } from "./palette.js";

export const tune = {
  // the last throw's back and stop on the linear bar: a faded ghost of the knob,
  // this much of the knob's size and drawn at this opacity, so it reads as where the
  // last throw went, never as a mark to aim for (a tester, 2026-11-19: "the target
  // dot is in the red")
  ghost: 0.6,
  ghostAlpha: 0.45,
  shadow: 0.06, // the hard drop shadow, of the radius (the layout's room)
  promptH: 0.3, // the prompt plate's height, of the radius (the layout's room)
  grabSlop: 1.25, // a press within this many radii of the centre is on the clock
  // a finger may press beside the ring (touch only: Jamie, 2026-11-19, "be able to
  // touch outside the ring so that you can see where the movement is"): the track
  // runs out to trackOut radii (the layout keeps it on the screen); a touch within
  // touchReach radii is beside the clock.
  trackOut: 1.55,
  touchReach: 2.1,
  endMark: 1.8, // the bands' ink end-marks, of the line width
  fade: 0.5, // a watched turn's meter, at this strength
};

// ---------- geometry (also for input) ----------

// Where the red overpowered zone starts, in backswing degrees: the session's
// fixed overDeg (11 o'clock), or past the power target where the target
// reaches further. The engine's overpower cost counts from the target's far
// edge (throwplan.lua: past = back - powerHi), so red never covers the
// target band (a tester, 2026-11-19: "the target dot is in the red").
// null: no red zone.
export function overFrom(st) {
  if (st.overDeg == null) return null;
  return Number.isFinite(st.powerHi)
    ? Math.max(st.overDeg, st.powerHi)
    : st.overDeg;
}

// The dial's centre and radius in rect: the largest circle that fits with
// room for the prompt plate above it and the shadow.
export function dialGeometry(rect) {
  const pad = Math.min(rect.width, rect.height) * 0.04;
  const promptRoom = 0.42; // of r, above the dial
  const r = Math.max(
    4,
    Math.min(
      (rect.width - 2 * pad) / 2.12,
      (rect.height - 2 * pad) / (2.12 + promptRoom),
    ),
  );
  const cx = rect.x + rect.width / 2;
  const cy = rect.y + rect.height - pad - r * 1.06;
  return { cx, cy, r };
}

// Is a press at (px, py) on the dial?
export function hitTest(g, px, py) {
  return Math.hypot(px - g.cx, py - g.cy) <= g.r * tune.grabSlop;
}

// Is a touch at (px, py) beside the dial: outside the grab of hitTest, out
// to touchReach radii? (The finger track.)
export function trackHit(g, px, py) {
  const d = Math.hypot(px - g.cx, py - g.cy);
  return d > g.r * tune.grabSlop && d <= g.r * tune.touchReach;
}

// The knob's ghost at (x, y), radius kr: its wood and its end-grain pip,
// edged in the stem's brown, never ink. The caller sets the opacity.
export function ghostKnob(ctx, x, y, kr, lw) {
  ctx.fillStyle = HUD.knob;
  ctx.strokeStyle = HUD.hand;
  ctx.lineWidth = Math.max(1, lw * 0.9);
  ctx.beginPath();
  ctx.arc(x, y, kr, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = HUD.hand;
  ctx.beginPath();
  ctx.arc(x, y, Math.max(0.8, kr * 0.22), 0, Math.PI * 2);
  ctx.fill();
}
