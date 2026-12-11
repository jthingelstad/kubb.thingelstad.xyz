// Joining from a link (the 3.0 polish's Join board): the share sheet's words and the
// PIN riding in the link's fragment (src/ui/share-pitch.js), and the dead link's words
// (src/ui/gone-pitch.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  SHARE_TEXT,
  pinInHash,
  linkWithPin,
} from "../../src/ui/share-pitch.js";
import { GONE_TEXT } from "../../src/ui/gone-pitch.js";

test("the PIN in a link: four digits after #pin=, nothing else", () => {
  assert.equal(pinInHash("#pin=4821"), "4821");
  for (const h of ["", "#2", "#pin=482", "#pin=48211", "#pin=abcd", null])
    assert.equal(pinInHash(h), null, String(h));
  const link = "https://play.throwingwood.com/p/k7m2q4";
  assert.equal(linkWithPin(link, "4821"), `${link}#pin=4821`);
  assert.equal(linkWithPin(link, null), link);
  assert.equal(linkWithPin(link, true), link);
});

test("the share sheet's words", () => {
  assert.equal(SHARE_TEXT.title("Kelp Cove"), "Share Kelp Cove");
  assert.equal(
    SHARE_TEXT.message("Kelp Cove"),
    "Come throw some wood on Kelp Cove.",
  );
  assert.equal(SHARE_TEXT.skip, "Let the link skip the PIN");
  assert.equal(SHARE_TEXT.askMaker("Sam"), "They will need the PIN from Sam.");
});

test("a dead link says what happened in one line", () => {
  assert.equal(GONE_TEXT.title, "This pitch is gone.");
  for (const why of ["closed", "faded", "quick"])
    assert.match(GONE_TEXT.why[why], /so its stakes came up\.$/);
  // a pitch the pitch server closed: 30 days; a faded record: the api's 90 days
  assert.match(GONE_TEXT.why.closed, /^Nobody played on it for 30 days,/);
  assert.match(GONE_TEXT.why.faded, /^No games here for 90 days,/);
  assert.equal(GONE_TEXT.pick, "PICK A PITCH");
  assert.equal(GONE_TEXT.openAgain, "OPEN AGAIN");
});
