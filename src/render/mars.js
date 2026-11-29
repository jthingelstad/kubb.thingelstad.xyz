// The expedition's pitch. Only ground().pitch supplies rocks: the rover and
// distant mesas stand outside the measured field, in permanent A coordinates.
import { project, projectPoly } from "./camera.js";
import {
  hash,
  inked,
  inkFor,
  polyPath,
  skyGradient,
  standAt,
} from "./scenery.js";
import { setOf } from "./palette.js";
import { DAYLIGHT, DAY_PAINT } from "./world.js";
import { Impacts } from "./impacts.js";
import { terrainView } from "./terrain.js";

export const MARS_GROUND = {
  sky: "#e9b78f",
  haze: "#da9472",
  rough: "#af6349",
  pitch: "#be7151",
  stripe: "#be7151",
  line: "#ffddaa",
  speck: "#91533f",
};
const INK = "#4e342e";
const sun = [-0.3, 0.75, 0.16]; // an oblique sun above Team B's end
const light = (turn) => {
  const f = turn ? -1 : 1,
    norm = Math.hypot(...sun);
  return {
    ...DAYLIGHT,
    L: [(sun[0] * f) / norm, (sun[1] * f) / norm, sun[2] / norm],
    shadowX: (-f * sun[0]) / sun[2],
    shadowY: (-f * sun[1]) / sun[2],
    shadowFill: "#81513e",
  };
};

function sky(ctx, cam, k, B, G, scene) {
  skyGradient(ctx, cam, B, "#d79e84", "#f0cbaa");
  const f = scene.pitchFrame === "B" ? -1 : 1;
  const p = project(
    cam,
    cam.px + 1000 * f * sun[0],
    cam.py + 1000 * f * sun[1],
    cam.pz + 1000 * sun[2],
  );
  if (p) {
    ctx.beginPath();
    ctx.fillStyle = "#fff2c4";
    ctx.arc(p[0], p[1], cam.f * 0.006, 0, Math.PI * 2);
    ctx.fill();
  }
}

// A broken rim round the valley. Fixed bearings keep the horizon stable in
// the observer's free camera and on changing throwers.
const ridges = [
  { r: 135, color: "#c6876e", h: 9, seed: 270 },
  { r: 76, color: "#b8735b", h: 5, seed: 327 },
].map(({ r, color, h, seed }) => {
  const pts = [];
  for (let i = 0; i < 48; i++) {
    const a = (i * Math.PI) / 24,
      j = Math.floor(i / 3);
    const z = h * (0.25 + hash(j + seed) * 0.9) * (i % 3 === 2 ? 0.49 : 1);
    pts.push([r * Math.cos(a), 4 + r * Math.sin(a), z]);
  }
  return { pts, color };
});
function mesas(ctx, cam, k, B, G, scene) {
  const turn = scene.pitchFrame === "B";
  for (const { pts, color } of ridges) {
    ctx.beginPath();
    ctx.fillStyle = color;
    for (let i = 0; i < pts.length; i++) {
      const [a, b] = [pts[i], pts[(i + 1) % pts.length]];
      const xs = [a[0], b[0], b[0], a[0]],
        ys = [a[1], b[1], b[1], a[1]];
      const p = projectPoly(
        cam,
        turn ? xs.map((x) => -x) : xs,
        turn ? ys.map((y) => 8 - y) : ys,
        [0, 0, b[2], a[2]],
      );
      if (p.length >= 6) polyPath(ctx, p);
    }
    ctx.fill();
  }
}
// Each projectile position and the rover are in the displayed pitch frame.
export function roverSubject(items, ids, centreZ, reduced) {
  let x = 0,
    y = 0,
    z = 0,
    count = 0;
  if (!reduced && ids?.length) {
    for (const item of items ?? []) {
      if (!ids.includes(item.id)) continue;
      x += item.x;
      y += item.y;
      z += item.z;
      count++;
    }
  }
  return count ? [x / count, y / count, z / count] : [0, 4, centreZ];
}

function rover(ctx, cam, k, B, G, scene, reduced) {
  const turn = scene.pitchFrame === "B",
    x = turn ? 4.35 : -4.35,
    y = turn ? 0.6 : 7.4;
  const terrain = terrainView(scene.pitch, scene.pitchFrame);
  const ground = terrain?.height(x, y) ?? 0;
  const at = standAt(cam, x, y, B, 0, 2.2, ground);
  if (!at) return;
  const target = roverSubject(
    scene.items,
    scene.projectileIds,
    terrain?.height(0, 4) ?? 0,
    scene.reduced ?? reduced,
  );
  ctx.save();
  ctx.translate(at.x, at.y);
  ctx.scale(at.s, at.s);
  const w = inkFor(1.15 * at.s, k) / at.s;
  const slab = (points, c) =>
    inked(
      ctx,
      () => {
        ctx.moveTo(...points[0]);
        for (const p of points.slice(1)) ctx.lineTo(...p);
        ctx.closePath();
      },
      c,
      INK,
      w,
    );
  slab(
    [
      [-0.89, -0.39],
      [-0.66, -0.63],
      [0.63, -0.63],
      [0.88, -0.4],
      [0.66, -0.26],
      [-0.65, -0.26],
    ],
    "#ede1bb",
  );
  slab(
    [
      [-0.76, -0.63],
      [-0.48, -0.79],
      [0.72, -0.72],
      [0.58, -0.62],
    ],
    "#8da8ab",
  );
  // The rocker links and wheels are a single legible silhouette at tile scale.
  slab(
    [
      [-0.75, -0.22],
      [-0.32, -0.48],
      [0.04, -0.23],
      [0.4, -0.44],
      [0.71, -0.24],
      [0.64, -0.18],
      [0.4, -0.33],
      [0.04, -0.13],
      [-0.32, -0.36],
      [-0.65, -0.15],
    ],
    "#ab967a",
  );
  for (const wx of [-0.66, 0, 0.64]) {
    inked(
      ctx,
      () => ctx.arc(wx, -0.18, 0.18, 0, Math.PI * 2),
      "#544641",
      INK,
      w,
    );
    inked(
      ctx,
      () => ctx.arc(wx, -0.18, 0.075, 0, Math.PI * 2),
      "#b6ae93",
      null,
      w,
    );
  }
  roverCamera(slab, cam, at, x, y, ground + 1.22, target, turn);
  ctx.restore();
}

