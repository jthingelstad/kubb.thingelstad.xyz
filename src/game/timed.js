// The timed release (a practice-only trial, 2026-12-03; the throwingwood repository's
// trials/timed-release). Round 2 (Jamie, 2026-12-04: "pull back for distance and then
// release to start the throw and tap again to release"): the pull is the power, letting
// go starts the swing at a fixed tempo, and a tap is the release. Nothing new reaches
// the engine: the stroke becomes the same touch samples a finger on the clock would make
// (session/touch.lua), a clean full flick from the pulled backswing to the arm angle the
// sweep had reached at the tap. So the release's error is the player's timing alone.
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
  if (stroke.phase !== "swing") return -stroke.back;
  return -stroke.back + stroke.sweep * Math.max(0, t - stroke.swingAt);
}

export const timedLate = (stroke, t) =>
  stroke.phase === "swing" && timedArm(stroke, t) > timedTune.cap;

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

// The words over the meter while the stroke is held or swinging.
export function timedPrompt(stroke, dial) {
  if (stroke.phase === "swing") return "TAP ON THE SOLID MARK!";
  if (dial?.powerLo != null && stroke.back >= dial.powerLo) {
    return stroke.back > dial.powerHi + 6 ? "EASE OFF ↑" : "LET GO TO SWING!";
  }
  return "PULL DOWN ↓";
}

export function timedWords(r, off) {
  if (r.why === "pull") return "PULL FURTHER, THEN LET GO";
  if (r.why === "late") return "TOO LATE: TAP SOONER";
  if (r.why === "early") return "TOO EARLY";
  if (off == null) return null;
  const ms = Math.round(Math.abs(off));
  return ms < 5 ? "RIGHT ON TIME" : `${ms} MS ${off > 0 ? "LATE" : "EARLY"}`;
}
