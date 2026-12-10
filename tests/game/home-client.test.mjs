// The game's home (play.throwingwood.com/, built as /play/; src/site/landing.mjs
// homeScreen, src/main.js bootHome): a game page whose menu is up from the first paint,
// with the computer playing the computer behind it as scenery. No HUD, card, minimap or
// meter shows; nothing is recorded; the screen counts as "/home"; PLAY ONLINE opens the
// online card in place and BACK closes it. A soundless match goes on through its knocks
// (a match with no sound once never left its first knock).
// Skipped with a notice when Playwright's Chromium is not installed.
import { test as nodeTest } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { chromium } from "playwright";
import { serve, VIEWPORTS } from "./browser.mjs";

let available = false;
try {
  available = existsSync(chromium.executablePath());
} catch {
  available = false;
}
if (!available)
  console.log(
    "# tests/game/home-client.test.mjs SKIPPED: no Playwright Chromium (npx playwright install chromium)",
  );
const test = available ? nodeTest : nodeTest.skip;

test("the game's home: the menu at once, a match behind it, nothing of the match's own", async () => {
  const env = await serve();
  try {
    for (const view of ["portrait", "desktop"]) {
      const ctx = await env.browser.newContext({ ...VIEWPORTS[view] });
      const page = await ctx.newPage();
      const posted = [];
      page.on("request", (r) => {
        if (r.method() === "POST") posted.push(new URL(r.url()).pathname);
      });
      await page.goto(`${env.base}/play/`);
      // the menu is the page's own: up before the client has loaded
      // (a wide screen, the Desktop board: Play online stands beside the menu, so no
      // PLAY ONLINE to open it)
      const wide = view === "desktop";
      for (const t of [
        wide ? "home-start" : "home-online",
        "home-practice",
        "home-solo",
        "home-watch",
      ])
        assert.ok(
          await page.locator(`[data-test=${t}]`).isVisible(),
          `${view}: ${t}`,
        );
      assert.equal(await page.locator("[data-test=loading]").count(), 0);
      // the ways in carry a fresh pitch code (public/js/start.js)
      const solo = await page.getAttribute("[data-test=home-solo]", "href");
      assert.match(solo, /^\/p\/[a-z2-9]{12}\?solo=1$/, solo);

      // the match behind: the computer against itself, scenery only
      await page.waitForFunction(() => document.body.dataset.ready === "1");
      await page.waitForFunction(
        () => window.__kubb?.game?.mode === "match",
        null,
        { timeout: 20000 },
      );
      const setup = await page.evaluate(() => {
        const g = window.__kubb.game;
        return {
          scenery: g.scenery,
          noCards: g.noCards,
          local: g.localSide,
          sound: g.sound,
          live: document.body.classList.contains("home-live"),
        };
      });
      assert.deepEqual(setup, {
        scenery: true,
        noCards: true,
        local: null,
        sound: null,
        live: true,
      });
      // throws are played, knocks and all, and the page keeps answering
      await page.waitForFunction(
        () => (window.__kubb.game.trail?.actions?.length ?? 0) >= 3,
        null,
        { timeout: 90000, polling: 500 },
      );
      // none of the match's own HUD or cards is shown
      const shown = await page.evaluate(() =>
        [...document.querySelectorAll("#ui > *")]
          .filter((e) => !e.classList.contains("home-screen"))
          .filter((e) => getComputedStyle(e).display !== "none")
          .map((e) => e.className),
      );
      assert.deepEqual(shown, [], `${view}: shown beside the home screen`);
      // counted as the home screen, and nothing recorded
      const counted = await page.evaluate(() => window.__kubb.counted);
      assert.deepEqual(counted, ["screen:/home"]);
      assert.ok(
        !posted.some((p) => p.startsWith("/api/")),
        `${view}: nothing sent: ${posted}`,
      );

      // PLAY ONLINE: the online card in the foot card's place, BACK the menu again;
      // on a wide screen both stand side by side, with no PLAY ONLINE and no BACK
      if (wide) {
        assert.ok(!(await page.locator("[data-test=home-online]").isVisible()));
        assert.ok(!(await page.locator("[data-test=home-back]").isVisible()));
        const [m, o] = await page.evaluate(() =>
          [".home-main", ".home-online"].map((s) =>
            document.querySelector(s).getBoundingClientRect().toJSON(),
          ),
        );
        assert.ok(o.left >= m.right, `${view}: Play online beside the menu`);
        await ctx.close();
        continue;
      }
      await page.click("[data-test=home-online]");
      // the keyboard is the menu's: the arrow keys move Who can join, as radios do
      await page.focus('[data-access] input[value="invite"]');
      await page.keyboard.press("ArrowRight");
      assert.ok(
        await page.isChecked('[data-access] input[value="open"]'),
        `${view}: the arrow keys reach the radios`,
      );
      assert.ok(await page.locator("[data-test=home-start]").isVisible());
      assert.ok(!(await page.locator("[data-test=home-solo]").isVisible()));
      assert.ok(await page.locator("[data-access]").isVisible());
      await page.click("[data-test=home-back]");
      assert.ok(await page.locator("[data-test=home-solo]").isVisible());
      assert.ok(!(await page.locator("[data-test=home-start]").isVisible()));
      await ctx.close();
    }
  } finally {
    await env.close();
  }
});

test("the game's home under Reduce Motion: the pitch stands still", async () => {
  const env = await serve();
  try {
    const ctx = await env.browser.newContext({
      ...VIEWPORTS.portrait,
      reducedMotion: "reduce",
    });
    const page = await ctx.newPage();
    await page.goto(`${env.base}/play/`);
    await page.waitForFunction(() => document.body.dataset.ready === "1");
    assert.equal(
      await page.evaluate(() => window.__kubb.game.mode),
      "practice",
    );
    await ctx.close();
  } finally {
    await env.close();
  }
});
