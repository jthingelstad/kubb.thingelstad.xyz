// The game's error reports in the page (src/net/errors-boot.js, src/net/errors.js): an
// uncaught error and an unhandled rejection on a game page are caught from the start; on
// this machine nothing is posted and the test reads what would have gone in
// window.__kubbErrors (the default build has no `errors` config).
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
    "# tests/game/errors-client.test.mjs SKIPPED: no Playwright Chromium (npx playwright install chromium)",
  );
const test = available ? nodeTest : nodeTest.skip;

test("a game page catches its errors and, on this machine, posts none", async () => {
  const env = await serve();
  try {
    const ctx = await env.browser.newContext({ ...VIEWPORTS.desktop });
    const page = await ctx.newPage();
    const posted = [];
    page.on("request", (r) => {
      if (r.method() === "POST") posted.push(new URL(r.url()).pathname);
    });
    await page.goto(`${env.base}/practice/`);
    await page.waitForFunction(() => document.body.dataset.ready === "1");
    const config = await page.evaluate(() => window.__kubb?.config?.errors);
    assert.equal(config ?? null, null, "a local build has no errors config");
    await page.evaluate(() => {
      setTimeout(() => {
        throw new TypeError("a test's own error");
      }, 0);
      Promise.reject(new Error("a test's own rejection"));
    });
    await page.waitForFunction(() => window.__kubbErrors?.length >= 2);
    const got = await page.evaluate(() => window.__kubbErrors);
    const error = got.find((r) => r.source === "error");
    const rejection = got.find((r) => r.source === "rejection");
    assert.equal(error.message, "TypeError: a test's own error");
    assert.equal(rejection.message, "Error: a test's own rejection");
    for (const r of got) {
      assert.equal(r.kind, "error");
      assert.equal(r.mode, "practice");
      assert.equal(r.client, "web");
      assert.ok(["linux", "mac", "windows", "other"].includes(r.os), r.os);
      assert.equal(r.browser, "chrome");
    }
    assert.ok(!posted.includes("/api/report"), posted.join(", "));
    await ctx.close();
  } finally {
    await env.close();
  }
});
