export const throwControl = (value) =>
  value === "linear" || value === "direct" ? value : "clock";

// A Direct gesture uses the screen's short edge as its unit, with a ceiling
// for large desktop windows. Coordinates stay relative to the first contact.
export const NORMAL_FINISH = 0.065;
const ARM_DRAW = 0.055;
const BACK_PER_UNIT = 400;
const MAX_BACK = 160;
const FINISH_SLOP = 0.015;
const HEADING_SPAN = 0.055;
const RAD_TO_DEG = 180 / Math.PI;
const MIN_SAMPLE_STEP = 1 / 240;
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const trim = (n, slop) => Math.sign(n) * Math.max(0, Math.abs(n) - slop);

export function beginDirect(x, y, t, width, height, aim, fixedTarget) {
  const span = clamp(Math.min(width, height), 320, 700);
  return {
    x,
    y,
    span,
    aim,
    fixedTarget,
    trace: [{ x: 0, y: 0, t }],
    back: { x: 0, y: 0, t },
    path: [{ x: 0, y: 0, t }],
    forwardAt: t,
    sampleTime: t,
    speed: 0,
  };
}

// Interpolate by forward travel. The two heading windows cover equal physical
// distances, even when events bunch up or the player accelerates through them.
function atTravel(path, y) {
  for (let i = path.length - 1; i > 0; i--) {
    const a = path[i - 1];
    const b = path[i];
    if (a.y < y) continue;
    const f = (a.y - y) / (a.y - b.y);
    return { x: a.x + f * (b.x - a.x), t: a.t + f * (b.t - a.t) };
  }
  return path[0];
}

export function trackDirect(stroke, x, y, t) {
  const p = {
    x: (x - stroke.x) / stroke.span,
    y: (y - stroke.y) / stroke.span,
    t,
  };
  const { back, path } = stroke;
  const last = path.at(-1);
  const hand = stroke.hand ?? last;
  if (t < stroke.sampleTime) return;
  if (t === stroke.sampleTime && p.x === hand.x && p.y === hand.y) return;
  // Coalesced positions can share a coarse timestamp. Keep their order and
  // the dispatched endpoint, while ignoring a truly duplicate position.
  stroke.sampleTime = t;
  if (p.t <= hand.t) p.t = hand.t + MIN_SAMPLE_STEP;
  if (p.y >= back.y) {
    stroke.back = p;
    path.splice(0, path.length, p);
    stroke.speed = 0;
  } else if (p.y < last.y - 0.001) {
    path.push(p);
    const distance = Math.min(HEADING_SPAN, back.y - p.y);
    const a = atTravel(path, p.y + distance);
    // A route after a pause at the bottom starts with its actual forward
    // travel. The idle time is outside the speed window by the release.
    stroke.speed = distance / Math.max(0.008, p.t - a.t);
    stroke.forwardAt = p.t;
  }
  stroke.hand = p;
  if (
    Math.hypot(p.x - stroke.trace.at(-1).x, p.y - stroke.trace.at(-1).y) >=
    0.003
  ) {
    stroke.trace.push(p);
    if (stroke.trace.length > 96) stroke.trace.shift();
  }
}

export function directPlan(stroke) {
  const { aim, path, back, span } = stroke;
  const p = path.at(-1);
  const arc = aim.controls.arc;
  const tilt = aim.controls.tilt;
  const spin = aim.controls.spin;
  const travel = back.y - p.y;
  const near = atTravel(path, p.y + Math.min(HEADING_SPAN, travel));
  const far = atTravel(path, p.y + Math.min(2 * HEADING_SPAN, travel));
  const late =
    travel >= HEADING_SPAN
      ? Math.atan2(p.x - near.x, HEADING_SPAN) * RAD_TO_DEG
      : 0;
  const early = Math.atan2(near.x - far.x, HEADING_SPAN) * RAD_TO_DEG;
  const bulkTravel = travel - HEADING_SPAN;
  const bulk =
    bulkTravel >= 0.08
      ? Math.atan2(near.x - back.x, bulkTravel) * RAD_TO_DEG
      : 0;
  const heading = stroke.fixedTarget ? 0 : clamp(trim(bulk, 7) * 0.5, -12, 12);
  return {
    heading,
    armed: back.y >= ARM_DRAW,
    back: clamp(back.y * BACK_PER_UNIT, 30, MAX_BACK),
    stop: clamp(
      arc.value + clamp(trim(-p.y - NORMAL_FINISH, FINISH_SLOP) * 340, -40, 40),
      arc.min,
      arc.max,
    ),
    tilt: tilt && clamp(tilt.value + trim(late - bulk, 5), tilt.min, tilt.max),
    spin:
      spin &&
      clamp(
        spin.value +
          (travel >= 2 * HEADING_SPAN
            ? (trim(late - early, 8) / 27) * spin.max
            : 0),
        spin.min,
        spin.max,
      ),
    // Tick positions on the guide, in physical coordinates.
    releaseY: stroke.y - NORMAL_FINISH * span,
    drawY:
      stroke.y + (Math.min(MAX_BACK, aim.plan.back) / BACK_PER_UNIT) * span,
    handY: stroke.y + (stroke.hand?.y ?? 0) * span,
  };
}

