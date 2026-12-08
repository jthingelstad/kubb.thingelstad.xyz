// How the game looks, served (the engine's docs/SESSION.md "Look", since 1.13.12): the
// site serves the newest vendored engine's look at /look.json for the Apple apps and the
// web page to give their engines with look.apply (docs/VERSIONS.md "/look.json"). It is
// the engine's own look.make of the web's recolouring, src/render/look-over.json (`{}`:
// the engine's bundled look), so the engine checks every colour and writes the hash; never
// written by hand. The renderer's painted sets and grounds are made from the same look
// (tools/render-paints.mjs), so what the web bundles is what it serves.
//
// A recolouring is a part of a look: only scenes, sets and pieces the engine has, only
// keys it has, colours as integers 0 to 0xffffff, alphas 0 to 1. Shapes, surfaces, which
// sets a scene offers and everything the physics reads are not in a look.
import fs from "node:fs";
import { Engine } from "../src/engine/index.js";
import { bundleLua } from "./lua-bundle.mjs";

export const LOOK_PATH = "/look.json";
export const LOOK_OVER = new URL(
  "../src/render/look-over.json",
  import.meta.url,
);
// the most text the engine reads (look.TEXT_MAX)
export const LOOK_MAX = 64 * 1024;

export const lookOver = () => JSON.parse(fs.readFileSync(LOOK_OVER, "utf8"));

// The look made by an engine from the web's recolouring; throws when the engine refuses it.
export function madeLook(engine, over = lookOver()) {
  const made = engine.call("look.make", { over });
  if (!made?.ok) throw new Error(`src/render/look-over.json: ${made?.why}`);
  return made.look;
}

export async function engineLook(over) {
  const e = await Engine.create({ sources: bundleLua() });
  try {
    return madeLook(e, over);
  } finally {
    try {
      e.lua.global.close();
    } catch {
      // closed already
    }
  }
}

export const lookText = (look) => `${JSON.stringify(look, null, 2)}\n`;
