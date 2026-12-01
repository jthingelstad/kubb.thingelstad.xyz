import { NEAR, projectView, viewToFrame } from "./camera.js";
import { solid } from "./world.js";

const WOOD = {
  ink: "#2d211c",
  paper: "#fff0cf",
  wood: "#e3ad72",
  grain: "#8a5537",
  cue: "#f2bd64",
  cocked: "#f2bd64",
  cockedGrain: "#8a5537",
  ribbon: "#ffcf83",
  ribbonEdge: "rgb(48 31 24 / 0.65)",
  trace: "#f8e6c5",
};
const MONO = {
  ink: "#000",
  paper: "#fff",
  wood: "#fff",
  grain: "#000",
  cue: "#fff",
  cocked: "#000",
  cockedGrain: "#fff",
  ribbon: "#fff",
  ribbonEdge: "#000",
  trace: "#000",
};

export const directPaint = (scene) => (scene === "bw" ? MONO : WOOD);

// Pick the front visible standing piece by intersecting its rendered box.
export function directPieceAt(view, cam, items, x, y) {
  const [sx, sy] = viewToFrame(view, x, y);
  const a = (sx - cam.cx) / cam.f;
  const b = -(sy - cam.cy) / cam.f;
  const ray = [
    cam.fx + a * cam.rx + b * cam.ux,
    cam.fy + a * cam.ry + b * cam.uy,
    cam.fz + a * cam.rz + b * cam.uz,
  ];
  let best = Infinity;
  let target = null;
  const dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
  for (const item of items) {
    if (item.toppled || (item.kind !== "kubb" && item.kind !== "king"))
      continue;
    const { axes, h } = solid(item, cam);
    if (Math.abs(axes[2][2]) < 0.9) continue;
    const o = [cam.px - item.x, cam.py - item.y, cam.pz - item.z];
    let lo = NEAR;
    let hi = best;
    for (let i = 0; i < 3; i++) {
      const pos = dot(o, axes[i]);
      const speed = dot(ray, axes[i]);
      if (Math.abs(speed) < 1e-8) {
        if (Math.abs(pos) > h[i]) hi = -Infinity;
        continue;
      }
      const a = (-h[i] - pos) / speed;
      const b = (h[i] - pos) / speed;
      lo = Math.max(lo, Math.min(a, b));
      hi = Math.min(hi, Math.max(a, b));
    }
    if (lo < hi) {
      best = lo;
      target = item;
    }
  }
  return target;
}

function wood(ctx, x, y, kubb, tilt, cocked, paint) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate((tilt * Math.PI) / 180);
  const w = kubb ? 22 : 13;
  const h = kubb ? 31 : 48;
  ctx.fillStyle = cocked ? paint.cocked : paint.wood;
  ctx.strokeStyle = paint.ink;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.roundRect(-w / 2, -h / 2, w, h, kubb ? 2 : 5);
  ctx.fill();
  ctx.stroke();
  ctx.strokeStyle = cocked ? paint.cockedGrain : paint.grain;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(-2, -h / 2 + 6);
  ctx.lineTo(-4, 3);
  ctx.lineTo(-2, h / 2 - 6);
  ctx.stroke();
  ctx.restore();
}

export function directGrip(width, height, side, safe = {}) {
  const margin = Math.min(60, width * 0.14);
  return {
    x:
      side === "left"
        ? Math.max(margin, (safe.left || 0) + 28)
        : width - Math.max(margin, (safe.right || 0) + 28),
    y: height * 0.61,
  };
}

