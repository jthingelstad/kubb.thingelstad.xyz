// Kid mode is gone (Jamie, 2026-12-09; src/game/kid-mode.js): no KID MODE on the home
// menu, KID MODE's old link (?kid=1) is the solo card, a match KID MODE kept on the
// device is let go rather than offered, and a host's kept Kid comes into a new pitch as
// Beginner with no Kid on the lobby's row.
// Skipped with a notice when Playwright's Chromium is not installed.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
import { serve, open, VIEWPORTS, sit, lobbyOptions } from "./browser.mjs";
import { startPitchServer } from "../../tools/pitch-dev.mjs";
import { makePitchCode } from "../../src/net/pitch-client.js";

let available = false;
try {
  available = fs.existsSync(chromium.executablePath());
} catch {
  available = false;
}
if (!available)
  console.log(
    "# tests/game/kid-mode-client.test.mjs SKIPPED: no Playwright Chromium (npx playwright install chromium)",
  );
const browserTest = available ? test : test.skip;

let env;
before(async () => {
  if (available) env = await serve({ build: true });
});
after(async () => {
  if (env) await env.close();
});

browserTest("Pick a pitch has no KID MODE", async () => {
  const ctx = await env.browser.newContext({ ...VIEWPORTS.desktop });
  const page = await ctx.newPage();
  try {
    await page.goto(`${env.base}/play/#pitches`);
    await page.waitForFunction(() => document.body.dataset.ready === "1");
    await page.waitForSelector("[data-test=pick-backyard]");
    assert.equal(await page.locator("[data-test=home-kid]").count(), 0);
    assert.equal(await page.locator("a[href*='kid=1']").count(), 0);
  } finally {
    await ctx.close();
  }
});

browserTest(
  "?kid=1 is the Backyard, and a match KID MODE kept is let go, never offered",
  async () => {
    // a Kid match kept on the device, as KID MODE kept one: made here through the
    // engine's own start, then kept by the page as it keeps any match
    const page = await open(env, "/p/abcdefgh?solo=1&nohowto=1", "desktop", {
      prefs: { solo: { scene: "day", computer: "club" }, throwsMade: 5 },
    });
    const kept = () =>
      page.evaluate(() => {
        const s = JSON.parse(localStorage.getItem("kubb:soloMatch"));
        return s ? (JSON.parse(s.start).opts.rules ?? "standard") : null;
      });
    try {
      await page.waitForSelector("[data-test=options]");
      await page.click("[data-test=start]");
      await page.waitForFunction(
        () => !!localStorage.getItem("kubb:soloMatch"),
      );
      // the kept match's first snapshot made a Kid one (opts.rules), as KID MODE's were
      await page.evaluate(() => {
        const s = JSON.parse(localStorage.getItem("kubb:soloMatch"));
        const start = JSON.parse(s.start);
        start.opts.rules = "kid";
        s.start = JSON.stringify(start);
        localStorage.setItem("kubb:soloMatch", JSON.stringify(s));
      });
      assert.equal(await kept(), "kid");
      await page.goto(`${env.base}/p/abcdefgh?kid=1&nohowto=1`);
      await page.waitForSelector("[data-test=options]");
      assert.equal(await page.locator("[data-test=resume]").count(), 0);
      assert.equal(await page.locator("[data-test=handoff-kid]").count(), 0);
      await page.waitForFunction(() => {
        const s = localStorage.getItem("kubb:soloMatch");
        return !s || s === "null";
      });
      await page.click("[data-test=by-level-B1]");
      assert.deepEqual(
        await page.$$eval("[data-test=by-level] [data-value]", (bs) =>
          bs.map((b) => b.dataset.value),
        ),
        ["beginner", "club", "pro"],
      );
      assert.deepEqual(page.errors, []);
    } finally {
      await page.context().close();
    }
  },
);

browserTest(
  "the lobby offers no Kid, and a host's kept Kid comes in as Beginner",
  async () => {
    const rooms = await startPitchServer({});
    const ctx = await env.browser.newContext(VIEWPORTS.desktop);
    try {
      await ctx.addInitScript(() => {
        localStorage.setItem("kubb:throwsMade", "5");
        localStorage.setItem(
          "kubb:pitchOptions",
          JSON.stringify({ computer: "kid", scene: "day" }),
        );
      });
      const page = await ctx.newPage();
      page.errors = [];
      page.on("pageerror", (e) => page.errors.push(e.message));
      await page.goto(
        `${env.base}/p/${makePitchCode()}?nohowto=1&pitchserver=${encodeURIComponent(rooms.url)}&api=${encodeURIComponent(rooms.apiUrl)}`,
      );
      await page.waitForSelector("[data-test=lobby]", { timeout: 30000 });
      await page.waitForFunction(
        () => window.__kubb.pitch?.room?.doc?.settings?.computer,
        null,
        { timeout: 20000 },
      );
      assert.equal(
        await page.evaluate(
          () => window.__kubb.pitch.room.doc.settings.computer,
        ),
        "beginner",
      );
      await sit(page, "A");
      await lobbyOptions(page);
      await page.waitForSelector("[data-test=lobby-opt-computer] .seg");
      assert.deepEqual(
        await page.$$eval("[data-test=lobby-opt-computer] [data-value]", (bs) =>
          bs.map((b) => b.dataset.value),
        ),
        ["beginner", "club", "pro"],
      );
      assert.deepEqual(page.errors, []);
    } finally {
      await ctx.close();
      await rooms.close();
    }
  },
);
