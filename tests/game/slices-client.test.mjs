// Sliced throws in a real browser (engine 1.7.0, its docs/SESSION.md "Sliced throws";
// docs/CLIENT.md "Sliced throws"): watching the computer, every release goes in flight
// and is computed a few milliseconds a frame (SLICE_MS) while its playback starts from
// what is computed, the picture never ahead of it; the match the page plays ends every
// action on the hash the same actions give unsliced in Node; a hidden tab completes the
// throw in flight at once. Skipped when the newest carried engine has no `slices`, and
// with a notice when Playwright's Chromium is not installed.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
import { serve, open } from "./browser.mjs";
import { Engine } from "../../src/engine/index.js";
import { bundleLua } from "../../tools/lua-bundle.mjs";

let available = false;
try {
  available = fs.existsSync(chromium.executablePath());
} catch {
  available = false;
}
if (!available)
  console.log(
    "# tests/game/slices-client.test.mjs SKIPPED: no Playwright Chromium (npx playwright install chromium)",
  );
const node = await Engine.create({ sources: bundleLua() });
const browserTest = available && node.has("slices") ? test : test.skip;

let env;
before(async () => {
  if (!available || !node.has("slices")) return;
  env = await serve({ build: true });
});
after(async () => {
  if (env) await env.close();
});

browserTest(
  "watching the computer: releases in flight, the picture behind what is computed, the hashes unsliced",
  async () => {
    const page = await open(env, "/p/abcdefgh?watch=1&nohowto=1", "desktop");
    try {
      await page.evaluate(() => {
        const g = window.__kubb.game;
        g.zen = null; // no watcher's pauses: the match at its own pace
        g.timeScale = 2;
        // one physics step a slice at first: a throw stays in flight for many frames
        // (hundreds), so its picture is drawn from what is computed (4 ms would
        // compute most of this machine's throws in a frame or two). Once 60 frames
        // were drawn in flight the page's own budget comes back, so the match reaches
        // four actions in seconds rather than a minute or more on a loaded machine;
        // those throws are still sliced and every frame is still checked.
        window.__sliceMs = g.engine.sliceMs;
        g.engine.sliceMs = 0;
        window.__slices = { pending: 0, landed: 0, ahead: 0, frames: 0 };
        const start = g.startPlayback.bind(g);
        g.startPlayback = (rec, ...rest) => {
          if (!rec) window.__slices.pending += 1;
          return start(rec, ...rest);
        };
        const fill = g.fillPlayback.bind(g);
        g.fillPlayback = (rec) => {
          const ok = fill(rec);
          if (ok) window.__slices.landed += 1;
          return ok;
        };
        // every frame of a throw in flight: the picture's time against what is computed
        const play = g.playFrame.bind(g);
        g.playFrame = (dt, now) => {
          play(dt, now);
          const p = g.play;
          if (!p?.pending) return;
          window.__slices.frames += 1;
          if (p.last && p.t > (p.last.computed ?? Infinity) + 1e-9)
            window.__slices.ahead += 1;
        };
      });
      // a throw drawn in flight for a good many frames from what is computed
      await page.waitForFunction(() => window.__slices.frames >= 60, null, {
        timeout: 120000,
        polling: 50,
      });
      await page.evaluate(() => {
        window.__kubb.game.engine.sliceMs = window.__sliceMs;
      });
      await page.waitForFunction(
        () => window.__kubb.game.trail?.actions?.length >= 4,
        null,
        { timeout: 120000, polling: 200 },
      );
      // a hidden tab completes the throw in flight at once: one step a slice again,
      // so the next release stays in flight long enough to be caught there
      await page.evaluate(() => {
        window.__kubb.game.engine.sliceMs = 0;
      });
      await page.waitForFunction(() => !!window.__kubb.game.engine.job, null, {
        timeout: 60000,
        polling: 5,
      });
      const hidden = await page.evaluate(() => {
        Object.defineProperty(document, "hidden", {
          configurable: true,
          get: () => true,
        });
        document.dispatchEvent(new Event("visibilitychange"));
        const g = window.__kubb.game;
        const out = { job: !!g.engine.job, pending: !!g.play?.pending };
        delete document.hidden;
        document.dispatchEvent(new Event("visibilitychange"));
        return out;
      });
      assert.deepEqual(hidden, { job: false, pending: false });
      const got = await page.evaluate(() => {
        const g = window.__kubb.game;
        g.finishJob();
        return {
          slices: window.__slices,
          flights: g.engine.flights,
          start: g.trail.start,
          actions: g.trail.actions,
          hashes: g.trail.hashes,
        };
      });
      assert.ok(got.slices.pending > 0, "releases went in flight");
      assert.ok(got.slices.landed > 0, "and landed in their playback");
      assert.ok(got.slices.frames > 0, "frames were drawn in flight");
      assert.equal(got.slices.ahead, 0, "never ahead of what is computed");
      assert.ok(got.flights.jobs >= got.slices.pending);
      // the same actions, unsliced, here: hash for hash
      node.restore(got.start);
      got.actions.forEach((a, i) => {
        const r = node.apply(a);
        assert.notEqual(r.ok, false, `action ${i + 1}: ${r.why}`);
        assert.equal(node.hash().hash, got.hashes[i], `action ${i + 1}`);
      });
      assert.deepEqual(page.errors, []);
    } finally {
      await page.context().close();
    }
  },
);
