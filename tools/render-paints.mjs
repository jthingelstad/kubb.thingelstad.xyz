// Engine colours used by the canvas and reel renderers. Vendor sync writes the
// tables, and each site build checks them against the newest carried engine.
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { Engine } from "../src/engine/index.js";
import { bundleLua } from "./lua-bundle.mjs";

const render = new URL("../src/render/", import.meta.url);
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
  return paints;
}

// The three outdoor ground palettes the web draws directly from wood.palette.
function sceneGrounds({ scenes }) {
  const grounds = {};
  for (const scene of ["beach", "snow", "tournament"]) {
    const ground = scenes[scene].ground;
    const fields = [
      "pitch",
      ...(scene === "tournament" ? ["stripe"] : []),
      "rough",
      "speck",
      "sky",
      "haze",
      "line",
    ];
    grounds[scene] = Object.fromEntries(
      fields.map((field) => [field, color(ground[field])]),
    );
  }
  return grounds;
}

function renderPaints(engine, catalogue) {
  return {
    "painted-sets.json": paintedSets(catalogue),
    "scene-grounds.json": sceneGrounds(engine.call("wood.palette")),
  };
}

function contents(table) {
  return JSON.stringify(table, null, 2) + "\n";
}

export function checkRenderPaints(engine, catalogue) {
  for (const [name, table] of Object.entries(renderPaints(engine, catalogue))) {
    if (fs.readFileSync(new URL(name, render), "utf8") !== contents(table)) {
      throw new Error(
        `${name} differs from the engine. Run node tools/render-paints.mjs to regenerate it.`,
      );
    }
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const engine = await Engine.create({ sources: bundleLua() });
  try {
    const paints = renderPaints(engine, engine.call("wood.sets"));
    for (const [name, table] of Object.entries(paints)) {
      fs.writeFileSync(new URL(name, render), contents(table));
    }
  } finally {
    engine.lua.global.close();
  }
}
