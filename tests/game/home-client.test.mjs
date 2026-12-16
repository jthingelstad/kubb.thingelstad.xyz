// The game's home, Pick a pitch (play.throwingwood.com/, built as /play/; the 3.0 polish
// boards Pitches, Filters, Backyard and States; src/site/landing.mjs homeScreen,
// src/ui/pick-pitch.js, src/main.js bootHome). The frame and the Backyard row are the
// page's own HTML, up before the client loads; the list is GET /api/pitches/list, answered
// here by a route mock (backend/api/API.md), shown in the api's order. The Backyard's PLAY
// starts a match at once; its row opens the Backyard lobby.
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

const HOUR = 3600e3;
const row = (over) => ({
  tag: null,
  name: null,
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
  games: 0,
  why: "open",
  ...over,
});
const ROWS = [
  row({
    code: "abcdefgh23",
    tag: "#K7QM3RXT",
    name: "Kelp Cove",
    scene: "beach",
    pin: true,
    players: 2,
    free: 2,
    friends: [{ name: "Sam", tag: "#K7QM3RXA" }],
    why: "friends",
  }),
  row({
    code: "hhhhcccc2222",
    house: true,
    level: "club",
    players: 1,
    seats: 12,
    free: 11,
    why: "house",
  }),
  row({
    code: "abcdefgh26",
    tag: "#K7QM3RXD",
    name: "Big Show",
    scene: "tournament",
    players: 4,
    watchers: 40,
    seats: 4,
    state: "playing",
    why: "busy",
  }),
  row({
    code: "abcdefgh27",
    tag: "#K7QM3RXE",
    scene: "mars",
    games: 0,
    mine: true,
    why: "yours",
  }),
];
const PAGE2 = [
  row({
    code: "abcdefgh28",
    name: "Oak Lane",
    games: 5,
    last: new Date(Date.now() - 2 * 86400e3).toISOString(),
  }),
];

// The list call, mocked: every query is kept to check what was asked.
async function mockList(page, answer) {
  const asked = [];
  await page.route("**/api/pitches/list**", async (route) => {
    const u = new URL(route.request().url());
    const q = Object.fromEntries(u.searchParams);
    asked.push(q);
    const a = await answer(q);
    if (a === "abort") return route.abort();
    const { status = 200, body = a } = a?.status ? a : {};
    await route.fulfill({
      status,
      contentType: "application/json",
      body: JSON.stringify(body),
    });
  });
  return asked;
}
const answerAll = async (q) => {
  if (["yours", "following", "played"].includes(q.filter))
    return { status: 401, body: { error: "signed-out" } };
  if (q.filter === "near" && !q.lat)
    return { status: 400, body: { error: "bad-place" } };
  // a name that is also code-shaped: its answer comes late
  if (q.q === "parkgate") {
    await new Promise((r) => setTimeout(r, 700));
    return { pitches: [ROWS[0]], next: null, total: 1, fallback: [] };
  }
  if (q.q === "zzq") return { pitches: [], next: null, total: 0, fallback: [] };
  if (q.filter === "need")
    return { pitches: [], next: null, total: 0, fallback: [ROWS[1]] };
  if (q.cursor === "c2")
    return { pitches: PAGE2, next: null, total: 5, fallback: [] };
  return { pitches: ROWS, next: "c2", total: 5, fallback: [] };
};
const texts = (page, sel) =>
  page.$$eval(sel, (els) => els.map((e) => e.textContent.trim()));

