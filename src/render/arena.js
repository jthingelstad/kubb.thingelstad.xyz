// Techno's arena (src/render/neon.js; docs/SCENES.md "Techno"): what stands round the
// grid so that it reads as a place, not a loading screen. A wireframe ridge of low
// mountains on the horizon, magenta fading to blue; a low wall of light round the
// field, red along Team A's half and blue along Team B's, with a pylon of light at
// each corner; and light trails running out along the far grid lines.
//
// All of it is light: lines drawn twice, wide and faint under thin and bright, added
// with "lighter" (never a canvas shadow blur, which costs a slow canvas a frame). A
// look only, standing outside the field, its variety from the renderer's own hash.
// prefers-reduced-motion: the pylons' rings are still and no trails run.
import { project, projectPoly, projectSegment } from "./camera.js";
import { hash, horizon, middleDepth, polyPath } from "./scenery.js";
import { PAINTS } from "./palette.js";

export const tune = {
  // the ridge: a ring of mountains round the pitch's middle
  ridgeR: 260, // m
  ridgeN: 120, // points round it
  ridgeLow: 3, // m
  ridgeHigh: 15,
  // the wall round the field (m): its corners, its height
  wall: { x: 6.5, y0: -4.5, y1: 12.5, h: 0.42 },
  pylonH: 3.4,
  wallNear: 3, // m: the wall's pieces nearer the camera are left out (it is low,
  // so unlike the other scenery it may stand nearer than the pitch's middle)
  pulse: 2.4, // s, a pylon's floor ring
  trailSpeed: 14, // m/s
  trailLen: 5, // m
};

// red, blue (the wall along each half), ridgeTop, ridgeLow, ridgeFill, trails. The
// engine's Techno (src/render/look.js).
export const ARENA = PAINTS.neon.arena;

const rgba = (hex, a) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
};

// ---------- the ridge ----------

// The ridge's points round the ring: x, y and its height, made once. The heights are
// a few waves of whole periods round the ring (so it closes) and a peak here and there.
const RIDGE = (() => {
  const N = tune.ridgeN,
    R = tune.ridgeR;
  const out = [];
  const waves = [2, 5, 9, 14].map((k, i) => ({
    k,
    ph: hash(i * 7 + 3) * Math.PI * 2,
    a: [0.38, 0.27, 0.2, 0.12][i],
  }));
  for (let i = 0; i < N; i++) {
    const th = (i / N) * Math.PI * 2;
    let v = 0.5;
    for (const w of waves) v += w.a * Math.sin(w.k * th + w.ph) * 0.5;
    if (hash(i * 13 + 1) > 0.9) v += 0.25;
    v = Math.max(0, Math.min(1, v));
    out.push({
      x: Math.sin(th) * R,
      y: 4 + Math.cos(th) * R,
      z: tune.ridgeLow + (tune.ridgeHigh - tune.ridgeLow) * v,
    });
  }
  return out;
})();

function strokeTwice(ctx, kx, color, draw, wide = 3.2, thin = 1) {
  ctx.strokeStyle = color;
  ctx.globalAlpha = 0.22;
  ctx.lineWidth = wide / kx;
  ctx.beginPath();
  draw();
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.lineWidth = thin / kx;
  ctx.beginPath();
  draw();
  ctx.stroke();
}

function seg(ctx, cam, a, b) {
  const s = projectSegment(cam, a[0], a[1], a[2], b[0], b[1], b[2]);
  if (!s) return;
  ctx.moveTo(s[0], s[1]);
  ctx.lineTo(s[2], s[3]);
}

