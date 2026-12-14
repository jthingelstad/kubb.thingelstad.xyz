// The renderer's check of a finished pitch match before its result is shown
// (backend/reels/verify.mjs, backend/api/API.md "Verified results"): the kept replay of a
// real match (tests/fixtures/replay-north-south.json, the computer on both sides) plays
// again to its own final snapshot, and each kind of forgery is refused.
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { Engine } from "../../src/engine/index.js";
import { useRoomEngine } from "../../src/net/lobby.js";
import { bundleLua } from "../../tools/lua-bundle.mjs";
import { playSolo, soloSetup } from "../../tools/solo-match.mjs";
import { verifyMatch } from "../../backend/reels/verify.mjs";
import { verifyHandler } from "../../backend/reels/handler.mjs";
import engineInfo from "../../vendor/engine.json" with { type: "json" };

const sources = bundleLua();
const ENGINE = engineInfo.tag.replace(/^v/, "");
const MINOR = ENGINE.split(".").slice(0, 2).join(".");
const REPLAY = JSON.parse(
  fs.readFileSync("tests/fixtures/replay-north-south.json", "utf8"),
);
const copy = (x) => JSON.parse(JSON.stringify(x));
const verify = (r, engines = [MINOR]) =>
  verifyMatch({
    replay: typeof r === "string" ? r : JSON.stringify(r),
    sources,
    engine: ENGINE,
    engines,
  });

test("a kept match plays again to its own final snapshot", async () => {
  assert.equal(REPLAY.engine.split(".").slice(0, 2).join("."), MINOR);
  const out = await verify(REPLAY);
  assert.equal(out.ok, true);
});

test("a replay from its first snapshot plays again too", async () => {
  const played = await playSolo(soloSetup(2), sources);
  const e = await Engine.create({ sources });
  useRoomEngine(e);
  e.call("replayLoad", { start: played.start, log: played.log });
  e.call("replayFinish");
  const snap = e.snapshot();
  e.lua.global.close();
  const r = { engine: ENGINE, start: played.start, log: played.log, snap };
  assert.equal((await verify(r)).ok, true);
  const opts = JSON.parse(played.start).opts;
  assert.equal((await verify({ ...r, cpu: "B", setup: opts })).ok, true);
  // a setup beside it that says another computer than the start plays (Codex on web
  // PR #298): the link would read the setup's
  const pro = copy(opts);
  pro.teams.B.players[0].level = "pro";
  assert.deepEqual(await verify({ ...r, cpu: "B", setup: pro }), {
    ok: false,
    why: "does-not-replay",
    step: "computer-side",
  });
  assert.deepEqual(await verify({ ...r, cpu: "A", setup: opts }), {
    ok: false,
    why: "does-not-replay",
    step: "computer-side",
  });
});

test("a forged result, throw, or cut log does not replay", async () => {
  // the winner changed in the final snapshot a link reads
  const snap = JSON.parse(REPLAY.snap);
  snap.save.game.winner = snap.save.game.winner === "A" ? "B" : "A";
  assert.deepEqual(await verify({ ...REPLAY, snap: JSON.stringify(snap) }), {
    ok: false,
    why: "does-not-replay",
    step: "snap",
  });
  // one of the computer's throws made harder
  const log = copy(REPLAY.log);
  const i = log.findIndex((x) => x?.a?.launch?.speed);
  log[i].a.launch.speed *= 1.1;
  const forged = await verify({ ...REPLAY, log });
  assert.equal(forged.ok, false);
  assert.equal(forged.why, "does-not-replay");
  // a made-up start: a snapshot that is no match's first (here the match's last), with
  // no setup to start from (Codex on web PR #298)
  const { setup: _, ...rest } = REPLAY;
  assert.deepEqual(
    await verify({ ...rest, start: REPLAY.snap, log: REPLAY.log.slice(-1) }),
    { ok: false, why: "does-not-replay", step: "start" },
  );
  // the match not over at its last action
  assert.deepEqual(await verify({ ...REPLAY, log: REPLAY.log.slice(0, -1) }), {
    ok: false,
    why: "does-not-replay",
    step: "not-over",
  });
});

test("a replay of no shape, or on an engine this function does not carry, is refused", async () => {
  for (const bad of ["{not json", "null", JSON.stringify({ log: [] })])
    assert.deepEqual(await verify(bad), {
      ok: false,
      why: "does-not-replay",
      step: "shape",
    });
  assert.deepEqual(await verify(REPLAY, ["0.9"]), {
    ok: false,
    why: "engine",
    step: "engine",
  });
  assert.deepEqual(await verify({ ...REPLAY, engine: "0.1.0" }), {
    ok: false,
    why: "engine",
    step: "engine",
  });
});

test("the reel function's verify event answers the verdict and logs no name", async () => {
  const logs = [];
  const log = console.log;
  console.log = (line) => logs.push(String(line));
  let out;
  try {
    out = await verifyHandler(
      { verify: JSON.stringify(REPLAY) },
      { sources, engine: ENGINE, engines: [MINOR] },
    );
  } finally {
    console.log = log;
  }
  assert.equal(out.ok, true);
  const line = JSON.parse(logs.find((l) => l.includes('"verify"')));
  assert.equal(line.event, "verify");
  assert.equal(line.verify, "ok");
  assert.equal(line.actions, REPLAY.log.length);
  const names = Object.values(JSON.parse(REPLAY.snap).save.game.teams).map(
    (t) => t.name,
  );
  for (const n of names.filter(Boolean))
    assert.ok(!logs.join("\n").includes(n), `no "${n}" in the log`);
});

test("verification can return the same seat facts in one pass", async () => {
  const opts = { sources, engine: ENGINE, engines: [MINOR] };
  const facts = { date: "2026-12-12", where: "pitch" };
  const { runBadges } = await import("../../backend/reels/badges.mjs");
  const expected = await runBadges({
    ...opts,
    job: { facts: { ...facts, replay: REPLAY } },
  });
  assert.equal(expected.ok, true);
  const out = await verifyMatch({ ...opts, replay: REPLAY, facts });
  assert.equal(out.ok, true);
  assert.deepEqual(out.facts.seats, expected.seats);
  assert.deepEqual(out.facts.match, expected.match);
  const bad = await verifyMatch({
    ...opts,
    replay: { ...REPLAY, snap: "{}" },
    facts,
  });
  assert.equal(bad.ok, false);
});
