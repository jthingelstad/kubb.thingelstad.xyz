// A match in a scene, shared and made into a reel (docs/SCENES.md, docs/REEL.md): the
// start a solo device sends names its scene (the engine's `scene`, engine 0.9 on), the
// renderer's check keeps it in the document and the replay it hands the room, and the
// reel of that replay is drawn in it. A scene id the engine does not list is Park (since
// engine 0.14 it is not kept). Engine 1.8 gives each venue its own physical pitch. The renderer's own fallback for a listed scene it does not draw is
// tests/game/scenes-client.test.mjs's.
import assert from "node:assert/strict";
import { test } from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { bundleLua } from "../../tools/lua-bundle.mjs";
import { playSolo, soloSetup } from "../../tools/reel/solo.mjs";
import { checkShare } from "../../backend/reels/check.mjs";
import { renderReel } from "../../backend/reels/render.mjs";
import engineInfo from "../../vendor/engine.json" with { type: "json" };

const sources = bundleLua();
const ENGINE = engineInfo.tag.replace(/^v/, "");
const MM = ENGINE.split(".").slice(0, 2).join(".");

async function shared(scene) {
  const played = await playSolo(soloSetup(2, { scene }), sources);
  const out = await checkShare({
    g: {
      engine: ENGINE,
      start: played.start,
      log: played.log,
      end: { winner: played.end.winner, throws: played.end.throws },
    },
    sources,
    engine: ENGINE,
    engines: [MM],
  });
  return { played, out };
}

// The reel's frames, planned and stepped but not drawn or encoded.
async function reelScene(replay) {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "reel-scene-"));
  try {
    const r = await renderReel({
      replay,
      code: "abcdefgh23",
      out,
      sources,
      formats: ["wide"],
      capture: () => {},
      log: () => {},
    });
    return r.scene;
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
}

const day = await shared(undefined);

test("a night match shared from a device keeps its scene to the reel", async () => {
  const { played, out } = await shared("night");
  assert.equal(JSON.parse(played.start).opts.scene, "night");
  assert.equal(out.ok, true, JSON.stringify(out));
  const doc = JSON.parse(out.document);
  const replay = JSON.parse(out.replay);
  assert.equal(doc.match.setup.scene, "night");
  assert.equal(replay.setup.scene, "night");
  assert.deepEqual(
    replay.log.map(({ a }) => a),
    played.log.map(({ a }) => a),
  );
  assert.notDeepEqual(played.log, day.played.log);
  assert.equal(await reelScene(replay), "night");
});

test("a day match's reel is the day; an unlisted scene is the day", async () => {
  assert.equal(day.out.ok, true);
  assert.equal(JSON.parse(day.out.replay).setup.scene, undefined);
  assert.equal(await reelScene(JSON.parse(day.out.replay)), "day");
  // since engine 0.14 a named id the catalogue lacks is Park and is not kept
  const { out } = await shared("dusk");
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.equal(JSON.parse(out.replay).setup.scene, undefined);
  assert.equal(await reelScene(JSON.parse(out.replay)), "day");
});

test("on carried engine 1.7 changing the scene preserves every throw", async () => {
  const legacy = bundleLua("1.7");
  const park = await playSolo(soloSetup(2), legacy);
  const camping = await playSolo(soloSetup(2, { scene: "night" }), legacy);
  assert.deepEqual(camping.log, park.log);
});