// The ridge, before the floor: a dark body (so the stars of nothing behind it are
// hidden) and its wireframe, the crest brightest.
export function drawRidge(ctx, cam, kx, B) {
  const hz = horizon(cam);
  if (!hz || hz.y < B.top - 2) return;
  const N = RIDGE.length;
  const front = (p) =>
    (p.x - cam.px) * cam.fx +
      (p.y - cam.py) * cam.fy +
      (p.z - cam.pz) * cam.fz >
    1;
  // the body
  ctx.fillStyle = ARENA.ridgeFill;
  ctx.beginPath();
  const xs = [0, 0, 0, 0],
    ys = [0, 0, 0, 0],
    zs = [0, 0, 0, 0];
  for (let i = 0; i < N; i++) {
    const a = RIDGE[i],
      b = RIDGE[(i + 1) % N];
    if (!front(a) && !front(b)) continue;
    xs[0] = a.x;
    ys[0] = a.y;
    zs[0] = a.z;
    xs[1] = b.x;
    ys[1] = b.y;
    zs[1] = b.z;
    xs[2] = b.x;
    ys[2] = b.y;
    zs[2] = -2;
    xs[3] = a.x;
    ys[3] = a.y;
    zs[3] = -2;
    const p = projectPoly(cam, xs, ys, zs, 4);
    if (p.length >= 6) polyPath(ctx, p);
  }
  ctx.fill();
  // the wire: the crest, a contour at half height and the lines between them
  const H = B.bottom - B.top;
  const g = ctx.createLinearGradient(0, hz.y - H * 0.14, 0, hz.y);
  g.addColorStop(0, ARENA.ridgeTop);
  g.addColorStop(1, ARENA.ridgeLow);
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  const P = (p, u) => [p.x, p.y, p.z * u];
  strokeTwice(ctx, kx, g, () => {
    for (let i = 0; i < N; i++) {
      const a = RIDGE[i],
        b = RIDGE[(i + 1) % N];
      if (!front(a) && !front(b)) continue;
      seg(ctx, cam, P(a, 1), P(b, 1));
    }
  });
  ctx.globalAlpha = 1;
  const wire = () => {
    for (let i = 0; i < N; i++) {
      const a = RIDGE[i],
        b = RIDGE[(i + 1) % N];
      if (!front(a) && !front(b)) continue;
      seg(ctx, cam, P(a, 0.5), P(b, 0.5));
      seg(ctx, cam, P(a, 0.5), P(b, 1));
      seg(ctx, cam, P(a, 0.5), P(b, 0));
      if (i % 2 === 0) seg(ctx, cam, P(a, 0), P(a, 1));
    }
  };
  ctx.strokeStyle = g;
  ctx.globalAlpha = 0.45;
  ctx.lineWidth = 0.8 / kx;
  ctx.beginPath();
  wire();
  ctx.stroke();
  ctx.restore();
}

// ---------- the wall, the pylons and the trails ----------

// The wall's pieces, a metre long, round the field: [x0, y0, x1, y1], made once.
const WALL = (() => {
  const { x, y0, y1 } = tune.wall;
  const out = [];
  const run = (ax, ay, bx, by) => {
    const n = Math.ceil(Math.hypot(bx - ax, by - ay));
    for (let i = 0; i < n; i++)
      out.push([
        ax + ((bx - ax) * i) / n,
        ay + ((by - ay) * i) / n,
        ax + ((bx - ax) * (i + 1)) / n,
        ay + ((by - ay) * (i + 1)) / n,
      ]);
  };
  run(-x, y0, x, y0);
  run(x, y0, x, y1);
  run(x, y1, -x, y1);
  run(-x, y1, -x, y0);
  return out;
})();

const PYLONS = [
  [-tune.wall.x, tune.wall.y0],
  [tune.wall.x, tune.wall.y0],
  [tune.wall.x, tune.wall.y1],
  [-tune.wall.x, tune.wall.y1],
];

// The trails: lines of the long grid (every 4 m) a light runs out along.
const TRAILS = (() => {
  const out = [];
  for (let i = 0; i < 8; i++) {
    const across = i % 2 === 0;
    const v = across ? 20 + 4 * Math.floor(hash(i * 3 + 1) * 6) : 0;
    const u = across
      ? 0
      : (hash(i * 5 + 2) < 0.5 ? -1 : 1) *
        (12 + 4 * Math.floor(hash(i * 7) * 4));
    out.push({
      across,
      at: across ? v : u,
      from: across ? -60 : 14,
      len: across ? 120 : 60,
      dir: hash(i * 11 + 4) < 0.5 ? 1 : -1,
      off: hash(i * 17 + 5),
      speed: tune.trailSpeed * (0.7 + hash(i * 19 + 6) * 0.6),
      color: ARENA.trails[i % ARENA.trails.length],
    });
  }
  return out;
})();

const ring = (cx, cy, z, r, n = 16) => {
  const xs = [],
    ys = [],
    zs = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    xs.push(cx + Math.cos(a) * r);
    ys.push(cy + Math.sin(a) * r);
    zs.push(z);
  }
  return [xs, ys, zs];
};

