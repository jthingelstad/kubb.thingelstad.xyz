// The reel function's badges jobs (backend/reels/badges.mjs, backend/api/API.md "Badges")
// on the engine itself: a match on one device (tests/fixtures/solo-3.2-seed2.json, a
// person against the Club bot, played by tools/solo-match.mjs on engine 3.2.0) gives its
// seats' facts, the person's counted; a cut log, an engine not carried
// or one before badges are refused; the event logs no name.
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { bundleLua } from "../../tools/lua-bundle.mjs";
import { runBadges } from "../../backend/reels/badges.mjs";
import { badgesHandler } from "../../backend/reels/handler.mjs";
import { hasBadges } from "../../backend/reels/tag.mjs";
import engineInfo from "../../vendor/engine.json" with { type: "json" };
import { Engine } from "../../src/engine/index.js";
import { useRoomEngine } from "../../src/net/lobby.js";

const sources = bundleLua();
const ENGINE = engineInfo.tag.replace(/^v/, "");
const MINOR = ENGINE.split(".").slice(0, 2).join(".");
const SOLO = JSON.parse(
  fs.readFileSync("tests/fixtures/solo-3.2-seed2.json", "utf8"),
);
const run = (job, engines = [MINOR]) =>
  runBadges({ job, sources, engine: ENGINE, engines });
const game = {
  engine: ENGINE,
  start: SOLO.start,
  actions: SOLO.log.map((x) => x.a),
};

// the fixture's facts from its whole replay, played once for the tests that read them
let fullOnce = null;
const fullFacts = () =>
  (fullOnce ??= run({
    facts: { game, date: "2026-12-09", where: "device" },
  }));

test("badges begin with engine 2.1", () => {
  assert.equal(hasBadges("2.1"), true);
  assert.equal(hasBadges("2.10"), true);
  assert.equal(hasBadges("3.0"), true);
  assert.equal(hasBadges("1.13"), false);
  assert.equal(hasBadges("2.0"), false);
  assert.equal(hasBadges(null), false);
});

test("a match on one device: each seat's facts, and the person's badges counted", async () => {
  assert.equal(MINOR, "3.2");
  const out = await fullFacts();
  assert.equal(out.ok, true, out.why);
  assert.equal(out.match.where, "device");
  assert.equal(out.match.season, "2026-12");
  const [person, bot] = out.seats;
  assert.equal(person.bot, false);
  assert.equal(person.side, "A");
  assert.equal(bot.bot, true);
  assert.equal(bot.level, "club");
  // the same facts from the replay's shape (its start and log)
  const again = await run({
    facts: {
      replay: JSON.stringify({
        engine: ENGINE,
        start: SOLO.start,
        log: SOLO.log,
      }),
      date: "2026-12-09",
      where: "device",
    },
  });
  assert.deepEqual(again.seats, out.seats);
  const counted = await run({ count: { players: [[person], []] } });
  assert.equal(counted.ok, true);
  assert.deepEqual(counted.adornments, [10, 30, 60]);
  const played = counted.counts[0].badges.find((b) => b.id === "played");
  assert.equal(played.count, 1);
  assert.equal(played.level, "beginner");
  assert.equal(counted.counts[1].levels, 0);
});

