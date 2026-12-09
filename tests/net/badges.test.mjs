// The badge moment's working out (src/net/badges.js, src/engine/badges-host.js,
// src/game/badge-flow.js; docs/CLIENT.md "Badges"): a match's facts on its own engine,
// off the page, each person's new badges on top of what they are known to have, bots
// sitting out, yours first; the proof of a seat the api checks; and nothing at all on an
// engine before badges.
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { Engine } from "../../src/engine/index.js";
import { bundleLua } from "../../tools/lua-bundle.mjs";
import {
  badgeMoment,
  changeWords,
  knownFrom,
  momentSeries,
  seatProof,
} from "../../src/net/badges.js";
import { badgesCaller, badgesHost } from "../../src/engine/badges-host.js";
import { engineHasBadges, runBadgeMoment } from "../../src/game/badge-flow.js";
import { seatProof as apiProof } from "../../backend/api/badges.mjs";

const sources = bundleLua();
const SOLO = JSON.parse(
  fs.readFileSync("tests/fixtures/solo-2.1-seed2.json", "utf8"),
);
const inputs = { start: SOLO.start, log: SOLO.log };
let engine = null;
const host = badgesHost({
  makeEngine: async () => (engine ??= await Engine.create({ sources })),
});
// the worker's messages, answered in this process
const call = async (method, args) => {
  const r = await host({ id: 1, luaUrl: "x", method, args });
  if (r.error) throw new Error(r.error);
  return JSON.parse(r.text);
};

test("the proof of a seat is the api's", async () => {
  assert.equal(
    await seatProof("k7mpq2rstw", 3, "Key123"),
    apiProof("k7mpq2rstw", 3, "Key123"),
  );
});

test("engines with badges: 2.1 and later", () => {
  assert.equal(engineHasBadges("2.1.0"), true);
  assert.equal(engineHasBadges("2.1"), true);
  assert.equal(engineHasBadges("1.13.13"), false);
  assert.equal(engineHasBadges(undefined), false);
});

test("known counts from the api's list or a card", () => {
  assert.deepEqual(
    knownFrom({
      badges: [
        { id: "double", count: 21, level: "club" },
        { id: "triple", count: 0, level: null },
      ],
    }),
    { double: [21, 2], triple: [0, 0] },
  );
  assert.deepEqual(knownFrom({ played: [3, 1] }), { played: [3, 1] });
  assert.deepEqual(knownFrom(null), {});
  assert.equal(changeWords({ name: "Triple", to: "club" }), "Triple, Club");
});

test("the worker takes badges calls only", async () => {
  const r = await host({ id: 7, method: "newMatch", args: {} });
  assert.deepEqual(r, { id: 7, error: "not a badges call" });
});

test("a guest's first match: every badge it earns is new; the bot sits out", async () => {
  const out = await badgeMoment({
    call,
    inputs,
    where: "device",
    date: "2026-12-09",
    players: [{ name: "Mighty Maple", me: true, guest: true }],
  });
  assert.equal(out.length, 1);
  const [p] = out;
  assert.equal(p.me, true);
  assert.equal(p.guest, true);
  const ids = p.changes.map((c) => c.id);
  assert.ok(ids.includes("played"));
  assert.ok(ids.includes("winner"));
  assert.ok(p.changes.every((c) => c.to === "beginner"));
  // nothing a device match cannot earn
  assert.ok(!ids.includes("fullPitch") && !ids.includes("allScenes"));
});

test("a best of five this match decides: Best of five in the moment", async () => {
  // the document's series: A won games 1 and 2; this match (3) is A's third
  const series = momentSeries(
    {
      of: 5,
      games: [
        { n: 1, win: "A" },
        { n: 2, win: "A" },
        { n: 3, win: "A" },
      ],
    },
    3,
    "A",
  );
  assert.deepEqual(series, {
    of: 5,
    games: [
      { n: 1, win: "A" },
      { n: 2, win: "A" },
      { n: 3, win: "A" },
    ],
  });
  const won = async (sr) =>
    (
      await badgeMoment({
        call,
        inputs: { ...inputs, ...(sr ? { series: sr } : {}) },
        where: "pitch",
        date: "2026-12-09",
        players: [{ name: "Mighty Maple", me: true, guest: true }],
      })
    )[0].changes.some((c) => c.id === "bestOfFive");
  // the winner of the replayed match is the side this test's match names
  const facts = await call("badges.facts", {
    ...inputs,
    where: "pitch",
    date: "2026-12-09",
  });
  const winner = facts.match?.winner ?? facts.seats?.find((r) => r.won)?.side;
  const decided = momentSeries(
    {
      of: 5,
      games: [
        { n: 1, win: winner },
        { n: 2, win: winner },
      ],
    },
    3,
    winner,
  );
  assert.equal(await won(decided), true);
  assert.equal(await won(null), false, "without a series, never");
  // a best of three is not a best of five
  assert.equal(
    await won({ ...decided, of: 3, games: decided.games.slice(1) }),
    false,
  );
  // nothing to build from
  assert.equal(momentSeries(null, 3, "A"), null);
  assert.equal(momentSeries({ of: 5 }, 3, "A"), null);
  assert.deepEqual(momentSeries({ of: 3, games: [] }, 1, null), {
    of: 3,
    games: [],
  });
});

test("a known player: only the levels this match takes over", async () => {
  // 24 played (Club at 25) and 19 doubles (Club at 20; the match has 2)
  const known = { played: [24, 1], double: [19, 1], winner: [3, 1] };
  const out = await badgeMoment({
    call,
    inputs,
    where: "device",
    date: "2026-12-09",
    players: [{ name: "Mighty Maple", me: true, known }],
  });
  const words = out[0].changes.map(changeWords);
  assert.ok(words.includes("Played, Club"));
  assert.ok(words.includes("Double, Club"));
  assert.ok(!words.some((w) => w.startsWith("Winner")));
});

test("the flow on the page's own engine when there is no worker, and nothing new opens nothing", async () => {
  const e = engine ?? (await Engine.create({ sources }));
  const inline = badgesCaller({ engine: e });
  const opened = [];
  const all = {};
  for (const id of [
    "double",
    "triple",
    "firstBase",
    "eightMetres",
    "kingsEnd",
    "cleanTurn",
    "tightDrill",
    "played",
    "winner",
    "comeback",
    "bestOfFive",
    "beatPro",
  ])
    all[id] = [1000, 3];
  await runBadgeMoment({
    root: null,
    call: inline,
    inputs,
    where: "device",
    players: [{ me: true, known: all }],
    open: (root, o) => {
      opened.push(o.players);
      return null;
    },
  });
  assert.equal(opened.length, 1);
  assert.deepEqual(opened[0][0].changes, []);
  // the engine refusing (a cut log): no moment, no throw
  const none = await runBadgeMoment({
    root: null,
    call: inline,
    inputs: { start: SOLO.start, log: SOLO.log.slice(0, 3) },
    where: "device",
    players: [],
    open: () => "opened",
  });
  assert.equal(none, "opened"); // a refusal is an empty list: the cards decide
});
