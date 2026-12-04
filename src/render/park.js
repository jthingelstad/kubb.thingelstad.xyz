// The Park scene (engine id `day`, grass, the Classic set; docs/SCENES.md "Park"):
// a corner of a park on a summer weekend. The day's grass and pieces, under a summer
// sky with flat clouds drifting, a kite and now and then a few birds; a ring of
// round-canopy trees round the park, two big shade trees near the far corners, and a
// few park things outside the sidelines: a bench, a picnic blanket with a cooler and
// an open kubb box, a bin, a lamp post and a worn path across the far left corner.
// No people (as in the Tournament).
//
// The day's pitch itself is drawWorld with no look, pinned by hash
// (tests/render/scene-day.test.mjs); Park is that picture with this scenery round it,
// so a scene the page does not draw, and anything that asks for no look, stays bare.
//
// A look only: nothing here is in the physics. Everything stands outside the field
// (past |x| 3.5 or y 10.5) and takes its variety from the renderer's own hash.
// With prefers-reduced-motion the clouds and the kite are still and no birds fly.
import { project, projectPoly } from "./camera.js";
import { PARK, groundOf as dayGroundOf, setOf as daySetOf } from "./palette.js";
import { DAY_PAINT, DAYLIGHT } from "./world.js";
import {
  farToNear,
  hash,
  horizon,
  inkFor,
  inked,
  middleDepth,
  oak,
  oaks,
  pine,
  polyPath,
  standAt,
} from "./scenery.js";

export const tune = {
  trees: 120, // the tree line round the park
  clouds: 7,
  cloudDrift: 0.35, // degrees of azimuth a second
  birdEvery: 46, // s between flocks
  birdCross: 16, // s a flock takes across
};

const deg = Math.PI / 180;

// The trees: a tree line well back round the park, made once. A park is open, so
// they stand farther off than Snow's.
const TREES = (() => {
  const out = [];
  for (let i = 0; i < tune.trees; i++) {
    const a = hash(i * 11 + 5),
      b = hash(i * 7 + 1);
    let x, y;
    if (i % 2 === 0) {
      // behind the far end, the park's far side
      x = -130 + a * 260;
      y = 105 + b * 35;
    } else {
      const side = i % 4 === 1 ? 1 : -1;
      x = side * (65 + b * 35);
      y = -60 + a * 170;
    }
    out.push({
      x,
      y,
      kind: hash(i * 23 + 9) < 0.1 ? "pine" : "oak",
      h: 5 + hash(i * 31 + 4) * 3.5,
      seed: i + 1,
      far: true,
    });
  }
  // two big shade trees near the far corners, and one each side nearer the middle
  for (const [x, y, h, seed] of [
    [-13, 24, 9, 101],
    [15, 21, 10, 102],
    [-18, 6, 9, 103],
    [19, -2, 9.5, 104],
  ])
    out.push({ x, y, kind: "oak", h, seed, far: false });
  return out;
})();

// The park things, outside the sidelines (Team A's frame: the thrower looks up +y).
const THINGS = [
  { kind: "bench", x: -7, y: 9 },
  { kind: "bin", x: -7.1, y: 11.2 },
  { kind: "lamp", x: -9.4, y: 15.4 },
  { kind: "bench", x: 7.6, y: -1.5 },
  { kind: "cooler", x: 4.75, y: 10.05 },
  { kind: "crate", x: 5.75, y: 11.1 },
];
const BLANKET = { x0: 4.5, y0: 10.0, x1: 6.3, y1: 11.4 };

