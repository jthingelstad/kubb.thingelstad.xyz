// The replay window (src/replay/window.js): a match plays again for 28 days after it
// ended, and its link then shows the winner and one sentence (src/replay/player.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  RECORD_DAYS,
  REPLAY_DAYS,
  REPLAY_MS,
  replayEnds,
  replayOpen,
} from "../../src/replay/window.js";
import {
  EXPIRED_LAST,
  EXPIRED_REPLAY,
  expiredTitle,
} from "../../src/replay/player.js";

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

test("an expired replay's words: the winner, and one sentence", () => {
  const teams = { A: "Mighty Maple", B: "Lucky Larch" };
  assert.equal(
    expiredTitle({ teams, winner: "B", turn: 9 }),
    "Lucky Larch won",
  );
  assert.equal(expiredTitle({ teams, winner: null, turn: 30 }), "Match over");
  assert.equal(expiredTitle(null), "Match over");
  assert.equal(EXPIRED_REPLAY, "This match is no longer available for replay.");
  assert.equal(
    EXPIRED_LAST,
    "The last match is no longer available for replay.",
  );
});