function ringPath(ctx, cam, cx, cy, z, r) {
  const [xs, ys, zs] = ring(cx, cy, z, r);
  const p = projectPoly(cam, xs, ys, zs, xs.length);
  if (p.length >= 6) polyPath(ctx, p);
}

const nearOf = (cam, x, y) =>
  (x - cam.px) * cam.fx + (y - cam.py) * cam.fy - cam.pz * cam.fz;

export function drawArena(ctx, cam, kx, B, scene, reduced) {
  const nearest = middleDepth(cam);
  const t = reduced ? 0 : scene?.time || 0;
  // the near half is the thrower's side: Team A's red, unless the frame is B's
  const turned = scene?.pitchFrame === "B";
  const colorOf = (y) => (y < 4 !== turned ? ARENA.red : ARENA.blue);
  const h = tune.wall.h;
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  // the trails on the far grid, under everything else
  if (!reduced) {
    for (const tr of TRAILS) {
      const run = (tr.off * tr.len + t * tr.speed) % tr.len;
      const head = tr.dir > 0 ? tr.from + run : tr.from + tr.len - run;
      ctx.strokeStyle = tr.color;
      for (let k = 0; k < 3; k++) {
        const a = head - tr.dir * k * (tune.trailLen / 3),
          b = head - tr.dir * (k + 1) * (tune.trailLen / 3);
        const s = tr.across
          ? projectSegment(cam, a, tr.at, 0, b, tr.at, 0)
          : projectSegment(cam, tr.at, a, 0, tr.at, b, 0);
        if (!s) continue;
        ctx.globalAlpha = 0.85 - k * 0.28;
        ctx.lineWidth = 1.6 / kx;
        ctx.beginPath();
        ctx.moveTo(s[0], s[1]);
        ctx.lineTo(s[2], s[3]);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  }

  // the wall: a faint pane, its foot and its top line
  for (const color of [ARENA.red, ARENA.blue]) {
    const pieces = WALL.filter(
      ([x0, y0, x1, y1]) =>
        colorOf((y0 + y1) / 2) === color &&
        nearOf(cam, (x0 + x1) / 2, (y0 + y1) / 2) >= tune.wallNear,
    );
    if (!pieces.length) continue;
    ctx.fillStyle = rgba(color, 0.14);
    ctx.beginPath();
    for (const [x0, y0, x1, y1] of pieces) {
      const p = projectPoly(
        cam,
        [x0, x1, x1, x0],
        [y0, y1, y1, y0],
        [0, 0, h, h],
        4,
      );
      if (p.length >= 6) polyPath(ctx, p);
    }
    ctx.fill();
    strokeTwice(
      ctx,
      kx,
      color,
      () => {
        for (const [x0, y0, x1, y1] of pieces) {
          seg(ctx, cam, [x0, y0, h], [x1, y1, h]);
          seg(ctx, cam, [x0, y0, 0], [x1, y1, 0]);
        }
      },
      4,
      1.4,
    );
  }

  // the pylons: a post of light, three rings up it, a ring going out on the floor
  for (const [x, y] of PYLONS) {
    if (nearOf(cam, x, y) < nearest) continue;
    const top = project(cam, x, y, tune.pylonH);
    if (!top) continue;
    const color = colorOf(y);
    strokeTwice(
      ctx,
      kx,
      color,
      () => seg(ctx, cam, [x, y, 0], [x, y, tune.pylonH]),
      6,
      1.8,
    );
    strokeTwice(ctx, kx, color, () => {
      for (let i = 0; i < 3; i++) {
        const z = tune.pylonH * (0.45 + i * 0.22);
        const r = 0.28 + 0.06 * Math.sin(t * 2.2 + i * 1.3 + x);
        ringPath(ctx, cam, x, y, z, r);
      }
    });
    const u = reduced ? 0.4 : ((t + (x + y) * 0.1) % tune.pulse) / tune.pulse;
    ctx.globalAlpha = 0.8 * (1 - u);
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.2 / kx;
    ctx.beginPath();
    ringPath(ctx, cam, x, y, 0, 0.3 + u * 1.6);
    ctx.stroke();
    ctx.globalAlpha = 1;
    // the light at its head
    const r = Math.max(1.2, (0.12 * cam.f) / top[2]);
    ctx.fillStyle = rgba(color, 0.35);
    ctx.beginPath();
    ctx.arc(top[0], top[1], r * 2.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(top[0], top[1], r * 0.8, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}
