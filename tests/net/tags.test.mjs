// Tags on the web (Throwing Wood 3.0, src/net/tags.js): reading a typed or linked tag as
// the engine's names.tagRules say, the address it makes, the lookup's outcomes as the
// api answers them (a fake fetch, nothing leaves this machine), and the tags that
// travel on a pitch's games, a kept replay and a shared match.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  TAG_RULES,
  readTag,
  tagApi,
  tagCode,
  tagInPath,
  tagLink,
} from "../../src/net/tags.js";
import { TAG_ALPHABET, TAG_LENGTH } from "../../backend/api/tags.mjs";
import { gameLines } from "../../src/replay/games.js";
import { replayFrom } from "../../src/replay/fetch.js";
import { shareStart, shareStep, shareView } from "../../src/net/share.js";
import { tagPagePath } from "../../src/ui/find-tag.js";

test("tags: the rules are the api's (one alphabet, 8 characters, a #)", () => {
  assert.equal(TAG_RULES.alphabet, TAG_ALPHABET);
  assert.equal(TAG_RULES.length, TAG_LENGTH);
  assert.equal(TAG_RULES.prefix, "#");
  for (const c of "01ILOU") assert.ok(!TAG_RULES.alphabet.includes(c), c);
});

test("tags: a tag is read with or without #, in any case, spaces at the ends trimmed", () => {
  for (const typed of [
    "#K7QM3RXT",
    "K7QM3RXT",
    "k7qm3rxt",
    "#k7Qm3rXt",
    "  #K7QM3RXT ",
    "\tk7qm3rxt\n",
  ])
    assert.equal(readTag(typed), "#K7QM3RXT", JSON.stringify(typed));
  for (const bad of [
    "",
    "#",
    "K7QM3RX", // 7
    "K7QM3RXTA", // 9
    "##K7QM3RXT",
    "K7QM 3RXT",
    "K7QM3RX0", // 0 is not in the alphabet
    "K7QM3RXI",
    "K7QM3RXL",
    "K7QM3RXO",
    "K7QM3RXU",
    "K7QM3RX1",
    null,
    undefined,
    12345678,
  ])
    assert.equal(readTag(bad), null, JSON.stringify(bad));
});

test("tags: an address carries the 8 characters, never the #", () => {
  assert.equal(tagCode("#K7QM3RXT"), "K7QM3RXT");
  assert.equal(tagCode("k7qm3rxt"), "K7QM3RXT");
  assert.equal(tagCode("nope"), null);
  assert.equal(
    tagLink("https://play.throwingwood.com", "#K7QM3RXT"),
    "https://play.throwingwood.com/t/K7QM3RXT",
  );
  assert.equal(tagLink("https://play.throwingwood.com", null), null);
  assert.equal(tagInPath("/t/K7QM3RXT"), "#K7QM3RXT");
  assert.equal(tagInPath("/t/k7qm3rxt/"), "#K7QM3RXT");
  assert.equal(tagInPath("/t/K7QM3RX0"), null);
  assert.equal(tagInPath("/tag/"), null);
  assert.equal(tagInPath("/p/abcd2345"), null);
  // Find by tag's address
  assert.equal(tagPagePath(" #k7qm3rxt "), "/t/K7QM3RXT");
  assert.equal(tagPagePath("hello"), null);
});

// A fetch that answers as the api does, and keeps what it was asked.
function fakeFetch(status, body, { html = false } = {}) {
  const asked = [];
  const fetch = async (url, init) => {
    asked.push({ url, init });
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => {
        if (html) throw new SyntaxError("not JSON");
        return body;
      },
    };
  };
  return { fetch, asked };
}

