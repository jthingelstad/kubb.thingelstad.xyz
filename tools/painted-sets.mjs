// The canvas renderer and the reel renderer import this small table directly.
// Vendor sync writes it once. Every site build checks it against wood.sets.
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { Engine } from "../src/engine/index.js";
import { bundleLua } from "./lua-bundle.mjs";

const file = new URL("../src/render/painted-sets.json", import.meta.url);
const color = (rgb) => "#" + rgb.toString(16).padStart(6, "0");

function paintedSets({ order, names, sets }) {
  const paints = {};
  for (const id of order) {
    const set = sets[id];
    paints[id] = set
      ? {
          name: names[id],
          bands: set.bands.map(([from, to, rgb]) => ({
            from,
            to,
            paint: color(rgb),
          })),
          detail: set.detail,
          detailPaint: color(set.detailRgb),
          crown: color(set.head),
          emblem: set.emblem,
          emblemPaint: color(set.emblemRgb),
        }
      : null;
  }
  return JSON.stringify(paints, null, 2) + "\n";
}

export function checkPaintedSets(catalogue) {
  if (fs.readFileSync(file, "utf8") !== paintedSets(catalogue)) {
    throw new Error(
      "Painted sets differ from the engine. Run node tools/painted-sets.mjs to regenerate them.",
    );
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const engine = await Engine.create({ sources: bundleLua() });
  try {
    fs.writeFileSync(file, paintedSets(engine.call("wood.sets")));
  } finally {
    engine.lua.global.close();
  }
}
