import { test } from "node:test";
import assert from "node:assert/strict";
import { Game } from "../../src/game/game.js";
import { Engine } from "../../src/engine/index.js";
import { bundleLua } from "../../tools/lua-bundle.mjs";

test("a carried engine without terrain still draws Beach from the throwing end", async () => {
  for (const version of ["1.5", "1.7"]) {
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

test("the next Beach aim and a rebuilt replay draw the sand left by the throw", async () => {
  const opts = {
    seed: 77,
    scene: "beach",
    surface: "sand",
    cpu: "both",
    computer: "club",
    togo: false,
  };
  async function play(sources) {
    const engine = await Engine.create({ sources });
    try {
      engine.newMatch(opts);
      const start = engine.snapshot();
      const game = Object.assign(Object.create(Game.prototype), { engine });
      game.adoptView(engine.view());
      const fresh = game.pitch;

      let action;
      for (let i = 0; i < 600 && !action; i++)
        action = engine.frame({ dt: 1 / 60 }).action;
      assert.equal(action?.how, "baton");
      const hash = engine.hash().hash;
      const snap = engine.snapshot();

      // The world still holds the starting pitch while this throw plays.
      assert.strictEqual(game.pitch, fresh);
      game.adoptView(engine.view());
      const worn = game.pitch;
      assert.equal(worn.scene, "beach");

      engine.restore(snap);
      game.adoptView(engine.view());
      assert.deepEqual(game.pitch, worn);

      engine.replayLoad({ start, log: [{ a: action, h: hash }] });
      game.adoptView(engine.view());
      assert.deepEqual(game.pitch, fresh);
      const next = engine.replayStep();
      assert.ok(next.ok);
      assert.equal(next.replay.differs, false);
      game.adoptView(engine.view());
      assert.deepEqual(game.pitch, worn);
      engine.replayRewind();
      game.adoptView(engine.view());
      assert.deepEqual(game.pitch, fresh);

      return { fresh, worn, wear: JSON.parse(snap).wear };
    } finally {
      engine.lua.global.close();
    }
  }

  const current = await play(bundleLua());
  assert.ok(current.wear);
  assert.ok(current.worn.detail.length > current.fresh.detail.length);

  const older = await play(bundleLua("1.8"));
  assert.equal(older.wear, undefined);
  assert.strictEqual(older.worn, older.fresh);
});
