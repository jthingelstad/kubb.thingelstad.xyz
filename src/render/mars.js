// The expedition's pitch. Only ground().pitch supplies rocks: the rover and
// distant mesas stand outside the measured field, in permanent A coordinates.
import { project, projectPoly } from "./camera.js";
import {
  hash,
  inked,
  inkFor,
  polyPath,
  skyGradient,
  skyPoint,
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

// Since web 1.40.0: a pale, small Earth low in the sky over Team B's end, a lander on
// its legs and a habitat dome far out on the plain, and a dust devil drifting along
// the horizon (still with reduced motion). All in permanent A coordinates, turned with
// the pitch as the mesas are; none of it is the engine's.
export const marsTune = {
  earth: { az: -26, el: 11, r: 0.5 }, // degrees: over Team B's end, to the right
  lander: { x: -16, y: 38, h: 4.2 },
  dome: { x: 21, y: 48, r: 5.5 },
  devil: { r: 68, from: 50, speed: 0.6, h: 14 }, // m out; degrees a second along it
};

function earth(ctx, cam, turn) {
  const e = marsTune.earth;
  const p = skyPoint(cam, e.az + (turn ? 180 : 0), e.el);
  if (!p) return;
  const r = ((e.r * Math.PI) / 180) * cam.f;
  ctx.fillStyle = "rgba(255,240,225,.35)";
  ctx.beginPath();
  ctx.arc(p[0], p[1], r * 1.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#9fc3da";
  ctx.beginPath();
  ctx.arc(p[0], p[1], r, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#f4ede4";
  ctx.beginPath();
  ctx.ellipse(
    p[0] - r * 0.2,
    p[1] - r * 0.3,
    r * 0.5,
    r * 0.16,
    -0.3,
    0,
    Math.PI * 2,
  );
  ctx.ellipse(
    p[0] + r * 0.25,
    p[1] + r * 0.28,
    r * 0.45,
    r * 0.13,
    0.2,
    0,
    Math.PI * 2,
  );
  ctx.fill();
  // the night side, a thin crescent of shadow
  ctx.fillStyle = "rgba(120,96,110,.45)";
  ctx.beginPath();
  ctx.arc(p[0], p[1], r, -Math.PI / 2, Math.PI / 2);
  ctx.ellipse(p[0], p[1], r * 0.45, r, 0, Math.PI / 2, -Math.PI / 2, true);
  ctx.fill();
}

// A point in permanent A coordinates, turned with the pitch.
const placed = (turn, x, y) => (turn ? [-x, 8 - y] : [x, y]);

function lander(ctx, cam, k, B, turn) {
  const L = marsTune.lander;
  const [x, y] = placed(turn, L.x, L.y);
  const at = standAt(cam, x, y, B, 0, 8);
  if (!at) return;
  const s = at.s,
    H = L.h * s;
  if (H * k < 6) return;
  const w = inkFor(H, k);
  const body = at.y - H * 0.55;
  inked(
    ctx,
    () => {
      for (const d of [-1, 1]) {
        ctx.moveTo(at.x + d * s * 0.9, body);
        ctx.lineTo(at.x + d * s * 2, at.y);
        ctx.moveTo(at.x + d * s * 2.3, at.y);
        ctx.lineTo(at.x + d * s * 1.7, at.y);
      }
      ctx.moveTo(at.x, body);
      ctx.lineTo(at.x, at.y - s * 0.3);
    },
    null,
    INK,
    w * 1.2,
  );
  inked(
    ctx,
    () => {
      ctx.moveTo(at.x - s * 1.2, body);
      ctx.lineTo(at.x - s * 0.9, body - H * 0.32);
      ctx.lineTo(at.x + s * 0.9, body - H * 0.32);
      ctx.lineTo(at.x + s * 1.2, body);
      ctx.closePath();
    },
    "#d9d4c6",
    INK,
    w,
  );
  inked(
    ctx,
    () => ctx.rect(at.x - s * 1.25, body, s * 2.5, H * 0.1),
    "#c9a64a",
    INK,
    w,
  );
  // the antenna dish
  inked(
    ctx,
    () => {
      ctx.moveTo(at.x + s * 0.3, body - H * 0.32);
      ctx.lineTo(at.x + s * 0.45, body - H * 0.48);
    },
    null,
    INK,
    w * 0.7,
  );
  inked(
    ctx,
    () =>
      ctx.ellipse(
        at.x + s * 0.5,
        body - H * 0.52,
        s * 0.35,
        s * 0.12,
        -0.5,
        0,
        Math.PI * 2,
      ),
    "#eeeae0",
    INK,
    w * 0.7,
  );
}

function dome(ctx, cam, k, B, turn) {
  const D = marsTune.dome;
  const [x, y] = placed(turn, D.x, D.y);
  const at = standAt(cam, x, y, B, 0, D.r * 2.6);
  if (!at) return;
  const s = at.s,
    R = D.r * s;
  if (R * k < 6) return;
  const w = inkFor(R, k);
  inked(
    ctx,
    () => {
      ctx.moveTo(at.x - R, at.y);
      ctx.ellipse(at.x, at.y, R, R * 0.78, 0, Math.PI, 0);
      ctx.closePath();
    },
    "#e9e2d6",
    INK,
    w,
  );
  // its ribs and a lit band of windows
  ctx.strokeStyle = "rgba(78,52,46,.35)";
  ctx.lineWidth = w * 0.5;
  ctx.beginPath();
  for (const u of [-0.5, 0, 0.5]) {
    ctx.moveTo(at.x + u * R, at.y);
    ctx.quadraticCurveTo(
      at.x + u * R * 0.6,
      at.y - R * 0.9,
      at.x,
      at.y - R * 0.78,
    );
  }
  ctx.stroke();
  ctx.fillStyle = "#ffe2a8";
  ctx.fillRect(at.x - R * 0.55, at.y - R * 0.3, R * 1.1, R * 0.07);
  // the airlock, a short tunnel
  inked(
    ctx,
    () => ctx.rect(at.x + R * 0.8, at.y - R * 0.28, R * 0.45, R * 0.28),
    "#d9d0c2",
    INK,
    w * 0.8,
  );
}

// A dust devil: a faint, leaning funnel of dust walking along the horizon.
function devil(ctx, cam, k, B, t, turn) {
  const D = marsTune.devil;
  const a = ((D.from + t * D.speed) * Math.PI) / 180;
  const [x, y] = placed(turn, -Math.sin(a) * D.r, 4 + Math.cos(a) * D.r);
  const at = standAt(cam, x, y, B, 0, D.h);
  if (!at) return;
  const s = at.s,
    H = D.h * s;
  if (H * k < 8) return;
  ctx.fillStyle = "rgba(214,160,124,.22)";
  ctx.beginPath();
  for (let i = 0; i < 7; i++) {
    const u = i / 6;
    const r = s * (0.6 + u * u * 2.6);
    const sway = Math.sin(t * 0.9 + u * 3) * s * 0.5 * u;
    ctx.moveTo(at.x + sway + r, at.y - H * u);
    ctx.ellipse(at.x + sway, at.y - H * u, r, r * 0.35, 0, 0, Math.PI * 2);
  }
  ctx.fill();
}

function sky(ctx, cam, k, B, G, scene) {
  skyGradient(ctx, cam, B, "#d79e84", "#f0cbaa");
  earth(ctx, cam, scene.pitchFrame === "B");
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
    beyond: (ctx, cam, k, B, G, scene) => {
      mesas(ctx, cam, k, B, G, scene);
      const turn = scene.pitchFrame === "B";
      devil(ctx, cam, k, B, reduced ? 0 : scene.time || 0, turn);
      dome(ctx, cam, k, B, turn);
      lander(ctx, cam, k, B, turn);
    },
    scenery: (ctx, cam, k, B, G, scene) =>
      rover(ctx, cam, k, B, G, scene, reduced),
    makeFx: () =>
      new Impacts({
        style: "dust",
        reduced,
        colors: { puff: ["#dfa07b", "#ebbd96", "#c98766"], ink: "#865b47" },
      }),
    afterPieces: (ctx, cam, k, B, scene) =>
      scene.fx?.draw(ctx, cam, k, terrainView(scene.pitch, scene.pitchFrame)),
  };
}