// A device match paid at once (API.md "Badges", "Paid at once, checked after"): its last
// snapshot alone gives the same match and seats as playing it from its start (all but
// `behind`, which no pay reads), in a fraction of the time; a snapshot of a match not
// over is refused.
test("a match's last snapshot gives the facts its whole replay gives", async () => {
  const e = await Engine.create({ sources });
  useRoomEngine(e);
  e.call("replayLoad", { start: SOLO.start, log: SOLO.log });
  e.call("replayFinish", {});
  const snap = e.snapshot();
  const date = "2026-12-09";
  const full = await fullFacts();
  const fast = await run({
    facts: { final: { engine: ENGINE, snap }, date, where: "device" },
  });
  assert.equal(fast.ok, true, fast.why);
  const drop = ({ behind: _b, ...rest }) => rest;
  assert.deepEqual(drop(fast.match), drop(full.match));
  assert.deepEqual(fast.seats.map(drop), full.seats.map(drop));
  // a match not over, an engine not carried, a snapshot that is not one
  const start = await run({
    facts: {
      final: { engine: ENGINE, snap: SOLO.start },
      date,
      where: "device",
    },
  });
  assert.equal(start.ok, false);
  assert.deepEqual(
    await run({
      facts: { final: { engine: "1.13.13", snap }, date, where: "device" },
    }),
    { ok: false, why: "engine" },
  );
  assert.deepEqual(
    await run({
      facts: { final: { engine: ENGINE, snap: 7 }, date, where: "device" },
    }),
    { ok: false, why: "shape" },
  );
});

test("refused: a cut log, an engine not carried or before badges", async () => {
  const date = "2026-12-09";
  // a log cut short: the match is not over
  const cut = await run({
    facts: {
      game: { ...game, actions: game.actions.slice(0, 5) },
      date,
      where: "device",
    },
  });
  assert.equal(cut.ok, false);
  assert.deepEqual(
    await run({ facts: { game, date, where: "device" } }, ["1.13"]),
    { ok: false, why: "engine" },
  );
  assert.deepEqual(
    await run({
      facts: { game: { ...game, engine: "1.13.13" }, date, where: "device" },
    }),
    { ok: false, why: "engine" },
  );
  assert.deepEqual(await run({ nothing: true }), { ok: false, why: "shape" });
  assert.deepEqual(await run({ count: { players: "no" } }), {
    ok: false,
    why: "shape",
  });
});

// The engine failing (a Lua error, out of memory) is no verdict on the match: the job
// answers engine-error, which the api's device check asks again and which never takes
// pay back, and the error is logged with its message (API.md "Paid at once, checked
// after"). Only the engine's own answer refuses.
test("an engine that throws answers engine-error and logs why, never a refusal", async () => {
  const call = Engine.prototype.call;
  const lines = [];
  const jobs = [
    [
      { facts: { game, date: "2026-12-09", where: "device" } },
      "badges.facts",
      "badges facts",
    ],
    [
      { facts: { game, date: "2026-12-09", where: "device" } },
      "checkStart",
      "badges start",
    ],
  ];
  try {
    for (const [job, method, where] of jobs) {
      lines.length = 0;
      Engine.prototype.call = function (m, args) {
        if (m === method) throw new Error(`not enough memory in ${m}`);
        return call.call(this, m, args);
      };
      const out = await runBadges({
        job,
        sources,
        engine: ENGINE,
        engines: [MINOR],
        log: (l) => lines.push(l),
      });
      assert.deepEqual(out, { ok: false, why: "engine-error" }, method);
      assert.equal(lines.length, 1, method);
      assert.equal(lines[0].event, "error");
      assert.equal(lines[0].error, where);
      assert.equal(lines[0].message, `not enough memory in ${method}`);
    }
  } finally {
    Engine.prototype.call = call;
  }
  // and the engine's own refusal stays a refusal
  const cut = await run({
    facts: {
      game: { ...game, actions: game.actions.slice(0, 5) },
      date: "2026-12-09",
      where: "device",
    },
  });
  assert.equal(cut.ok, false);
  assert.notEqual(cut.why, "engine-error");
});

test("the reel function's badges event answers and logs no name", async () => {
  const logs = [];
  const log = console.log;
  console.log = (line) => logs.push(String(line));
  let out;
  try {
    out = await badgesHandler(
      { badges: { count: { players: [[]] } } },
      { sources, engine: ENGINE, engines: [MINOR] },
    );
  } finally {
    console.log = log;
  }
  assert.equal(out.ok, true);
  const line = JSON.parse(logs.find((l) => l.includes('"badges"')));
  assert.equal(line.kind, "count");
  assert.equal(line.badges, "ok");
});