export function directRelease(stroke, t) {
  const hand = stroke.hand;
  const p = stroke.path.at(-1);
  if (
    !hand ||
    stroke.back.y < ARM_DRAW ||
    hand.y > p.y + 0.025 ||
    stroke.back.y - p.y < Math.max(0.06, stroke.back.y * 0.6) ||
    t - stroke.forwardAt > 0.16 ||
    stroke.speed < 0.3
  )
    return null;
  return directPlan(stroke);
}

// Feed the supported session's touch input once. Preserve the measured
// longitudinal shape, with one timing scale that bounds the engine flick.
// Lateral input is already represented in the aim and plan controls.
export function directSamples(stroke, { back, stop }) {
  const path = stroke.path;
  const end = path.at(-1);
  const first = path[0];
  const distance = first.y - end.y;
  const arm = back + Math.max(1, stop);
  const degreesPerUnit = arm / distance;
  const targetDps = 998 + 202 * clamp((stroke.speed - 0.3) / 1.2, 0, 1);
  let peak = 0;
  for (const p of path.slice(1)) {
    const span = Math.min(0.03, first.y - p.y);
    const before = atTravel(path, p.y + span);
    peak = Math.max(
      peak,
      (span * degreesPerUnit) / Math.max(0.008, p.t - before.t),
    );
  }
  const scale = clamp(peak / targetDps, 0.08, 6);
  return [
    { phase: "down", x: 0, y: 0, t: 0 },
    ...path.map((p, i) => ({
      phase: i === path.length - 1 ? "up" : undefined,
      x: 0,
      // The pinned touch input maps one short-edge unit to 600 degrees.
      y: (back - (first.y - p.y) * degreesPerUnit) / 600,
      t: 0.25 + (p.t - first.t) * scale,
    })),
  ];
}

export function directTarget({ aim }, heading) {
  const { x, y } = aim.thrower;
  const dx = aim.marker.x - x;
  const dy = aim.marker.y - y;
  const a = heading / RAD_TO_DEG;
  return {
    x: x + dx * Math.cos(a) + dy * Math.sin(a),
    y: y + dy * Math.cos(a) - dx * Math.sin(a),
  };
}

// Approximate carry relative to the session's own planned flight. Width and
// height change with draw and arc. This indicates flight, before collision.
export function directFlight(stroke, plan) {
  const { aim } = stroke;
  if (!aim.arc?.length || stroke.back.y < 0.006) return null;
  const points = aim.arc.map((p) => (Array.isArray(p) ? p : [p.x, p.y, p.z]));
  const [x, y, z] = points[0];
  const endZ = points.at(-1)[2];
  // Relative carry from the pinned arm's two reach anchors, at its
  // reference loft. Use full flick while drawing, then the measured share.
  const carry = (back) => {
    const u = Math.max(0, back - 30);
    return u / 45 + (u * u) / 1350;
  };
  const flick =
    stroke.speed > 0.3
      ? 0.82 + 0.18 * clamp((stroke.speed - 0.3) / 1.2, 0, 1)
      : 1;
  const reach = clamp(
    (carry(stroke.back.y * BACK_PER_UNIT) /
      Math.max(0.05, carry(aim.plan.back))) *
      flick ** 2,
    0.03,
    2.2,
  );
  const height = clamp(1 + (plan.stop - aim.controls.arc.value) / 48, 0.25, 2);
  const a = plan.heading / RAD_TO_DEG;
  return points.map(([px, py, pz], i) => {
    const dx = px - x;
    const dy = py - y;
    const lineZ = z + ((endZ - z) * i) / (points.length - 1);
    return [
      x + (dx * Math.cos(a) + dy * Math.sin(a)) * reach,
      y + (dy * Math.cos(a) - dx * Math.sin(a)) * reach,
      lineZ + (pz - lineZ) * height * reach,
    ];
  });
}

// The engine keeps the action's spin in the snapshot. This browser remembers
// the player's neutral against that exact checked head, for reconnect and reload.
const DIRECT_HEADS = "directHeads";
function directHeads(prefs) {
  const recent = prefs.get(DIRECT_HEADS, []);
  return Array.isArray(recent) ? recent : [];
}

export function readDirectNeutral(prefs, hash) {
  return (
    directHeads(prefs).find((entry) => entry?.hash === hash)?.neutral ?? null
  );
}

export function keepDirectNeutral(prefs, hash, neutral) {
  const recent = directHeads(prefs).filter((entry) => entry?.hash !== hash);
  prefs.set(DIRECT_HEADS, [{ hash, neutral }, ...recent.slice(0, 7)]);
}
