// ground() is in Team A's permanent pitch frame. The moving items, markers
// and camera have already turned. Cache only this fixed drawing for each side.
import { project, projectPoly, unprojectView } from "./camera.js";
import { hash, polyPath } from "./scenery.js";

import { terrainDetails, detailContours } from "./terrain-detail.js";

const views = new WeakMap();
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

function material(thick, hard, slopeX, slopeY) {
  // Thicker hard/soft patches change the tone of the ground. Crossing these
  // levels on a triangle gives a continuous contour, rather than painting the
  // sampling grid itself (its sample spacing is not a feature of the field).
  return clamp(
    (0.1 * thick - 0.065 * hard - 0.13 * slopeX + 0.07 * slopeY) / 4,
    -3.99,
    3.99,
  );
}

// Split one coloured triangle at each crossed integer tone. All the resulting
// polygons and boundary vertices are fixed and reused across camera frames.
function bands(corners, base, vertices, cells, edges) {
  let upper = corners;
  const toneA = vertices[corners[0]][3],
    toneB = vertices[corners[1]][3],
    toneC = vertices[corners[2]][3];
  const low = Math.floor(Math.min(toneA, toneB, toneC));
  const high = Math.floor(Math.max(toneA, toneB, toneC));
  for (let level = low + 1; level <= high; level++) {
    const next = [],
      band = [];
    const cuts = (edges[level + 4] ??= new Map());
    for (let j = 0; j < upper.length; j++) {
      const a = upper[j],
        b = upper[(j + 1) % upper.length],
        u = vertices[a],
        v = vertices[b];
      const below = u[3] < level;
      (below ? band : next).push(a);
      if (below === v[3] < level) continue;
      // The larger endpoint selects a row of the triangular table of pairs.
      const last = Math.max(a, b);
      const key = (last * (last + 1)) / 2 + Math.min(a, b);
      let index = cuts.get(key);
      if (index === undefined) {
        const t = (level - u[3]) / (v[3] - u[3]);
        index = vertices.length;
        vertices.push([
          u[0] + (v[0] - u[0]) * t,
          u[1] + (v[1] - u[1]) * t,
          u[2] + (v[2] - u[2]) * t,
          level,
        ]);
        cuts.set(key, index);
      }
      band.push(index);
      next.push(index);
    }
    if (band.length >= 3) cells.push({ corners: band, base, level: level - 1 });
    upper = next;
  }
  if (upper.length >= 3) cells.push({ corners: upper, base, level: high });
}

export function terrainView(pitch, side = "A") {
  if (!pitch) return null;
  let cached = views.get(pitch);
  if (!cached) {
    cached = {};
    views.set(pitch, cached);
  }
  const frame = side === "B" ? "B" : "A";
  if (cached[frame]) return cached[frame];
  const turn = frame === "B";
  const { nx, ny, x0, y0, step } = pitch;
  const details = terrainDetails(pitch);
  const height = (x, y) => {
    if (pitch.flat) return 0;
    const u = clamp(((turn ? -x : x) - x0) / step, 0, nx - 1),
      v = clamp(((turn ? 8 - y : y) - y0) / step, 0, ny - 1);
    const i = Math.min(Math.floor(u), nx - 2),
      j = Math.min(Math.floor(v), ny - 2);
    const fine = details?.height(i, j, x0 + u * step, y0 + v * step);
    if (fine !== undefined) return fine;
    const k = j * nx + i,
      a = u - i,
      b = v - j,
      h = pitch.h;
    return (
      ((1 - b) * ((1 - a) * h[k] + a * h[k + 1]) +
        b * ((1 - a) * h[k + nx] + a * h[k + nx + 1])) *
      0.001
    );
  };
  const obstacles = (pitch.obstacles ?? [])
    .filter((o) => o.kind === "rock" || o.kind === "board")
    .map((o) => ({ ...o, x: turn ? -o.x : o.x, y: turn ? 8 - o.y : o.y }));
  const vertices = [],
    cells = [],
    marks = [],
    edges = [];
  if (!pitch.flat) {
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        const k = j * nx + i,
          x = x0 + i * step,
          y = y0 + j * step;
        vertices.push([
          turn ? -x : x,
          turn ? 8 - y : y,
          pitch.h[k] * 0.001,
          material(
            pitch.thick[k],
            pitch.hard[k],
            pitch.slopeX[k],
            pitch.slopeY[k],
          ),
        ]);
      }
    for (let j = 0; j < ny - 1; j++)
      for (let i = 0; i < nx - 1; i++) {
        const k = j * nx + i,
          x = x0 + (i + 0.5) * step,
          y = y0 + (j + 0.5) * step;
        const inside = Math.abs(x) < 2.5 && y > 0 && y < 8;
        const base = inside
          ? pitch.scene === "tournament" &&
            pitch.surface === "grass" &&
            Math.floor(x + 2.5) % 2 === 0
            ? "stripe"
            : "pitch"
          : "rough";
        const fine = details?.cell(i, j);
        if (fine) {
          const start = vertices.length;
          for (const p of fine.nodes)
            vertices.push([
              turn ? -p.x : p.x,
              turn ? 8 - p.y : p.y,
              p.h * 0.001,
              material(p.thick, p.hard, p.slopeX, p.slopeY),
            ]);
          const detailCells = [];
          const width = fine.xs.length;
          for (let row = 0; row < fine.ys.length - 1; row++)
            for (let col = 0; col < width - 1; col++) {
              const a = start + row * width + col;
              bands(
                [a, a + 1, a + width + 1],
                base,
                vertices,
                detailCells,
                edges,
              );
              bands(
                [a, a + width + 1, a + width],
                base,
                vertices,
                detailCells,
                edges,
              );
            }
          cells.push(
            ...detailContours(
              detailCells,
              base,
              start,
              vertices.length - start,
            ),
          );
        } else {
          bands([k, k + 1, k + nx + 1], base, vertices, cells, edges);
          bands([k, k + nx + 1, k + nx], base, vertices, cells, edges);
        }
        // Tiny dust streaks on Mars locate the material variation without
        // drawing fictitious stones on the playing surface.
        if (pitch.scene === "mars")
          for (let n = 0; n < 2; n++) {
            const seed = pitch.seed + 103 * k + n * 13,
              dx = (hash(seed) - 0.5) * step,
              dy = (hash(seed + 1) - 0.5) * step;
            const u = turn ? -x - dx : x + dx,
              v = turn ? 8 - y - dy : y + dy,
              w = (0.017 + 0.027 * hash(seed + 2)) * (turn ? -1 : 1);
            marks.push([
              u,
              v,
              height(u, v),
              u + w,
              v + w * 0.2,
              height(u + w, v + w * 0.2),
            ]);
          }
      }
  }
  return (cached[frame] = {
    height,
    bottom: (pitch.bottom ?? 0) / 1000,
    step,
    obstacles,
    vertices,
    cells,
    marks,
    turn,
    projected: [],
    palettes: new WeakMap(),
  });
}

