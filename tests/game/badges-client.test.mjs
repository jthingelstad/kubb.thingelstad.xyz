// The badge moment in a real browser, against a fake api on this machine and a fake
// Turnstile (docs/CLIENT.md "Badges"): with the switch off a finished match shows the
// winner card alone; with it on (the local ?social=accounts,badges) a guest's match
// against the bot turns their card over after the winner, faded, with "Sign in to keep
// these"; signing in from it sends the match again with the cookie; SKIP closes it, and
// the winner card's PLAY AGAIN stays one tap away. Skipped with a notice when
// Playwright's Chromium is not installed.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import { chromium } from "playwright";
import { serve, open, SOCIAL_OFF } from "./browser.mjs";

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

// A match against the bot, resigned at its first throw: over at once. `winner`: wait for
// the winner card (false: the badge moment comes first, the MatchEnd board).
async function playAndResign(page, { winner = true } = {}) {
  await page.click("[data-test=start]");
  await page.waitForFunction(() => window.__kubb.game.need?.kind === "throw");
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
  if (winner) await page.waitForSelector("[data-test=winner]");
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
  "a guest's card turns over faded; signing in from it keeps the match; SKIP and PLAY AGAIN",
  async () => {
    api.state.games.length = 0;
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
    await playAndResign(page, { winner: false });
    // the badge moment comes first (the MatchEnd board): the winner card waits behind it
    await page.waitForSelector("[data-test=badge-moment]", { timeout: 60000 });
    assert.equal(await page.locator("[data-test=winner]").count(), 0);
    // your own guest card is plain (the MatchEnd board), with what it would have given
    assert.equal(await page.locator(".badge-faded").count(), 0);
    assert.match(
      await page.textContent("[data-test=badge-moment]"),
      /This match would have given you/,
    );
    // nothing on the card reads "null" (a missing button is left out, not written)
    assert.doesNotMatch(
      await page.textContent("[data-test=badge-moment]"),
      /null/,
    );
    // the Badges board's moment: the lead coin and "Played · Beginner", the way to Club
    assert.equal(await page.textContent("[data-test=badge-kicker]"), "BADGES");
    assert.equal(
      await page.textContent("[data-test=badge-title]"),
      "Played · Beginner",
    );
    assert.match(
      await page.textContent("[data-test=badge-way]"),
      /^1 of \d+ to Club$/,
    );
    assert.ok(
      await page
        .locator(".badge-lead img.badge-icon[data-art=played-beginner]")
        .count(),
    );
    // SIGN IN TO KEEP THESE is plain: the one go button is the winner card's
    assert.doesNotMatch(
      (await page.getAttribute("[data-test=badge-signin]", "class")) ?? "",
      /\bgo\b/,
    );
    // no ALL BADGES for a guest
    assert.equal(await page.locator("[data-test=badge-all]").count(), 0);
    // the avatar alone, no adornment (Jamie, 2026-12-09)
    assert.equal(
      await page.getAttribute("[data-test=badge-king]", "data-adorn"),
      null,
    );
    // the match went once, as a guest's
    assert.deepEqual(api.state.games, [{ signedIn: false, mode: "solo" }]);
    // Sign in to keep these: the sheet, a code, then the match again with the cookie
    await page.click("[data-test=badge-signin]");
    await page.waitForSelector("[data-test=signin-sheet]");
    await page.waitForFunction(() =>
      document
        .querySelector("[data-test=signin-turnstile]")
        ?.textContent.includes("check passed"),
    );
    await page.fill("[data-test=signin-email]", "player@example.com");
    await page.check("[data-test=signin-13]");
    await page.click("[data-test=signin-send]");
    await page.waitForSelector("[data-test=signin-code]");
    await page.fill("[data-test=signin-code]", "123456");
    await page.click("[data-test=signin-verify]");
    await page.waitForFunction(() =>
      /Kept/.test(
        document.querySelector("[data-test=badge-status]")?.textContent ?? "",
      ),
    );
    assert.equal(await page.locator(".badge-faded").count(), 0);
    assert.doesNotMatch(
      await page.textContent("[data-test=badge-moment]"),
      /null/,
    );
    // kept, it is yours: NEW LEVEL, "Your 1st match", and ALL BADGES opens the board on it
    assert.equal(
      await page.textContent("[data-test=badge-kicker]"),
      "NEW LEVEL",
    );
    assert.match(
      await page.textContent(".badge-said"),
      /^Your 1st match\. The bar starts again toward Club\.$/,
    );
    await page.click("[data-test=badge-all]");
    await page.waitForSelector("[data-test=badge-detail][data-badge=played]");
    await page.click("[data-test=badges-back]");
    await page.waitForSelector("[data-test=badges-summary]");
    await page.click("[data-test=badges-done]");
    assert.equal(await page.locator("[data-test=badges-sheet]").count(), 0);
    assert.deepEqual(api.state.games.at(-1), {
      signedIn: true,
      mode: "solo",
    });
    // NEXT is the moment's one go button, and it waits for the tap: still there
    // after the old 2.6 s
    assert.equal(await page.textContent("[data-test=badge-next]"), "NEXT");
    assert.match(
      (await page.getAttribute("[data-test=badge-next]", "class")) ?? "",
      /\bgo\b/,
    );
    await page.waitForTimeout(3000);
    assert.equal(await page.locator("[data-test=badge-moment]").count(), 1);
    assert.equal(await page.locator("[data-test=winner]").count(), 0);
    // NEXT past the last card: the winner card, with PLAY AGAIN
    await page.click("[data-test=badge-next]");
    assert.equal(await page.locator("[data-test=badge-moment]").count(), 0);
    await page.waitForSelector("[data-test=rematch]");
    // a guest's badges answer is the api's 401, which the browser logs; nothing else
    assert.deepEqual(
      page.errors.filter((e) => !/status of 401/.test(e)),
      [],
    );
    await page.context().close();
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
    const page = await open(env, "/settings/?social=accounts,badges");
    await page
      .context()
      .addCookies([{ name: "tw_session", value: "s1", url: env.base }]);
    await page.reload();
    await page.waitForSelector("[data-test=badges-row]");
    assert.match(
      await page.textContent("[data-test=account-levels]"),
      /^3 of \d+ levels$/,
    );
    assert.deepEqual(
      await page
        .locator("[data-test=badges-newest]")
        .evaluateAll((els) => els.map((e) => e.dataset.badge)),
      ["double", "played"],
    );
    // ALL BADGES: by family, each with its coin, pips, bar and the way to the next
    await page.click("[data-test=badges-all]");
    await page.waitForSelector("[data-test=badges-sheet]");
    assert.match(
      await page.textContent("[data-test=badges-summary]"),
      /^3 of \d+ levels · 3 of \d+ badges started$/,
    );
    const double = page.locator("[data-test=badges-item][data-badge=double]");
    assert.match(await double.textContent(), /25 of \d+ to Pro/);
    assert.equal(await double.locator(".pip.on").count(), 2);
    const streak = page.locator(
      "[data-test=badges-item][data-badge=winStreak]",
    );
    assert.match(await streak.textContent(), /2 of 3 to Beginner/);
    assert.equal(await streak.locator(".coin-not-yet").count(), 1);
    // one badge: its levels, each reached on its day or not yet
    await double.locator("button").click();
    await page.waitForSelector("[data-test=badge-detail][data-badge=double]");
    const levels = await page
      .locator("[data-test=badge-level]")
      .allTextContents();
    assert.match(levels[0], /^Beginner · 1 double/);
    assert.match(levels[0], /Reached \d+ Nov$/);
    assert.match(levels[1], /Reached \d+ Dec$/);
    assert.match(levels[2], /Not yet$/);
    await page.click("[data-test=badges-back]");
    await page.waitForSelector("[data-test=badges-summary]");
    await page.keyboard.press("Escape");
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
      "/settings/?social=accounts,badges",
      "desktop",
      {
        routes,
      },
    );
    await page
      .context()
      .addCookies([{ name: "tw_session", value: "s1", url: env.base }]);
    await page.reload();
    await page.waitForSelector(
      "[data-test=badges-newest][data-badge=lanternWalk]",
    );
    await page.click("[data-test=badges-all]");
    const row = page.locator("[data-test=badges-item][data-badge=lanternWalk]");
    await row.waitFor();
    assert.match(await row.textContent(), /Lantern walk/);
    assert.match(await row.textContent(), /Got it/);
    assert.equal(await row.locator(".pip").count(), 1);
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