test("Pick a pitch: the frame at once, the Backyard first, the api's rows in its order", async () => {
  const env = await serve();
  try {
    for (const view of ["portrait", "desktop"]) {
      const ctx = await env.browser.newContext({ ...VIEWPORTS[view] });
      const page = await ctx.newPage();
      let release;
      const held = new Promise((r) => (release = r));
      const asked = await mockList(page, async (q) => {
        await held;
        return answerAll(q);
      });
      const posted = [];
      page.on("request", (r) => {
        if (r.method() === "POST") posted.push(new URL(r.url()).pathname);
      });
      await page.goto(`${env.base}/play/?nohowto=1#pitches`);
      // the frame is the page's own: no logo, NEW PITCH, the field, the filters, Backyard
      for (const t of [
        "pick-new",
        "pick-field",
        "pick-filter-all",
        "pick-backyard",
        "home-version",
      ])
        assert.ok(
          await page.locator(`[data-test=${t}]`).isVisible(),
          `${view}: ${t}`,
        );
      // All, Playing and Yours as one bar, then MORE (web 3.1.2)
      assert.deepEqual((await texts(page, "[data-filter]")).slice(0, 3), [
        "All",
        "Playing",
        "Yours",
      ]);
      assert.ok(
        await page.locator("[data-test=pick-filters-more]").isVisible(),
        `${view}: MORE`,
      );
      // a guest's way to Settings (the throw, sound, Sign in): the gear in the bar
      const gear = page.locator("[data-test=home-settings]");
      assert.ok(await gear.isVisible(), `${view}: the gear`);
      assert.equal(await gear.getAttribute("href"), "/settings/");
      assert.equal(await gear.getAttribute("aria-label"), "Settings");
      const play = await page.getAttribute(
        "[data-test=pick-backyard-play]",
        "href",
      );
      assert.match(play, /^\/p\/[a-z2-9]{12}\?solo=1&play=1$/, play);
      // Finding pitches… until the api answers
      await page.waitForSelector("[data-test=pick-loading]");
      assert.equal(
        await page.textContent("[data-test=pick-loading]"),
        "Finding pitches…",
      );
      release();
      await page.waitForSelector("[data-test=pick-row]");
      assert.equal(asked[0].filter, undefined);
      assert.ok(
        asked[0].level,
        "the player's level, for the house pitch at it",
      );
      // the api's order, never the client's; a name, the house's name, else the tag
      const titles = await texts(page, "[data-test=pick-row] .pick-row-name");
      assert.equal(titles.length, 4);
      assert.equal(titles[0], "Kelp Cove");
      assert.equal(titles[2], "Big Show");
      assert.equal(titles[3], "#K7QM3RXE");
      const lines = await texts(page, "[data-test=pick-row] .pick-row-line");
      assert.match(lines[0], /^Beach · .*Sam playing$/);
      assert.equal(lines[2], "Tournament · 40 watching");
      assert.equal(lines[3], "Mars · no games yet");
      // JOIN on a free seat and a house, WATCH on a full game, else the card's chevron
      const acts = await page.$$eval("[data-test=pick-row]", (els) =>
        els.map(
          (e) =>
            e.querySelector(
              "[data-test^=pick-row-join], [data-test^=pick-row-watch], [data-test=pick-row-card]",
            )?.dataset.test,
        ),
      );
      assert.deepEqual(acts, [
        "pick-row-join",
        "pick-row-join",
        "pick-row-watch",
        "pick-row-card",
      ]);
      const watch = await page.getAttribute(
        "[data-test=pick-row-watch]",
        "href",
      );
      assert.match(watch, /\/p\/abcdefgh26\?observe=1$/, watch);
      // the rest of every row opens the pitch's card, JOIN and WATCH beside it; a
      // house has no card, so its row goes in
      assert.deepEqual(
        await page.$$eval(
          "[data-test=pick-row] [data-test=pick-row-open]",
          (els) => els.map((e) => e.tagName),
        ),
        ["BUTTON", "A", "BUTTON", "BUTTON"],
      );
      // counted as the home, and nothing sent
      await page.waitForFunction(() => document.body.dataset.ready === "1");
      assert.deepEqual(await page.evaluate(() => window.__kubb.counted), [
        "screen:/home",
      ]);
      assert.ok(
        !posted.some((p) => p.startsWith("/api/")),
        `${view}: nothing sent: ${posted}`,
      );
      // Show 20 more: the next page under the first
      await page.click("[data-test=pick-more]");
      await page.waitForFunction(
        () => document.querySelectorAll("[data-test=pick-row]").length === 5,
      );
      assert.equal(asked.at(-1).cursor, "c2");
      assert.ok(!(await page.locator("[data-test=pick-more]").isVisible()));
      await ctx.close();
    }
  } finally {
    await env.close();
  }
});

// A filter by its id: All, Playing and Yours are on the bar; the rest are in MORE's card,
// which closes on a pick
async function pickFilter(page, id) {
  const inCard = page.locator(
    `[data-test=pick-filters-card] [data-test=pick-filter-${id}]`,
  );
  if (!(await inCard.count())) {
    await page.click(`[data-test=pick-filter-${id}]`);
    return;
  }
  await page.click("[data-test=pick-filters-more]");
  await inCard.click();
  await page.waitForSelector("[data-test=pick-filters-card]", {
    state: "hidden",
  });
}

