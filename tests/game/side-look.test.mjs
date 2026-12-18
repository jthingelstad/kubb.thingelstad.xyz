// The score strip's sides (Game.sideLook, hud.js updateStrip). In a match against the
// computer the bot's side is its level's bot, with the bot's face. A replay plays no
// side, and it named that side "Computer" with a guest's face while the rail said
// "Beginner Bot" (web 3.2.4): the "Computer" side is the bot there too.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { Game } from "../../src/game/game.js";
import { startSocial, resetSocial } from "../../src/net/social.js";
import { VERSIONS_SCHEMA } from "../../src/site/versions.mjs";

// the bot words, as /versions.json turns them on
before(async () => {
  resetSocial();
  await startSocial({
    fetch: async () => ({
      ok: true,
      json: async () => ({ schema: VERSIONS_SCHEMA, social: { bots: true } }),
    }),
    search: "",
    hostname: "play.example",
  });
});

const start = JSON.stringify({
  opts: {
    cpu: ["B"],
    teams: {
      A: { name: "Mossy Myrtle", players: [{ name: "Mossy Myrtle" }] },
      B: {
        name: "Computer",
        players: [{ name: "Computer", level: "beginner" }],
      },
    },
  },
});

function gameAt({ mine = null, teams } = {}) {
  const game = Object.create(Game.prototype);
  Object.assign(game, {
    mode: "match",
    trail: { start },
    need: { teams: teams ?? { A: "Mossy Myrtle", B: "Computer" } },
    mySide: () => mine,
    sideNames: () => null,
  });
  return game;
}

test("the player sees the bot they play by its level", () => {
  const look = gameAt({ mine: "A" }).sideLook("B");
  assert.deepEqual(look, { face: { bot: "beginner" }, name: "Beginner Bot" });
});

test("a replay shows the Computer side as its bot, the person as themselves", () => {
  const game = gameAt();
  assert.deepEqual(game.sideLook("B"), {
    face: { bot: "beginner" },
    name: "Beginner Bot",
  });
  assert.deepEqual(game.sideLook("A"), { face: null, name: "Mossy Myrtle" });
});

test("watching, a side with its own name keeps it", () => {
  const game = gameAt({ teams: { A: "Mossy Myrtle", B: "Bold Birch" } });
  assert.equal(game.sideLook("B").name, "Bold Birch");
});
