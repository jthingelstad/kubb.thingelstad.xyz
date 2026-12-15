// The lobby's words and seat plan (web 3.1.4, src/ui/lobby-words.js; the canvas's
// LWait, LSeatOpen, LSeatPerson, LSeatBot, LMenu, LOptions and LGuest boards): the head
// line, the "This game" line, the Watching line, the bots, the seats under Us and Them.
// The iPhone and the TV mirror these (docs/MULTIPLAYER.md "The lobby").
import { test } from "node:test";
import assert from "node:assert/strict";
import "../net/room-engine.mjs";

const {
  headFacts,
  gameLine,
  watchingLine,
  LOBBY_TEXT,
  BOT_PLAYS,
  BOT_LEVELS,
  seatPlan,
  sidesOf,
  sidesChoices,
  sideWords,
  shuffled,
} = await import("../../src/ui/lobby-words.js");

test("the head pill: the scene, how it is found, a lock for a PIN, the tag", () => {
  assert.deepEqual(headFacts({ scene: "Snow", mode: "nearby", pin: true }), {
    words: ["Snow", "Nearby"],
    pin: true,
    tag: null,
  });
  assert.deepEqual(
    headFacts({ scene: "Park", mode: "invite", tag: "#K7QM3RXT" }),
    { words: ["Park", "Invite only"], pin: false, tag: "#K7QM3RXT" },
  );
  assert.deepEqual(headFacts({ scene: "Park", mode: "open" }).words, [
    "Park",
    "Open pitch",
  ]);
  // a Quick Pitch: today only, never a PIN or a tag
  assert.deepEqual(
    headFacts({ scene: "Beach", quick: true, pin: true, tag: "#X" }),
    { words: ["Beach", "today only"], pin: false, tag: null },
  );
  // a house pitch: its level
  assert.deepEqual(headFacts({ scene: "Park", house: "club" }).words, [
    "Park",
    LOBBY_TEXT.house,
    "Club",
  ]);
});

test("This game: one line, the sides first, defaults left out", () => {
  assert.equal(
    gameLine(
      { opening: "2-4-6", raising: "hand", wind: "off", togo: "on" },
      { sides: 2 },
    ),
    "2 v 2 · 2-4-6 · wind off · throw for first",
  );
  assert.equal(
    gameLine({ opening: "six", raising: "auto", togo: "off" }),
    "6 batons · raise auto",
  );
});

test("Watching: two names, then how many more; Nobody", () => {
  assert.equal(watchingLine([]), "Nobody");
  assert.equal(watchingLine(["Bold Birch"]), "Bold Birch");
  assert.equal(watchingLine(["A", "B", "C", "D"]), "A, B and 2 more");
});

test("the bots: three levels, a line each", () => {
  assert.deepEqual(
    BOT_LEVELS.map(([v]) => v),
    ["beginner", "club", "pro"],
  );
  for (const [v] of BOT_LEVELS) assert.ok(BOT_PLAYS[v].line.endsWith("."));
});

test("one main action and short labels", () => {
  assert.equal(LOBBY_TEXT.play, "PLAY");
  assert.equal(LOBBY_TEXT.ready, "READY");
  assert.equal(LOBBY_TEXT.sitOut, "SIT OUT");
  assert.equal(LOBBY_TEXT.removeBot, "REMOVE BOT");
  assert.equal(LOBBY_TEXT.remove, "REMOVE FROM PITCH");
  assert.equal(LOBBY_TEXT.moveTo("Them"), "MOVE TO THEM");
  assert.equal(LOBBY_TEXT.openSeats(1), "1 seat open: tap it to fill");
  assert.equal(LOBBY_TEXT.openSeats(2), "2 seats open: tap to fill");
  assert.equal(LOBBY_TEXT.emptySide("Them", "Pro Bot"), "Them: Pro Bot plays");
});

test("your side is Us; a watcher sees the team names", () => {
  const name = (s) => `Team ${s}`;
  assert.deepEqual(sideWords("A", name), { A: "Us", B: "Them" });
  assert.deepEqual(sideWords("B", name), { A: "Them", B: "Us" });
  assert.deepEqual(sideWords(null, name), { A: "Team A", B: "Team B" });
});

test("the sides: 1 v 1 unless the host set more; never fewer than a side has", () => {
  assert.equal(sidesOf({}), 1);
  assert.equal(sidesOf({ sides: 3 }), 3);
  assert.equal(sidesOf({ sides: 4 }), 1);
  assert.deepEqual(sidesChoices({ A: ["a", "b", "c"], B: [] }), [
    [1, "1 v 1", true],
    [2, "2 v 2", true],
    [3, "3 v 3", false],
    [6, "6 v 6", false],
  ]);
});

test("seats: open ones fill a side to the size; a side nobody is on is the bot's", () => {
  const plan = seatPlan({ A: ["a"], B: [] }, 2);
  assert.deepEqual(plan.A, [{ id: "a" }, { open: true }]);
  assert.equal(plan.B.length, 2);
  // only seats beside a player hold PLAY back
  assert.equal(plan.open, 1);
  assert.deepEqual(plan.empty, ["B"]);
  // full: nothing open, but someone not seated still finds a seat to tap
  const full = seatPlan({ A: ["a", "b"], B: ["c", "d"] }, 2, {
    unseated: true,
  });
  assert.equal(full.open, 0);
  assert.deepEqual(full.A.at(-1), { open: true });
});

test("Shuffle teams keeps each side's size and everyone in it", () => {
  let i = 0;
  const r = [0.9, 0.1, 0.5];
  const out = shuffled({ A: ["a", "b"], B: ["c", "d"] }, () => r[i++ % 3]);
  assert.equal(out.A.length, 2);
  assert.equal(out.B.length, 2);
  assert.deepEqual([...out.A, ...out.B].sort(), ["a", "b", "c", "d"]);
});
