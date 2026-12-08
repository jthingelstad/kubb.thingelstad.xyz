// The served look on the web (src/render/look.js, docs/VERSIONS.md "/look.json"): the
// renderer's painted sets and scene colours are the engine's look with the web's
// recolouring, a look the engine takes recolours them in place, and anything else (no
// file, offline, not JSON, refused by the engine, an engine without the call) keeps them.
import test from "node:test";
import assert from "node:assert/strict";
import { Engine } from "../../src/engine/index.js";
import { bundleLua } from "../../tools/lua-bundle.mjs";
import { madeLook, lookText, engineLook } from "../../tools/look.mjs";
import {
  paintedSets,
  scenePaints,
  takeServedLook,
  useLook,
  lookRevision,
} from "../../src/render/look.js";
import SETS from "../../src/render/painted-sets.json" with { type: "json" };
import PAINTS from "../../src/render/scene-paints.json" with { type: "json" };
import {
  BEACH,
  MINNESOTA,
  TOURNAMENT,
  setOf,
} from "../../src/render/palette.js";

const engine = await Engine.create({ sources: bundleLua() });
test.after(() => engine.lua.global.close());

const copy = (v) => JSON.parse(JSON.stringify(v));
const answer =
  (text, ok = true) =>
  async () => ({
    ok,
    text: async () => text,
  });

test("the bundled tables are the served look's", async () => {
  const look = await engineLook();
  const { order, names } = engine.call("wood.sets");
  assert.deepEqual(paintedSets({ order, names, sets: look.sets }), SETS);
  assert.deepEqual(scenePaints(look), PAINTS);
  // the scenes draw these very objects
  assert.equal(BEACH, PAINTS.beach.beach);
  assert.equal(MINNESOTA, PAINTS.snow.minnesota);
  assert.equal(TOURNAMENT, PAINTS.tournament.tournament);
  assert.equal(setOf("usa"), SETS.usa);
});

test("useLook recolours the tables in place and keeps set names", () => {
  const sets = copy(SETS);
  const paints = copy(PAINTS);
  const beach = paints.beach.beach.ground;
  const usa = sets.usa;
  const look = madeLook(engine, {
    sets: { usa: { head: 0x00ff00, bands: [[0, 1, 0x112233]] } },
    scenes: { beach: { ground: { pitch: 0x010203 } } },
  });
  const revision = lookRevision;
  assert.equal(useLook(look, sets, paints), look.hash);
  assert.equal(
    lookRevision,
    revision + 1,
    "a cached drawing of the tables is made again",
  );
  useLook(look, sets, paints);
  assert.equal(lookRevision, revision + 1, "the same look changes nothing");
  assert.equal(paints.beach.beach.ground, beach, "the same object");
  assert.equal(beach.pitch, "#010203");
  assert.equal(beach.sky, PAINTS.beach.beach.ground.sky, "the rest kept");
  assert.equal(sets.usa, usa);
  assert.equal(usa.crown, "#00ff00");
  assert.deepEqual(usa.bands, [{ from: 0, to: 1, paint: "#112233" }]);
  assert.equal(usa.name, SETS.usa.name);
  assert.deepEqual(sets.sweden, SETS.sweden);
});

test("takeServedLook gives a served look to the engine and draws it", async () => {
  const look = madeLook(engine, {
    scenes: { snow: { ground: { sky: 0x0a0b0c } } },
  });
  let drawn = null;
  const hash = await takeServedLook({
    engine,
    fetch: answer(lookText(look)),
    use: (l) => ((drawn = l), l.hash),
  });
  assert.equal(hash, look.hash);
  assert.equal(drawn.scenes.snow.ground.sky, 0x0a0b0c);
  assert.equal(engine.call("look.doc").hash, look.hash);
  engine.call("look.apply", {});
});

test("anything else keeps the build's colours", async () => {
  const bundled = engine.call("look.doc").hash;
  const forged = copy(madeLook(engine, {}));
  forged.scenes.day.ground.pitch = 0;
  const cases = {
    "not found": answer("", false),
    offline: async () => {
      throw new TypeError("Failed to fetch");
    },
    "not JSON": answer("<html>"),
    "a hash that does not match": answer(lookText(forged)),
    "an unknown scene": answer(
      JSON.stringify({ format: 1, scenes: { forest: {} }, hash: "00000000" }),
    ),
    "too long": answer(" ".repeat(64 * 1024 + 1)),
  };
  for (const [why, fetch] of Object.entries(cases)) {
    let used = false;
    const hash = await takeServedLook({
      engine,
      fetch,
      use: () => (used = true),
    });
    assert.equal(hash, null, why);
    assert.equal(used, false, why);
    assert.equal(engine.call("look.doc").hash, bundled, why);
  }
  // an engine from before the served look is left alone
  let asked = false;
  const old = {
    call: (m) =>
      m === "engineVersion" ? { features: [] } : assert.fail(`called ${m}`),
  };
  const hash = await takeServedLook({
    engine: old,
    fetch: async () => ((asked = true), answer("{}")()),
  });
  assert.equal(hash, null);
  assert.equal(asked, false);
});