// The worn path: a strip of bare ground across the far left corner, never on the
// pitch (its nearest point is about 5 m off the far left corner).
const PATH = (() => {
  const mid = [
    [-26, 4],
    [-17, 8.5],
    [-10.5, 12.8],
    [-6.6, 17],
    [-4.5, 24],
    [-4, 40],
  ];
  const half = 0.8;
  const left = [],
    right = [];
  for (let i = 0; i < mid.length; i++) {
    const [x, y] = mid[i];
    const [ax, ay] = mid[Math.max(0, i - 1)];
    const [bx, by] = mid[Math.min(mid.length - 1, i + 1)];
    const dx = bx - ax,
      dy = by - ay,
      l = Math.hypot(dx, dy);
    left.push([x - (dy / l) * half, y + (dx / l) * half]);
    right.push([x + (dy / l) * half, y - (dx / l) * half]);
  }
  const ring = left.concat(right.reverse());
  return { xs: ring.map((p) => p[0]), ys: ring.map((p) => p[1]) };
})();

// The clouds: azimuth (degrees from +y toward -x), elevation, size (degrees), made once.
const CLOUDS = (() => {
  const out = [];
  for (let i = 0; i < tune.clouds; i++) {
    out.push({
      az: -150 + (i / tune.clouds) * 300 + hash(i * 13 + 2) * 30,
      el: 2.2 + hash(i * 17 + 3) * 6,
      size: 2.5 + hash(i * 19 + 4) * 3,
      seed: i + 1,
    });
  }
  return out;
})();

// A direction from the camera as a point on the frame, or null behind it.
function skyPoint(cam, azDeg, elDeg) {
  const az = azDeg * deg,
    el = elDeg * deg,
    far = 5000;
  return project(
    cam,
    cam.px - Math.sin(az) * Math.cos(el) * far,
    cam.py + Math.cos(az) * Math.cos(el) * far,
    cam.pz + Math.sin(el) * far,
  );
}

function cloud(ctx, cam, c, az) {
  const p = skyPoint(cam, az, c.el);
  if (!p) return;
  const r = c.size * deg * cam.f; // its half width in frame px
  const puffs = [
    [-0.62, 0, 0.36],
    [-0.22, -0.14, 0.5],
    [0.24, -0.2, 0.42],
    [0.6, -0.02, 0.32],
  ];
  const draw = (dy, color) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    for (const [ox, oy, rr] of puffs) {
      const k = 0.85 + hash(c.seed * 7 + ox * 10) * 0.3;
      ctx.moveTo(p[0] + ox * r + rr * r * k, p[1] + oy * r + dy);
      ctx.arc(p[0] + ox * r, p[1] + oy * r + dy, rr * r * k, 0, Math.PI * 2);
    }
    // the flat bottom
    ctx.rect(p[0] - r * 0.9, p[1] + dy, r * 1.8, r * 0.18);
    ctx.fill();
  };
  draw(r * 0.08, PARK.cloud.shade);
  draw(0, PARK.cloud.face);
  // the flat underside
  ctx.fillStyle = PARK.cloud.shade;
  ctx.fillRect(p[0] - r * 0.9, p[1] + r * 0.12, r * 1.8, r * 0.14);
}

function kite(ctx, cam, kx, t) {
  const az = 14 + Math.sin(t * 0.21) * 2.5,
    el = 8.5 + Math.sin(t * 0.37) * 0.8;
  const p = skyPoint(cam, az, el);
  if (!p) return;
  const s = 0.6 * deg * cam.f;
  const tilt = Math.sin(t * 0.9) * 0.12;
  const w = Math.max(0.6, Math.min(2, s * kx * 0.06)) / kx;
  ctx.save();
  ctx.translate(p[0], p[1]);
  ctx.rotate(tilt);
  // the line, down and away toward the far end
  ctx.strokeStyle = PARK.kite.line;
  ctx.lineWidth = Math.max(0.6, 1 / kx);
  ctx.beginPath();
  ctx.moveTo(0, s * 0.9);
  ctx.quadraticCurveTo(s * 2, s * 6, s * 1.4, s * 20);
  ctx.stroke();
  // the tail
  ctx.strokeStyle = PARK.kite.tail;
  ctx.lineWidth = w;
  ctx.beginPath();
  ctx.moveTo(0, s * 0.9);
  for (let i = 1; i <= 6; i++)
    ctx.lineTo(Math.sin(t * 3 + i) * s * 0.25, s * (0.9 + i * 0.4));
  ctx.stroke();
  // the diamond, in two colours
  const half = (dx, color) =>
    inked(
      ctx,
      () => {
        ctx.moveTo(0, -s);
        ctx.lineTo(dx * s * 0.62, -s * 0.18);
        ctx.lineTo(0, s * 0.9);
        ctx.closePath();
      },
      color,
      PARK.bird,
      w,
    );
  half(-1, PARK.kite.a);
  half(1, PARK.kite.b);
  ctx.restore();
}

