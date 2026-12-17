// The blind throw to go's sealed batons (Game.blindStep, docs/MULTIPLAYER.md): applied
// and sent in a live match, never while a replay drives the Game. A pitch's REPLAY after
// a match with the throw for first reached the batons this browser sealed in the live
// match, and the engine's "a replay is read only" was an uncaught error on the page.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Game } from "../../src/game/game.js";

function gameAt({ driver = null } = {}) {
  const game = Object.create(Game.prototype);
  const applied = [];
  Object.assign(game, {
    mode: "match",
    driver,
    need: {
      kind: "togo",
      round: 1,
      blind: { committed: {} },
      thrown: {},
      throwers: { A: {}, B: { cpu: true } },
    },
    blindKept: new Map([
      [
        "1:A",
        { commit: { type: "togoCommit" }, reveal: { type: "togoReveal" } },
      ],
    ]),
    applyOwn(action) {
      applied.push(action.type);
      return { ok: true };
    },
  });
  return { game, applied };
}

test("a live match applies the commitment this browser sealed", () => {
  const { game, applied } = gameAt();
  assert.equal(game.blindStep(), true);
  assert.deepEqual(applied, ["togoCommit"]);
});

test("a replay driving the Game applies nothing of the live match's batons", () => {
  const { game, applied } = gameAt({ driver: () => {} });
  assert.equal(game.blindStep(), false);
  assert.deepEqual(applied, []);
});
