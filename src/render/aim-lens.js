import { solid, hull, DEFAULT_STAKES } from "./world.js";

// Draw the actual footprints at a fixed scale. The centre is the player's
// aim, never a predicted hit. No second camera or readback from the canvas.
export function drawAimLens(ctx, lens, aim, items, alpha) {
  const { x, y, r, axes } = lens,
    m = aim.marker,
    k = (2 * r) / 0.35;
  const point = (u, v) => [
    k * ((u - m.x) * axes.x + (v - m.y) * axes.y),
    k * ((u - m.x) * axes.y - (v - m.y) * axes.x),
  ];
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
  for (let i = -3; i <= 3; i++) {
    const q = i * k * 0.05;
    line(q, -r, q, r, "#ffffff1c", 1);
    line(-r, q, r, q, "#ffffff1c", 1);
  }
  const all = items.some((p) => p.kind === "stake")
    ? items
    : items.concat(DEFAULT_STAKES);
  ctx.lineJoin = "round";
  for (const p of all) {
    if (Math.hypot(p.x - m.x, p.y - m.y) > 0.36) continue;
    const { W } = solid(p),
      pts = [];
    for (let i = 0; i < 24; i += 3) pts.push(...point(W[i], W[i + 1]));
    const outline = hull(pts);
    ctx.beginPath();
    for (const i of outline) ctx.lineTo(pts[2 * i], pts[2 * i + 1]);
    ctx.closePath();
    ctx.fillStyle =
      p.kind === "stake"
        ? "#ef6246"
        : p.kind === "king"
          ? "#ffb344"
          : p.toppled || p.kind === "baton"
            ? "#c09264"
            : "#ffe0a0";
    ctx.fill();
    ctx.strokeStyle = "#222720";
    ctx.lineWidth = 1.8;
    ctx.stroke();
    if (p.kind === "king") {
      const [u, v] = point(p.x, p.y);
      ctx.fillStyle = "#382315";
      ctx.textAlign = "center";
      ctx.font = "bold 15px sans-serif";
      ctx.fillText("K", u, v + 5);
    }
  }
  if (aim.thrower) {
    const [a, b] = point(aim.thrower.x, aim.thrower.y);
    const d = Math.hypot(a, b);
    if (d > 7) {
      ctx.setLineDash([4, 4]);
      line((7 * a) / d, (7 * b) / d, a, b, "#fff7be", 2);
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