function birds(ctx, cam, kx, t) {
  const phase = t % tune.birdEvery;
  if (phase > tune.birdCross) return;
  const n = Math.floor(t / tune.birdEvery);
  const dir = hash(n * 3 + 1) < 0.5 ? 1 : -1;
  const u = phase / tune.birdCross;
  const az0 = -55 + 110 * u;
  const el0 = 4 + hash(n * 5 + 2) * 4;
  ctx.strokeStyle = PARK.bird;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.lineWidth = 1.3 / kx;
  ctx.beginPath();
  for (let i = 0; i < 5; i++) {
    const p = skyPoint(
      cam,
      dir * (az0 - (i % 2) * 1.6 - i * 0.9),
      el0 + (i % 2 ? 0.9 : 0) + i * 0.35,
    );
    if (!p) continue;
    const s = 0.3 * deg * cam.f;
    const flap = Math.sin(t * 9 + i * 1.7) * 0.35;
    ctx.moveTo(p[0] - s, p[1] - s * (0.25 + flap));
    ctx.lineTo(p[0], p[1]);
    ctx.lineTo(p[0] + s, p[1] - s * (0.25 + flap));
  }
  ctx.stroke();
}

function drawSky(ctx, cam, kx, B, G, scene, reduced) {
  // only the rows over the horizon (the ground covers the rest): a full-frame
  // gradient is what costs a slow canvas (docs/SCENES.md "Frame cost")
  const hz = horizon(cam);
  if (!hz || hz.y < B.top) return;
  const W = B.right - B.left;
  const low = Math.min(B.bottom, hz.y + Math.abs(hz.slope) * W + 2);
  const g = ctx.createLinearGradient(0, B.top, 0, Math.max(B.top + 1, hz.y));
  g.addColorStop(0, PARK.sky.top);
  g.addColorStop(1, PARK.sky.low);
  ctx.fillStyle = g;
  ctx.fillRect(B.left - 2, B.top - 2, W + 4, low - B.top + 2);
  const t = reduced ? 0 : scene.time || 0;
  for (const c of CLOUDS) {
    const az = ((c.az + t * tune.cloudDrift + 180) % 360) - 180;
    cloud(ctx, cam, c, az);
  }
  kite(ctx, cam, kx, t);
  if (!reduced) birds(ctx, cam, kx, t);
}

// ---------- the things standing round the pitch ----------

function shadowUnder(ctx, at, wide) {
  ctx.fillStyle = PARK.shadow;
  ctx.beginPath();
  ctx.ellipse(at.x, at.y, wide * at.s, wide * at.s * 0.22, 0, 0, Math.PI * 2);
  ctx.fill();
}

function bench(ctx, at, kx) {
  const s = at.s;
  if (s * 1.6 * kx < 4) return;
  const w = inkFor(s, kx);
  const { x, y } = at;
  const half = 0.8 * s;
  shadowUnder(ctx, at, 0.85);
  const c = PARK.bench;
  // legs
  inked(
    ctx,
    () => {
      ctx.rect(x - half * 0.86, y - s * 0.45, s * 0.06, s * 0.45);
      ctx.rect(x + half * 0.86 - s * 0.06, y - s * 0.45, s * 0.06, s * 0.45);
    },
    c.iron,
    c.iron,
    w,
  );
  // the back, two slats, and the seat
  inked(
    ctx,
    () => {
      ctx.rect(x - half, y - s * 0.86, half * 2, s * 0.13);
      ctx.rect(x - half, y - s * 0.68, half * 2, s * 0.13);
    },
    c.wood,
    PARK.bird,
    w,
  );
  inked(
    ctx,
    () => ctx.rect(x - half * 1.02, y - s * 0.48, half * 2.04, s * 0.1),
    c.wood,
    PARK.bird,
    w,
  );
}