function roverCamera(slab, cam, at, x, y, pivotZ, target, turn) {
  // The chassis is a billboard. Its mast joins the actual camera pivot, whose
  // position and instrument faces are projected from pitch coordinates.
  const local = (wx, wy, wz) => {
    const p = project(cam, wx, wy, wz);
    return p && [(p[0] - at.x) / at.s, (p[1] - at.y) / at.s];
  };
  const pivot = local(x, y, pivotZ);
  if (!pivot) return;
  const [mx, my] = pivot;
  slab(
    [
      [-0.09, -0.73],
      [0.01, -0.73],
      [mx + 0.05, my],
      [mx - 0.05, my],
    ],
    "#d1be99",
  );
  const dx = target[0] - x,
    dy = target[1] - y,
    dz = target[2] - pivotZ;
  const horizontal = Math.hypot(dx, dy);
  const yawX = horizontal ? dx / horizontal : turn ? -1 : 1;
  const yawY = horizontal ? dy / horizontal : 0;
  const range = Math.hypot(horizontal, dz);
  const slope = range ? dz / range : 0,
    level = range ? horizontal / range : 1;
  const forward = [yawX * level, yawY * level, slope];
  const right = [-yawY, yawX, 0],
    up = [-yawX * slope, -yawY * slope, level];
  const eye = [cam.px - x, cam.py - y, cam.pz - pivotZ];
  const facing = (v) => eye[0] * v[0] + eye[1] * v[1] + eye[2] * v[2];
  const point = (f, r, u) =>
    local(
      x + f * forward[0] + r * right[0] + u * up[0],
      y + f * forward[1] + r * right[1] + u * up[1],
      pivotZ + f * forward[2] + u * up[2],
    );
  const panel = (vertices, color) => {
    const points = vertices.map((v) => point(...v));
    if (points.every(Boolean)) slab(points, color);
  };
  const nose = 0.21,
    width = 0.275,
    height = 0.125;
  const sideDistance = facing(right);
  const side = Math.sign(sideDistance) * width;
  const lidDistance = facing(up);
  const lid = Math.sign(lidDistance) * height;
  const endDistance = facing(forward);
  const front = endDistance > nose;
  const end = front ? nose : -nose;
  if (Math.abs(sideDistance) > width)
    panel(
      [
        [-nose, side, -height],
        [nose, side, -height],
        [nose, side, height],
        [-nose, side, height],
      ],
      "#c1af90",
    );
  if (Math.abs(lidDistance) > height)
    panel(
      [
        [-nose, -width, lid],
        [nose, -width, lid],
        [nose, width, lid],
        [-nose, width, lid],
      ],
      "#f4e9cc",
    );
  if (Math.abs(endDistance) > nose)
    panel(
      [
        [end, -width, -height],
        [end, width, -height],
        [end, width, height],
        [end, -width, height],
      ],
      front ? "#364654" : "#d9cbb0",
    );
  if (front) {
    for (const r of [-0.128, 0.128]) {
      const vertices = Array.from({ length: 8 }, (_, i) => {
        const a = (i * Math.PI) / 4;
        return [end, r + 0.073 * Math.cos(a), 0.073 * Math.sin(a)];
      });
      panel(vertices, "#9fc5ca");
    }
  }
}

export function makeMars({ reduced = false } = {}) {
  return {
    id: "mars",
    groundOf: () => MARS_GROUND,
    mapPaint: { ...MARS_GROUND, fixture: "#654337" },
    setOf,
    light: light(false),
    reverseLight: light(true),
    paint: DAY_PAINT,
    sky,
    beyond: mesas,
    scenery: (ctx, cam, k, B, G, scene) =>
      rover(ctx, cam, k, B, G, scene, reduced),
    makeFx: () =>
      new Impacts({
        style: "puff",
        reduced,
        colors: { puff: ["#dfa07b", "#ebbd96", "#c98766"], ink: "#865b47" },
      }),
    afterPieces: (ctx, cam, k, B, scene) =>
      scene.fx?.draw(ctx, cam, k, terrainView(scene.pitch, scene.pitchFrame)),
  };
}
