// Engine 0.14 and 0.15 in a real browser: every match and practice names its scene
// (even Park, which the engine then leaves out of the start), and the solo card offers
// no Kid (docs/CLIENT.md "The scene, first" and "Kid matches").
// Skipped with a notice when Playwright's Chromium is not installed.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
import { serve, open, waitPhase, pickScene } from "./browser.mjs";

let available = false;
try {
  available = fs.existsSync(chromium.executablePath());
} catch {
  available = false;
}
if (!available)
  console.log(
    "# tests/game/kid-client.test.mjs SKIPPED: no Playwright Chromium (npx playwright install chromium)",
  );
const browserTest = available ? test : test.skip;

let env;
before(async () => {
  if (!available) return;
  env = await serve({ build: true });
});
after(async () => {
  if (env) await env.close();
});

// Every `new` the page asks of the engine from now on, with its options.
const spyNew = (page) =>
  page.evaluate(() => {
    const e = window.__kubb.game.engine;
    window.__news = [];
    const call = e.call.bind(e);
    e.call = (name, args) => {
      if (name === "new") window.__news.push(args);
      return call(name, args);
    };
  });
const news = (page) => page.evaluate(() => window.__news);

browserTest(
  "the scene is always sent: a Park match, a practice's new scene",
  async () => {
    const page = await open(env, "/p/abcdefgh?solo=1&nohowto=1", "desktop", {
      prefs: { solo: { scene: "day", computer: "club" }, throwsMade: 5 },
    });
    try {
      await page.waitForSelector("[data-test=options]");
      await spyNew(page);
      await page.click("[data-test=start]");
      await page.waitForFunction(() => window.__kubb.game.mode === "match");
      const [m] = (await news(page)).filter((a) => a.mode === "match");
      assert.equal(m.scene, "day", "Park is named");
      assert.equal(m.surface, "grass");
      assert.equal(m.set, "classic");
      // the engine keeps no scene for Park: the start is as every match's was
      const opts = await page.evaluate(
        () => JSON.parse(window.__kubb.game.engine.snapshot()).opts,
      );
      assert.equal(opts.scene, undefined);
      assert.deepEqual(page.errors, []);
    } finally {
      await page.context().close();
    }
    const practice = await open(env, "/practice/?nohowto=1", "desktop", {
      prefs: { practiceScene: "day" },
    });
    try {
      await waitPhase(practice, "aim", 15000);
      await spyNew(practice);
      await practice.click("[data-test=menu]");
      await pickScene(
        practice,
        "menu-scene-plate-change",
        "menu-scene-picker",
        "beach",
      );
      await practice.waitForFunction(() => window.__news.length > 0);
      const [p] = await news(practice);
      assert.equal(p.scene, "beach");
      assert.equal(
        await practice.evaluate(() => window.__kubb.game.viewData.surface),
        "sand",
        "the scene decides the ground",
      );
      assert.deepEqual(practice.errors, []);
    } finally {
      await practice.context().close();
    }
  },
);

// Kid is gone (Jamie, 2026-12-09; src/game/kid-mode.js): the solo card never offers it,
// and a kept Kid level is Beginner, which START plays. A Kid match is drawn now only on a
// pitch on 1.13 whose 2.0 host chose Kid (tests/game/computer-seats-client.test.mjs).
browserTest(
  "no Kid in the Backyard: a kept Kid is a Beginner Bot, and PLAY plays Beginner",
  async () => {
    const page = await open(env, "/p/abcdefgh?solo=1&nohowto=1", "desktop", {
      prefs: { solo: { scene: "day", computer: "kid" }, throwsMade: 5 },
    });
    try {
      await page.waitForSelector("[data-test=options]");
      // the bot's Level sheet offers no Kid, and a kept Kid seats a Beginner Bot
      assert.equal(
        await page.getAttribute("[data-test=by-seat-B1]", "data-level"),
        "beginner",
        "a kept Kid is Beginner",
      );
      await page.click("[data-test=by-level-B1]");
      assert.deepEqual(
        await page.$$eval("[data-test=by-level] [data-value]", (bs) =>
          bs.map((b) => b.dataset.value),
        ),
        ["beginner", "club", "pro"],
      );
      await page.click("[data-test=by-level-close]");
      assert.equal(await page.isVisible("[data-test=solo-opt-togo]"), true);
      await page.click("[data-test=start]");
      await waitPhase(page, "aim", 15000);
      const st = await page.evaluate(() => {
        const g = window.__kubb.game;
        const snap = JSON.parse(g.engine.snapshot());
        return { kid: !!g.need.kid, rules: snap.opts.rules ?? null };
      });
      assert.deepEqual(st, { kid: false, rules: null });
      assert.equal(await page.locator("[data-test=handoff-kid]").count(), 0);
      assert.deepEqual(page.errors, []);
    } finally {
      await page.context().close();
    }
  },
);
