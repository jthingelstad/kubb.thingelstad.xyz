// The pieces /engine/ shows in 3D (public/js/pieces.js): each kubb set's kubb, king and
// baton as the newest carried engine models them, read at build time from its
// `wood.sets` and `wood.piece` (kubb-engine docs/SESSION.md "Wood", since 1.13.5) with
// the pointer tune in force, so the page shows exactly what every 3D client draws.
// Only the sets in the Park's daylight (Jamie, 2026-12-05: the sets, not the scenes'
// looks). Numbers are rounded to 0.01 mm and 1/10000 of a normal or a texture
// coordinate, which no screen can show.
//
//   const data = await piecesData();   // { engine, sets: [{ id, name }], meshes, sizes, paints }
import { Engine } from "../src/engine/index.js";
import { bundleLua } from "./lua-bundle.mjs";
import { checkRenderPaints } from "./render-paints.mjs";

const KINDS = ["kubb", "king", "baton"];

const round = (list, step) => list.map((v) => Math.round(v / step) * step);
const tidy = (list, step) => round(list, step).map((v) => Number(v.toFixed(6)));

export async function piecesData(sources = bundleLua()) {
  const engine = await Engine.create({ sources });
  try {
    const catalogue = engine.call("wood.sets");
    const { order, names } = catalogue;
    if (!Array.isArray(order) || !names)
      throw new Error(
        "the engine names no sets (wood.sets order and names: 1.13.8)",
      );
    checkRenderPaints(engine, catalogue);
    const out = {
      engine: engine.version,
      sets: order.map((id) => ({ id, name: names[id] ?? id })),
      meshes: {},
      sizes: {},
      paints: {},
    };
    for (const kind of KINDS) {
      const p = engine.call("wood.piece", {
        kind,
        set: "classic",
        look: "day",
      });
      const m = p.mesh;
      out.meshes[kind] = {
        positions: tidy(m.positions, 1e-5),
        normals: tidy(m.normals, 1e-4),
        uvs: tidy(m.uvs, 1e-4),
        indices: m.indices,
        parts: m.parts,
      };
      out.sizes[kind] = p.size;
    }
    for (const { id } of out.sets) {
      out.paints[id] = {};
      for (const kind of KINDS)
        out.paints[id][kind] = engine.call("wood.piece", {
          kind,
          set: id,
          look: "day",
        }).paint;
    }
    return out;
  } finally {
    engine.lua?.global?.close?.();
  }
}
