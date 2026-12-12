// The linear meter: the throw dial unrolled into a straight track. Since web 1.26.0
// the timed release is the one throw: its heads-up display (render/throw-hud.js) is
// drawn on this geometry and the layout sizes the bar's box from it (layout.js). The
// meter's own drawing went in web 3.0.13: HOW TO THROW, its last user, draws the
// heads-up display too (src/ui/howto.js).
//
// The clock's 6 is the middle of the track, the knob's home. The backswing
// (the clock's left side) runs down from it, toward the player; the forward
// swing (the right side) runs up, toward the target. One scale both ways:
// the flick's speed is degrees a second on either meter.
//
// The body is two columns in one ink frame: the lane on the left carries the
// targets and the live peak (the dial's ring), and the channel on the
// right carries the knob and the last throw's ghosts, so the knob and the
// finger on it never hide a target. The body is the whole height of its box: the prompt
// is beside it, not above, because the track's length is the meter's room.
//
// st is the dial's state (render/dial.js), its distance, prompt colours and
// fade included. The power band is striped and the release band solid, both
// with ink end-marks (the 1.0 design, "Meter"), as on the clock.

export const tune = {
  range: 180, // degrees each way: the ends are 12 o'clock
  bodyMax: 88, // px: the body is never wider than this
  lane: 0.3, // the lane's width, of the body's
  knob: 0.4, // the knob's radius, of the channel's width
  frame: 0.07, // the ink frame, of the body's width (the dial's is as heavy)
  shadow: 0.075, // the hard drop shadow, of the body's width
  corner: 0.12, // the body's corner radius, of its width
  endPad: 0.02, // past the knob at either end, inside the frame, of the width
  slot: 0.17, // the slot the knob runs in, of the channel's width
  tick: 0.2, // an hour's tick, of the channel's width
  tickLong: 0.36, // 6, 3, 9 and 12
  dot: 0.26, // the live peak's dot, of the lane's width
  // the last throw's back and stop are ghosts of the knob in the channel, at
  // the clock's size and opacity (dial.js tune.ghost, ghostAlpha)
  hub: 0.95, // home's hub, of the slot's width
  promptH: 0.3, // the prompt plate's height, of the body's width
  promptMin: 18,
  grabTouch: 46, // px up or down from the knob that a finger grabs it
  grabMouse: 34,
  // px: a track shorter than this is cramped (the straight trial of 2026-11
  // had 300 for the whole swing and was), so the clock is used instead
  minTravel: 320,
  // px: the shortest track on a wide screen (a phone on its side). The
  // player's choice of meter holds when the phone turns (Jamie, 2026-11-19:
  // "Bug: On iPhone if I turn on linear and then rotate it goes back to the
  // circular swing."), so there the box takes the whole safe height at its
  // edge (layout.js linearBox) and the swing spans it, unlike the 2026-11-18
  // trial's 300 in a corner. 844 x 390 gives 301. A shorter screen may have
  // a shorter track (Jamie, 2026-11-20: "Yes lower the linear track for that
  // one. It doesn't have to be same size for all. Diff phone size can change
  // it."): a 6.1-inch iPhone in Safari with its bars showing gives 230 to 233,
  // the mini 215 to 217; under 210 (a canvas under 299 px high with no
  // insets) it is the clock. Lower than the iPhone app's 260 pt, which every
  // iPhone on its side clears there (265 at the least). The stroke needs
  // nothing else: the arm is degrees (scale is px a degree), so the flick's
  // speed, the bands, the coach and the nudge all follow the track.
  wideMinTravel: 210,
  // px past the body's outer edge that a finger still grabs the knob on a
  // wide touchscreen, where only the knob's channel grabs (knobHit)
  chanOuter: 6,
  tabAllow: 7,
};

// ---------- geometry (also for input) ----------

// The body and the track in rect. yF and yB are the forward and the back
// end (arm +range and -range), y0 the knob's home; scale is px a degree.
// side is the screen edge the meter sits at (MENU, Side): the body is
// mirrored so the lane (laneLeft..divX) is always toward the screen's
// centre and the channel (chanX..chanX + chanW) toward its edge, and the
// prompt tab hangs toward the centre (tabDir -1: to the body's left).
export function linearGeometry(rect, side = "right") {
  const w = Math.min(tune.bodyMax, rect.width * 0.92);
  const sh = w * tune.shadow;
  const fr = Math.max(1.5, w * tune.frame);
  const onLeft = side === "left";
  // the hard shadow falls right and down: on the left edge the body starts
  // at the box's edge, on the right it stops short of it by the shadow
  const right = onLeft ? rect.x + w : rect.x + rect.width - sh;
  const left = right - w;
  const laneW = w * tune.lane;
  const chanW = w - laneW;
  const laneLeft = onLeft ? right - laneW : left;
  const chanX = onLeft ? left : left + laneW;
  const divX = onLeft ? laneLeft : chanX;
  const kr = chanW * tune.knob;
  const promptH = Math.max(tune.promptMin, w * tune.promptH);
  const top = rect.y;
  const bottom = rect.y + rect.height - sh;
  // the knob at either end just meets the frame
  const cap = kr + fr + w * tune.endPad;
  const yF = top + cap;
  const yB = bottom - cap;
  return {
    side: onLeft ? "left" : "right",
    left,
    right,
    top,
    bottom,
    w,
    sh,
    fr,
    laneW,
    laneLeft,
    chanX,
    chanW,
    divX,
    tabDir: onLeft ? 1 : -1,
    cx: chanX + chanW / 2,
    laneX: laneLeft + laneW / 2,
    kr,
    promptH,
    yF,
    yB,
    y0: (yF + yB) / 2,
    travel: Math.max(0, yB - yF),
    scale: Math.max(0.01, (yB - yF) / (2 * tune.range)),
  };
}

// The y of an arm angle (degrees).
export function armY(g, arm) {
  return g.y0 - arm * g.scale;
}

// Is a press at (px, py) on the knob at its home? `reach` is how far up or
// down from it counts (tune.grabTouch, tune.grabMouse). Across the body, or
// with `channel` (a finger on a wide screen) across the knob's channel only
// and chanOuter px past the body's outer edge: the lane beside it stands over
// the far baseline's outer kubb there, and a press in it is throw zone (a tap
// aims, a drag strokes).
export function knobHit(g, px, py, reach, channel = false) {
  if (Math.abs(py - g.y0) > reach) return false;
  if (!channel) return px >= g.left - 6 && px <= g.right + 6;
  const lo = g.chanX - (g.side === "left" ? tune.chanOuter : 0);
  const hi = g.chanX + g.chanW + (g.side === "right" ? tune.chanOuter : 0);
  return px >= lo && px <= hi;
}

// The prompt tab's rect at the knob's home, as wide as its longest words
// could make it with the distance tab beside it (tabAllow of its heights: the
// nudge's 5 and the distance's 2), its shadow included: what the coach line,
// the tray and the minimap keep clear of.
export function tabRect(g) {
  const w = g.promptH * tune.tabAllow;
  return {
    x: g.tabDir < 0 ? g.left - w : g.right + g.sh,
    y: g.y0 - g.promptH / 2,
    width: w,
    height: g.promptH + g.sh,
  };
}

// Is it anywhere on the meter's body? (The body keeps a press from the
// pitch behind it.)
export function bodyHit(g, px, py) {
  return px >= g.left - 6 && px <= g.right + 6 && py >= g.top && py <= g.bottom;
}
