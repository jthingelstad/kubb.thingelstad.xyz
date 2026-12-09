// A pitch's games over evenings (src/replay/games.js; 2.1.2, No Games setting): every
// START is one game, the pitch keeps the evening's running score, a new evening starts
// after an hour with nothing played, and a run of three or more wins is marked.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  evenings,
  tonight,
  tonightWords,
  streaks,
  eveningTitle,
  gameLines,
  gameWords,
  EVENING_GAP_MS,
} from "../../src/replay/games.js";

const MIN = 60 * 1000;
const T0 = Date.UTC(2026, 11, 8, 19, 0); // a Tuesday evening
const g = (n, v, winner) => ({
  n,
  v,
  winner,
  turn: 10,
  names: { A: "Team A", B: "Team B" },
});

// last Tuesday: A, A, A, B; tonight (a day later): A, B, A
const LINES = [
  g(1, T0, "A"),
  g(2, T0 + 20 * MIN, "A"),
  g(3, T0 + 40 * MIN, "A"),
  g(4, T0 + 60 * MIN, "B"),
  g(5, T0 + 24 * 60 * MIN, "A"),
  g(6, T0 + 24 * 60 * MIN + 15 * MIN, "B"),
  g(7, T0 + 24 * 60 * MIN + 30 * MIN, "A"),
];
const NOW = T0 + 24 * 60 * MIN + 45 * MIN;

test("evenings: runs of games with under an hour between them, newest first", () => {
  const e = evenings(LINES);
  assert.equal(e.length, 2);
  assert.deepEqual(
    e.map((x) => x.lines.map((l) => l.n)),
    [
      [7, 6, 5],
      [4, 3, 2, 1],
    ],
  );
  assert.deepEqual(e[0].wins, { A: 2, B: 1 });
  assert.deepEqual(e[1].wins, { A: 3, B: 1 });
  // exactly an hour apart is still the same evening; a minute more is a new one
  assert.equal(
    evenings([g(1, T0, "A"), g(2, T0 + EVENING_GAP_MS, "B")]).length,
    1,
  );
  assert.equal(
    evenings([g(1, T0, "A"), g(2, T0 + EVENING_GAP_MS + MIN, "B")]).length,
    2,
  );
  // a game not yet verified (no winner) counts for nobody
  assert.deepEqual(evenings([g(1, T0, null), g(2, T0 + MIN, "B")])[0].wins, {
    A: 0,
    B: 1,
  });
  assert.deepEqual(evenings([]), []);
});

test("tonight: the last evening's score while its last game ended under an hour ago", () => {
  assert.deepEqual(tonight(LINES, NOW), { A: 2, B: 1 });
  assert.equal(
    tonightWords(tonight(LINES, NOW)),
    "Tonight: Team A 2 · Team B 1",
  );
  // an hour and more after the last game: a new evening, nothing to show yet
  assert.equal(
    tonight(LINES, T0 + 24 * 60 * MIN + 30 * MIN + EVENING_GAP_MS + MIN),
    null,
  );
  assert.equal(tonight([], NOW), null);
});

test("streaks: the game that ends a run of three or more wins by one side in an evening", () => {
  const marks = streaks(LINES);
  assert.deepEqual([...marks], [[3, 3]]);
  // a run across two evenings is two runs
  assert.equal(
    streaks([
      g(1, T0, "A"),
      g(2, T0 + MIN, "A"),
      g(3, T0 + 3 * EVENING_GAP_MS, "A"),
    ]).size,
    0,
  );
});

test("an evening's heading: tonight's, else its day's", () => {
  const [now, before] = evenings(LINES);
  assert.equal(eveningTitle(now, NOW), "TONIGHT · TEAM A 2 · TEAM B 1");
  assert.match(
    eveningTitle(before, NOW),
    /^[A-Z]+DAY \d{1,2} DEC · TEAM A 3 · TEAM B 1$/,
  );
});

test("a 2.0 host's best of on 1.13: its games are lines like any other, one by one", () => {
  const lines = gameLines({
    games: [
      { n: 1, v: T0, winner: "B", turn: 7, names: { A: "x", B: "y" } },
      { n: 2, v: T0 + MIN, winner: "A", turn: 9 },
    ],
  });
  assert.deepEqual(lines.map(gameWords), [
    "Game 1 · Team B won · 7 turns",
    "Game 2 · Team A won · 9 turns",
  ]);
});
