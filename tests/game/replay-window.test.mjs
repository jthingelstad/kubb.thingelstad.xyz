// The replay window (src/replay/window.js): a match plays again for 28 days after it
// ended, and its link then shows the result in words (src/replay/player.js
// expiredWords) with the one sentence.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  RECORD_DAYS,
  REPLAY_DAYS,
  REPLAY_MS,
  replayEnds,
  replayOpen,
} from "../../src/replay/window.js";
import { EXPIRED_REPLAY, expiredWords } from "../../src/replay/player.js";

const ENDED = Date.UTC(2026, 11, 4, 18, 0, 0);

test("28 days of replays, a year of records", () => {
  assert.equal(REPLAY_DAYS, 28);
  assert.equal(RECORD_DAYS, 365);
  assert.equal(REPLAY_MS, 28 * 24 * 3600 * 1000);
  assert.equal(replayEnds(ENDED), ENDED + REPLAY_MS);
  assert.equal(replayOpen(ENDED, ENDED), true);
  assert.equal(replayOpen(ENDED, ENDED + REPLAY_MS), true);
  assert.equal(replayOpen(ENDED, ENDED + REPLAY_MS + 1), false);
  // no end time to judge by: open
  for (const at of [null, undefined, 0, -1, NaN, "x"])
    assert.equal(replayOpen(at, ENDED), true, String(at));
});

test("an expired replay's words: who won, in how many turns, on which day", () => {
  const teams = { A: "Mighty Maple", B: "Lucky Larch" };
  assert.deepEqual(
    expiredWords({ teams, winner: "B", turn: 9 }, ENDED, "en-GB"),
    {
      title: "Lucky Larch won",
      line: "Lucky Larch beat Mighty Maple in 9 turns, on 4 December 2026.",
    },
  );
  assert.deepEqual(expiredWords({ teams, winner: "A", turn: 1 }, null), {
    title: "Mighty Maple won",
    line: "Mighty Maple beat Lucky Larch in 1 turn.",
  });
  assert.deepEqual(
    expiredWords({ teams, winner: null, turn: 30 }, ENDED, "en-GB"),
    {
      title: "Match over",
      line: "Mighty Maple against Lucky Larch, over after 30 turns, on 4 December 2026.",
    },
  );
  // no result could be read: the day alone
  assert.deepEqual(expiredWords(null, ENDED, "en-GB"), {
    title: "Match over",
    line: "Played on 4 December 2026.",
  });
  assert.match(EXPIRED_REPLAY, /28 days/);
});
