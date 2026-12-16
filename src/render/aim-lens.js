import { drawLensWood } from "./world.js";
import { lookAt } from "./freecam.js";
import { project } from "./camera.js";

// A steep view from the thrower's side. Keep the selected point on the
// ground under the reticle at every distance. Same camera as AimLens.swift.
export function lensCamera({ axes, r }, m) {
  const pitch = (65 * Math.PI) / 180,
    distance = 2;
  const back = distance * Math.cos(pitch);
  return lookAt(
    { f: (2 * r * distance) / 0.45, cx: 0, cy: 0 },
    m.x + back * axes.y,
    m.y - back * axes.x,
    distance * Math.sin(pitch),
    m.x,
    m.y,
    0,
  );
}

export function drawAimLens(ctx, lens, aim, items, alpha, set) {
  const { x, y, r, axes } = lens,
    m = aim.marker,
    cam = lensCamera(lens, m);
  const point = (u, v) =>
    project(
      cam,
      m.x + u * axes.x - v * axes.y,
      m.y + u * axes.y + v * axes.x,
      0,
    );
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.translate(x, y);
  const ring = (radius, color, width) => {
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, 2 * Math.PI);
    ctx.lineWidth = width;
    ctx.strokeStyle = color;
    ctx.stroke();
  };
  ctx.shadowColor = "#10211f88";
  ctx.shadowBlur = 9;
  ctx.shadowOffsetY = 3;
  ring(r, "#1b2926", 7);
  ctx.shadowColor = "transparent";
  ring(r, "#fff4d2", 3);
  ctx.clip();
  const green = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
  green.addColorStop(0, "#498364");
  green.addColorStop(1, "#204f42");
  ctx.fillStyle = green;
  ctx.fillRect(-r, -r, r * 2, r * 2);
  const line = (a, b, c, d, color, width) => {
    ctx.beginPath();
    ctx.moveTo(a, b);
    ctx.lineTo(c, d);
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
  };
  const grid = (a, b) => line(a[0], a[1], b[0], b[1], "#ffffff1c", 1);
  for (let i = -5; i <= 5; i++) {
    const q = i * 0.05;
    grid(point(q, -0.3), point(q, 0.3));
    grid(point(-0.3, q), point(0.3, q));
  }
  drawLensWood(ctx, cam, r, items, set);
  if (aim.thrower) {
    // Direction on the ground plane through the optical centre. The
    // thrower's feet can be behind this close camera.
    const dx = aim.thrower.x - m.x,
      dy = aim.thrower.y - m.y;
    const a = dx * axes.x + dy * axes.y,
      b = (dx * axes.y - dy * axes.x) * -cam.fz;
    const d = Math.hypot(a, b);
    if (d > 0) {
      ctx.setLineDash([4, 4]);
      line((7 * a) / d, (7 * b) / d, (r * a) / d, (r * b) / d, "#fff7be", 2);
      ctx.setLineDash([]);
    }
  }
  for (const [color, width] of [
    ["#142925", 4],
    ["#fffdf1", 2],
  ]) {
    for (const sign of [-1, 1]) {
      line(5 * sign, 0, 15 * sign, 0, color, width);
      line(0, 5 * sign, 0, 15 * sign, color, width);
    }
    ring(5, color, width);
  }
  ctx.restore();
}