test("tags: the lookup asks /api/tag/<8 characters> and reads each answer", async () => {
  const player = {
    kind: "player",
    tag: "#K7QM3RXT",
    player: { tag: "#K7QM3RXT", name: "Mighty Maple", pitches: [] },
  };
  const ok = fakeFetch(200, player);
  const found = await tagApi({ base: "/api", fetch: ok.fetch }).lookup(
    "#k7qm3rxt",
  );
  assert.deepEqual(found, { kind: "found", answer: player });
  assert.equal(ok.asked[0].url, "/api/tag/K7QM3RXT");
  assert.equal(ok.asked[0].init.method, "GET");
  assert.equal(ok.asked[0].init.credentials, "omit");
  // Your games' one game carries the viewer's sign-in ("14 games with you")
  const mine = fakeFetch(200, player);
  await tagApi({
    base: "/api",
    fetch: mine.fetch,
    credentials: "same-origin",
  }).lookup("K7QM3RXT");
  assert.equal(mine.asked[0].init.credentials, "same-origin");
  // unknown: a 404, through CloudFront the site's HTML, so the status decides
  for (const html of [false, true]) {
    const none = fakeFetch(404, { error: "no-tag" }, { html });
    assert.deepEqual(
      await tagApi({ base: "/api", fetch: none.fetch }).lookup("K7QM3RXT"),
      { kind: "none" },
    );
  }
  const slow = fakeFetch(429, { error: "slow-down" });
  assert.deepEqual(
    await tagApi({ base: "/api", fetch: slow.fetch }).lookup("K7QM3RXT"),
    { kind: "slow" },
  );
  const off = fakeFetch(503, { error: "accounts-off" });
  assert.deepEqual(
    await tagApi({ base: "/api", fetch: off.fetch }).lookup("K7QM3RXT"),
    { kind: "off" },
  );
  const down = {
    fetch: async () => {
      throw new TypeError("offline");
    },
  };
  assert.deepEqual(
    await tagApi({ base: "/api", fetch: down.fetch }).lookup("K7QM3RXT"),
    { kind: "failed" },
  );
  // an answer of no kind this page knows is not drawn
  const odd = fakeFetch(200, { kind: "crew", tag: "#K7QM3RXT" });
  assert.deepEqual(
    await tagApi({ base: "/api", fetch: odd.fetch }).lookup("K7QM3RXT"),
    { kind: "failed" },
  );
  // a malformed tag asks nothing
  const never = fakeFetch(200, player);
  assert.deepEqual(
    await tagApi({ base: "/api", fetch: never.fetch }).lookup("nope"),
    { kind: "none" },
  );
  assert.equal(never.asked.length, 0);
});

test("tags: each game of a pitch, a kept replay and a shared match carry their tag", () => {
  const lines = gameLines({
    games: [
      { n: 1, v: 10, winner: "A", turn: 9, tag: "#K7QM3RXT" },
      { n: 2, v: 20, winner: null, turn: null, tag: null },
      { n: 3, v: 30, winner: "B", turn: 4 }, // an api with no accounts table
      { n: 4, v: 40, winner: "B", turn: 4, tag: "not a tag" },
    ],
  });
  assert.deepEqual(
    lines.map((l) => l.tag),
    ["#K7QM3RXT", null, null, null],
  );
  // an older answer's bare 8 characters are shown with their #
  assert.equal(
    gameLines({ games: [{ n: 1, tag: "k7qm3rxt" }] })[0].tag,
    "#K7QM3RXT",
  );
  const r = replayFrom(
    { v: 5, at: 4, sealed: false, tag: "#K7QM3RXT", replay: { n: 1 } },
    null,
  );
  assert.equal(r.tag, "#K7QM3RXT");
  assert.equal(replayFrom({ v: 5, replay: { n: 1 } }, null).tag, null);
  // POST share's answer: the reel card's link is then the game's tag's page
  let s = shareStep(shareStart(), { type: "open" });
  s = { ...s, phase: "sending" };
  s = shareStep(s, {
    type: "answer",
    answer: { code: "abcd2345abcd", v: 1, tag: "#K7QM3RXT" },
  });
  assert.equal(s.phase, "shared");
  assert.equal(shareView(s).tag, "#K7QM3RXT");
  s = shareStep(
    { ...shareStart(), phase: "sending" },
    { type: "answer", answer: { code: "abcd2345abcd", v: 1 } },
  );
  assert.equal(shareView(s).tag, null);
});
