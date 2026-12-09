// Scene first (src/ui/scene-tiles.js; 2.1.2, the canvas's Scenes board): the nine
// scenes in three labelled rows, Everyday, Demanding and Unreal, each scene's group the
// engine's own (core/scenes.lua `group`), and one line about the scene picked.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  SCENE_INFO,
  SCENE_GROUPS,
  sceneLine,
  sceneShort,
} from "../../src/ui/scene-tiles.js";

const lua = readFileSync(
  new URL("../../vendor/engine/core/scenes.lua", import.meta.url),
  "utf8",
);
const engineGroups = Object.fromEntries(
  [...lua.matchAll(/\{ id = "([a-z]+)", group = "([a-z]+)"/g)].map((m) => [
    m[1],
    m[2],
  ]),
);

test("every scene's group is the engine's, and every engine scene is listed", () => {
  assert.equal(Object.keys(engineGroups).length, 9);
  assert.deepEqual(
    Object.keys(SCENE_INFO).sort(),
    Object.keys(engineGroups).sort(),
  );
  for (const [id, g] of Object.entries(engineGroups))
    assert.equal(SCENE_INFO[id].group, g, id);
  assert.deepEqual(
    SCENE_GROUPS.map(([g]) => g),
    ["everyday", "demanding", "unreal"],
  );
  for (const [g] of SCENE_GROUPS)
    assert.equal(
      Object.values(SCENE_INFO).filter((s) => s.group === g).length,
      3,
      g,
    );
});

test("the picked scene's line and the plate's short line", () => {
  assert.equal(
    sceneShort("snow", "Snow"),
    "Snow · Demanding · changes as you play",
  );
  assert.equal(
    sceneLine("day", "Park"),
    "Park, Everyday. Forgiving and relaxed: a weekend pitch in the corner of the park.",
  );
  // a scene the table does not know: its name alone
  assert.equal(sceneLine("moon", "Moon"), "Moon");
  for (const s of Object.values(SCENE_INFO)) {
    assert.ok(s.short.length <= 24, s.short);
    assert.match(s.feel, /\.$/);
  }
});
