// HOLLER (src/net/hollers.js, src/ui/holler.js; docs/MULTIPLAYER.md "Being there", the
// Hollers board): the fixed list served at /hollers.json, the casts it makes and the only
// ones it draws, and which moment row a landed throw gets.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  HOLLER_GROUPS,
  HOLLER_PHRASES,
  HOLLER_EMOJI,
  HOLLER_LOBBY,
  HOLLER_MOMENTS,
  HOLLER_RETIRED,
  hollerCast,
  hollerOf,
  itemOf,
  momentKind,
} from "../../src/net/hollers.js";
import { hollerTune } from "../../src/ui/holler.js";

test("the sheet: four groups in order, twenty-one phrases, twelve emoji, exactly", () => {
  assert.deepEqual(
    HOLLER_GROUPS.map((g) => [g.id, g.name, g.phrases]),
    [
      [
        "cheers",
        "Cheers",
        [
          "NICE!",
          "NICE STICK!",
          "HOLY COW!",
          "LIGHTS OUT!",
          "YOU CAN DO IT!",
          "NEXT ONE!",
        ],
      ],
      [
        "groans",
        "Groans",
        ["OOH!", "UNLUCKY", "OH NO!", "TICKLED IT!", "SO CLOSE!"],
      ],
      [
        "calls",
        "Calls",
        [
          "TOK!",
          "DOUBLE!",
          "WOODPILE!",
          "IN THE BASKET!",
          "EIGHT METER!",
          "KING SHOT!",
        ],
      ],
      [
        "banter",
        "Banter",
        ["WOOD ON WOOD!", "NO PRESSURE", "WATCH THIS", "TOO EASY"],
      ],
    ],
  );
  assert.equal(HOLLER_PHRASES.length, 21);
  assert.equal(new Set(HOLLER_PHRASES).size, 21);
  assert.deepEqual(HOLLER_EMOJI, [
    "🎯",
    "🔥",
    "🎉",
    "😮",
    "😬",
    "😅",
    "😭",
    "😏",
    "😂",
    "👀",
    "👑",
    "🪵",
  ]);
  assert.deepEqual(HOLLER_LOBBY, [
    "READY!",
    "ONE MORE?",
    "GOOD GAME!",
    "HANG ON",
  ]);
  assert.deepEqual(HOLLER_RETIRED, [
    "CHERRY PICKED!",
    "KNOCKERHEAD!",
    "SHORT PORCH!",
  ]);
  for (const w of HOLLER_RETIRED) assert.ok(!HOLLER_PHRASES.includes(w), w);
  for (const w of HOLLER_LOBBY) assert.ok(!HOLLER_PHRASES.includes(w), w);
});

test("each moment offers three from the sheet, two words and an emoji", () => {
  assert.deepEqual(Object.keys(HOLLER_MOMENTS), [
    "kubb",
    "double",
    "miss",
    "king",
    "tight",
  ]);
  for (const [k, three] of Object.entries(HOLLER_MOMENTS)) {
    assert.equal(three.length, 3, k);
    const words = three.filter((x) => HOLLER_PHRASES.includes(x));
    const emoji = three.filter((x) => HOLLER_EMOJI.includes(x));
    assert.equal(words.length, 2, k);
    assert.equal(emoji.length, 1, k);
  }
  assert.deepEqual(itemOf("🔥"), { emoji: "🔥" });
  assert.deepEqual(itemOf("NICE STICK!"), { phrase: "NICE STICK!" });
});

test("the docs and the served file name the list the apps read", () => {
  const doc = readFileSync(
    new URL("../../docs/MULTIPLAYER.md", import.meta.url),
    "utf8",
  );
  assert.ok(doc.includes("src/net/hollers.json"));
  assert.ok(doc.includes("/hollers.json"));
  for (const w of [...HOLLER_PHRASES, ...HOLLER_LOBBY])
    assert.ok(doc.includes(w), w);
  for (const e of HOLLER_EMOJI) assert.ok(doc.includes(e), e);
  const versions = readFileSync(
    new URL("../../docs/VERSIONS.md", import.meta.url),
    "utf8",
  );
  assert.ok(versions.includes("/hollers.json"));
});

test("a phrase casts { w }, an emoji { e } with no w", () => {
  assert.deepEqual(hollerCast({ phrase: "TOK!" }), { t: "shout", w: "TOK!" });
  assert.deepEqual(hollerCast({ emoji: "🪵" }), { t: "shout", e: "🪵" });
  assert.equal("w" in hollerCast({ emoji: "🪵" }), false);
});

test("a receiver draws only a member of the list, exactly; anything else is dropped", () => {
  assert.deepEqual(hollerOf({ t: "shout", w: "KING SHOT!" }), {
    phrase: "KING SHOT!",
  });
  assert.deepEqual(hollerOf({ t: "shout", e: "👑" }), { emoji: "👑" });
  // the lobby's words, and a retired word an older app still sends
  assert.deepEqual(hollerOf({ t: "shout", w: "ONE MORE?" }), {
    phrase: "ONE MORE?",
  });
  assert.deepEqual(hollerOf({ t: "shout", w: "SHORT PORCH!" }), {
    phrase: "SHORT PORCH!",
  });
  for (const d of [
    { t: "shout", w: "ANYTHING I LIKE" },
    { t: "shout", w: "tok!" },
    { t: "shout", w: "TOK! " },
    { t: "shout", w: "WOW" },
    { t: "shout", e: "💩" },
    { t: "shout", e: "🪵🪵" },
    { t: "shout", w: ["TOK!"] },
    { t: "shout" },
    { t: "aim", w: "TOK!" },
    null,
    "TOK!",
  ])
    assert.equal(hollerOf(d), null, JSON.stringify(d));
});

test("a landed throw's moment: the king, a kubb thrown in, one down, more, a miss", () => {
  assert.equal(momentKind({ flag: "1 DOWN" }), "kubb");
  assert.equal(momentKind({ flag: "2 DOWN" }), "double");
  assert.equal(momentKind({ flag: "4 DOWN" }), "double");
  assert.equal(momentKind({ flag: "MISS" }), "miss");
  assert.equal(momentKind({ flag: "1 DOWN", king: true }), "king");
  assert.equal(momentKind({ inkast: true }), "tight");
  assert.equal(momentKind({ flag: "HELICOPTER" }), null);
  assert.equal(momentKind({}), null);
  assert.equal(momentKind(), null);
});

test("the moment row stands four seconds; pops keep four", () => {
  assert.equal(hollerTune.momentMs, 4000);
  assert.equal(hollerTune.pops, 4);
});
