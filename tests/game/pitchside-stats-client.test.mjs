// Both ways into the reader, using the built pages and a real completed match.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
import { serve, open, VIEWPORTS } from "./browser.mjs";
import { matchId } from "../../src/game/solo-save.js";
import { startPitchServer } from "../../tools/pitch-dev.mjs";

const browserTest = fs.existsSync(chromium.executablePath()) ? test : test.skip;
let env;
before(async () => {
  if (browserTest === test) env = await serve();
});
after(async () => env?.close());

browserTest("a file chosen before the reader loads still opens", async () => {
  const context = await env.browser.newContext(VIEWPORTS.portrait);
  const reader = Promise.withResolvers();
  try {
    const page = await context.newPage();
    await page.route(/\/assets\/stats-[^/]+\.js$/, async (route) => {
      await reader.promise;
      await route.continue();
    });
    await page.goto(env.base + "/pitchside/stats/", { waitUntil: "commit" });
    await page
      .getByLabel("Choose file")
      .setInputFiles("tests/fixtures/pitchside/throwing-wood.txt");
    reader.resolve();
    await page
      .getByRole("heading", { name: "Full House beat Six Pack" })
      .waitFor({ timeout: 5000 });
  } finally {
    reader.resolve();
    await context.close();
  }
});

for (const device of ["desktop", "portrait"]) {
  browserTest(`Pitchside opens local score sheets on ${device}`, async () => {
    const context = await env.browser.newContext(VIEWPORTS[device]);
    try {
      const page = await context.newPage();
      await page.goto(env.base + "/pitchside/");
      await page
        .getByRole("link", { name: "Open match stats on the web" })
        .click();
      await page.waitForURL(env.base + "/pitchside/stats/");
      const requests = [];
      context.on("request", (r) => requests.push(r));
      const input = page.getByLabel("Choose file");
      await input.setInputFiles({
        name: "bad.txt",
        mimeType: "text/plain",
        buffer: Buffer.from([255]),
      });
      await page
        .getByText("Choose a UTF-8 Planet Kubb Notation text file.")
        .waitFor();
      await input.setInputFiles({
        name: "big.pkn",
        mimeType: "text/plain",
        buffer: Buffer.alloc(262145),
      });
      await page
        .getByText("Choose a score sheet of 256 KiB or less.")
        .waitFor();
      for (const [file, title, turns] of [
        ["throwing-wood", "Full House beat Six Pack", 12],
        ["us-nationals-2011", "Team Knockerheads beat Kubbsicles", 8],
      ]) {
        await input.setInputFiles({
          name: file + ".pkn",
          mimeType: "text/plain",
          buffer: fs.readFileSync("tests/fixtures/pitchside/" + file + ".txt"),
        });
        await page.getByRole("heading", { name: title }).waitFor();
        assert.equal(
          await page
            .getByRole("table", { name: "Team statistics" })
            .locator("tbody tr")
            .count(),
          6,
        );
        await page.getByText(`Turn by turn (${turns})`).click();
        assert.equal(
          await page.locator(".statbook__turns li:visible").count(),
          turns,
        );
        assert.ok(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        );
        if (process.env.PITCHSIDE_SCREENSHOTS && file === "throwing-wood")
          await page.screenshot({
            path: process.env.PITCHSIDE_SCREENSHOTS + "/" + device + ".png",
            fullPage: true,
          });
      }
      for (const r of requests) {
        const u = new URL(r.url());
        assert.equal(u.origin, env.base);
        assert.equal(u.search, "");
        assert.equal(r.method(), "GET");
        assert.equal(r.postData(), null);
      }
    } finally {
      await context.close();
    }
  });

  browserTest(
    `a finished game opens private stats and stays open on ${device}`,
    async () => {
      const kept = JSON.parse(
        fs.readFileSync("tests/fixtures/replay-north-south.json", "utf8"),
      );
      const start = JSON.stringify({ opts: kept.setup });
      const page = await open(env, "/p/abcdefgh?solo=1&nohowto=1", device, {
        prefs: {
          soloMatch: {
            v: 1,
            engine: kept.engine,
            over: true,
            start,
            id: matchId(start),
            snap: kept.snap,
            actions: kept.log.map((e) => e.a),
            hashes: kept.log.map((e) => e.h),
          },
        },
      });
      try {
        await page.locator("[data-test=winner-sheet]").click();
        await page.evaluate(() =>
          sessionStorage.setItem("game-tab-test", "retained"),
        );
        const ctx = page.context();
        const navigation = ctx.waitForEvent(
          "request",
          (r) =>
            r.isNavigationRequest() &&
            r.url() === env.base + "/pitchside/stats/",
        );
        const newTab = ctx.waitForEvent("page");
        await page.locator("[data-test=sheet-stats]").click();
        const tab = await newTab;
        await tab
          .getByRole("heading", { name: "Lucky Larch beat Mighty Maple" })
          .waitFor();
        assert.equal((await navigation).headers().referer, undefined);
        assert.equal(tab.url(), env.base + "/pitchside/stats/");
        assert.equal(await tab.evaluate(() => window.opener), null);
        assert.equal(
          await tab.evaluate(() => sessionStorage.getItem("game-tab-test")),
          null,
        );
        assert.equal(
          await page.evaluate(() => sessionStorage.getItem("game-tab-test")),
          "retained",
        );
        for (const p of [tab, page])
          assert.equal(
            await p.evaluate(() =>
              sessionStorage.getItem("kubb:pitchside:incoming"),
            ),
            null,
          );
        assert.ok(await page.locator("[data-test=sheet-card]").isVisible());
        await page.locator("[data-test=sheet-back]").click();
        assert.ok(await page.locator("[data-test=winner]").isVisible());
        await tab.reload();
        assert.equal(await tab.locator("#score-report").textContent(), "");
      } finally {
        await page.context().close();
      }
    },
  );
}

