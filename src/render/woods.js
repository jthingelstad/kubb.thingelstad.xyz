// Camping's woods (src/render/night.js; docs/SCENES.md "Camping"): pines standing
// round the clearing's rim, so that the edge of the clearing reads as the edge of a
// wood and not a cliff. Silhouettes against the stars, a shade lighter than the rim,
// each lit warm on the side facing the campfire, more so the nearer it stands.
//
// Every pine is one path of three tiers and a trunk; all of them are one fill, then
// the firelit halves one more (no canvas shadow, no gradient). A look only, outside
// the field, its variety from the renderer's own hash.
import { campfire } from "./campfire.js";
import { projectPoly } from "./camera.js";
import { PAINTS } from "./palette.js";
import { farToNear, hash, middleDepth, polyPath, standAt } from "./scenery.js";

export const tune = {
  rows: 3, // rows of pines past each side of the rim
  step: 1.7, // m between pines along a row
  rowGap: 2.2, // m between rows
  low: 2.4, // m, a pine's height
  high: 4.2,
  fireReach: 8, // m: past this a pine catches none of the fire's light
  tallest: 200, // frame units (of 240): a nearer pine is not drawn
};

// pine; far, the rows behind, a breath lighter (the haze between); lit, the fire's light
// on a near pine's side. The engine's Camping (src/render/look.js).
export const WOODS = PAINTS.night.woods;

// The pines round a clearing { x0, x1, y0, y1 }, made once a clearing.
const made = new Map();
function pinesOf(C) {
  let out = made.get(C);
  if (out) return out;
  out = [];
  let n = 0;
  for (let r = 0; r < tune.rows; r++) {
    const off = 0.8 + r * tune.rowGap;
    const x0 = C.x0 - off,
      x1 = C.x1 + off,
      y0 = C.y0 - off,
      y1 = C.y1 + off;
    const sides = [
      [x0, y1, x1, y1],
      [x1, y1, x1, y0],
      [x1, y0, x0, y0],
      [x0, y0, x0, y1],
    ];
    for (const [ax, ay, bx, by] of sides) {
      const len = Math.hypot(bx - ax, by - ay);
      const k = Math.ceil(len / tune.step);
      for (let i = 0; i < k; i++) {
        n++;
        const u = (i + 0.3 + hash(n * 7 + 1) * 0.4) / k;
        const j = (hash(n * 11 + 2) - 0.5) * 0.9;
        const nx = by - ay,
          ny = ax - bx; // outward-ish across the side
        const nl = Math.hypot(nx, ny);
        out.push({
          x: ax + (bx - ax) * u + (nx / nl) * j * -1,
          y: ay + (by - ay) * u + (ny / nl) * j * -1,
          h: tune.low + (tune.high - tune.low) * hash(n * 13 + 3) + r * 0.5,
          row: r,
        });
      }
    }
  }
  made.set(C, out);
  return out;
}

// A pine's silhouette into the current path: three tiers and a trunk.
function pinePath(ctx, x, y, s) {
  const tw = s * 0.05;
  ctx.moveTo(x - tw, y);
  ctx.lineTo(x - tw, y - s * 0.16);
  ctx.lineTo(x + tw, y - s * 0.16);
  ctx.lineTo(x + tw, y);
  ctx.closePath();
  for (let i = 0; i < 3; i++) {
    const base = y - s * (0.1 + i * 0.26);
    const top = base - s * 0.44;
    const half = s * (0.3 - i * 0.07);
    ctx.moveTo(x - half, base);
    ctx.lineTo(x, top);
    ctx.lineTo(x + half, base);
    ctx.closePath();
  }
}

// The half of each tier toward the fire (side -1: its left on the screen, 1: right).
function litPath(ctx, x, y, s, side) {
  for (let i = 0; i < 3; i++) {
    const base = y - s * (0.1 + i * 0.26);
    const top = base - s * 0.44;
    const half = s * (0.3 - i * 0.07);
    ctx.moveTo(x, top);
    ctx.lineTo(x + side * half, base);
    ctx.lineTo(x, base);
    ctx.closePath();
  }
}

export function drawWoods(ctx, cam, kx, B, C, scene, time) {
  const nearest = middleDepth(cam);
  const fire = campfire(scene?.pitchFrame, null, time);
  const [fx, fy] = fire.light;
  const fs = fire.light && project2(cam, fx, fy);
  const lit = [];
  // the wood's floor under them, so no sky shows between their feet and the rim
  const W = 0.8 + tune.rows * tune.rowGap;
  ctx.fillStyle = WOODS.pine;
  ctx.beginPath();
  for (const [x0, y0, x1, y1] of [
    [C.x0 - W, C.y1, C.x1 + W, C.y1 + W],
    [C.x0 - W, C.y0 - W, C.x1 + W, C.y0],
    [C.x0 - W, C.y0, C.x0, C.y1],
    [C.x1, C.y0, C.x1 + W, C.y1],
  ]) {
    const q = projectPoly(cam, [x0, x1, x1, x0], [y0, y0, y1, y1], null, 4);
    if (q.length >= 6) polyPath(ctx, q);
  }
  ctx.fill();
  for (const row of [2, 1, 0]) {
    ctx.fillStyle = row === 0 ? WOODS.pine : WOODS.far;
    ctx.beginPath();
    for (const p of farToNear(cam, pinesOf(C))) {
      if (p.row !== row) continue;
      const at = standAt(cam, p.x, p.y, B, nearest, p.h * 0.5);
      if (!at) continue;
      const s = at.s * p.h;
      if (s * kx < 3) continue;
      // a pine taller than the frame (a low watch camera beside the rim, engine
      // 1.13.2) is left out: the rows behind it are the wood, not a wall of one trunk
      if (s > tune.tallest) continue;
      pinePath(ctx, at.x, at.y, s);
      const d = Math.hypot(p.x - fx, p.y - fy);
      if (row === 0 && d < tune.fireReach && fs)
        lit.push([
          at.x,
          at.y,
          s,
          fs[0] < at.x ? -1 : 1,
          1 - d / tune.fireReach,
        ]);
    }
    ctx.fill();
  }
  // the fire's light on the near row, in three strengths (no alpha per pine)
  if (!lit.length) return;
  ctx.fillStyle = WOODS.lit;
  for (const [lo, a] of [
    [0, 0.12],
    [0.33, 0.2],
    [0.66, 0.3],
  ]) {
    ctx.globalAlpha = a;
    ctx.beginPath();
    for (const [x, y, s, side, w] of lit)
      if (w >= lo && w < lo + 0.34) litPath(ctx, x, y, s, side);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

// The fire's place on the screen (x only matters: which side a pine is lit on).
function project2(cam, x, y) {
  const dx = x - cam.px,
    dy = y - cam.py;
  const d = dx * cam.fx + dy * cam.fy - cam.pz * cam.fz;
  if (d < 0.05) return null;
  return [cam.cx + (cam.f / d) * (dx * cam.rx + dy * cam.ry - cam.pz * cam.rz)];
}
