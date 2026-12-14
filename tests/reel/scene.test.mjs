// A match in a scene, shared (docs/SCENES.md, docs/CHECKS.md): the start a solo device
// sends names its scene (the engine's `scene`, engine 0.9 on), and the reel function's
// check keeps it in the document and the replay it hands the room, so the replay is
// drawn in it. A scene id the engine does not list is Park (since engine 0.14 it is not
// kept). The renderer's own fallback for a listed scene it does not draw is
// tests/game/scenes-client.test.mjs's.

import assert from "node:assert/strict";
import { test } from "node:test";
import { bundleLua } from "../../tools/lua-bundle.mjs";
import { playSolo, soloSetup } from "../../tools/solo-match.mjs";
import { checkShare } from "../../backend/reels/check.mjs";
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

const day = await shared(undefined);

test("a night match shared from a device keeps its scene to the replay", async () => {
  const { played, out } = await shared("night");
  assert.equal(JSON.parse(played.start).opts.scene, "night");
  assert.equal(out.ok, true, JSON.stringify(out));
  const doc = JSON.parse(out.document);
  const replay = JSON.parse(out.replay);
  assert.equal(doc.match.setup.scene, "night");
  assert.equal(replay.setup.scene, "night");
  // as JSON, the form a shared replay travels in (engine 1.12 can write a tilt of -0,
  // which JSON keeps as 0)
  assert.deepEqual(
    replay.log.map(({ a }) => a),
    JSON.parse(JSON.stringify(played.log.map(({ a }) => a))),
  );
  assert.notDeepEqual(played.log, day.played.log);
});

test("a day match's replay names no scene; an unlisted scene is the day", async () => {
  assert.equal(day.out.ok, true);
  assert.equal(JSON.parse(day.out.replay).setup.scene, undefined);
  // since engine 0.14 a named id the catalogue lacks is Park and is not kept
  const { out } = await shared("dusk");
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.equal(JSON.parse(out.replay).setup.scene, undefined);
});
