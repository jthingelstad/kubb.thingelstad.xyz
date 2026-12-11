// A pitch's own name (3.0; src/net/pitch-names.js), in a real browser on this machine:
// with the names switch off a new pitch's lobby shows no name; with it on, nothing is
// spun either (a pitch goes by its tag or a typed name: tests/game/finding-client.test.mjs
// "typed names (3.0)"), and the lobby has no SPIN AGAIN. The name picker for players
// and teams is tests/game/settings-client.test.mjs. The pitch server is
// tools/pitch-dev.mjs. Skipped with a notice when Playwright's Chromium is not
// installed.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
import { serve, played, VIEWPORTS, socialOff } from "./browser.mjs";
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
    "# tests/game/pitch-name-client.test.mjs SKIPPED: no Playwright Chromium (npx playwright install chromium)",
  );
const browserTest = available ? test : test.skip;

let env, local;
before(async () => {
  if (!available) return;
  local = await startPitchServer();
  env = await serve({ build: true });
});
after(async () => {
  if (env) await env.close();
  if (local) await local.close();
});

// off: the site's file with every social part off (the switch-off path)
async function lobbyPage(code, query, { off = false } = {}) {
  const ctx = await env.browser.newContext(VIEWPORTS.desktop);
  if (off) await socialOff(ctx);
  await played(ctx);
  const page = await ctx.newPage();
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  await page.goto(
    `${env.base}/p/${code}?nohowto=1&pitchserver=${encodeURIComponent(local.url)}&api=${encodeURIComponent(local.apiUrl)}${query}`,
  );
  await page.waitForSelector("[data-test=lobby]", { timeout: 30000 });
  await page.waitForFunction(
    () => window.__kubb.pitch?.state().status === "open",
    null,
    { timeout: 15000 },
  );
  return page;
}

browserTest("a new pitch: no name with accounts off", async () => {
  const page = await lobbyPage(makePitchCode(), "", { off: true });
  await page.waitForTimeout(500);
  assert.equal(
    await page.locator("[data-test=lobby-pitch-name]").isHidden(),
    true,
  );
  assert.deepEqual(page.errors, []);
  await page.context().close();
});

// Jamie, 2026-12-10: "the pitches should either be known by their tag, or a name given
// to them. Never the name generator."
browserTest(
  "a new pitch with accounts on: nothing is spun, and there is no SPIN AGAIN",
  async () => {
    const code = makePitchCode();
    const page = await lobbyPage(code, "&social=accounts,names");
    await page.waitForTimeout(500);
    assert.equal(
      await page.evaluate(
        () => window.__kubb.pitch.room.doc?.pitchName ?? null,
      ),
      null,
    );
    assert.equal(
      await page.locator("[data-test=lobby-pitch-name]").isHidden(),
      true,
    );
    assert.equal(
      await page.locator("[data-test=lobby-pitch-name-spin]").count(),
      0,
    );
    assert.deepEqual(page.errors, []);
    await page.context().close();
  },
);
