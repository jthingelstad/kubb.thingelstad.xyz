// Kid mode as its own game (2.1, src/game/kid-mode.js), behind the `kidMode` switch,
// turned on here with the local `?social=kidMode` (src/net/social.js): KID MODE on the
// home menu, the solo card's Computer row without Kid, ?kid=1 straight into a Kid
// match, and a finished Kid match neither recorded nor offered SHARE. With the switch
// off the home menu has no KID MODE (tests/game/kid-client.test.mjs keeps Kid on the
// solo card as it was).
// Skipped with a notice when Playwright's Chromium is not installed.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
import { serve, open, VIEWPORTS, socialOff } from "./browser.mjs";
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

browserTest("the home menu: KID MODE only with the switch on", async () => {
  for (const [q, shown] of [
    ["", false],
    ["?social=kidMode", true],
  ]) {
    const ctx = await env.browser.newContext({ ...VIEWPORTS.desktop });
    // the site's file says kidMode off; ?social=kidMode turns it on for this page
    await socialOff(ctx);
    const page = await ctx.newPage();
    try {
      await page.goto(`${env.base}/play/${q}`);
      await page.waitForFunction(() => document.body.dataset.ready === "1");
      await page.waitForFunction(
        (shown) =>
          !!document.querySelector("[data-test=home-kid]") &&
          document.querySelector("[data-test=home-kid]").hidden === !shown,
        shown,
      );
      assert.equal(
        await page.locator("[data-test=home-kid]").isVisible(),
        shown,
        q || "off",
      );
      assert.match(
        await page.getAttribute("[data-test=home-kid]", "href"),
        /^\/p\/[a-z2-9]{12}\?kid=1$/,
      );
    } finally {
      await ctx.close();
    }
  }
});

browserTest(
  "switch on: the solo card's Computer row is Beginner, Club, Pro, a kept Kid shown as Beginner",
  async () => {
    const page = await open(
      env,
      "/p/abcdefgh?solo=1&nohowto=1&social=kidMode",
      "desktop",
      { prefs: { solo: { scene: "day", computer: "kid" }, throwsMade: 5 } },
    );
    try {
      await page.waitForSelector("[data-test=options]");
      assert.deepEqual(
        await page.$$eval("[data-test=solo-opt-computer] [data-value]", (bs) =>
          bs.map((b) => b.dataset.value),
        ),
        ["beginner", "club", "pro"],
      );
      assert.equal(
        await page.getAttribute(
          "[data-test=solo-opt-computer] [aria-checked=true]",
          "data-value",
        ),
        "beginner",
      );
      assert.deepEqual(page.errors, []);
    } finally {
      await page.context().close();
    }
  },
);

browserTest(
  "switch on: ?kid=1 plays a Kid match at once, not recorded, no SHARE, no FEEDBACK, nothing counted",
  async () => {
    const rooms = await startPitchServer({});
    try {
      const page = await open(
        env,
        `/p/abcdefgh?kid=1&nohowto=1&social=kidMode&pitchserver=${encodeURIComponent(rooms.url)}&api=${encodeURIComponent(rooms.apiUrl)}`,
        "desktop",
        { prefs: { solo: { scene: "beach", computer: "pro" }, throwsMade: 5 } },
      );
      try {
        await page.waitForSelector("[data-test=handoff-kid]");
        assert.equal(
          await page.locator("[data-test=options]").count(),
          0,
          "no options card",
        );
        const opts = await page.evaluate(
          () => JSON.parse(window.__kubb.game.engine.snapshot()).opts,
        );
        assert.equal(opts.rules, "kid");
        assert.equal(opts.computer, "kid");
        assert.equal(opts.scene, "beach", "the kept scene");
        await page.waitForFunction(
          () => window.__kubb.game.need?.kind === "throw",
        );
        // "Kid mode is just playing" (Jamie, 2026-12-09): no FEEDBACK in its menu
        await page.click("[data-test=menu]");
        await page.waitForSelector("[data-test=menu-card]");
        assert.equal(await page.locator("[data-test=report]").count(), 0);
        await page.keyboard.press("Escape");
        await page.evaluate(() => window.__kubb.game.resign("A"));
        await page.waitForFunction(
          () => {
            const g = window.__kubb.game;
            if (g.phase === "play") g.skip();
            return g.need?.kind === "over";
          },
          null,
          { timeout: 30000, polling: 100 },
        );
        await page.waitForSelector("[data-test=winner]");
        const sent = await page.evaluate(() =>
          Promise.all(window.__kubb.recorded),
        );
        assert.deepEqual(sent, [], "nothing sent to be recorded");
        assert.deepEqual(
          await page.evaluate(() => window.__kubb.counted),
          [],
          "nothing counted",
        );
        assert.equal(await page.evaluate(() => window.__kubb.share), null);
        assert.equal(
          await page.locator("[data-test=winner-share]").count(),
          0,
          "no SHARE",
        );
        assert.deepEqual(page.errors, []);
      } finally {
        await page.context().close();
      }
    } finally {
      await rooms.close();
    }
  },
);

