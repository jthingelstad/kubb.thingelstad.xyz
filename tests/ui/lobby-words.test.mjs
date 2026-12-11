// The 3.0 lobby's words (src/ui/lobby.js, src/ui/lobby-sheets.js; the canvas's Lobby,
// LobbySheets and Pickers boards): the head line, the "This game" line, the Watching
// line and the bots' lines. The iPhone and the TV mirror these (docs/MULTIPLAYER.md).
import { test } from "node:test";
import assert from "node:assert/strict";
import "../net/room-engine.mjs";

const { headFacts, gameLine, watchingLine, LOBBY_TEXT, THROW_SHORT } =
  await import("../../src/ui/lobby.js");
const { BOT_PLAYS, BOT_LEVELS, LOBBY_SHEET_TEXT } =
  await import("../../src/ui/lobby-sheets.js");

test("the head line: the scene, then how it is found; a lock before PIN", () => {
  assert.deepEqual(headFacts({ scene: "Snow", mode: "nearby", pin: true }), {
    words: ["Snow", "Nearby"],
    pin: true,
  });
  assert.deepEqual(headFacts({ scene: "Park", mode: "invite" }), {
    words: ["Park", "Invite"],
    pin: false,
  });
  assert.deepEqual(headFacts({ scene: "Park", mode: "open" }).words, [
    "Park",
    "Open",
  ]);
  // a Quick Pitch: today only, never a PIN
  assert.deepEqual(headFacts({ scene: "Beach", quick: true, pin: true }), {
    words: ["Beach", "today only"],
    pin: false,
  });
  // a house pitch: its level
  assert.deepEqual(headFacts({ scene: "Park", house: "club" }).words, [
    "Park",
    LOBBY_TEXT.house,
    "Club",
  ]);
  assert.deepEqual(headFacts({ scene: "Park" }).words, ["Park"]);
});

test("This game: one line of the game's options", () => {
  assert.equal(
    gameLine({ opening: "2-4-6", raising: "hand", wind: "off", togo: "on" }),
    "2-4-6 · raise by hand · wind off · throw for first",
  );
  assert.equal(
    gameLine({ opening: "six", raising: "auto", togo: "off" }),
    "6 batons · raise auto",
  );
  // the empty side's bot, only where it plays
  assert.equal(
    gameLine({ opening: "six", computer: "pro" }, { computer: true }),
    "6 batons · empty side: Pro Bot",
  );
  assert.equal(gameLine({ opening: "six", computer: "pro" }), "6 batons");
});

test("Watching: two names, then how many more; Nobody", () => {
  assert.equal(watchingLine([]), "Nobody");
  assert.equal(watchingLine(["Bold Birch"]), "Bold Birch");
  assert.equal(watchingLine(["A", "B"]), "A, B");
  assert.equal(watchingLine(["A", "B", "C", "D"]), "A, B and 2 more");
});

test("the bots: three levels, a line each, named <Level> Bot", () => {
  assert.deepEqual(
    BOT_LEVELS.map(([v]) => v),
    ["beginner", "club", "pro"],
  );
  for (const [v] of BOT_LEVELS) assert.ok(BOT_PLAYS[v].line.endsWith("."));
  assert.equal(LOBBY_SHEET_TEXT.removeBot, "REMOVE BOT");
  assert.equal(LOBBY_SHEET_TEXT.move("B"), "MOVE TO TEAM B");
  assert.equal(LOBBY_SHEET_TEXT.remove, "REMOVE FROM PITCH");
});

test("the lobby's buttons and short throw words", () => {
  assert.equal(LOBBY_TEXT.addBot, "ADD BOT");
  assert.equal(LOBBY_TEXT.play, "PLAY");
  assert.equal(LOBBY_TEXT.back, "BACK");
  assert.equal(LOBBY_TEXT.options, "OPTIONS");
  assert.equal(LOBBY_TEXT.changeScene, "CHANGE SCENE");
  assert.deepEqual(THROW_SHORT, {
    easy: "Easy",
    standard: "Std",
    hard: "Hard",
  });
});
