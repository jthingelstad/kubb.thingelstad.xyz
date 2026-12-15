// The timed release (a practice-only trial, 2026-12-03; the throwingwood repository's
// trials/timed-release). Round 2 (Jamie, 2026-12-04: "pull back for distance and then
// release to start the throw and tap again to release"): the pull is the power, letting
// go starts the swing at a fixed tempo, and a tap is the release. Nothing new reaches
// the engine: the stroke becomes the same touch samples a finger on the clock would make
// (session/touch.lua), a clean full flick from the pulled backswing to the arm angle the
// sweep had reached at the tap. So the release's error is the player's timing alone.
//
// Round 3, the timed backswing (Jamie, 2026-12-14: "instead of pulling down to set the
// power, the bar will come down and you have to tap to like hit the power... right now
// the problem is you can just every single time dial in power perfectly"): THROW is a
// tap, the ring swings down on its own, a tap sets POWER (lower is a deeper backswing,
// the same as a longer pull), and it swings forward to the RELEASE tap as before
// (beginDescent, powerTap). The tap becomes the samples a pull of that depth makes, so
// the engine is unchanged again. The pull's functions stay for the shared fixture the
// Apple and Playdate tests read until they follow.
//
// Arm degrees as the dial draws them (render/dial.js): 0 at 6 o'clock, the backswing
// negative, the forward swing positive.

export const timedTune = {
  // The sweep through the release, degrees a second: one tempo for every throw level
  // (the owner, 2026-12-04: "One tempo, the band changes"); Easy and Hard differ only in
  // the engine's bars. Sized in the Gym: 400 lands the reference rows of
  // docs/reference/PLAY.md at timing sds of 25 / 45 / 90 ms.
  sweep: { easy: 400, standard: 400, hard: 400 },
  pullPerUnit: 400, // backswing degrees per short screen edge of pull
  maxBack: 175,
  minBack: 20, // a smaller pull lets the piece down instead of swinging
  cap: 180, // the sweep past 12 o'clock: the throw is let down (too late)
  flickDps: 1300, // the synthesized forward stroke: a steady full flick
  hz: 120, // synthesized samples a second
  // The timed power (beginDescent, powerTap): the backswing's own descent from the THROW tap,
  // quick (rush, degrees a second) to slowFrom degrees back, above every distance's
  // stripes, then steady at descent through the stripes to maxBack, where an untapped
  // swing is let down. Sized in the Gym against the pull (docs/CLIENT.md "The throw").
  rush: 360,
  slowFrom: 60,
  descent: 90,
};

export const sweepFor = (level) =>
  timedTune.sweep[level] ?? timedTune.sweep.standard;

export function beginTimed(y, t, unit, level) {
  return {
    y0: y,
    unit,
    t0: t,
    back: 0,
    phase: "pull",
    sweep: sweepFor(level),
    swingAt: null,
  };
}

// THROW: the ring starts down on its own from 6 o'clock at time t.
export function beginDescent(t, level) {
  return {
    mode: "power",
    t0: t,
    back: 0,
    phase: "descent",
    sweep: sweepFor(level),
    swingAt: null,
  };
}

// How far back the descending ring is at time t (degrees), held to maxBack.
export function descentBack(stroke, t) {
  const { rush, slowFrom, descent, maxBack } = timedTune;
  const dt = Math.max(0, t - stroke.t0);
  const quick = slowFrom / rush;
  if (dt <= quick) return rush * dt;
  return Math.min(maxBack, slowFrom + descent * (dt - quick));
}

// The time from THROW to the bottom of the descent (s).
export const descentTime = () =>
  timedTune.slowFrom / timedTune.rush +
  (timedTune.maxBack - timedTune.slowFrom) / timedTune.descent;

// The time from THROW at which the descent is `back` degrees down (s).
export function descentAt(back) {
  const { rush, slowFrom, descent } = timedTune;
  return back <= slowFrom
    ? back / rush
    : slowFrom / rush + (back - slowFrom) / descent;
}

// POWER: the tap's depth is the backswing and the forward swing starts from it at
// once, as letting go of a pull of that depth does. A tap above minBack lets the
// throw down: { why: "early" }; else { back }.
export function powerTap(stroke, t) {
  if (stroke.phase !== "descent") return { why: "pull" };
  const back = descentBack(stroke, t);
  if (back < timedTune.minBack) return { why: "early" };
  stroke.back = back;
  stroke.phase = "swing";
  stroke.swingAt = t;
  return { back };
}

