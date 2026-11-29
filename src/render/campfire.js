// Camping's debarked logs occupy a fixed site, 1.3 m outside the left sideline.
import { projectPoly } from "./camera.js";
import { polyPath } from "./scenery.js";

export function campfire(side, terrain, time) {
  const x = side === "B" ? 3.8 : -3.8;
  const sway = 0.055 * Math.sin(time * 3.1) + 0.025 * Math.sin(time * 5.3);
  const y = 4 + (side === "B" ? -sway : sway);
  const base = terrain?.height(x, 4) ?? 0;
  return {
    kind: "campfire",
    x,
    y: 4,
    z: base + 0.45,
    hx: 0.45,
    hy: 0.45,
    hz: 0.45,
    base,
    light: [
      x,
      y,
      (terrain?.height(x, y) ?? 0) + 0.85 + 0.045 * Math.sin(time * 4.3),
    ],
  };
}

// Continue the ray from the flame through a corner down to the sampled ground.
export function fireShadow(x, y, z, light, terrain) {
  const dx = x - light[0],
    dy = y - light[1],
    dz = z - light[2];
  const floor = terrain?.height(x, y) ?? 0;
  if (z <= floor || dz >= 0) return [x, y];
  let t = (z - floor) / -dz;
  if (terrain?.cells.length) {
    let lo = 0,
      hi = (z - terrain.bottom) / -dz;
    for (let i = 0; i < 10; i++) {
      t = (lo + hi) / 2;
      if (z + t * dz > terrain.height(x + t * dx, y + t * dy)) lo = t;
      else hi = t;
    }
    t = (lo + hi) / 2;
  }
  return [x + t * dx, y + t * dy];
}

const logFaces = [
  [0, 2, 6, 4],
  [1, 3, 7, 5],
  [0, 1, 5, 4],
  [2, 3, 7, 6],
  [4, 5, 7, 6],
];
const flame = [
  [-0.65, 0],
  [-1, 0.24],
  [-0.75, 0.63],
  [-0.48, 0.42],
  [0, 1],
  [0.35, 0.45],
  [0.77, 0.68],
  [0.64, 0.42],
  [1, 0.23],
  [0.65, 0],
];
const layers = [
  [0.22, 1, "#e16b35"],
  [0.155, 0.68, "#ffb653"],
  [0.076, 0.38, "#ffe7a1"],
];
const logAngles = [0.48, -0.82];

export function drawCampfire(ctx, cam, fire) {
  function face(points, color) {
    const p = projectPoly(
      cam,
      points.map((p) => p[0]),
      points.map((p) => p[1]),
      points.map((p) => p[2]),
    );
    if (p.length < 6) return;
    ctx.beginPath();
    polyPath(ctx, p);
    ctx.fillStyle = color;
    ctx.fill();
  }
  for (const [level, angle] of logAngles.entries()) {
    const a = Math.cos(angle),
      b = Math.sin(angle);
    const normals = [
      [-a, -b, 0],
      [a, b, 0],
      [b, -a, 0],
      [-b, a, 0],
      [0, 0, 1],
    ];
    const points = Array.from({ length: 8 }, (_, i) => {
      const end = i & 1 ? 0.41 : -0.41,
        side = i & 2 ? 0.066 : -0.066;
      return [
        fire.x + end * a - side * b,
        4 + end * b + side * a,
        fire.base + 0.062 + level * 0.1 + (i & 4 ? 0.06 : -0.06),
      ];
    });
    logFaces.forEach((indices, i) => {
      const [x, y, z] = points[indices[0]],
        n = normals[i];
      if ((cam.px - x) * n[0] + (cam.py - y) * n[1] + (cam.pz - z) * n[2] > 0)
        face(
          indices.map((j) => points[j]),
          i < 2 ? "#cd8b57" : i === 4 ? "#915535" : "#563628",
        );
    });
  }
  const root = fire.base + 0.19;
  for (const [width, height, color] of layers) {
    face(
      flame.map(([w, h]) => [
        fire.x + cam.rx * w * width,
        4 + cam.ry * w * width + (fire.light[1] - 4) * h * height,
        root + (fire.light[2] - root) * h * height,
      ]),
      color,
    );
  }
}

const circle = Array.from({ length: 32 }, (_, i) => [
  Math.cos((i * Math.PI) / 16),
  Math.sin((i * Math.PI) / 16),
]);

export function drawFirelight(ctx, cam, fire, terrain, clearing) {
  const { x0, y0, x1, y1 } = clearing;
  const polygon = (xs, ys) =>
    projectPoly(
      cam,
      xs,
      ys,
      terrain ? xs.map((x, i) => terrain.height(x, ys[i])) : null,
    );
  const clip = polygon([x0, x1, x1, x0], [y0, y0, y1, y1]);
  if (clip.length < 6) return;
  ctx.save();
  ctx.beginPath();
  polyPath(ctx, clip);
  ctx.clip();
  // Four faint bands keep the ground wash cheap at phone pixel densities.
  ctx.fillStyle = "rgba(255,174,100,0.036)";
  for (let radius = 5.625; radius >= 1.125; radius -= 1.5) {
    const p = polygon(
      circle.map(([dx]) => fire.x + radius * dx),
      circle.map(([, dy]) => fire.light[1] + radius * dy),
    );
    if (p.length >= 6) {
      ctx.beginPath();
      polyPath(ctx, p);
      ctx.fill();
    }
  }
  ctx.restore();
}