function bin(ctx, at, kx) {
  const s = at.s;
  if (s * kx < 4) return;
  const w = inkFor(s, kx);
  const { x, y } = at;
  shadowUnder(ctx, at, 0.3);
  inked(
    ctx,
    () => {
      ctx.moveTo(x - s * 0.24, y - s * 0.8);
      ctx.lineTo(x - s * 0.2, y);
      ctx.lineTo(x + s * 0.2, y);
      ctx.lineTo(x + s * 0.24, y - s * 0.8);
      ctx.closePath();
    },
    PARK.bin.body,
    PARK.bird,
    w,
  );
  inked(
    ctx,
    () => ctx.rect(x - s * 0.27, y - s * 0.9, s * 0.54, s * 0.1),
    PARK.bin.lid,
    PARK.bird,
    w,
  );
}

function lamp(ctx, at, kx) {
  const s = at.s;
  if (s * 3.6 * kx < 5) return;
  const w = inkFor(s * 3.6, kx);
  const { x, y } = at;
  shadowUnder(ctx, at, 0.25);
  inked(
    ctx,
    () => ctx.rect(x - s * 0.05, y - s * 3.3, s * 0.1, s * 3.3),
    PARK.lamp.pole,
    PARK.lamp.pole,
    w * 0.6,
  );
  inked(
    ctx,
    () => {
      ctx.moveTo(x - s * 0.16, y - s * 3.3);
      ctx.lineTo(x - s * 0.2, y - s * 3.65);
      ctx.lineTo(x + s * 0.2, y - s * 3.65);
      ctx.lineTo(x + s * 0.16, y - s * 3.3);
      ctx.closePath();
    },
    PARK.lamp.glass,
    PARK.bird,
    w,
  );
  inked(
    ctx,
    () => {
      ctx.moveTo(x - s * 0.26, y - s * 3.65);
      ctx.lineTo(x, y - s * 3.85);
      ctx.lineTo(x + s * 0.26, y - s * 3.65);
      ctx.closePath();
    },
    PARK.lamp.pole,
    PARK.bird,
    w,
  );
}

function cooler(ctx, at, kx) {
  const s = at.s;
  if (s * kx < 4) return;
  const w = inkFor(s, kx);
  const { x, y } = at;
  inked(
    ctx,
    () => ctx.rect(x - s * 0.3, y - s * 0.36, s * 0.6, s * 0.36),
    PARK.cooler.body,
    PARK.bird,
    w,
  );
  inked(
    ctx,
    () => ctx.rect(x - s * 0.32, y - s * 0.44, s * 0.64, s * 0.1),
    PARK.cooler.lid,
    PARK.bird,
    w,
  );
}

// The kubb box, open: a low crate with the tops of a few kubbs showing.
function crate(ctx, at, kx) {
  const s = at.s;
  if (s * kx < 4) return;
  const w = inkFor(s, kx);
  const { x, y } = at;
  for (let i = 0; i < 4; i++)
    inked(
      ctx,
      () =>
        ctx.rect(x - s * 0.3 + i * s * 0.15, y - s * 0.4, s * 0.12, s * 0.2),
      PARK.crate.kubb,
      PARK.bird,
      w * 0.7,
    );
  inked(
    ctx,
    () => ctx.rect(x - s * 0.38, y - s * 0.26, s * 0.76, s * 0.26),
    PARK.crate.wood,
    PARK.bird,
    w,
  );
}