test("Pick a pitch: filters, an empty filter with house pitches, signed out, no match, the field", async () => {
  const env = await serve();
  try {
    const ctx = await env.browser.newContext({ ...VIEWPORTS.portrait });
    const page = await ctx.newPage();
    const asked = await mockList(page, answerAll);
    await page.goto(`${env.base}/play/?nohowto=1#pitches`);
    await page.waitForSelector("[data-test=pick-row]");
    // Need players, empty: one line why, then the house pitches; no Backyard there
    await pickFilter(page, "need");
    await page.waitForSelector("[data-test=pick-empty]");
    assert.equal(asked.at(-1).filter, "need");
    assert.match(
      await page.textContent("[data-test=pick-empty]"),
      /No open seats right now\./,
    );
    assert.equal(
      await page.locator("[data-test=pick-fallback-row]").count(),
      1,
    );
    assert.ok(!(await page.locator("[data-test=pick-backyard]").isVisible()));
    assert.equal(
      await page.getAttribute("[data-test=pick-filter-need]", "aria-pressed"),
      "true",
    );
    // MORE names the filter picked from its card
    assert.equal(
      await page.textContent("[data-test=pick-filters-more]"),
      "Need players",
    );
    // Yours, signed out: asks to sign in
    await page.click("[data-test=pick-filter-yours]");
    await page.waitForSelector("[data-test=pick-signed-out]");
    assert.match(
      await page.textContent("[data-test=pick-signed-out]"),
      /Sign in to keep pitches\./,
    );
    assert.ok(await page.locator("[data-test=pick-sign-in]").isVisible());
    // By scene: the tiles, then that scene's pitches under All
    await pickFilter(page, "scene");
    await page.click("[data-test=pick-scene-mars]");
    await page.waitForFunction(
      () => document.querySelectorAll("[data-test=pick-row]").length > 0,
    );
    assert.equal(asked.at(-1).scene, "mars");
    assert.equal(asked.at(-1).filter, undefined);
    // Near me with the place refused: the api asks for one; TRY AGAIN asks the
    // device again, and once it is allowed the list is near that point
    const ctxNear = page.context();
    await pickFilter(page, "near");
    await page.waitForSelector("[data-test=pick-near-ask]");
    await ctxNear.grantPermissions(["geolocation"]);
    await ctxNear.setGeolocation({ latitude: 44.9512, longitude: -93.2468 });
    await page.click("[data-test=pick-near-ask] [data-test=pick-try-again]");
    await page.waitForFunction(
      () => document.querySelectorAll("[data-test=pick-row]").length > 0,
    );
    assert.deepEqual(
      [asked.at(-1).filter, asked.at(-1).lat, asked.at(-1).lon],
      ["near", "44.95", "-93.25"],
    );
    // back to All, which the scene picked under By scene no longer narrows; a name
    // with no match says so
    await page.click("[data-test=pick-filter-all]");
    await page.waitForSelector("[data-test=pick-backyard]:visible");
    assert.equal(asked.at(-1).scene, undefined);
    await page.fill("[data-test=pick-field]", "zzq");
    await page.waitForSelector("[data-test=pick-empty]");
    assert.match(
      await page.textContent("[data-test=pick-empty]"),
      /No pitch called "zzq"\./,
    );
    assert.equal(asked.at(-1).q, "zzq");
    // typing hides the Backyard
    assert.ok(!(await page.locator("[data-test=pick-backyard]").isVisible()));
    // a name shaped like a code, sent while its search is still out: the search
    // answers first, and the pitch it finds keeps the page here
    await page.fill("[data-test=pick-field]", "parkgate");
    await page.waitForTimeout(400);
    await page.press("[data-test=pick-field]", "Enter");
    await page.waitForFunction(
      () => document.querySelectorAll("[data-test=pick-row]").length === 1,
    );
    await page.waitForTimeout(200);
    assert.match(page.url(), /\/play\/\?nohowto=1#pitches$/);
    // a #tag goes to its page; a code joins
    await page.fill("[data-test=pick-field]", "#k7qm3rxt");
    await Promise.all([
      page.waitForURL(/\/t\/K7QM3RXT$/),
      page.press("[data-test=pick-field]", "Enter"),
    ]);
    await page.goto(`${env.base}/play/?nohowto=1#pitches`);
    await page.waitForSelector("[data-test=pick-row]");
    await page.fill("[data-test=pick-field]", `${env.base}/p/abcdefgh2345?x=1`);
    await Promise.all([
      page.waitForURL(/\/p\/abcdefgh2345$/),
      page.press("[data-test=pick-field]", "Enter"),
    ]);
    await ctx.close();
  } finally {
    await env.close();
  }
});

test("Pick a pitch: the api down keeps the Backyard; TRY AGAIN; offline dims the list", async () => {
  const env = await serve();
  try {
    const ctx = await env.browser.newContext({ ...VIEWPORTS.portrait });
    const page = await ctx.newPage();
    let down = true;
    await mockList(page, (q) => (down ? "abort" : answerAll(q)));
    await page.goto(`${env.base}/play/?nohowto=1#pitches`);
    await page.waitForSelector("[data-test=pick-failed]");
    assert.match(
      await page.textContent("[data-test=pick-failed]"),
      /Can't reach the pitches right now\.\s*Your Backyard still works\./,
    );
    assert.ok(await page.locator("[data-test=pick-backyard]").isVisible());
    // a code-shaped name sent while the search fails never joins: it stays, to try again
    await page.fill("[data-test=pick-field]", "parkgate");
    await page.press("[data-test=pick-field]", "Enter");
    await page.waitForTimeout(600);
    await page.waitForSelector("[data-test=pick-failed]");
    assert.match(page.url(), /\/play\/\?nohowto=1#pitches$/);
    await page.fill("[data-test=pick-field]", "");
    down = false;
    await page.click("[data-test=pick-try-again]");
    await page.waitForSelector("[data-test=pick-row]");
    await ctx.setOffline(true);
    await page.waitForSelector("[data-test=pick-offline]");
    assert.ok(
      await page.evaluate(() =>
        document
          .querySelector("[data-test=home]")
          .classList.contains("pick-offline"),
      ),
    );
    assert.ok(await page.locator("[data-test=pick-backyard]").isVisible());
    await ctx.setOffline(false);
    await page.waitForSelector("[data-test=pick-row]");
    await ctx.close();
  } finally {
    await env.close();
  }
});

test("the Backyard: PLAY starts at once; the row opens the lobby; ADD A BOT makes 2 v 2", async () => {
  const env = await serve();
  try {
    const ctx = await env.browser.newContext({ ...VIEWPORTS.portrait });
    const page = await ctx.newPage();
    await mockList(page, answerAll);
    await page.goto(`${env.base}/play/?nohowto=1#pitches`);
    await page.waitForSelector("[data-test=pick-row]");
    assert.match(
      await page.textContent("[data-backyard-line]"),
      /you vs Beginner Bot/,
    );
    // the row's PLAY: a match at once, 1 v 1 against a Beginner Bot the first time
    const play = await page.getAttribute(
      "[data-test=pick-backyard-play]",
      "href",
    );
    await page.goto(`${env.base}${play}&nohowto=1`);
    await page.waitForFunction(
      () => window.__kubb?.game?.mode === "match",
      null,
      { timeout: 20000 },
    );
    // Claiming the save slot is asynchronous even after the first frame.
    await page.waitForFunction(
      () => localStorage.getItem("kubb:soloMatch") !== null,
    );
    // the row: the Backyard lobby, kept from that match
    await page.goto(`${env.base}/play/?nohowto=1#pitches`);
    assert.match(
      await page.textContent("[data-test=pick-backyard]"),
      /Park · you vs Beginner Bot/,
    );
    const open = await page.getAttribute(
      "[data-test=pick-backyard-open]",
      "href",
    );
    await page.goto(`${env.base}${open}&nohowto=1`);
    // the match just left is kept: NEW MATCH, then the lobby
    await page.click("[data-test=resume-new]");
    await page.waitForSelector("[data-test=options]");
    assert.match(
      await page.textContent("[data-test=by-seat-B1]"),
      /Beginner Bot/,
    );
    // ADD A BOT: the teams are even (you against one bot), so Team A takes it and
    // Team B stays at one; SIDES then checks none, its Tab stop on 2
    await page.click("[data-test=by-add]");
    assert.match(await page.textContent("[data-test=by-add-pick]"), /Team A/);
    await page.click("[data-test=by-add-pick-pro]");
    await page.waitForSelector("[data-test=by-seat-A1]");
    assert.equal(await page.locator("[data-test=by-seat-B2]").count(), 0);
    assert.equal(
      await page.locator("[data-test=by-sides] [aria-checked=true]").count(),
      0,
    );
    assert.equal(
      await page.getAttribute(
        "[data-test=by-sides] [data-value='2']",
        "tabindex",
      ),
      "0",
    );
    // then Team B has fewer: the next bot is its
    await page.click("[data-test=by-add]");
    assert.match(await page.textContent("[data-test=by-add-pick]"), /Team B/);
    await page.click("[data-test=by-add-pick-beginner]");
    await page.waitForSelector("[data-test=by-seat-B2]");
    // SIDES follows: 2 v 2 is its choice, so the arrow keys move on from there
    const sides = "[data-test=by-sides] [aria-checked=true]";
    assert.equal(await page.getAttribute(sides, "data-value"), "2");
    assert.equal(
      await page.getAttribute(`${sides}`, "tabindex"),
      "0",
      "the Tab stop is on 2 v 2",
    );
    await page.click("[data-test=start]");
    await page.waitForFunction(
      () => window.__kubb?.game?.mode === "match",
      null,
      { timeout: 20000 },
    );
    const teams = await page.evaluate(() => {
      const start = JSON.parse(window.__kubb.game.trail.start);
      const teams = start.opts?.teams ?? start.teams;
      return ["A", "B"].map((t) =>
        teams[t].players.map((p) => (p.cpu ? p.name : "you")),
      );
    });
    assert.deepEqual(teams, [
      ["you", "Pro Bot"],
      ["Beginner Bot", "Beginner Bot 2"],
    ]);
    // the header names a side of several by its players, never "Team A" (the match
    // itself keeps the engine's name, which its name check takes)
    await page.waitForFunction(
      () => / & /.test(document.querySelector(".rail-name-text")?.textContent),
      null,
      { timeout: 20000 },
    );
    assert.doesNotMatch(await page.textContent(".rail-name-text"), /Team [AB]/);
    // kept, and RESUME takes it back: the kept match passes the engine's name check
    await page.waitForFunction(
      () => JSON.parse(localStorage.getItem("kubb:soloMatch"))?.id,
    );
    await page.reload();
    await page.click("[data-test=resume-go]");
    await page.waitForFunction(
      () => window.__kubb?.game?.mode === "match",
      null,
      { timeout: 20000 },
    );
    assert.equal(
      await page.evaluate(
        () =>
          JSON.parse(window.__kubb.game.trail.start).opts.teams.A.players
            .length,
      ),
      2,
    );
    assert.equal(await page.locator("[data-test=options]").count(), 0);
    await ctx.close();
  } finally {
    await env.close();
  }
});

test("Forward restores Settings and the guide keeps focus over a rotating Backyard", async () => {
  const env = await serve();
  try {
    const page = await env.browser.newPage({
      viewport: { width: 820, height: 1180 },
    });
    await mockList(page, answerAll);
    await page.goto(`${env.base}/play/`);
    await page.click("[data-test=home-settings]");
    const settings = page.locator("[data-test=settings-over]");
    await settings.waitFor();
    await page.goBack();
    await settings.waitFor({ state: "detached" });
    await page.goForward();
    await settings.waitFor();
    await page.click("[data-test=settings-back]");
    await settings.waitFor({ state: "detached" });
    assert.equal(await page.evaluate(() => location.hash), "");
    await page.goForward();
    await settings.waitFor();
    await page.reload();
    await page.click("[data-test=home-settings]");
    await settings.waitFor();
    await page.goBack();
    await settings.waitFor({ state: "detached" });
    await page.goForward();
    await settings.waitFor();
    await page.click("[data-test=settings-back]");
    await settings.waitFor({ state: "detached" });
    await page.click("[data-test=tab-pitches]");
    await page.click("[data-test=pick-backyard-open]");
    await page.waitForSelector("[data-test=howto-next]:focus");
    for (const key of ["Tab", "Shift+Tab", "Tab", "Tab"]) {
      await page.keyboard.press(key);
      assert.ok(await page.locator("[data-test=howto] :focus").count());
    }
    await page.keyboard.press("Enter");
    await page.keyboard.press("Escape");
    await page.click("[data-test=by-options]");
    await page.click('[data-test=solo-opt-wind] [data-value="strong"]');
    await page.setViewportSize({ width: 1180, height: 820 });
    await page.waitForSelector(
      '.by-wide [data-test=solo-opt-wind] [data-value="strong"][aria-checked=true]',
    );
    assert.equal(await page.locator("[data-test=by-options-sheet]").count(), 0);
    await page.setViewportSize({ width: 820, height: 1180 });
    await page.click("[data-test=by-options]");
    await page.waitForSelector(
      '[data-test=solo-opt-wind] [data-value="strong"][aria-checked=true]',
    );
    await page.close();
  } finally {
    await env.close();
  }
});

test("cold home plays once over a working list and fades the whole frame", async () => {
  const env = await serve();
  try {
    const page = await env.browser.newPage({
      ...VIEWPORTS.portrait,
      reducedMotion: "no-preference",
    });
    const asked = await mockList(page, answerAll);
    // Observe the 300ms fade in the page. The test process may not run
    // between its first and last frames on a busy runner.
    await page.addInitScript(() => {
      document.addEventListener(
        "animationstart",
        (event) => {
          const el = event.target;
          if (
            event.animationName !== "opening-fade" ||
            !el.matches("dialog.opening.leaving")
          )
            return;
          const animation = el
            .getAnimations()
            .find((a) => a.animationName === event.animationName);
          window.openingCheck = [
            el.matches(":modal"),
            el.querySelector("img").naturalWidth,
            animation.effect.getTiming().duration,
            animation.effect.getKeyframes().at(-1).opacity,
            el.getBoundingClientRect().width,
            window.__kubbPreload?.finished,
            !!el.querySelector("i b"),
            document.body.textContent.includes("Kelp Cove"),
          ];
        },
        true,
      );
    });
    await page.goto(env.base + "/play/");
    await page.waitForFunction(() => window.openingCheck, undefined, {
      timeout: 15000,
    });
    assert.ok(asked.length);
    assert.deepEqual(await page.evaluate(() => window.openingCheck), [
      true,
      1200,
      300,
      "0",
      390,
      true,
      true,
      true,
    ]);
    await page
      .locator("dialog.opening")
      .waitFor({ state: "detached", timeout: 4500 });
    assert.ok(await page.locator("[data-test=look-play]").isVisible());
    await page.click("[data-test=tab-pitches]");
    await page.locator("[data-test=pick-field]").fill("Kelp");
    await page.reload();
    assert.equal(await page.locator("dialog.opening").count(), 0);
  } finally {
    await env.close();
  }
});

test("a skipped, unavailable or reduced motion opening lets home through", async () => {
  const env = await serve();
  try {
    for (const entry of ["tap", "reduced", "missing", "return"]) {
      const page = await env.browser.newPage({
        ...VIEWPORTS.portrait,
        reducedMotion: entry === "reduced" ? "reduce" : "no-preference",
      });
      await mockList(page, answerAll);
      await page.route("**/art/opening.png", (r) =>
        entry === "missing" ? r.abort() : r.continue(),
      );
      // the top bar draws the same logo (web 3.1.1), so count the opening itself
      await page.addInitScript(() => {
        window.__opened = 0;
        new MutationObserver((list) => {
          for (const m of list)
            for (const n of m.addedNodes)
              if (n.matches?.("dialog.opening")) window.__opened++;
        }).observe(document, { childList: true, subtree: true });
      });
      if (entry === "return") await page.goto(env.base + "/settings/");
      await page.goto(env.base + "/play/");
      if (entry === "tap")
        await page.getByRole("button", { name: "Skip intro" }).tap();
      await page
        .locator("dialog.opening")
        .waitFor({ state: "detached", timeout: 1800 });
      assert.equal(
        await page.evaluate(() => window.__opened),
        entry === "reduced" || entry === "return" ? 0 : 1,
        entry,
      );
      await page.click("[data-test=tab-pitches]");
      await page.locator("[data-test=pick-field]").fill("Kelp");
      await page.close();
    }
  } finally {
    await env.close();
  }
});
