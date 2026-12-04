// The throw's coach chip (src/game/coach.js): the king in the line, and the stroke's
// stage it marks.
import { test } from "node:test";
import assert from "node:assert/strict";
import { stageOf, withKing, KING_LINE } from "../../src/game/coach.js";

const BAND = { powerLo: 112, powerHi: 128 };

test("the stroke's stage: rest, winding short of the band, then the band and the flick", () => {
  assert.equal(stageOf({ phase: "idle", ...BAND }), "rest");
  assert.equal(stageOf({ phase: "cooldown", ...BAND }), "rest");
  assert.equal(stageOf({ phase: "winding", back: 0, ...BAND }), "winding");
  assert.equal(stageOf({ phase: "winding", back: 111.9, ...BAND }), "winding");
  assert.equal(stageOf({ phase: "winding", back: 112, ...BAND }), "band");
  // past the band is still the flick's turn (the meter says EASE OFF)
  assert.equal(stageOf({ phase: "winding", back: 140, ...BAND }), "band");
  assert.equal(stageOf({ phase: "swinging", back: 120, ...BAND }), "band");
  // no band known: winding is winding
  assert.equal(stageOf({ phase: "winding", back: 90 }), "winding");
  assert.equal(stageOf(), "rest");
});

// Engine 1.13.0's aim.kingInLine (the engine's docs/SESSION.md "The king out of the
// line"): the coach's chip leads with the words while the line meets the king, for a
// learner and a learned player alike, and has nothing of its own once the line is clear.
test("the king in the line: the words lead the chip, and go when the line is clear", () => {
  assert.equal(KING_LINE, "The king is in the way");
  const dial = { phase: "idle", ...BAND };
  // no coach of its own: nothing, then the words alone
  assert.equal(withKing(null, { king: false, dial }), null);
  assert.deepEqual(withKing(null, { king: true, dial }), {
    stage: "rest",
    lead: KING_LINE,
    line: "",
    king: true,
  });
  // the stage follows the stroke; alone (a caption speaking): the words only
  const winding = { phase: "winding", back: 60, ...BAND };
  assert.equal(withKing(null, { king: true, dial: winding }).stage, "winding");
  const coach = { stage: "rest", lead: null, line: "A LINE" };
  assert.equal(withKing(coach, { king: false, dial }), coach);
  assert.equal(withKing(coach, { king: true, dial }).line, "A LINE");
  assert.equal(withKing(coach, { king: true, dial, alone: true }).line, "");
});
