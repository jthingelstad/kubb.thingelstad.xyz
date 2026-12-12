// Badges at a match's end in a real browser, against a fake api on this machine and a
// fake Turnstile (docs/CLIENT.md "Badges"): with the switch off a finished match shows
// the end card alone; with it on (the local ?social=accounts,badges) a guest's end card
// carries the wood strip, whose SIGN IN sends the match again with the cookie, and a
// signed-in player's the badge levels the game earned, in one row. Skipped with a notice when
// Playwright's Chromium is not installed.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import { chromium } from "playwright";
import {
  serve,
  open,
  SOCIAL_OFF,
  waitPhase,
  state,
  sweep,
  swing,
} from "./browser.mjs";

let available = false;
try {
  available = fs.existsSync(chromium.executablePath());
} catch {
  available = false;
}
if (!available)
  console.log(
    "# tests/game/badges-client.test.mjs SKIPPED: no Playwright Chromium (npx playwright install chromium)",
  );
const browserTest = available ? test : test.skip;

function fakeApi() {
  const state = {
    session: false,
    games: [],
    calls: [],
    mine: { badges: [], levels: 0, adornment: 0 },
  };
  const account = {
    id: "a1",
    email: "player@example.com",
    newsletter: false,
    card: {
      name: "Brave Birch",
      king: "day",
      city: { name: "Saint Paul", region: "Minnesota", country: "US" },
    },
    created: 1,
  };
  const server = http.createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const body = raw ? JSON.parse(raw) : undefined;
    const url = new URL(req.url, "http://127.0.0.1");
    const key = `${req.method} ${url.pathname}`;
    const signedIn =
      state.session && /(^|; )tw_session=s1/.test(req.headers.cookie ?? "");
    state.calls.push(key);
    const send = (status, data, headers = {}) => {
      res.writeHead(status, { "content-type": "application/json", ...headers });
      res.end(data === undefined ? "" : JSON.stringify(data));
    };
    switch (key) {
      case "POST /api/game":
        state.games.push({ signedIn, mode: body.g.mode });
        return send(200, { ok: true });
      case "POST /api/account/start":
        return send(202, { sent: true });
      case "POST /api/account/verify":
        state.session = true;
        return send(
          200,
          { account },
          { "set-cookie": "tw_session=s1; HttpOnly; Path=/; SameSite=Lax" },
        );
      case "GET /api/account":
        return signedIn
          ? send(200, { account })
          : send(401, { error: "signed-out" });
      case "GET /api/account/badges":
        return signedIn
          ? send(200, state.mine)
          : send(401, { error: "signed-out" });
      default:
        return send(404, { error: "not-found" });
    }
  });
  return new Promise((resolve) =>
    server.listen(0, "127.0.0.1", () =>
      resolve({
        state,
        origin: `http://127.0.0.1:${server.address().port}`,
        close: () => new Promise((r) => server.close(r)),
      }),
    ),
  );
}

const FAKE_TURNSTILE = `window.turnstile = {
  render(el, o) { el.textContent = "check passed"; setTimeout(() => o.callback("XXXX.DUMMY.TOKEN.XXXX"), 50); return "w1"; },
  reset() {}, remove() {},
};`;

let env, api;
before(async () => {
  if (!available) return;
  api = await fakeApi();
  env = await serve({ build: true, api: api.origin });
});
after(async () => {
  if (env) await env.close();
  if (api) await api.close();
});

// One baton thrown by the player, as a person throws it (tests/game/resign-client).
async function throwOnce(page) {
  const p = (await state(page)).plan;
  assert.ok(p, "an aim plan");
  await swing(
    page,
    sweep({
      back: (p.powerLo + p.powerHi) / 2,
      stop: p.release,
      backDps: 900,
      flickDps: 3600,
    }),
  );
}

