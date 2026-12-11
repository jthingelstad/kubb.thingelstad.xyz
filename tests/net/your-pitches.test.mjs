// Your pitches, a pitch's card and the pitches on a profile (Throwing Wood 3.0): the
// words and the reading of the api's answers. The flows run in
// tests/game/finding-client.test.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { FIND_WORDS, cardOf, dayWords } from "../../src/net/finding.js";
import {
  PITCH_CARD_TEXT,
  pitchFacts,
  pitchLine,
} from "../../src/ui/pitch-card.js";
import {
  YOU_TEXT,
  agoWords,
  groupPitches,
  profileLine,
  yourLine,
} from "../../src/ui/you.js";
import { gotItOn } from "../../src/ui/badges-board.js";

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

test("when, in a row's words: today, yesterday, a weekday, last week, the month", () => {
  assert.equal(agoWords(NOW - 3600000, NOW), "today");
  assert.equal(agoWords(NOW - DAY, NOW), "yesterday");
  assert.equal(agoWords(NOW - 3 * DAY, NOW), "Monday");
  assert.equal(agoWords(NOW - 8 * DAY, NOW), "last week");
  assert.equal(agoWords(NOW - 40 * DAY, NOW), "in October");
  assert.equal(gotItOn(new Date(2026, 11, 2).getTime()), "Got it 2 Dec");
});

test("your pitches: each in one group, made beats played beats following", () => {
  const g = groupPitches([
    { code: "aaaaaaaa", mine: true, played: true, followed: true },
    { code: "bbbbbbbb", played: true, followed: true },
    { code: "cccccccc", followed: true },
    { code: "dddddddd", plays: 3 },
  ]);
  assert.deepEqual(
    [g.made, g.played, g.following].map((l) => l.map((p) => p.code)),
    [["aaaaaaaa"], ["bbbbbbbb", "dddddddd"], ["cccccccc"]],
  );
  assert.equal(
    YOU_TEXT.yourLead(33),
    "33 pitches. The ones you made come first.",
  );
});

test("a pitch's line on your profile and in Your pitches", () => {
  assert.equal(
    profileLine({ scene: "beach", mine: true, last: NOW - 3600000 }, NOW),
    "Beach · made it · last game today",
  );
  assert.equal(
    profileLine({ scene: "snow", plays: 4, last: NOW - DAY }, NOW),
    "Snow · you played 4 · yesterday",
  );
  assert.equal(
    profileLine({ scene: "day", followed: true, last: NOW - 3 * DAY }, NOW),
    "Park · following · Monday",
  );
  assert.equal(
    yourLine({ scene: "snow", plays: 4, last: NOW - DAY }, "played", NOW),
    "Snow · You played 4 · yesterday",
  );
  // a made pitch near its 90 days says so in ink
  const soon = yourLine(
    { scene: "day", mine: true, last: NOW - 81 * DAY, fadesAt: NOW + 9 * DAY },
    "made",
    NOW,
  );
  assert.equal(soon.fades, "Fades in 9 days");
  assert.equal(soon.text, "Park · Fades in 9 days without a game");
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

test("a pitch's card: its scene and mode, its facts, never a code", () => {
  assert.equal(pitchLine({ scene: "beach", mode: "nearby" }), "Beach · Nearby");
  assert.equal(pitchLine({ scene: "moon", mode: "invite" }), "Invite");
  assert.equal(pitchLine({ scene: "day", quick: true }), "Park · Quick Pitch");
  assert.equal(PITCH_CARD_TEXT.games(1), "1 game");
  assert.equal(PITCH_CARD_TEXT.games(12), "12 games");
  // your own pitch: when the last one was; another's: your own games there; how many
  // are on it now, when the api has the live read
  assert.deepEqual(
    pitchFacts({ games: 27, last: NOW - 3600000, on: 2, mine: true }, NOW),
    { games: "27 games", rest: ["last one today", "2 on now"] },
  );
  assert.deepEqual(pitchFacts({ games: 41, you: { games: 4 }, on: 0 }, NOW), {
    games: "41 games",
    rest: ["you played 4", "nobody on now"],
  });
  assert.deepEqual(pitchFacts({ games: 3, on: null }, NOW).rest, []);
  // the risky choice is never the gold one (the Confirms board)
  assert.equal(PITCH_CARD_TEXT.stakes, "PULL UP STAKES");
  assert.equal(
    PITCH_CARD_TEXT.stakesTitle("Kelp Cove"),
    "Pull up stakes at Kelp Cove?",
  );
  assert.equal(PITCH_CARD_TEXT.follow, "FOLLOW");
  assert.equal(PITCH_CARD_TEXT.unfollow, "UNFOLLOW");
  // a profile, never a card: the word stays off the screen
  for (const v of Object.values(PITCH_CARD_TEXT)) {
    const w = typeof v === "function" ? v("X") : v;
    if (typeof w === "string") assert.doesNotMatch(w, /\bcard\b/i, w);
  }
});
