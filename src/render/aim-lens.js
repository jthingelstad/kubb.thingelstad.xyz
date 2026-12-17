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

// Point at the last obstruction. Keep the warning inside the glass and
// clear of the crosshair, even when the wood is outside the crop.
export function blockerPoint(cam, marker, radius) {
  const b = marker.blocker;
  if (!b) return null;
  const p = project(cam, b.x, b.y, 0);
  if (!p) return null;
  const d = Math.hypot(p[0], p[1]);
  if (d < 0.001) return [0, 27];
  const scale = Math.min(radius - 14, Math.max(27, d)) / d;
  return [p[0] * scale, p[1] * scale];
}

export function drawAimLens(ctx, lens, aim, items, alpha, set, geometry) {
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
  drawLensWood(ctx, cam, r, items, set, geometry);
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
  const warning = blockerPoint(cam, m, r);
  if (warning) {
    ctx.save();
    ctx.translate(...warning);
    ctx.beginPath();
    ctx.arc(0, 0, 10, 0, 2 * Math.PI);
    ctx.fillStyle = "#ffbd42";
    ctx.fill();
    ring(10, "#20211c", 2);
    line(0, -6, 0, 1, "#20211c", 3);
    ctx.beginPath();
    ctx.arc(0, 5, 1.7, 0, 2 * Math.PI);
    ctx.fillStyle = "#20211c";
    ctx.fill();
    ctx.restore();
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