// A match against the bot, resigned at once: over at once. `winner`: wait for the
// winner card (false: the badge moment comes first, the MatchEnd board). `side`: who
// resigns, the player (A) at the first throw, or the bot (B), which may resign only on
// its own turn, so the player's two batons go first.
async function playAndResign(page, { winner = true, side = "A" } = {}) {
  await page.click("[data-test=start]");
  if (side === "B") {
    for (let i = 0; i < 2; i++) {
      await waitPhase(page, "aim", 10000);
      await throwOnce(page);
      await waitPhase(page, "play", 5000);
      await page.evaluate(() => window.__kubb.game.skip());
    }
    await page.waitForFunction(() => !!window.__kubb.game.need?.cpu, null, {
      timeout: 20000,
    });
  }
  await page.waitForFunction(() => window.__kubb.game.need?.kind === "throw");
  await page.evaluate((s) => window.__kubb.game.resign(s), side);
  await page.waitForFunction(
    () => {
      const g = window.__kubb.game;
      if (g.phase === "play") g.skip();
      return g.need?.kind === "over";
    },
    null,
    { timeout: 30000, polling: 100 },
  );
  if (winner) await page.waitForSelector("[data-test=winner]");
}

// REPLAY on the end card, played to its end, then BACK TO THE PITCH: the end card again
async function replayAndBack(page) {
  await page.click("[data-test=watch-replay]");
  await page.waitForSelector("[data-test=replay-bar]");
  await page.click("[data-speed='4']").catch(() => {});
  for (let i = 0; i < 40; i++) {
    if (await page.locator("[data-test=replay-back-to-pitch]").count()) break;
    await page.click("[data-test=replay-next]").catch(() => {});
    await page.waitForTimeout(100);
  }
  await page.click("[data-test=replay-back-to-pitch]");
  await page.waitForSelector("[data-test=winner]");
}

// The switch-off path: the site's file with every social part off, accounts turned on
// for this page alone (?social=accounts).
browserTest("badges off: the winner card alone", async () => {
  const page = await open(
    env,
    "/p/abcdefgh?solo=1&nohowto=1&social=accounts",
    "desktop",
    { routes: SOCIAL_OFF },
  );
  await playAndResign(page);
  await page.waitForTimeout(1500);
  assert.equal(await page.locator("[data-test=badge-moment]").count(), 0);
  assert.ok(!api.state.calls.includes("GET /api/account/badges"));
  assert.deepEqual(page.errors, []);
  await page.context().close();
});

