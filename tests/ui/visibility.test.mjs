// Who can find it (src/ui/pitch-place.js; 2.1.2, the canvas's Lobby board): one choice
// in place of Who can join and Listed. Invite only, Open, Open, nearby.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  VISIBILITY,
  placeLine,
  visibilityOf,
} from "../../src/ui/pitch-place.js";
import { FIND_WORDS } from "../../src/net/finding.js";

test("the three choices, in order, in the canvas's words", () => {
  assert.deepEqual(
    VISIBILITY.map(([, w]) => w),
    ["Invite only", "Open", "Open, nearby"],
  );
  assert.equal(FIND_WORDS.visTitle, "Who can find it");
  for (const [v] of VISIBILITY) assert.ok(FIND_WORDS.visNote[v], v);
});

test("the choice from the document's open and the place's listing", () => {
  assert.equal(visibilityOf(false, null), "invite");
  // invite only wins over a listing left behind: nobody can join from near me
  assert.equal(visibilityOf(false, { listed: true }), "invite");
  assert.equal(visibilityOf(true, null), "open");
  assert.equal(visibilityOf(true, { listed: false }), "open");
  assert.equal(visibilityOf(true, { listed: true }), "nearby");
});

test("the place's line: its name, else its tag (an unnamed pitch), else none yet", () => {
  assert.equal(placeLine(null), FIND_WORDS.placeNone);
  assert.equal(
    placeLine({ name: "Acorn Commons", tag: "#K7QM3RXT" }),
    "Acorn Commons",
  );
  assert.equal(placeLine({ name: null, tag: "#K7QM3RXT" }), "#K7QM3RXT");
  assert.equal(placeLine({ name: null, tag: null }), FIND_WORDS.placeNone);
});
