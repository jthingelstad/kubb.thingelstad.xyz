// Kid mode as its own game (src/game/kid-mode.js), behind the `kidMode` switch
// (src/net/social.js): the rows without Kid, a kept Kid shown as Beginner, a Kid start
// known by its first snapshot, and a Kid match neither recorded (src/net/record.js) nor
// shareable (src/net/share.js) while the switch is on; all as before while it is off.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  kidModeOn,
  kidOptions,
  kidStart,
  levelShown,
  saveForMode,
  withoutKid,
} from "../../src/game/kid-mode.js";
import { socialOn } from "../../src/net/social.js";
import { recordMatch, resendGame } from "../../src/net/record.js";
import { shareable } from "../../src/net/share.js";
import { SOLO_DEFAULTS } from "../../src/ui/cards.js";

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

test("the switch is off with no /versions.json (as in node)", () => {
  assert.equal(socialOn("kidMode"), false);
  assert.equal(kidModeOn(), false);
});

test("the Computer row loses Kid only with the switch on", () => {
  assert.deepEqual(withoutKid(ROWS, false), ROWS);
  const on = withoutKid(ROWS, true);
  assert.deepEqual(
    on[1][2].map(([v]) => v),
    ["beginner", "club", "pro"],
  );
  assert.deepEqual(on[0], ROWS[0]);
  assert.equal(ROWS[1][2].length, 4, "the engine's rows are not changed");
  assert.equal(levelShown("kid", true), "beginner");
  assert.equal(levelShown("kid", false), "kid");
  assert.equal(levelShown("pro", true), "pro");
});

test("a Kid start is the one whose snapshot keeps the Kid rules", () => {
  assert.equal(kidStart(JSON.stringify({ opts: { rules: "kid" } })), true);
  assert.equal(kidStart({ opts: { rules: "kid" } }), true);
  assert.equal(kidStart(JSON.stringify({ opts: { computer: "kid" } })), false);
  assert.equal(kidStart("not json"), false);
  assert.equal(kidStart(null), false);
});

test("KID MODE's match: the Kid computer on the kept scene", () => {
  const o = kidOptions({ scene: "beach", computer: "pro" }, SOLO_DEFAULTS);
  assert.equal(o.computer, "kid");
  assert.equal(o.scene, "beach");
  assert.equal(o.opening, SOLO_DEFAULTS.opening);
});

const trailOf = (opts) => ({
  kind: "match",
  start: JSON.stringify({ opts }),
  actions: [{ t: "x" }],
});
const fakeGame = (opts) => ({
  trail: trailOf(opts),
  engine: { version: "1.13.13", sheet: () => null, hash: () => ({}) },
  need: { kind: "over", winner: "B" },
});

test("a Kid match is not recorded with the switch on, and is with it off", async () => {
  const kid = { rules: "kid", computer: "kid", cpu: "B" };
  const sends = [];
  const send = async ({ message }) => void sends.push(message);
  const on = await recordMatch({
    game: fakeGame(kid),
    mode: "solo",
    url: "http://127.0.0.1:1/api",
    send,
    kidMode: true,
  });
  assert.equal(on, false);
  assert.equal(sends.length, 0);
  const off = await recordMatch({
    game: fakeGame(kid),
    mode: "solo",
    url: "http://127.0.0.1:1/api",
    send,
    kidMode: false,
  });
  assert.equal(off, true);
  assert.equal(sends.length, 1);
  // a match at any other level is recorded with the switch on
  const club = await recordMatch({
    game: fakeGame({ computer: "club", cpu: "B" }),
    mode: "solo",
    url: "http://127.0.0.1:1/api",
    send,
    kidMode: true,
  });
  assert.equal(club, true);
  // a Kid match's record left from before is not sent again while the switch is on
  const left = { t: "game", g: { options: { rules: "kid" } } };
  assert.equal(
    await resendGame({
      url: "http://x/api",
      message: left,
      send,
      kidMode: true,
    }),
    false,
  );
  assert.equal(sends.length, 2);
});

test("a Kid match is not shareable with the switch on", () => {
  const need = { kind: "over" };
  const kid = trailOf({ rules: "kid", cpu: "B" });
  assert.equal(shareable({ trail: kid, need, kidMode: false }), true);
  assert.equal(shareable({ trail: kid, need, kidMode: true }), false);
  const club = trailOf({ cpu: "B" });
  assert.equal(shareable({ trail: club, need, kidMode: true }), true);
});

test("a kept match is offered only to its own mode with the switch on", () => {
  const kidSave = {
    id: "1@k",
    start: JSON.stringify({ opts: { rules: "kid", computer: "kid" } }),
  };
  const clubSave = {
    id: "2@c",
    start: JSON.stringify({ opts: { computer: "club" } }),
  };
  // on: KID MODE offers a Kid match alone, the solo card everything else
  assert.equal(saveForMode(kidSave, true, true), kidSave);
  assert.equal(saveForMode(clubSave, true, true), null);
  assert.equal(saveForMode(clubSave, false, true), clubSave);
  assert.equal(saveForMode(kidSave, false, true), null);
  // off: as before, whatever the match
  for (const kid of [true, false])
    for (const save of [kidSave, clubSave])
      assert.equal(saveForMode(save, kid, false), save);
  assert.equal(saveForMode(null, true, true), null);
  // the save is not touched
  assert.equal(kidSave.id, "1@k");
});
