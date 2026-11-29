// The regular pitch carries material. A local grid replaces its geometry at
// the finer spacing around a physical feature, in permanent pitch coordinates.
function location(grid, x, y) {
  const u = Math.max(0, Math.min(grid.nx - 1, (x - grid.x0) / grid.step));
  const v = Math.max(0, Math.min(grid.ny - 1, (y - grid.y0) / grid.step));
  const i = Math.min(Math.floor(u), grid.nx - 2);
  const j = Math.min(Math.floor(v), grid.ny - 2);
  return { k: j * grid.nx + i, a: u - i, b: v - j };
}

function sample(grid, key, { k, a, b }) {
  const f = grid[key];
  return (
    (1 - b) * ((1 - a) * f[k] + a * f[k + 1]) +
    b * ((1 - a) * f[k + grid.nx] + a * f[k + grid.nx + 1])
  );
}

const epsilon = 1e-8;
function axisCuts(lo, step, count, patches, origin, size) {
  const cuts = Array.from({ length: count - 1 }, (_, i) => [
    lo + i * step,
    lo + (i + 1) * step,
  ]);
  for (const p of patches) {
    for (let i = -1; i <= p[size]; i++) {
      const x = p[origin] + i * p.step;
      const bin = cuts[Math.floor((x - lo) / step)];
      if (bin && x > bin[0] + epsilon && x < bin[1] - epsilon) bin.push(x);
    }
  }
  return cuts.map((bin) =>
    bin.sort((a, b) => a - b).filter((x, i) => !i || x - bin[i - 1] > epsilon),
  );
}

function interval(axis, x) {
  let i = 0;
  while (i < axis.length - 2 && x > axis[i + 1]) i++;
  return i;
}

export function terrainDetails(pitch) {
  if (!pitch.detail?.length) return null;
  const { x0, y0, nx, ny, step } = pitch;
  const patches = pitch.detail.map((p) => ({
    ...p,
    x1: p.x0 + (p.nx - 1) * p.step,
    y1: p.y0 + (p.ny - 1) * p.step,
  }));
  // A shared coarse edge has the same fine knots on either side. Ordinary
  // cells beyond the patches retain their two triangles and linear edges.
  const cols = axisCuts(x0, step, nx, patches, "x0", "nx");
  const rows = axisCuts(y0, step, ny, patches, "y0", "ny");
  const refined = new Map();
  for (let j = 0; j < ny - 1; j++)
    for (let i = 0; i < nx - 1; i++) {
      const xs = cols[i],
        ys = rows[j];
      // At the exterior edge the blend is already entirely coarse. A cell
      // that only touches that edge keeps its ordinary mesh and shared edge.
      const touching = patches.filter(
        (p) =>
          p.x0 - p.step < xs.at(-1) - epsilon &&
          p.x1 + p.step > xs[0] + epsilon &&
          p.y0 - p.step < ys.at(-1) - epsilon &&
          p.y1 + p.step > ys[0] + epsilon,
      );
      if (!touching.length) continue;
      const nodes = [];
      for (const y of ys)
        for (const x of xs) {
          let detail,
            weight = 0;
          for (const p of touching) {
            const dx = Math.max(p.x0 - x, x - p.x1, 0),
              dy = Math.max(p.y0 - y, y - p.y1, 0);
            const w =
              Math.max(0, 1 - dx / p.step) * Math.max(0, 1 - dy / p.step);
            if (w > weight) {
              detail = p;
              weight = w;
            }
          }
          // The outer sample ring joins the last measured fine height to the
          // coarser surface without a vertical step at the edge of a footprint.
          const coarseCell = location(pitch, x, y);
          const detailCell = detail && location(detail, x, y);
          const terrainSample = (key) => {
            const coarse = sample(pitch, key, coarseCell);
            return detail
              ? coarse + weight * (sample(detail, key, detailCell) - coarse)
              : coarse;
          };
          nodes.push({
            x,
            y,
            h: terrainSample("h"),
            slopeX: terrainSample("slopeX"),
            slopeY: terrainSample("slopeY"),
            hard: sample(pitch, "hard", coarseCell),
            thick: sample(pitch, "thick", coarseCell),
          });
        }
      refined.set(j * nx + i, { xs, ys, nodes });
    }
  return {
    cell: (i, j) => refined.get(j * nx + i),
    height(i, j, x, y) {
      const cell = refined.get(j * nx + i);
      if (!cell) return undefined;
      const { xs, ys, nodes } = cell,
        col = interval(xs, x),
        row = interval(ys, y);
      const a = (x - xs[col]) / (xs[col + 1] - xs[col]),
        b = (y - ys[row]) / (ys[row + 1] - ys[row]);
      const k = row * xs.length + col;
      return (
        ((1 - b) * ((1 - a) * nodes[k].h + a * nodes[k + 1].h) +
          b *
            ((1 - a) * nodes[k + xs.length].h +
              a * nodes[k + xs.length + 1].h)) *
        0.001
      );
    },
  };
}

// Adjacent polygons in a colour band share oppositely directed edges. Drop
// those interior edges and draw just the directed boundary, including holes.
// The canvas uses the same nonzero winding fill as the original triangles.
export function detailContours(cells, base, firstVertex, vertexCount) {
  // Only the boundary survives. Index a directed edge by its two local
  // vertex indices, so interior triangles need no per-vertex adjacency sets.
  const groups = new Map();
  for (const { level, corners } of cells) {
    let edges = groups.get(level);
    if (!edges) groups.set(level, (edges = new Set()));
    for (let i = 0; i < corners.length; i++) {
      const a = corners[i] - firstVertex,
        b = corners[(i + 1) % corners.length] - firstVertex;
      if (a !== b && !edges.delete(b * vertexCount + a))
        edges.add(a * vertexCount + b);
    }
  }
  const result = [];
  for (const [level, edges] of groups) {
    const from = new Map();
    for (const edge of edges) {
      const a = firstVertex + Math.floor(edge / vertexCount),
        b = firstVertex + (edge % vertexCount);
      let next = from.get(a);
      if (!next) from.set(a, (next = []));
      next.push(b);
    }
    for (const start of from.keys()) {
      while (from.has(start)) {
        const corners = [];
        let p = start;
        do {
          corners.push(p);
          const to = from.get(p);
          const next = to.shift();
          if (!to.length) from.delete(p);
          p = next;
        } while (p !== start);
        if (corners.length >= 3) result.push({ base, level, corners });
      }
    }
  }
  return result;
}
