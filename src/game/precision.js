// Ground metres per CSS pixel. Match AimDrag.swift. Slow down smoothly
// over the final 15 cm, only when the player slows down too.
export function aimScale(items, m, speed) {
  let nearest = Infinity;
  for (const p of items)
    if ((p.kind === "kubb" || p.kind === "king") && !p.toppled)
      nearest = Math.min(nearest, Math.hypot(m.x - p.x, m.y - p.y));
  const t = Math.max(
    0,
    Math.min(1, Math.max((speed - 80) / 260, (nearest - 0.1) / 0.15)),
  );
  return 0.002 + 0.008 * t * t * (3 - 2 * t);
}

// Same basis for moving the marker and drawing the overhead inset. Freeze
// it on press so the following camera cannot steer the player's drag.
export function aimAxes(cam) {
  const d = Math.hypot(cam.rx, cam.ry);
  return d > 0.2 ? { x: cam.rx / d, y: cam.ry / d } : { x: 1, y: 0 };
}

export function lensPlace(w, h, at, finger, pitch = { x0: 0, x1: w, y1: h }) {
  const r = Math.min(75, (pitch.x1 - pitch.x0) / 5, h / 5);
  const left = pitch.x0 + r + 14,
    right = pitch.x1 - r - 14;
  const top = Math.min(h / 2, r + Math.min(230, h * 0.3)),
    bottom = Math.max(top, Math.min(h - 134, pitch.y1 - 12) - r);
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const x = clamp(at.x, left, right),
    y = clamp(at.y, top, bottom);
  const choices = [
    [x, y - r - 76],
    [x, y + r + 76],
    [left, y],
    [right, y],
    [left, top],
    [right, top],
    [left, bottom],
    [right, bottom],
  ];
  let best,
    high = -Infinity;
  for (const [cx, cy] of choices) {
    const q = clamp(cy, top, bottom);
    const hand = Math.hypot(cx - finger.x, q - finger.y);
    const group = Math.hypot(cx - at.x, q - at.y);
    const score = Math.min(hand - r - 52, group - r - 66, 0) * 10 - group;
    if (score > high) {
      high = score;
      best = { x: cx, y: q, r };
    }
  }
  return best;
}