browserTest(
  "switch on: the lobby offers no Kid, and a host's kept Kid comes in as Beginner",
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
        `${env.base}/p/${makePitchCode()}?nohowto=1&social=kidMode&pitchserver=${encodeURIComponent(rooms.url)}&api=${encodeURIComponent(rooms.apiUrl)}`,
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
      await page.click("[data-test=join-A]");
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

// Codex on #306: one match is kept a device, and with the switch on RESUME is offered only
// to the mode it belongs to: KID MODE never resumes a Club match, nor the solo card a Kid
// one, and the other mode's save is left kept, not cleared.
browserTest(
  "switch on: a kept match is offered for RESUME only by its own mode",
  async () => {
    const page = await open(
      env,
      "/p/abcdefgh?kid=1&nohowto=1&social=kidMode",
      "desktop",
      { prefs: { solo: { scene: "day", computer: "club" }, throwsMade: 5 } },
    );
    const kept = () =>
      page.evaluate(() => {
        const s = JSON.parse(localStorage.getItem("kubb:soloMatch"));
        return s ? { id: s.id, rules: JSON.parse(s.start).opts.rules } : null;
      });
    const ready = () =>
      page.waitForSelector("body[data-ready='1']", { timeout: 30000 });
    try {
      await page.waitForSelector("[data-test=handoff-kid]");
      await page.waitForFunction(
        () =>
          !!localStorage.getItem("kubb:soloMatch") &&
          localStorage.getItem("kubb:soloMatch") !== "null",
      );
      const kid = await kept();
      assert.equal(kid.rules, "kid");
      // the solo card: no RESUME of the Kid match, which stays kept
      await page.goto(`${env.base}/p/abcdefgh?solo=1&nohowto=1&social=kidMode`);
      await ready();
      await page.waitForSelector("[data-test=options]");
      assert.equal(await page.locator("[data-test=resume]").count(), 0);
      assert.deepEqual(await kept(), kid, "the Kid match is still kept");
      // KID MODE offers it back
      await page.goto(`${env.base}/p/abcdefgh?kid=1&nohowto=1&social=kidMode`);
      await ready();
      await page.waitForSelector("[data-test=resume]");
      await page.click("[data-test=resume-go]");
      await page.waitForFunction(() => window.__kubb.game.mode === "match");
      assert.equal(
        await page.evaluate(
          () => JSON.parse(window.__kubb.game.engine.snapshot()).opts.rules,
        ),
        "kid",
      );
      // a Club match kept, then KID MODE: a Kid match at once, no RESUME of the Club one
      await page.goto(`${env.base}/p/abcdefgh?solo=1&nohowto=1&social=kidMode`);
      await ready();
      await page.waitForSelector("[data-test=options]");
      assert.equal(await page.locator("[data-test=resume]").count(), 0);
      await page.click("[data-test=start]");
      await page.waitForFunction(() => {
        const s = JSON.parse(localStorage.getItem("kubb:soloMatch"));
        return !!s && JSON.parse(s.start).opts.rules !== "kid";
      });
      await page.goto(`${env.base}/p/abcdefgh?kid=1&nohowto=1&social=kidMode`);
      await ready();
      await page.waitForSelector("[data-test=handoff-kid]");
      assert.equal(await page.locator("[data-test=resume]").count(), 0);
      assert.equal(
        await page.evaluate(
          () => JSON.parse(window.__kubb.game.engine.snapshot()).opts.rules,
        ),
        "kid",
      );
      assert.deepEqual(page.errors, []);
    } finally {
      await page.context().close();
    }
  },
);
