// The name builder as reels and the pitch's own name (2.1; src/ui/name-reels.js,
// src/net/pitch-names.js), in a real browser on this machine: with the names switch off Settings
// keeps the name row (SHUFFLE and its steppers) and a new pitch's lobby shows no name;
// with them on (the local ?social=accounts,names), Settings' name is reels: SPIN changes the
// words not held, a reel pressed changes only its word, HOLD keeps a word, a theme can
// be picked, SURPRISE ME lets go of every hold, and every name is kept as the device's;
// the maker of a new pitch sees its scene-themed name in the lobby, and SPIN AGAIN turns
// it. The pitch server is tools/pitch-dev.mjs. Skipped with a notice when Playwright's
// Chromium is not installed.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
import {
  serve,
  open,
  played,
  VIEWPORTS,
  SOCIAL_OFF,
  socialOff,
} from "./browser.mjs";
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
    "# tests/game/name-reels-client.test.mjs SKIPPED: no Playwright Chromium (npx playwright install chromium)",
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

const text = (page, t) => page.textContent(`[data-test=${t}]`);
const kept = (page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem("kubb:name")));

// The switch-off path: the site's file with accounts and names off.
browserTest("accounts off: Settings keeps the name row", async () => {
  const page = await open(env, "/settings/", "desktop", { routes: SOCIAL_OFF });
  await page.waitForSelector("[data-test=settings-name]");
  assert.equal(
    await page.locator("[data-test=settings-name-shuffle]").count(),
    1,
  );
  assert.equal(
    await page.locator("[data-test=settings-name-reels]").count(),
    0,
  );
  assert.deepEqual(page.errors, []);
  await page.context().close();
});

browserTest(
  "accounts on: Settings' name is reels: spin, a reel alone, hold, a theme, surprise me",
  async () => {
    const ctx = await env.browser.newContext({
      ...VIEWPORTS.phone,
      hasTouch: true,
    });
    const page = await ctx.newPage();
    page.errors = [];
    page.on("pageerror", (e) => page.errors.push(e.message));
    await page.goto(`${env.base}/settings/?social=accounts,names`);
    await page.waitForSelector("[data-test=settings-name-reels]");
    assert.equal(
      await page.locator("[data-test=settings-name-shuffle]").count(),
      0,
    );
    const word = (i) => text(page, `settings-name-reel-${i}`);

    // labels a screen reader says, and 48 px to a finger
    const w0 = await word(0);
    assert.equal(
      await page.getAttribute("[data-test=settings-name-reel-0]", "aria-label"),
      `Spin the first word, ${w0}`,
    );
    assert.equal(
      await page.getAttribute(
        "[data-test=settings-name-hold-0]",
        "aria-pressed",
      ),
      "false",
    );
    for (const t of ["reel-0", "hold-0", "spin", "surprise", "theme-every"]) {
      const box = await page
        .locator(`[data-test=settings-name-${t}]`)
        .boundingBox();
      assert.ok(box.height >= 48, `${t} is ${box.height} px tall`);
    }

    // SPIN: the name changes and is kept as the device's
    const first = await text(page, "settings-name-text");
    await page.click("[data-test=settings-name-spin]");
    const spun = await text(page, "settings-name-text");
    assert.notEqual(spun, first);
    assert.equal(await kept(page), spun);

    // a reel pressed changes its word alone
    const a0 = await word(0);
    await page.click("[data-test=settings-name-reel-1]");
    assert.equal(await word(0), a0);
    assert.notEqual(await text(page, "settings-name-text"), spun);

    // HOLD keeps the first word through SPIN; holding both turns SPIN off
    await page.click("[data-test=settings-name-hold-0]");
    assert.equal(
      await page.getAttribute(
        "[data-test=settings-name-hold-0]",
        "aria-pressed",
      ),
      "true",
    );
    const held = await word(0);
    for (let i = 0; i < 3; i++) {
      await page.click("[data-test=settings-name-spin]");
      assert.equal(await word(0), held);
    }
    await page.click("[data-test=settings-name-hold-1]");
    assert.equal(
      await page.locator("[data-test=settings-name-spin]").isDisabled(),
      true,
    );
    await page.click("[data-test=settings-name-hold-1]");

    // a theme: picked, the others not
    await page.click("[data-test=settings-name-theme-weather]");
    assert.equal(
      await page.getAttribute(
        "[data-test=settings-name-theme-weather]",
        "aria-pressed",
      ),
      "true",
    );
    assert.equal(
      await page.getAttribute(
        "[data-test=settings-name-theme-every]",
        "aria-pressed",
      ),
      "false",
    );
    await page.click("[data-test=settings-name-spin]");
    assert.equal(await word(0), held, "still held");

    // SURPRISE ME: a whole new name, every hold let go
    const before = await text(page, "settings-name-text");
    await page.click("[data-test=settings-name-surprise]");
    assert.notEqual(await text(page, "settings-name-text"), before);
    assert.equal(
      await page.getAttribute(
        "[data-test=settings-name-hold-0]",
        "aria-pressed",
      ),
      "false",
    );
    assert.equal(await kept(page), await text(page, "settings-name-text"));
    assert.deepEqual(page.errors, []);
    await ctx.close();
  },
);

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

browserTest(
  "a new pitch with accounts on: its maker sees a scene's name, SPIN AGAIN turns it, a joiner sees it",
  async () => {
    const code = makePitchCode();
    const page = await lobbyPage(code, "&social=accounts,names");
    const name = page.locator("[data-test=lobby-pitch-name-text]");
    await page.waitForFunction(
      () =>
        document.querySelector("[data-test=lobby-pitch-name-text]")
          ?.textContent,
      null,
      { timeout: 10000 },
    );
    const first = await name.textContent();
    assert.match(first, /^[A-Z][a-z]+ [A-Z][a-z]+$/);
    const spin = page.locator("[data-test=lobby-pitch-name-spin]");
    assert.equal(await spin.textContent(), "SPIN AGAIN");
    await spin.click();
    await page.waitForFunction(
      (f) =>
        document.querySelector("[data-test=lobby-pitch-name-text]")
          ?.textContent !== f,
      first,
      { timeout: 10000 },
    );
    const second = await name.textContent();

    // another player arriving reads it from the document, with no SPIN AGAIN
    const other = await lobbyPage(code, "&social=accounts,names");
    await other.waitForFunction(
      (n) =>
        document.querySelector("[data-test=lobby-pitch-name-text]")
          ?.textContent === n,
      second,
      { timeout: 10000 },
    );
    assert.equal(
      await other.locator("[data-test=lobby-pitch-name-spin]").isHidden(),
      true,
    );
    assert.deepEqual(page.errors, []);
    assert.deepEqual(other.errors, []);
    await page.context().close();
    await other.context().close();
  },
);