// The picnic blanket: a gingham cloth on the grass, three by four squares.
function blanket(ctx, cam, kx) {
  const { x0, y0, x1, y1 } = BLANKET;
  const nx = 4,
    ny = 3;
  const dx = (x1 - x0) / nx,
    dy = (y1 - y0) / ny;
  for (let k = 0; k < 2; k++) {
    ctx.fillStyle = PARK.blanket[k];
    ctx.beginPath();
    for (let i = 0; i < nx; i++)
      for (let j = 0; j < ny; j++) {
        if ((i + j) % 2 !== k) continue;
        const ax = x0 + i * dx,
          ay = y0 + j * dy;
        const p = projectPoly(
          cam,
          [ax, ax + dx, ax + dx, ax],
          [ay, ay, ay + dy, ay + dy],
          null,
          4,
        );
        if (p.length >= 6) polyPath(ctx, p);
      }
    ctx.fill();
  }
  const p = projectPoly(cam, [x0, x1, x1, x0], [y0, y0, y1, y1], null, 4);
  if (p.length < 6) return;
  ctx.strokeStyle = PARK.bird;
  ctx.lineJoin = "round";
  ctx.lineWidth = 1 / kx;
  ctx.beginPath();
  polyPath(ctx, p);
  ctx.stroke();
}

function path(ctx, cam, kx) {
  const p = projectPoly(cam, PATH.xs, PATH.ys, null, PATH.xs.length);
  if (p.length < 6) return;
  ctx.beginPath();
  polyPath(ctx, p);
  ctx.fillStyle = PARK.path;
  ctx.fill();
  ctx.strokeStyle = PARK.pathEdge;
  ctx.lineWidth = 1.2 / kx;
  ctx.stroke();
}

const FAR_OAKS = TREES.filter((t) => t.far && t.kind === "oak");
const STANDING = [...TREES.filter((t) => !FAR_OAKS.includes(t)), ...THINGS];
const SIZE = { bench: 2, bin: 1, lamp: 4, cooler: 1, crate: 1 };

function drawThings(ctx, cam, kx, B) {
  const nearest = middleDepth(cam);
  path(ctx, cam, kx);
  // the blanket lies on the grass: only past the pitch's middle, as the rest
  const bd =
    (5.4 - cam.px) * cam.fx + (10.7 - cam.py) * cam.fy - cam.pz * cam.fz;
  if (bd >= nearest) blanket(ctx, cam, kx);
  // the far tree line in one go (scenery.js oaks), then the rest far to near
  const line = [];
  for (const t of farToNear(cam, FAR_OAKS)) {
    const at = standAt(cam, t.x, t.y, B, nearest, t.h * 0.6);
    if (at) line.push({ at, h: t.h, seed: t.seed });
  }
  oaks(ctx, line, kx, PARK.oakFar);
  for (const t of farToNear(cam, STANDING)) {
    const at = standAt(
      cam,
      t.x,
      t.y,
      B,
      nearest,
      t.kind === "oak" || t.kind === "pine" ? t.h * 0.6 : SIZE[t.kind],
    );
    if (!at) continue;
    if (t.kind === "oak") oak(ctx, at, t.h, kx, PARK.oak, t.seed);
    else if (t.kind === "pine") pine(ctx, at, t.h, kx, PARK.pine);
    else if (t.kind === "bench") bench(ctx, at, kx);
    else if (t.kind === "bin") bin(ctx, at, kx);
    else if (t.kind === "lamp") lamp(ctx, at, kx);
    else if (t.kind === "cooler") cooler(ctx, at, kx);
    else if (t.kind === "crate") crate(ctx, at, kx);
  }
}

export function makePark({ reduced = false } = {}) {
  return {
    // not "day": drawWorld draws a look named "day" as no look at all
    id: "park",
    skin: null, // the day's controls
    reduced,
    groundOf: dayGroundOf,
    setOf: daySetOf,
    light: DAYLIGHT,
    paint: DAY_PAINT,
    clearing: null,
    sky: (ctx, cam, kx, B, G, scene) =>
      drawSky(ctx, cam, kx, B, G, scene, reduced),
    scenery: drawThings,
  };
}
