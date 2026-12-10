// Your pitches, a pitch's card and the pitches on a profile (Throwing Wood 3.0): the
// words and the reading of the api's answers. The flows run in
// tests/game/finding-client.test.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { FIND_WORDS, cardOf, dayWords } from "../../src/net/finding.js";
import { topPlayed, ACCOUNT_TEXT } from "../../src/ui/account.js";
import { PITCH_CARD_TEXT, pitchLine } from "../../src/ui/pitch-card.js";

const NOW = new Date(2026, 11, 10, 20, 0).getTime();
const DAY = 86400000;

test("when a pitch's last game was: today, yesterday, a weekday, a date", () => {
  assert.equal(dayWords(NOW - 3600000, NOW), "today");
  assert.equal(dayWords(NOW - DAY, NOW), "yesterday");
  assert.equal(dayWords(NOW - 3 * DAY, NOW), "Monday");
  assert.equal(dayWords(new Date(2026, 0, 3).getTime(), NOW), "3 Jan");
  assert.equal(dayWords("nonsense", NOW), "");
});

test("a row of Your pitches: the last game and your own games", () => {
  assert.equal(FIND_WORDS.yourLine({ last: null, plays: 0 }), "No games yet");
  assert.match(
    FIND_WORDS.yourLine({ last: Date.now(), plays: 1 }),
    /^Last game today · you played 1$/,
  );
  assert.match(
    FIND_WORDS.yourLine({ last: Date.now(), plays: 4 }),
    /you played 4$/,
  );
  assert.equal(FIND_WORDS.yourMade, "YOURS");
});

test("the pitches you play on most: by your games, three at most, none unplayed", () => {
  const list = [
    { code: "a", name: "A", plays: 2, last: 5 },
    { code: "b", name: "B", plays: 0, last: 9 },
    { code: "c", name: "C", plays: 7, last: 1 },
    { code: "d", name: "D", plays: 2, last: 8 },
    { code: "e", name: "E", plays: 1, last: 9 },
    { code: "f", name: "F" },
  ];
  assert.deepEqual(
    topPlayed(list).map((p) => p.name),
    ["C", "D", "A"],
  );
  assert.deepEqual(topPlayed(null), []);
  assert.equal(ACCOUNT_TEXT.pitchGames(1), "1 game");
});

test("another player's card: the pitches they play on most, names only, three at most", () => {
  const member = (pitches) => ({
    card: { name: "Salty Moss", king: "beach", signedIn: true, pitches },
  });
  assert.deepEqual(cardOf(member(["Acorn Field", "Acorn Green"])).pitches, [
    "Acorn Field",
    "Acorn Green",
  ]);
  assert.deepEqual(
    cardOf(member(["A", 7, "", "x".repeat(81), "B", "C", "D"])).pitches,
    ["A", "B", "C"],
  );
  // a card without them (a pitch server before 25) reads as before
  assert.equal("pitches" in cardOf(member(undefined)), false);
  assert.equal("pitches" in cardOf(member("Acorn Field")), false);
});

test("a pitch's card: its scene and mode, its games, never a code", () => {
  assert.equal(
    pitchLine({ scene: "beach", mode: "nearby" }),
    "Beach · Open, nearby",
  );
  assert.equal(pitchLine({ scene: "moon", mode: "invite" }), "Invite only");
  assert.equal(
    pitchLine({ scene: "day", couch: true }),
    "Park · One device, passed around",
  );
  assert.equal(PITCH_CARD_TEXT.games(0), "No games played here yet");
  assert.equal(PITCH_CARD_TEXT.games(1), "1 game played here");
  assert.equal(PITCH_CARD_TEXT.games(12), "12 games played here");
  // the risky choice is never the gold one (the You board)
  assert.equal(PITCH_CARD_TEXT.keep, "KEEP IT");
  assert.equal(PITCH_CARD_TEXT.stakes, "PULL UP STAKES");
  // a profile, never a card: the word stays off the screen
  for (const v of Object.values(PITCH_CARD_TEXT)) {
    const w = typeof v === "function" ? v("X") : v;
    if (typeof w === "string") assert.doesNotMatch(w, /\bcard\b/i, w);
  }
});
