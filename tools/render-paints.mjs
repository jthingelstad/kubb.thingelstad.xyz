// Engine colours used by the canvas renderer and the server's drawings. Vendor sync writes the
// tables, and each site build checks them against the newest carried engine's look.
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { Engine } from "../src/engine/index.js";
import { bundleLua } from "./lua-bundle.mjs";
import { madeLook } from "./look.mjs";
import { paintedSets, scenePaints } from "../src/render/look.js";

const render = new URL("../src/render/", import.meta.url);

// The tables are made from the look the site serves (tools/look.mjs): the engine's own
// look with the web's recolouring laid over it, so the bundled tables and /look.json agree.
function renderPaints(engine, catalogue) {
  const look = madeLook(engine);
  return {
    "painted-sets.json": paintedSets({ ...catalogue, sets: look.sets }),
    "scene-paints.json": scenePaints(look),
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
