// What is left of Kid on the web (src/game/kid-mode.js): Kid is gone (Jamie,
// 2026-12-09), so the Computer row never offers it, a kept Kid shows as Beginner, and a
// Kid start is still known by its first snapshot (a kept KID MODE match is let go).
// A Kid match is recorded and shareable like any other now: the web starts none.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  KID_FALLBACK,
  kidStart,
  levelShown,
  withoutKid,
} from "../../src/game/kid-mode.js";
import { SOCIAL_NAMES } from "../../src/site/versions.mjs";

const ROWS = [
  ["scene", "Scene", [["day", "Park"]]],
  [
    "computer",
    "Computer",
    [
      ["kid", "Kid"],
      ["beginner", "Beginner"],
      ["club", "Club"],
      ["pro", "Pro"],
    ],
  ],
];

test("no kidMode switch: Kid is gone, not switched", () => {
  assert.equal(SOCIAL_NAMES.includes("kidMode"), false);
});

test("the Computer row never offers Kid", () => {
  const rows = withoutKid(ROWS);
  assert.deepEqual(
    rows[1][2].map(([v]) => v),
    ["beginner", "club", "pro"],
  );
  assert.deepEqual(rows[0], ROWS[0]);
  assert.equal(ROWS[1][2].length, 4, "the engine's rows are not changed");
  // 2.1's row, which lists no Kid, is as it is
  assert.deepEqual(withoutKid(rows), rows);
  assert.equal(withoutKid(null), null);
});

test("a kept Kid level is Beginner", () => {
  assert.equal(KID_FALLBACK, "beginner");
  assert.equal(levelShown("kid"), "beginner");
  assert.equal(levelShown("pro"), "pro");
  assert.equal(levelShown(undefined), undefined);
});

test("a Kid start is the one whose snapshot keeps the Kid rules", () => {
  assert.equal(kidStart(JSON.stringify({ opts: { rules: "kid" } })), true);
  assert.equal(kidStart({ opts: { rules: "kid" } }), true);
  assert.equal(kidStart(JSON.stringify({ opts: { computer: "kid" } })), false);
  assert.equal(kidStart("not json"), false);
  assert.equal(kidStart(null), false);
});
