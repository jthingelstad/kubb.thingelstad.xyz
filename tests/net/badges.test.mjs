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
  momentSelf,
  momentSeries,
  seatProof,
} from "../../src/net/badges.js";
import { badgesCaller, badgesHost } from "../../src/engine/badges-host.js";
import {
  engineHasBadges,
  factsAhead,
  runBadgeMoment,
} from "../../src/game/badge-flow.js";
import { seatProof as apiProof } from "../../backend/api/badges.mjs";

const sources = bundleLua();
const SOLO = JSON.parse(
  fs.readFileSync("tests/fixtures/solo-3.2-seed2.json", "utf8"),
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

test("Win streak (engine 2.1.2) in Best of five's place; the moment never adds a match to it", async () => {
  const list = await call("badges.list", {});
  const ids = list.badges.map((d) => d.id);
  assert.ok(ids.includes("winStreak"));
  assert.ok(!ids.includes("bestOfFive"));
  const ws = list.badges.find((d) => d.id === "winStreak");
  assert.equal(ws.name, "Win streak");
  assert.equal(ws.words, "Win matches in a row.");
  assert.deepEqual(ws.levels, { beginner: 3, club: 5, pro: 10 });
  // two wins in a row known: this match, won or not, cannot say the run goes on (the
  // api counts it across every match it keeps), so no Win streak level in the moment
  const out = await badgeMoment({
    call,
    inputs,
    where: "pitch",
    date: "2026-12-09",
    players: [{ name: "Mighty Maple", me: true, known: { winStreak: [2, 0] } }],
  });
  assert.ok(out[0].changes.every((c) => c.id !== "winStreak"));
  // a 2.0 host's best of still builds its series for the facts
  assert.deepEqual(
    momentSeries(
      {
        of: 5,
        games: [
          { n: 1, win: "A" },
          { n: 2, win: "A" },
        ],
      },
      3,
      "A",
    ),
    {
      of: 5,
      games: [
        { n: 1, win: "A" },
        { n: 2, win: "A" },
        { n: 3, win: "A" },
      ],
    },
  );
  assert.equal(momentSeries(null, 3, "A"), null);
  assert.equal(momentSeries({ of: 5 }, 3, "A"), null);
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
    "winStreak",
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

// The facts begun at the match's end, while the api keeps the match (2026-12-18: the end
// card's badges waited for the api's answer, then for this page's own replay of the
// match): the facts are asked once, at once, and the moment uses them; a call that failed
// is no moment, never a throw.
test("factsAhead: the facts begun at once, asked once, a failure no moment", async () => {
  const asked = [];
  const counting = (method, args) => {
    asked.push(method);
    return call(method, args);
  };
  const facts = factsAhead({
    call: counting,
    inputs,
    where: "device",
    now: () => Date.UTC(2026, 11, 18, 4, 33),
  });
  // begun before anything else is asked (the api's answer, the account's counts)
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(asked, ["badges.facts"]);
  const early = await facts;
  assert.equal(early.ok, true);
  assert.equal(early.match.date, "2026-12-18");
  const opened = [];
  await runBadgeMoment({
    root: null,
    call: counting,
    inputs,
    where: "device",
    facts,
    players: [{ me: true, known: {} }],
    open: (root, o) => {
      opened.push(o.players);
      return null;
    },
  });
  assert.equal(opened.length, 1);
  assert.ok(opened[0][0].changes.some((c) => c.id === "played"));
  assert.equal(asked.filter((m) => m === "badges.facts").length, 1);
  // a facts call that fails: null, and the moment shows nothing new
  const failed = factsAhead({
    call: async () => {
      throw new Error("worker gone");
    },
    inputs,
    where: "device",
  });
  assert.equal(await failed, null);
  const none = await runBadgeMoment({
    root: null,
    call,
    inputs,
    where: "device",
    facts: failed,
    players: [{ me: true, known: {} }],
    open: (root, o) => o.players,
  });
  assert.deepEqual(none, []);
});

// Guest or not at a match's end comes from the account, never from a badges call that
// failed (QA 2026-12-10: a signed-in player was told "Sign in to keep these" when the
// call failed): a failure is asked again once, then no moment.
test("momentSelf: the account says who, a failed call is no moment", async () => {
  let asked = 0;
  const failing = {
    mine: async () => {
      asked++;
      throw new Error("503");
    },
  };
  assert.deepEqual(await momentSelf(failing, false), {
    guest: true,
    mine: null,
  });
  assert.equal(asked, 1, "signed out: asked once, a failure a guest's moment");
  assert.equal(await momentSelf(failing, true), null);
  assert.equal(asked, 3, "asked again once");
  assert.equal(await momentSelf(failing, null), null);
  const mine = { badges: [], levels: 0 };
  let n = 0;
  const flaky = {
    mine: async () => {
      if (n++ === 0) throw new Error("slow");
      return mine;
    },
  };
  assert.deepEqual(await momentSelf(flaky, true), { guest: false, mine });
  const out = { mine: async () => null };
  assert.deepEqual(await momentSelf(out, null), { guest: true, mine: null });
  // signed in since the page loaded (SIGN IN TO KEEP THESE): the account state still
  // says signed out, the api's answer wins
  assert.deepEqual(await momentSelf({ mine: async () => mine }, false), {
    guest: false,
    mine,
  });
});
