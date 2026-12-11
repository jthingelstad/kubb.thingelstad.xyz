// The share card in the browser, once (docs/CLIENT.md "Sharing a match"): a match
// against the computer, won, MAKE A HIGHLIGHT REEL on its winner card, the share card,
// a name typed, SHARE AND MAKE THE REEL against the local api (tools/pitch-dev.mjs) with
// the reel function's own check, and the reel card for the new code with its link. The
// words and every answer are tests/net/share-client.test.mjs.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
import { serve, open, skipBadgeMoment } from "./browser.mjs";
import { startPitchServer } from "../../tools/pitch-dev.mjs";
import { devReelEngines, devShareChecker } from "../../tools/reels-dev.mjs";

let available = false;
try {
  available = fs.existsSync(chromium.executablePath());
} catch {
  available = false;
}
if (!available)
  console.log(
    "# tests/game/share-client.test.mjs SKIPPED: no Playwright Chromium (npx playwright install chromium)",
  );
const browserTest = available ? test : test.skip;

let env;
before(async () => {
  if (available) env = await serve({ build: true });
});
after(async () => {
  if (env) await env.close();
});

browserTest(
  "a match against the computer: the winner card's button, the share card, then the reel card for its link",
  async () => {
    const asked = [];
    const rooms = await startPitchServer({
      reelEngines: devReelEngines(),
      startReel: async (job) => void asked.push(job), // no render here
      shareChecker: devShareChecker({ log: () => {} }),
    });
    try {
      const page = await open(
        env,
        `/p/abcdefgh?solo=1&nohowto=1&pitchserver=${encodeURIComponent(rooms.url)}&api=${encodeURIComponent(rooms.apiUrl)}`,
      );
      // badges on: the badge moment over the winner card is skipped
      await skipBadgeMoment(page);
      await page.click("[data-test=start]");
      await page.waitForSelector("[data-test=handoff]");
      await page.waitForFunction(
        () => window.__kubb.game.need?.kind === "throw",
      );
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
      // the side the game plays, named by its level (2.1.2): "Club Bot wins"
      assert.match(
        await page.textContent("[data-test=winner] h2"),
        /^(Beginner|Club|Pro) Bot wins$/,
      );
      // the winner card's one SHARE (the 1.0 design) opens the share card, which
      // makes the match's link and its reel
      await page.waitForSelector("[data-test=winner-share]");
      assert.equal(await page.textContent("[data-test=winner-share]"), "SHARE");
      await page.click("[data-test=winner-share]");
      await page.waitForSelector("[data-test=share-card]");
      // nothing has gone yet; the name row starts with the name the match was played
      // under (the device's generated name), and no text field is offered
      const played = await page.evaluate(() => window.__kubb.game.playerName);
      assert.equal(
        await page.textContent("[data-test=share-name-text]"),
        played,
      );
      assert.equal(
        await page.locator("[data-test=share-card] input").count(),
        0,
      );
      assert.ok(await page.isEnabled("[data-test=share-send]"));
      // a guest's name changes only in Settings (Jamie, 2026-12-10): no picker here,
      // and the bot is the other side
      assert.equal(
        await page.locator("[data-test=share-name-change]").count(),
        0,
      );
      assert.match(
        await page.textContent("[data-test=share-name-note]"),
        /Settings/,
      );
      // SETTINGS opens over the card; a name picked there is the card's at once
      await page.click("[data-test=share-name-settings]");
      await page.waitForSelector(
        "[data-test=settings] [data-test=settings-name-row]",
      );
      await page.click("[data-test=settings-name-shuffle]");
      await page.waitForFunction(
        (n) =>
          document.querySelector("[data-test=settings-name-text]")
            ?.textContent !== n,
        played,
      );
      const picked = await page.textContent("[data-test=settings-name-text]");
      assert.notEqual(picked, played);
      // the card's redraw under Settings leaves the focus there (not on SHARE)
      await page.evaluate(
        () =>
          new Promise((r) => requestAnimationFrame(() => setTimeout(r, 50))),
      );
      assert.ok(
        await page.evaluate(() =>
          document
            .querySelector("[data-test=settings]")
            ?.contains(document.activeElement),
        ),
        "focus stays in Settings",
      );
      await page.keyboard.press("Escape");
      await page.waitForSelector("[data-test=settings]", { state: "detached" });
      assert.equal(
        await page.textContent("[data-test=share-name-text]"),
        picked,
      );
      assert.match(
        await page.textContent("[data-test=share-card]"),
        /The other side is the bot\./,
      );
      assert.match(
        await page.textContent("[data-test=share-card]"),
        /day and time the match was played/,
      );
      await page.click("[data-test=share-send]");

      // the reel card for the new code, with its link, asking for the reel
      await page.waitForSelector("[data-test=reel-card]", { timeout: 30000 });
      const link = await page.textContent("[data-test=reel-link]");
      // a kept game's link is its tag's page (3.0), else the pitch's
      assert.match(
        link,
        /throwingwood\.com\/(t\/[2-9A-HJKMNP-TV-Z]{8}|p\/[2-9a-hjkmnp-z]+)/,
      );
      assert.equal(await page.locator("[data-test=reel-copy]").count(), 1);
      // asked once the server says it renders (one render started, for this code)
      await page.waitForFunction(
        () => window.__kubb.share?.reel?.state.polled,
        null,
        {
          timeout: 15000,
        },
      );
      assert.equal(
        await page.getAttribute("[data-test=reel-card]", "data-reel"),
        "asking",
      );
      // the reel card says how it goes; the winner card keeps its one SHARE
      assert.equal(await page.textContent("[data-test=winner-share]"), "SHARE");
      assert.equal(asked.length, 1);
      const code = asked[0].room;
      if (link.includes("/p/")) assert.ok(link.includes(`/p/${code}`), link);
      // the shared pitch is sealed, and its replay keeps the name picked on the card
      const state = await rooms.api.store.getState(code);
      assert.equal(state.sealed, true);
      const kept = await rooms.api.store.getReplay(code);
      assert.ok(kept.data.includes(picked), picked);
      assert.deepEqual(page.errors, []);
      const viewer = await open(
        env,
        `/p/${code}?nohowto=1&pitchserver=${encodeURIComponent(rooms.url)}&api=${encodeURIComponent(rooms.apiUrl)}`,
      );
      await viewer.waitForSelector(
        "[data-test=winner] [data-test=watch-replay]",
      );
      assert.equal(
        await viewer.evaluate(() => !!window.__kubb.pitch.room),
        false,
      );
      assert.equal(await rooms.api.store.getOpen(code), null);
      await viewer.click("[data-test=watch-replay]");
      await viewer.waitForFunction(() => window.__kubb.pitch.mode === "replay");
      // Reopen the same sealed match through an incomplete lookup. Retrying
      // must still open its replay without sending even a transient player join.
      const sockets = [];
      viewer.on("websocket", (socket) => sockets.push(socket.url()));
      await viewer.route(
        "**/replay?pitch=*",
        (route) =>
          route.fulfill({
            headers: { "access-control-allow-origin": "*" },
            json: {},
          }),
        { times: 1 },
      );
      await viewer.reload();
      await viewer.waitForSelector("[data-test=join-lookup]");
      await viewer.getByRole("button", { name: "TRY AGAIN" }).click();
      await viewer.waitForSelector(
        "[data-test=winner] [data-test=watch-replay]",
      );
      assert.deepEqual(sockets, []);
      assert.equal(await rooms.api.store.getOpen(code), null);
      assert.deepEqual(viewer.errors, []);
      await viewer.context().close();
      await page.context().close();
    } finally {
      await rooms.close();
    }
  },
);
