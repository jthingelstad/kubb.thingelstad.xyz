// The timed release (a practice-only trial, 2026-12-03; the throwingwood repository's
// trials/timed-release). Pull length is the power, a forward push starts the swing at a
// fixed tempo, and the moment the finger lifts is the release. Nothing new reaches the
// engine: the stroke becomes the same touch samples a finger on the clock would make
// (session/touch.lua), a clean full flick from the pulled backswing to the arm angle the
// sweep had reached at the lift. So the release's error is the player's timing alone.
//
// Arm degrees as the dial draws them (render/dial.js): 0 at 6 o'clock, the backswing
// negative, the forward swing positive.

export const timedTune = {
  // The sweep through the release, degrees a second, by the person's throw level.
  // Sized in the Gym: 400 lands the reference rows of docs/reference/PLAY.md at timing
  // sds of 25 / 45 / 90 ms; 300 plays easier and 500 harder.
  sweep: { easy: 300, standard: 400, hard: 500 },
  pullPerUnit: 400, // backswing degrees per short screen edge of pull
  maxBack: 175,
  minBack: 20, // a smaller pull cannot start a swing
  // A push: the finger forward by pushUnits (short edges) at pushSpeed (short edges
  // a second) or faster. A slower drift forward only eases the pull.
  pushUnits: 0.035,
  pushSpeed: 0.3,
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
    last: null,
    push: null,
    swingAt: null,
  };
}

export function trackTimed(stroke, y, t) {
  if (stroke.phase !== "pull") return; // the swing runs on its own
  const { pullPerUnit, maxBack, minBack, pushUnits, pushSpeed } = timedTune;
  const back = Math.max(
    0,
    Math.min(maxBack, ((y - stroke.y0) / stroke.unit) * pullPerUnit),
  );
  const prev = stroke.last;
  // samples that share a time (coalesced) keep the state the last speed set
  if (prev && t <= prev.t) {
    if (!stroke.push) stroke.back = back;
  } else {
    stroke.last = { back, t };
    // forward speed, short edges a second; a finger held still sends nothing, so
    // the motion after a pause began at most a frame or two before its first event
    const dt = prev ? Math.min(t - prev.t, 1 / 30) : 1;
    const speed = prev ? (prev.back - back) / pullPerUnit / dt : 0;
    if (speed < pushSpeed) {
      // pulling, holding or easing slowly: the pull follows the finger
      stroke.back = back;
      stroke.push = null;
    } else if (!stroke.push) stroke.push = { back: prev.back, t: t - dt };
  }
  const push = stroke.push;
  if (
    push &&
    (push.back - back) / pullPerUnit >= pushUnits &&
    push.back >= minBack
  ) {
    stroke.phase = "swing";
    stroke.back = push.back;
    stroke.swingAt = push.t; // the swing starts where the push did
  }
}

// The arm at time t: wound back while pulling, then sweeping forward.
export function timedArm(stroke, t) {
  if (stroke.phase !== "swing") return -stroke.back;
  return -stroke.back + stroke.sweep * Math.max(0, t - stroke.swingAt);
}

export const timedLate = (stroke, t) =>
  stroke.phase === "swing" && timedArm(stroke, t) > timedTune.cap;

// The lift: { back, stop } to throw, or { why } when nothing is thrown.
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

// The words over the meter while the stroke is held.
export function timedPrompt(stroke, dial) {
  if (stroke.phase === "swing") return "LET GO ON THE SOLID MARK!";
  if (dial?.powerLo != null && stroke.back >= dial.powerLo) {
    return stroke.back > dial.powerHi + 6 ? "EASE OFF ↑" : "PUSH UP!";
  }
  return "PULL DOWN ↓";
}

export function timedWords(r, off) {
  if (r.why === "pull") return "PUSH UP TO SWING";
  if (r.why === "late") return "TOO LATE: LET GO SOONER";
  if (r.why === "early") return "TOO EARLY";
  if (off == null) return null;
  const ms = Math.round(Math.abs(off));
  return ms < 5 ? "RIGHT ON TIME" : `${ms} MS ${off > 0 ? "LATE" : "EARLY"}`;
}