// A spectator arriving at an older shared match gets its original engine's sheet.
for (const version of ["1.4", "1.5"]) {
  browserTest(
    `a spectator opens a shared ${version} score and can still replay the match`,
    async () => {
      const rooms = await startPitchServer();
      try {
        const code = "kkmmkkmm";
        const { snap, ...record } = JSON.parse(
          fs.readFileSync(
            `tests/fixtures/replay-north-south-${version}.json`,
            "utf8",
          ),
        );
        const { hash, n } = record;
        const exp = Math.floor(Date.now() / 1000) + 3600;
        await rooms.api.store.keepShare("stats-" + code, code, {
          state: {
            made: 9,
            n,
            seq: record.log.length,
            over: true,
            snap,
            hash,
            sealed: true,
            rev: 1,
            exp,
          },
          replay: {
            made: 9,
            n,
            v: 9,
            data: JSON.stringify(record),
            snap,
            hash,
            exp,
          },
        });
        const query = new URLSearchParams({
          nohowto: "1",
          observe: "1",
          pitchserver: rooms.url,
          api: rooms.apiUrl,
        });
        const page = await open(env, `/p/${code}?${query}`, "desktop", {
          prefs: { throwsMade: 1 },
        });
        try {
          await page.locator("[data-test=winner-sheet]").click();
          const popup = page.context().waitForEvent("page");
          await page.locator("[data-test=sheet-stats]").click();
          const stats = await popup;
          await stats
            .getByRole("heading", { name: "Lucky Larch beat Mighty Maple" })
            .waitFor();
          assert.equal(stats.url(), env.base + "/pitchside/stats/");
          assert.equal(await stats.evaluate(() => document.referrer), "");
          assert.equal(
            await page.evaluate(() => window.__kubb.pitch.observe),
            true,
          );
          await page.locator("[data-test=sheet-back]").click();
          await page.locator("[data-test=watch-replay]").click();
          await page.waitForFunction(
            () => window.__kubb.pitch.state().mode === "replay",
          );
        } finally {
          await page.context().close();
        }
      } finally {
        await rooms.close();
      }
    },
  );
}