export function drawDirect(ctx, layout, side, kubb, stroke, plan, paint) {
  const { W: width, H: height, safe } = layout;
  const grip = directGrip(width, height, side, safe);
  ctx.save();
  if (!stroke || !plan) {
    ctx.fillStyle = paint.ink;
    ctx.beginPath();
    ctx.roundRect(grip.x - 24, grip.y - 30, 48, 60, 12);
    ctx.fill();
    wood(ctx, grip.x, grip.y, kubb, 0, false, paint);
    ctx.fillStyle = paint.paper;
    ctx.textAlign = "center";
    ctx.font = "700 11px sans-serif";
    ctx.lineWidth = 3;
    ctx.strokeStyle = paint.ink;
    ctx.strokeText("DRAW", grip.x, grip.y + 44);
    ctx.fillText("DRAW", grip.x, grip.y + 44);
    ctx.restore();
    return;
  }

  const x = Math.max(
    25,
    Math.min(width - 25, stroke.x + (side === "left" ? 41 : -41)),
  );
  const yAt = (y) => Math.max(27, Math.min(height - 27, y));
  const releaseY = yAt(plan.releaseY);
  const drawY = yAt(plan.drawY);
  const handY = yAt(plan.handY);
  const rail = x + (side === "left" ? 23 : -23);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.strokeStyle = paint.ink;
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(rail, releaseY);
  ctx.lineTo(rail, drawY);
  ctx.stroke();
  ctx.strokeStyle = paint.paper;
  ctx.lineWidth = 2;
  ctx.stroke();
  const drawnY = yAt(stroke.y + stroke.back.y * stroke.span);
  if (drawnY > yAt(stroke.y)) {
    ctx.beginPath();
    ctx.moveTo(rail, yAt(stroke.y));
    ctx.lineTo(rail, drawnY);
    ctx.strokeStyle = paint.cue;
    ctx.lineWidth = 4;
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(rail - 8, releaseY);
  ctx.lineTo(rail + 8, releaseY);
  ctx.moveTo(rail - 5, drawY);
  ctx.lineTo(rail + 5, drawY);
  ctx.strokeStyle = paint.ink;
  ctx.lineWidth = 8;
  ctx.stroke();
  ctx.strokeStyle = paint.cue;
  ctx.lineWidth = 4;
  ctx.stroke();

  // The stroke lives under the gesture origin; the pitch target stays at its
  // own world coordinate. The rail and wood sit beside the touching hand.
  ctx.strokeStyle = paint.trace;
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (const [i, p] of stroke.trace.entries()) {
    const px = x + p.x * stroke.span;
    const py = yAt(stroke.y + p.y * stroke.span);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.stroke();
  wood(ctx, x, handY, kubb, plan.tilt || 0, plan.armed, paint);
  if (kubb) {
    const { baseRad, radPerTap } = stroke.aim.controls.spin;
    const spinRight = baseRad + plan.spin * radPerTap >= 0;
    const arrow = spinRight ? "↻" : "↺";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = "700 23px sans-serif";
    ctx.lineWidth = 3;
    ctx.strokeStyle = paint.ink;
    ctx.strokeText(arrow, x, handY);
    ctx.fillStyle = paint.paper;
    ctx.fillText(arrow, x, handY);
  }
  ctx.restore();
}

export function drawDirectFlight(ctx, view, cam, points, paint) {
  if (!points) return;
  const projected = points
    .map((p) => projectView(view, cam, ...p))
    .filter(Boolean);
  if (projected.length < 2) return;
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(...projected[0].slice(0, 2));
  for (const [x, y] of projected.slice(1)) ctx.lineTo(x, y);
  ctx.lineWidth = 7;
  ctx.strokeStyle = paint.ribbonEdge;
  ctx.stroke();
  ctx.lineWidth = 3;
  ctx.strokeStyle = paint.ribbon;
  ctx.setLineDash([6, 5]);
  ctx.stroke();
  ctx.setLineDash([]);
  const [x, y] = projected.at(-1);
  // The air ribbon can turn back in screen space as it drops. Point the
  // arrow along the direction on the ground so it still reads forward.
  const start = projectView(view, cam, points[0][0], points[0][1], 0);
  const last = points.at(-1);
  const end = projectView(view, cam, last[0], last[1], 0);
  ctx.translate(x, y);
  ctx.rotate(
    start && end
      ? Math.atan2(end[1] - start[1], end[0] - start[0])
      : -Math.PI / 2,
  );
  ctx.beginPath();
  ctx.moveTo(-8, -5);
  ctx.lineTo(0, 0);
  ctx.lineTo(-8, 5);
  ctx.lineWidth = 7;
  ctx.strokeStyle = paint.ribbonEdge;
  ctx.stroke();
  ctx.lineWidth = 3;
  ctx.strokeStyle = paint.ribbon;
  ctx.stroke();
  ctx.restore();
}

export function drawDirectInkast(ctx, first, rest, paint) {
  if (!first || !rest || Math.hypot(rest.x - first.x, rest.y - first.y) < 24)
    return;
  ctx.save();
  ctx.font = "700 11px sans-serif";
  ctx.textBaseline = "middle";
  for (const [point, label] of [
    [first, "FIRST CONTACT"],
    [rest, "REST"],
  ]) {
    ctx.beginPath();
    ctx.arc(point.x, point.y, 5, 0, 2 * Math.PI);
    ctx.fillStyle = paint.cue;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = paint.ink;
    ctx.stroke();
    ctx.lineWidth = 4;
    ctx.strokeText(label, point.x + 9, point.y);
    ctx.fillStyle = paint.paper;
    ctx.fillText(label, point.x + 9, point.y);
  }
  ctx.restore();
}
