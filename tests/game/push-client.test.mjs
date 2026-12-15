// Push navigation off Pick a pitch (src/ui/push.js; Jamie, 2026-12-11: "you should tap a
// pitch and it would slide left revealing the thing you tapped"): a pitch's card, the
// gear's Settings and Your games open as pages, never a sheet from the bottom; back (the
// page's own or the browser's) returns to the list where it was; the slide runs through
// the View Transitions API and never when reduced motion is asked for. The list is
// mocked here (GET /api/pitches/list), as tests/game/home-client.test.mjs does.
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
    "# tests/game/push-client.test.mjs SKIPPED: no Playwright Chromium (npx playwright install chromium)",
  );
const test = available ? nodeTest : nodeTest.skip;

// twenty closed pitches with no free seat: each row's chevron opens its card
const ROWS = Array.from({ length: 20 }, (_, i) => ({
  code: `pushpxtc${"abcdefghjk"[i % 10]}${"mnpq"[Math.floor(i / 10)]}`,
  tag: null,
  name: `Pitch ${i + 1}`,
  scene: "day",
  mode: "open",
  house: null,
  level: null,
  pin: false,
  quick: false,
  players: 0,
  watchers: 0,
  seats: 2,
  free: 0,
  state: "lobby",
  friends: [],
  games: 3,
  why: "open",
}));

async function home(env, { slides = false, reduce = false } = {}) {
  const ctx = await env.browser.newContext({
    ...VIEWPORTS.portrait,
    reducedMotion: reduce ? "reduce" : "no-preference",
  });
  if (slides)
    await ctx.addInitScript(() =>
      localStorage.setItem("kubb:testSlide", '"on"'),
    );
  const page = await ctx.newPage();
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  await page.route("**/api/pitches/list**", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        pitches: ROWS,
        next: null,
        total: ROWS.length,
        fallback: [],
      }),
    }),
  );
  await page.goto(`${env.base}/play/?nohowto=1#pitches`);
  await page.waitForSelector("[data-test=pick-row-card]");
  return page;
}

const slides = (page) => page.evaluate(() => window.__kubbSlides ?? 0);

test("a pitch's card is a page, not a sheet; back returns to the list where it was", async () => {
  const env = await serve();
  try {
    const page = await home(env);
    // scrolled down the list, then a row near the foot
    const top = await page.$eval(".pick", (e) => {
      e.scrollTop = 600;
      return e.scrollTop;
    });
    assert.ok(top > 0, "the list scrolls");
    await page.click(
      "[data-test=pick-row]:nth-child(15) [data-test=pick-row-card]",
    );
    await page.waitForSelector("[data-test=pitch-card]");
    assert.equal(
      await page.$eval("[data-test=pitch-card]", (e) =>
        e.classList.contains("you-page"),
      ),
      true,
      "a page",
    );
    assert.equal(
      await page.locator(".you-sheet:not(.you-page)").count(),
      0,
      "no sheet",
    );
    // where the list was when the card opened (the click may scroll a row the
    // tab bar covers into view first)
    const at = await page.$eval(".pick", (e) => e.scrollTop);
    assert.ok(at >= top);
    await page.goBack();
    await page.waitForSelector("[data-test=pitch-card]", {
      state: "detached",
    });
    assert.equal(await page.$eval(".pick", (e) => e.scrollTop), at);
    assert.deepEqual(page.errors, []);
    await page.context().close();
  } finally {
    await env.close();
  }
});

test("the gear's Settings and Your games are pages too, and BACK returns", async () => {
  const env = await serve();
  try {
    const page = await home(env);
    const path = new URL(page.url()).pathname;
    await page.click("[data-test=home-settings]");
    await page.waitForSelector(
      "[data-test=settings-over] [data-test=settings]",
    );
    assert.equal(new URL(page.url()).pathname, path, "no other page loads");
    // a page over the tab (web 3.1.2), at its own address
    assert.equal(
      await page.$eval("[data-test=settings-over]", (e) =>
        e.classList.contains("lk-page"),
      ),
      true,
    );
    assert.equal(new URL(page.url()).hash, "#settings");
    // the page's head names it once, no second title or DONE
    assert.equal(await page.locator("[data-test=settings-title]").count(), 0);
    assert.equal(await page.locator("[data-test=settings-done]").count(), 0);
    await page.click("[data-test=settings-back]");
    await page.waitForSelector("[data-test=settings-over]", {
      state: "detached",
    });

    await page.click("[data-test=home-games]");
    await page.waitForSelector("[data-test=your-games].games-open");
    await page.click("[data-test=games-back]");
    await page.waitForSelector("[data-test=your-games]:not(.games-open)", {
      state: "attached",
    });
    // BACK went back: the browser's history has no Your games left ahead of the list
    assert.notEqual(new URL(page.url()).hash, "#games");
    assert.deepEqual(page.errors, []);
    await page.context().close();
  } finally {
    await env.close();
  }
});

test("pages slide in and out through View Transitions; reduced motion skips the slide", async () => {
  const env = await serve();
  try {
    const page = await home(env, { slides: true });
    await page.click("[data-test=pick-row-card] >> nth=0");
    await page.waitForSelector("[data-test=pitch-card]");
    assert.equal(await slides(page), 1, "slid in");
    await page.click("[data-test=pitch-card-done]");
    await page.waitForSelector("[data-test=pitch-card]", {
      state: "detached",
    });
    assert.equal(await slides(page), 2, "slid out");
    await page.context().close();

    const still = await home(env, { slides: true, reduce: true });
    await still.click("[data-test=pick-row-card] >> nth=0");
    await still.waitForSelector("[data-test=pitch-card]");
    await still.goBack();
    await still.waitForSelector("[data-test=pitch-card]", {
      state: "detached",
    });
    assert.equal(await slides(still), 0, "reduced motion: a plain swap");
    assert.deepEqual(still.errors, []);
    await still.context().close();
  } finally {
    await env.close();
  }
});