browserTest(
  "the end card: a guest's wood strip signs in and keeps the match; signed in, the badge levels this game earned in one row",
  async () => {
    api.state.games.length = 0;
    api.state.session = false;
    api.state.mine = { badges: [], levels: 0, adornment: 0 };
    const page = await open(
      env,
      "/p/abcdefgh?solo=1&nohowto=1&social=accounts,badges",
      "desktop",
      { prefs: { testMoment: "on" } },
    );
    await page
      .context()
      .route("https://challenges.cloudflare.com/**", (route) =>
        route.fulfill({
          status: 200,
          contentType: "text/javascript",
          body: FAKE_TURNSTILE,
        }),
      );
    await playAndResign(page);
    // one card in place of three (the MatchEnd board): no moment over it, the guest's
    // wood strip in place of badges, PLAY AGAIN the one go
    await page.waitForSelector("[data-test=end-signin]", { timeout: 60000 });
    assert.equal(await page.locator("[data-test=badge-moment]").count(), 0);
    assert.equal(
      await page.textContent(".end-guest-text"),
      "Sign in and games like this earn badges.",
    );
    assert.doesNotMatch(await page.textContent("[data-test=winner]"), /null/);
    assert.doesNotMatch(
      (await page.getAttribute("[data-test=end-signin]", "class")) ?? "",
      /\bgo\b/,
    );
    assert.equal(await page.locator("[data-test=winner] .btn.go").count(), 1);
    // REPLAY and back: the card made again keeps the guest's strip
    await replayAndBack(page);
    await page.waitForSelector("[data-test=end-signin]");
    // the match went once, as a guest's
    assert.deepEqual(api.state.games, [{ signedIn: false, mode: "solo" }]);
    // SIGN IN: the sheet, a code, then the match again with the cookie
    await page.click("[data-test=end-signin]");
    await page.waitForSelector("[data-test=signin-sheet]");
    await page.waitForFunction(() =>
      document
        .querySelector("[data-test=signin-turnstile]")
        ?.textContent.includes("check passed"),
    );
    await page.fill("[data-test=signin-email]", "player@example.com");
    await page.click("[data-test=signin-send]");
    await page.waitForSelector("[data-test=signin-code]");
    await page.fill("[data-test=signin-code]", "123456");
    await page.click("[data-test=signin-verify]");
    await page.waitForFunction(() =>
      /Kept/.test(document.querySelector(".end-guest-text")?.textContent ?? ""),
    );
    assert.equal(await page.locator("[data-test=end-signin]").count(), 0);
    assert.deepEqual(api.state.games.at(-1), {
      signedIn: true,
      mode: "solo",
    });
    // signed in, the next game: its new badge levels in one row; a tap opens the badge
    await page.click("[data-test=rematch]");
    await page.waitForSelector("[data-test=start]");
    // the bot resigns: a resignation is no Played (engine 3.0.4), but the win counts
    await playAndResign(page, { side: "B" });
    await page.waitForSelector("[data-test=end-badge]", { timeout: 60000 });
    assert.equal(await page.locator("[data-test=end-signin]").count(), 0);
    assert.match(
      await page.textContent("[data-test=end-badges]"),
      /New badge levels/,
    );
    assert.match(
      await page.textContent("[data-test=end-badge-row]"),
      /Winner\s*Beginner/,
    );
    // REPLAY and back: the card made again keeps the row
    await replayAndBack(page);
    await page.waitForSelector("[data-test=end-badge]");
    await page.locator("[data-test=end-badge]").first().click();
    await page.waitForSelector("[data-test=badges-sheet]");
    // the badge opens with the level this game earned, not as one not yet earned
    await page.waitForSelector("[data-test=badge-detail]");
    assert.equal(
      await page
        .locator(
          "[data-test=badge-detail] [data-test=badge-level][data-level=beginner].not-yet",
        )
        .count(),
      0,
    );
    // a guest's badges answer is the api's 401, which the browser logs; nothing else
    assert.deepEqual(
      page.errors.filter((e) => !/status of 401/.test(e)),
      [],
    );
    await page.context().close();
    api.state.session = false;
  },
);

browserTest(
  "the profile's BADGES row and the Badges board: the list, one badge and back",
  async () => {
    api.state.session = true;
    api.state.mine = {
      badges: [
        {
          id: "double",
          count: 25,
          level: "club",
          earned: { beginner: 1763683200, club: 1765000000 },
        },
        {
          id: "played",
          count: 9,
          level: "beginner",
          earned: { beginner: 1763000000 },
        },
        { id: "winStreak", count: 2, level: null, earned: {} },
      ],
      levels: 3,
      adornment: 0,
    };
    const page = await open(env, "/play/?social=accounts,badges&nohowto=1");
    await page
      .context()
      .addCookies([{ name: "tw_session", value: "s1", url: env.base }]);
    await page.reload();
    // Your profile: the face on Pick a pitch's head opens it
    await page.click(
      "[data-test=home-account-card], [data-test=home-make-card]",
    );
    // the profile's shelf: the newest coins first, then ALL (the Profile board)
    await page.waitForSelector("[data-test=you-badges]");
    assert.deepEqual(
      await page
        .locator("[data-test=you-badge]")
        .evaluateAll((els) => els.map((e) => e.dataset.badge)),
      ["double", "played"],
    );
    // ALL: the head holds the title, the count and Next up / Earned / All
    await page.click("[data-test=you-badges-all]");
    await page.waitForSelector("[data-test=badges-sheet]");
    assert.match(
      await page.textContent("[data-test=badges-summary]"),
      /^2 of \d+ badges · 3 of \d+ levels$/,
    );
    // Next up opens first: nearest a level first, each with its pips, bar and the way
    const double = page.locator("[data-test=badges-item][data-badge=double]");
    assert.match(await double.textContent(), /25 of \d+ to Pro/);
    assert.equal(await double.locator(".pip.on").count(), 2);
    const streak = page.locator(
      "[data-test=badges-item][data-badge=winStreak]",
    );
    assert.match(await streak.textContent(), /2 of 3 .*to Beginner/);
    assert.equal(await streak.locator(".coin-not-yet").count(), 1);
    // Earned: newest first
    await page.click('[data-key=badges-filter] [data-value="earned"]');
    assert.deepEqual(
      await page
        .locator("[data-test=badges-list] [data-test=badges-item]")
        .evaluateAll((els) => els.map((e) => e.dataset.badge)),
      ["double", "played"],
    );
    // one badge, its own sheet: each level got on its day, the next with its count
    await double.locator("button").click();
    await page.waitForSelector("[data-test=badge-detail][data-badge=double]");
    const levels = await page
      .locator("[data-test=badge-level]")
      .allTextContents();
    assert.match(levels[0], /^Beginner.*Got it \d+ Nov$/);
    assert.match(levels[1], /^Club.*Got it \d+ Dec$/);
    assert.match(levels[2], /^Pro.*25 of \d+$/);
    await page.click("[data-test=badges-back]");
    await page.waitForSelector("[data-test=badges-summary]");
    await page.click("[data-test=badges-done]");
    assert.equal(await page.locator("[data-test=badges-sheet]").count(), 0);
    assert.deepEqual(
      page.errors.filter((e) => !/status of 40[14]/.test(e)),
      [],
    );
    api.state.session = false;
    api.state.mine = { badges: [], levels: 0, adornment: 0 };
    await page.context().close();
  },
);

