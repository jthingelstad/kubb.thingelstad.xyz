// Run after a local build with an unpacked 3.2 candidate. No cloud or installs.
// Use the same launcher and Chromium controls a release playthrough uses.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { chromium } from "playwright";
import {
  assertLocalBuild,
  open,
  state,
  sweep,
  swingInPage,
  waitPhase,
} from "../tests/game/browser.mjs";
import { startEnginePreview } from "./engine-preview.mjs";

await assertLocalBuild("dist");
const preview = await startEnginePreview(
  process.argv[2] ?? "../engine-geometry/build/development",
);
const { base, version, hash } = preview;
let browser;
try {
  assert.match(version, /^3\.2\./);
  for (const param of ["api", "pitchserver"]) {
    const res = await fetch(base + "/practice/?" + param + "=test");
    assert.equal(res.status, 400);
  }
  browser = await chromium.launch();
  const refused = [];
  const routes = {
    "**/*": (route) => {
      const url = new URL(route.request().url());
      if (url.origin === base && !url.pathname.startsWith("/api/"))
        return route.continue();
      refused.push(url.href);
      return route.abort();
    },
  };
  const env = { base, browser };
  const solo = await open(env, "/", "desktop", {
    prefs: { testTogo: "off", throwsMade: 7, howtoSeen: true },
    routes,
  });
  const c = await solo.evaluate(() => window.__kubb.config);
  assert.equal(c.pitchUrl, null);
  assert.equal(c.apiUrl, null);
  assert.equal(c.release.engine, version);
  assert.deepEqual(Object.keys(c.engines), ["3.2"]);
  assert.deepEqual(
    await (await fetch(base + "/version.json")).json(),
    c.release,
  );
  const bytes = await (await fetch(base + c.luaUrl)).bytes();
  assert.equal(createHash("sha256").update(bytes).digest("hex"), hash);
  await solo.click("[data-test=start]");
  const match = () =>
    solo.waitForFunction(() => window.__kubb.game.mode === "match");
  await match();
  await waitPhase(solo, "aim");
  const { plan } = await state(solo);
  await swingInPage(
    solo,
    sweep({
      back: (plan.powerLo + plan.powerHi) / 2,
      stop: plan.release,
      backDps: 900,
      flickDps: 3600,
    }),
  );
  await waitPhase(solo, "play");
  await solo.evaluate(() => window.__kubb.game.skip());
  await waitPhase(solo, "aim");
  const snapshot = () =>
    solo.evaluate(() => {
      const { game } = window.__kubb;
      return {
        match: JSON.parse(game.trail.start).engine.match,
        hash: game.engine.hash().hash,
        count: game.trail.actions.length,
      };
    });
  const played = await snapshot();
  assert.equal(played.match, "3.2");
  assert.ok(played.count > 0);
  await solo.reload();
  await solo.click("[data-test=resume-go]");
  await match();
  assert.deepEqual(await snapshot(), played);
  assert.deepEqual(solo.errors, []);
  console.log("Backyard throw and resume", played);
  await solo.context().close();

  // The ordinary background clock skips animation while playing all turns.
  const watch = await open(env, "/p/backyard?watch=1", "portrait", {
    prefs: {
      solo: {
        scene: "day",
        computer: "pro",
        opening: "246",
        raising: "auto",
        wind: "none",
      },
    },
    routes,
  });
  const result = await watch.evaluate(() => {
    const { game } = window.__kubb;
    const loop = game.loop;
    for (let i = 0; i < 4000 && game.need.kind !== "over" && loop.running; i++)
      loop.hiddenStep(loop.lastT + 1000);
    return {
      match: JSON.parse(game.trail.start).engine.match,
      winner: game.need.winner?.winner,
      turns: game.need.turn,
      actions: game.trail.actions.length,
    };
  });
  assert.equal(result.match, "3.2");
  assert.ok(["A", "B"].includes(result.winner));
  await watch.waitForSelector("[data-test=winner]");
  assert.deepEqual(watch.errors, []);
  assert.deepEqual(refused, []);
  console.log("Pro game", result);
  console.log("Offline engine", version, hash);
} finally {
  await browser?.close();
  await preview.close();
}
