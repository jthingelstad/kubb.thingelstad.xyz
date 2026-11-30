import { test } from "node:test";
import assert from "node:assert/strict";
import { Game } from "../../src/game/game.js";
import { Engine } from "../../src/engine/index.js";
import { bundleLua } from "../../tools/lua-bundle.mjs";

test("a carried engine without terrain still draws Beach from the throwing end", async () => {
  for (const version of ["1.4", "1.5", "1.7"]) {
    const engine = await Engine.create({ sources: bundleLua(version) });
    try {
      engine.newMatch({
        scene: "beach",
        surface: "sand",
        first: "B",
        seed: 517,
      });
      const v = engine.view();
      const ground = engine.ground(v);
      assert.equal(ground, null);
      let drawn;
      const game = Object.assign(Object.create(Game.prototype), {
        stage: {
          id: "beach",
          draw: (_ctx, _view, _camera, scene) => {
            drawn = scene;
          },
        },
        mode: "match",
        pinnedLook: true,
        need: v.need,
        viewData: v,
        pitch: ground,
        viewCam: (c) => c,
      });
      game.world({}, {});
      assert.equal(drawn.pitchFrame, "B", version);
    } finally {
      engine.lua.global.close();
    }
  }
});