browserTest(
  "a badge the build has never heard of shows from the served list: name, words, icon",
  async () => {
    api.state.session = true;
    api.state.mine = {
      badges: [
        {
          id: "lanternWalk",
          count: 1,
          level: "one",
          earned: { one: 1765000000 },
        },
      ],
      levels: 1,
      adornment: 0,
    };
    // the site's own list with one more badge, of a kind no client knows yet
    const routes = {
      "**/badges.json": async (route) => {
        const res = await route.fetch();
        const list = await res.json();
        list.badges.push({
          id: "lanternWalk",
          kind: "someday",
          family: "special",
          name: "Lantern walk",
          words: "Play a match after dark.",
          levels: { one: 1 },
          icon: "/art/badges/tester-{level}-{size}.png",
        });
        await route.fulfill({ response: res, json: list });
      },
    };
    const page = await open(
      env,
      "/play/?social=accounts,badges&nohowto=1",
      "desktop",
      {
        routes,
      },
    );
    await page
      .context()
      .addCookies([{ name: "tw_session", value: "s1", url: env.base }]);
    await page.reload();
    // Your profile: the face on Pick a pitch's head opens it
    await page.click(
      "[data-test=home-account-card], [data-test=home-make-card]",
    );
    await page.waitForSelector("[data-test=you-badge][data-badge=lanternWalk]");
    await page.click("[data-test=you-badges-all]");
    await page.click('[data-key=badges-filter] [data-value="all"]');
    const row = page.locator(
      "[data-test=badges-list] [data-test=badges-item][data-badge=lanternWalk]",
    );
    await row.waitFor();
    assert.match(await row.textContent(), /Lantern walk/);
    assert.match(await row.textContent(), /Got it/);
    // a one-off badge has no level boxes (the Badges board)
    assert.equal(await row.locator(".pip").count(), 0);
    assert.match(
      await row.locator("img").getAttribute("src"),
      /\/art\/badges\/tester-one-\d+\.png$/,
    );
    // the Special family is the list's, after the engine's four
    assert.equal(
      await page
        .locator("[data-test=badges-family]")
        .evaluateAll((els) => els.at(-1).dataset.family),
      "special",
    );
    await row.locator("button").click();
    await page.waitForSelector(
      "[data-test=badge-detail][data-badge=lanternWalk]",
    );
    assert.match(
      await page.textContent("[data-test=badge-detail]"),
      /Play a match after dark\./,
    );
    assert.deepEqual(
      page.errors.filter((e) => !/status of 40[14]/.test(e)),
      [],
    );
    api.state.session = false;
    api.state.mine = { badges: [], levels: 0, adornment: 0 };
    await page.context().close();
  },
);
