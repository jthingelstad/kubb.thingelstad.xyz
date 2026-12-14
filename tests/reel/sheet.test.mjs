// A game's score sheet on the reel function (backend/reels/sheet.mjs, backend/api/API.md
// "A game's score sheet"): a kept pitch replay and a one-device recording played again
// on their own engine give the engine's own sheet; anything else is refused with why.
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { Engine } from "../../src/engine/index.js";
import { useRoomEngine } from "../../src/net/lobby.js";
import { bundleLua } from "../../tools/lua-bundle.mjs";
import { playSolo, soloSetup } from "../../tools/solo-match.mjs";
import { sheetOf } from "../../backend/reels/sheet.mjs";
import engineInfo from "../../vendor/engine.json" with { type: "json" };

const sources = bundleLua();
const ENGINE = engineInfo.tag.replace(/^v/, "");
const MINOR = ENGINE.split(".").slice(0, 2).join(".");
const REPLAY = fs.readFileSync(
  "tests/fixtures/replay-north-south.json",
  "utf8",
);
const sheet = (input, engines = [MINOR]) =>
  sheetOf({ sheet: input, sources, engine: ENGINE, engines });

test("a kept replay's sheet, as its text or its object", async () => {
  const out = await sheet(REPLAY);
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.match(out.name, /\.txt$/);
  assert.match(out.text, /^\[Notation "/);
  assert.match(out.text, /\[Win "/);
  assert.deepEqual(await sheet(JSON.parse(REPLAY)), out);
});

test("a one-device recording's sheet is what the device's engine wrote", async () => {
  const played = await playSolo(soloSetup(2), sources);
  const e = await Engine.create({ sources });
  useRoomEngine(e);
  e.call("replayLoad", { start: played.start, log: played.log });
  e.call("replayFinish");
  const own = e.sheet();
  e.lua.global.close();
  const out = await sheet({
    engine: ENGINE,
    start: played.start,
    actions: played.log.map((x) => x.a),
    hashes: played.log.map((x) => x.h ?? null),
  });
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.equal(out.text, own.text);
  assert.equal(out.name, own.name);
});

test("refused: not a game, an engine not carried, Kid rules, a log that does not replay", async () => {
  assert.deepEqual(await sheet("{"), { ok: false, why: "shape" });
  assert.deepEqual(await sheet({ engine: ENGINE }), {
    ok: false,
    why: "shape",
  });
  assert.deepEqual(await sheet(REPLAY, []), { ok: false, why: "engine" });
  const r = JSON.parse(REPLAY);
  assert.deepEqual(await sheet({ ...r, engine: "0.1" }), {
    ok: false,
    why: "engine",
  });
  assert.deepEqual(await sheet({ ...r, setup: { ...r.setup, rules: "kid" } }), {
    ok: false,
    why: "kid",
  });
  // a name the engine would not allow, or notation hidden in one, is never written out
  const teams = structuredClone(r.setup.teams);
  teams.A.name = '[Win "B"] 1. x';
  assert.deepEqual(await sheet({ ...r, setup: { ...r.setup, teams } }), {
    ok: false,
    why: "does-not-replay",
  });
  const log = r.log.map((x) => ({ ...x, h: "nope" }));
  assert.deepEqual(await sheet({ ...r, log }), {
    ok: false,
    why: "does-not-replay",
  });
});