// The pull follows the finger, pausing and easing back allowed.
export function trackTimed(stroke, y) {
  if (stroke.phase !== "pull") return;
  const { pullPerUnit, maxBack } = timedTune;
  stroke.back = Math.max(
    0,
    Math.min(maxBack, ((y - stroke.y0) / stroke.unit) * pullPerUnit),
  );
}

// Letting go of the pull: the swing starts, or a short pull is let down.
export function startTimed(stroke, t) {
  if (stroke.phase !== "pull") return false;
  if (stroke.back < timedTune.minBack) return false;
  stroke.phase = "swing";
  stroke.swingAt = t;
  return true;
}

// The arm at time t: wound back while pulling, then sweeping forward.
export function timedArm(stroke, t) {
  if (stroke.phase === "descent") return -descentBack(stroke, t);
  if (stroke.phase !== "swing") return -stroke.back;
  return -stroke.back + stroke.sweep * Math.max(0, t - stroke.swingAt);
}

// Too late: the forward swing past the cap, or the descent at its bottom untapped
// (the throw is let down; timedLateWhy says which).
export const timedLate = (stroke, t) =>
  (stroke.phase === "swing" && timedArm(stroke, t) > timedTune.cap) ||
  (stroke.phase === "descent" && t - stroke.t0 >= descentTime());

export const timedLateWhy = (stroke) =>
  stroke.phase === "descent" ? "deep" : "late";

// The tap: { back, stop } to throw, or { why } when nothing is thrown.
export function timedRelease(stroke, t) {
  if (stroke.phase !== "swing") return { why: "pull" };
  const stop = timedArm(stroke, t);
  if (stop > timedTune.cap) return { why: "late" };
  if (stop < 1) return { why: "early" };
  return { back: stroke.back, stop };
}

// How far the lift was from the middle of the release bar, in ms (+ late).
export function timedOff(stroke, stop, plan) {
  if (plan?.releaseLo == null || plan?.releaseHi == null) return null;
  const mid = (plan.releaseLo + plan.releaseHi) / 2;
  return ((stop - mid) / stroke.sweep) * 1000;
}

// The touch samples for session/touch.lua (y in short edges, + behind; t in s): down
// at the origin, wound back to the pull and held a moment, then a steady forward
// stroke at flickDps to the release angle, lifted there.
export function timedSamples({ back, stop }) {
  const { flickDps, hz } = timedTune;
  const deg = 600; // session/touch.lua: one short edge is 600 arm degrees
  const out = [
    { phase: "down", x: 0, y: 0, t: 0 },
    { x: 0, y: back / deg, t: 0.3 },
    { x: 0, y: back / deg, t: 0.4 },
  ];
  const travel = back + stop;
  const steps = Math.max(2, Math.ceil((travel / flickDps) * hz));
  for (let i = 1; i <= steps; i++) {
    const arm = -back + (travel * i) / steps;
    out.push({
      phase: i === steps ? "up" : undefined,
      x: 0,
      y: -arm / deg,
      t: 0.4 + (travel * i) / steps / flickDps,
    });
  }
  return out;
}

// The words over the meter while the stroke runs: the design's labels, one word each
// (the timed backswing; a pull's stroke, the Apple apps' until they follow, keeps its
// old words).
export function timedPrompt(stroke, dial) {
  if (stroke.mode === "power")
    return stroke.phase === "descent"
      ? "TAP IN THE STRIPES!"
      : "TAP ON THE SOLID MARK!";
  if (stroke.phase === "swing") return "TAP ON THE SOLID MARK!";
  if (dial?.powerLo != null && stroke.back >= dial.powerLo) {
    return stroke.back > dial.powerHi + 6 ? "EASE OFF ↑" : "LET GO TO SWING!";
  }
  return "PULL DOWN ↓";
}

export function timedWords(r, off) {
  if (r.why === "pull") return "PULL FURTHER, THEN LET GO";
  if (r.why === "late") return "TOO LATE: TAP SOONER";
  if (r.why === "deep") return "TAP IN THE STRIPES";
  if (r.why === "early") return "TOO EARLY";
  if (off == null) return null;
  const ms = Math.round(Math.abs(off));
  return ms < 5 ? "RIGHT ON TIME" : `${ms} MS ${off > 0 ? "LATE" : "EARLY"}`;
}
