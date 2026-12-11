// Your games' words (src/ui/your-games.js; the 3.0 polish's Games board): a row's
// people, the one game's line and result, and the day.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  rowWords,
  gameLine,
  resultWords,
  dayWords,
  pitchTitle,
  personName,
} from "../../src/ui/your-games.js";

const KAI = { name: "Kai", tag: "#KAZ23456" };
const JO = { name: "Jo", tag: "#JBERG234" };
const NOOR = { name: "Noor", tag: "#NHADD234" };

test("a row: won or lost, with whom, against whom", () => {
  assert.equal(
    rowWords({ kind: "pitch", won: true, with: [KAI], vs: [JO, NOOR] }),
    "Won with Kai · vs Jo, Noor",
  );
  assert.equal(rowWords({ kind: "pitch", won: false, vs: [JO] }), "Lost vs Jo");
  assert.equal(
    rowWords({
      kind: "device",
      won: true,
      vs: [{ name: "Club Bot", bot: "club" }],
    }),
    "Won vs Club Bot",
  );
  // a result not verified yet
  assert.equal(
    rowWords({ kind: "pitch", won: null, vs: [JO] }),
    "Played vs Jo",
  );
  // watched: the two sides
  assert.equal(
    rowWords({
      kind: "watched",
      won: null,
      vs: [{ name: "Ana" }, { name: "Lukas" }],
    }),
    "Watched · Ana vs Lukas",
  );
  // the api's split keeps one against two apart (not halves)
  assert.equal(
    rowWords({
      kind: "watched",
      won: null,
      vs: [{ name: "Ana" }, { name: "Kai" }, { name: "Jo" }],
      split: 1,
    }),
    "Watched · Ana vs Kai, Jo",
  );
  // a guest's own list keeps plain names
  assert.equal(
    rowWords({ kind: "pitch", won: true, with: [], vs: ["Brave Birch"] }),
    "Won vs Brave Birch",
  );
});

test("a person: a deleted account by its tag", () => {
  assert.equal(
    personName({ name: null, tag: "#NHADD234", gone: true }),
    "#NHADD234",
  );
  assert.equal(personName("Salty Moss"), "Salty Moss");
});

test("a pitch: its name, else its tag, else Backyard", () => {
  assert.equal(
    pitchTitle({ pitch: { name: "Kelp Cove", tag: "#FRST2345" } }),
    "Kelp Cove",
  );
  assert.equal(
    pitchTitle({ pitch: { name: null, tag: "#FRST2345" } }),
    "#FRST2345",
  );
  assert.equal(pitchTitle({ kind: "device", pitch: null }), "Backyard");
});

test("one game: when, the sides and how it ended", () => {
  const now = new Date(2026, 11, 11, 21, 0).getTime();
  const at = new Date(2026, 11, 11, 19, 40).getTime();
  const players = [{ side: "A" }, { side: "A" }, { side: "B" }, { side: "B" }];
  assert.equal(
    gameLine({ at, players, result: { turn: 11, how: "king" } }, now),
    "Today at 7:40 PM · 2 v 2 · king down on turn 11.",
  );
  assert.match(
    gameLine({ at, players, result: { turn: 4, how: "resigned" } }, now),
    /resigned on turn 4\.$/,
  );
  assert.equal(resultWords({ result: { winner: "A" } }, "A"), "You won");
  assert.equal(resultWords({ result: { winner: "A" } }, "B"), "You lost");
  assert.equal(resultWords({ result: { winner: "B" } }, null), "Team B won");
});

test("the day: Today, Yesterday, a weekday, a date", () => {
  const now = new Date(2026, 11, 11, 12).getTime();
  assert.equal(dayWords(new Date(2026, 11, 11, 1).getTime(), now), "Today");
  assert.equal(
    dayWords(new Date(2026, 11, 10, 23).getTime(), now),
    "Yesterday",
  );
  assert.equal(dayWords(new Date(2026, 11, 8, 12).getTime(), now), "Tue");
  assert.equal(dayWords(new Date(2026, 11, 2, 12).getTime(), now), "2 Dec");
});