function tint(hex, level) {
  if (typeof hex !== "string" || !/^#[0-9a-f]{6}$/i.test(hex) || !level)
    return hex;
  const v = parseInt(hex.slice(1), 16);
  return (
    "rgb(" +
    [v >> 16, (v >> 8) & 255, v & 255]
      .map((c) => clamp(c + level * 3, 0, 255))
      .join(",") +
    ")"
  );
}

export function drawTerrain(ctx, cam, B, ground, view) {
  if (!view?.cells.length) return;
  let groups = view.palettes.get(ground);
  if (!groups) {
    groups = new Map();
    const tones = new Map();
    for (const { corners, base, level } of view.cells) {
      let palette = tones.get(base);
      if (!palette) tones.set(base, (palette = []));
      const paint = ground[base] ?? ground.pitch;
      const color = (palette[level + 4] ??= ground.mono
        ? paint
        : tint(paint, level));
      if (!groups.has(color)) groups.set(color, []);
      groups.get(color).push(corners);
    }
    view.palettes.set(ground, groups);
  }
  const projected = view.projected;
  for (let i = 0; i < view.vertices.length; i++) {
    const [x, y, z] = view.vertices[i];
    projected[i] = project(cam, x, y, z);
  }
  for (const [color, polys] of groups) {
    ctx.fillStyle = color;
    ctx.beginPath();
    for (const poly of polys) {
      let front = 0,
        left = 0,
        right = 0,
        above = 0,
        below = 0;
      for (const i of poly) {
        const p = projected[i];
        if (!p) continue;
        front++;
        if (p[0] < B.left) left++;
        if (p[0] > B.right) right++;
        if (p[1] < B.top) above++;
        if (p[1] > B.bottom) below++;
      }
      const n = poly.length;
      if (!front || left === n || right === n || above === n || below === n)
        continue;
      if (front === n) {
        const first = projected[poly[0]];
        ctx.moveTo(first[0], first[1]);
        for (let j = 1; j < n; j++) {
          const p = projected[poly[j]];
          ctx.lineTo(p[0], p[1]);
        }
        ctx.closePath();
      } else {
        const coord = (axis) => poly.map((i) => view.vertices[i][axis]);
        const p = projectPoly(cam, coord(0), coord(1), coord(2));
        if (p.length >= 6) polyPath(ctx, p);
      }
    }
    ctx.fill();
  }
  if (view.marks.length) {
    ctx.lineWidth = 0.48;
    ctx.strokeStyle = "rgba(105,62,48,.42)";
    ctx.lineCap = "round";
    ctx.beginPath();
    for (const [x, y, z, u, v, w] of view.marks) {
      const a = project(cam, x, y, z),
        b = project(cam, u, v, w);
      if (
        a &&
        b &&
        a[0] >= B.left &&
        a[0] <= B.right &&
        a[1] >= B.top &&
        a[1] <= B.bottom
      ) {
        ctx.moveTo(a[0], a[1]);
        ctx.lineTo(b[0], b[1]);
      }
    }
    ctx.stroke();
  }
}

export function groundPolygon(cam, xs, ys, terrain) {
  return projectPoly(
    cam,
    xs,
    ys,
    terrain ? xs.map((x, i) => terrain.height(x, ys[i])) : null,
  );
}

// A tap selects the ground that was actually drawn under it. Start with the
// plane intersection then intersect that same ray with the inferred height.
// The camera looks steeply down on the playable aiming region.
export function groundUnder(view, cam, x, y, terrain) {
  const flat = unprojectView(view, cam, x, y);
  if (!flat || !terrain?.cells.length || cam.pz === 0) return flat;
  let at = flat;
  for (let i = 0; i < 6; i++) {
    const t = 1 - terrain.height(at.x, at.y) / cam.pz;
    const next = {
      x: cam.px + (flat.x - cam.px) * t,
      y: cam.py + (flat.y - cam.py) * t,
    };
    if (Math.abs(at.x - next.x) + Math.abs(at.y - next.y) < 1e-6) return next;
    at = next;
  }
  return at;
}
