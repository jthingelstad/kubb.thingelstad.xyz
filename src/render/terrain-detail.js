// The regular pitch carries material. A local grid replaces its geometry at
// the finer spacing around a physical feature, in permanent pitch coordinates.
function sample(grid, key, x, y) {
  const u = Math.max(0, Math.min(grid.nx - 1, (x - grid.x0) / grid.step));
  const v = Math.max(0, Math.min(grid.ny - 1, (y - grid.y0) / grid.step));
  const i = Math.min(Math.floor(u), grid.nx - 2);
  const j = Math.min(Math.floor(v), grid.ny - 2);
  const k = j * grid.nx + i,
    a = u - i,
    b = v - j,
    f = grid[key];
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
      const touching = patches.filter(
        (p) =>
          p.x0 - p.step <= xs.at(-1) + epsilon &&
          p.x1 + p.step >= xs[0] - epsilon &&
          p.y0 - p.step <= ys.at(-1) + epsilon &&
          p.y1 + p.step >= ys[0] - epsilon,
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
          const terrainSample = (key) => {
            const coarse = sample(pitch, key, x, y);
            return detail
              ? coarse + weight * (sample(detail, key, x, y) - coarse)
              : coarse;
          };
          nodes.push({
            x,
            y,
            h: terrainSample("h"),
            slopeX: terrainSample("slopeX"),
            slopeY: terrainSample("slopeY"),
            hard: sample(pitch, "hard", x, y),
            thick: sample(pitch, "thick", x, y),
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
export function detailContours(cells) {
  const groups = new Map();
  for (const { base, level, corners } of cells) {
    const key = base + "," + level;
    if (!groups.has(key)) groups.set(key, { base, level, from: new Map() });
    const { from } = groups.get(key);
    for (let i = 0; i < corners.length; i++) {
      const a = corners[i],
        b = corners[(i + 1) % corners.length];
      if (a === b) continue;
      const opposite = from.get(b);
      if (opposite?.delete(a)) {
        if (!opposite.size) from.delete(b);
      } else {
        if (!from.has(a)) from.set(a, new Set());
        from.get(a).add(b);
      }
    }
  }
  const result = [];
  for (const { base, level, from } of groups.values()) {
    while (from.size) {
      const start = from.keys().next().value,
        corners = [];
      let p = start;
      do {
        corners.push(p);
        const to = from.get(p),
          next = to.values().next().value;
        to.delete(next);
        if (!to.size) from.delete(p);
        p = next;
      } while (p !== start);
      if (corners.length >= 3) result.push({ base, level, corners });
    }
  }
  return result;
}
