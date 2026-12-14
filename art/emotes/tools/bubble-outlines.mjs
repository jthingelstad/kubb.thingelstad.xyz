import { createCanvas, loadImage } from "@napi-rs/canvas";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import assert from "node:assert/strict";

const ink = [33, 26, 18];
const outlines = { club: [242, 183, 5], pro: [142, 68, 173] };

export async function buildBubbleOutlines(output, shells) {
  const width = 492,
    height = 372;
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");
  const originals = {};
  for (const [role, path] of Object.entries(shells)) {
    const layer = await loadImage(join(output, path));
    assert.equal(layer.width, width);
    assert.equal(layer.height, height);
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(layer, 0, 0);
    originals[role] = ctx.getImageData(0, 0, width, height).data;
  }

  // In the 3x masters, ink and shadow are the same color. Recover just the
  // stroke's outer coverage from the unshadowed upper left of the straight
  // shell, reflected around its center (168, 186). The top tail is clear
  // of the shadow too. Reuse its coverage at each original tip.
  function outerAlpha(role, x, y) {
    const u = Math.min(x, 335 - x),
      v = Math.min(y, 371 - y);
    const alpha = (pixels, x, y) => pixels[4 * (y * width + x) + 3];
    const tail = (dx, depth) =>
      depth >= 0 && depth < 21 && Math.abs(dx) <= 22
        ? alpha(originals.opponent, 117 + dx, 60 + depth)
        : 0;
    if (role === "opponent" && y < 81) return tail(x - 117, y - 60);
    if (role === "you" && y >= 291) return tail(x - 114, 311 - y);
    if (role === "spectator" && x >= 291) return tail(y - 219, 311 - x);
    return u < 0 || v < 0 ? 0 : alpha(originals.collection, u, v);
  }

  const byTier = { beginner: shells };
  for (const [tier, rgb] of Object.entries(outlines)) {
    byTier[tier] = {};
    for (const [role, source] of Object.entries(originals)) {
      const image = ctx.createImageData(width, height);
      image.data.set(source);
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const i = 4 * (y * width + x);
          if (!source[i + 3] || source[i] === 255) continue;
          // The cream fill has full red. Its mix with ink gives the
          // inner antialiasing, independent of the original pixel alpha.
          const coverage = Math.min(
            1,
            outerAlpha(role, x, y) / source[i + 3],
            (255 - source[i]) / (255 - ink[0]),
          );
          for (let c = 0; c < 3; c++)
            image.data[i + c] = source[i + c] + coverage * (rgb[c] - ink[c]);
        }
      }
      ctx.putImageData(image, 0, 0);
      const path = `bubbles/bubble-${role}-${tier}.png`;
      await writeFile(join(output, path), canvas.toBuffer("image/png"));
      byTier[tier][role] = path;
    }
  }
  return byTier;
}
