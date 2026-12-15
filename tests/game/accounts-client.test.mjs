// Accounts in a real browser, against a fake api on this machine and a fake Turnstile
// (the page's requests to Cloudflare are answered here and never leave it): with the
// switch off (a /versions.json answered here with every social part false, SOCIAL_OFF
// in tests/game/browser.mjs, since the site's own has them on for everyone: Jamie,
// 2026-12-09) nothing about accounts shows; with it on
// (the local ?social=accounts),
// Pick a pitch's head signs in by email and code (SIGN IN where the face goes; Jamie,
// 2026-12-11), the sheet asks nothing about age (Jamie, 2026-12-11), SEND stays off
// until the address looks right,
// a first sign-in makes the player card (a name, one of the 28 avatars, a city from the
// search) on Your profile, a page of its own over the list, and SIGN OUT, DELETE
// ACCOUNT and the /signin/ link page do what they say. Settings is this device's alone.
// Skipped with a notice when Playwright's Chromium is not installed.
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
    "# tests/game/accounts-client.test.mjs SKIPPED: no Playwright Chromium (npx playwright install chromium)",
  );
const browserTest = available ? test : test.skip;

const EMAIL = "player@example.com";
const TOKEN = "linktoken-abcdefghijklmnop";
const CITY = {
  name: "Saint Paul",
  region: "Minnesota",
  country: "United States",
  lat: 45,
  lon: -93.1,
};

// The contract's routes (ACCOUNTS-CONTRACT), kept in memory: one account, a session
// cookie named as the local stand-in names it.
function fakeApi() {
  const state = { account: null, session: false, calls: [] };
  const server = http.createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const body = raw ? JSON.parse(raw) : undefined;
    const url = new URL(req.url, "http://127.0.0.1");
    const key = `${req.method} ${url.pathname}`;
    state.calls.push({ key, body, cookie: req.headers.cookie ?? "" });
    const signedIn =
      state.session && /(^|; )tw_session=s1/.test(req.headers.cookie ?? "");
    const send = (status, data, headers = {}) => {
      res.writeHead(status, {
        "content-type": "application/json",
        ...headers,
      });
      res.end(data === undefined ? "" : JSON.stringify(data));
    };
    const cookie = {
      "set-cookie": "tw_session=s1; HttpOnly; Path=/; SameSite=Lax",
    };
    const gone = { "set-cookie": "tw_session=; Max-Age=0; Path=/" };
    switch (key) {
      case "POST /api/account/start":
        return send(202, { sent: true });
      case "GET /api/account/link":
        return url.searchParams.get("t") === TOKEN
          ? send(200, { email: EMAIL })
          : send(404, { error: "expired" });
      case "POST /api/account/verify":
        if (body.token !== TOKEN && body.code !== "123456")
          return send(400, { error: "bad-code" });
        state.account ??= {
          id: "a1",
          email: EMAIL,
          newsletter: false,
          card: null,
          created: "2026-12-08",
        };
        state.session = true;
        return send(200, { account: state.account }, cookie);
      case "GET /api/account":
        return signedIn
          ? send(200, { account: state.account })
          : send(401, { error: "signed-out" });
      case "PUT /api/account/card":
        if (!signedIn) return send(401, { error: "signed-out" });
        // the api's typed-name refusal (API.md "Typed names"), for one name
        if (body.name === "Grumpy Grandma")
          return send(400, {
            error: "bad-name",
            message: "That name is not family friendly.",
            why: "judged",
            suggestions: ["Happy Grandma", "Grandma Jo", "Sunny Gran"],
            picker: false,
          });
        state.account = { ...state.account, card: body };
        return send(200, { account: state.account });
      case "GET /api/places":
        return send(200, { places: [CITY] });
      case "PUT /api/account/newsletter":
        state.account = { ...state.account, newsletter: body.on };
        return send(200, { account: state.account });
      case "POST /api/account/signout":
        state.session = false;
        return send(204, undefined, gone);
      case "DELETE /api/account":
        state.account = null;
        state.session = false;
        return send(204, undefined, gone);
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

// Turnstile as the page sees it: the script defines window.turnstile, whose widget
// passes at once with Cloudflare's documented dummy token.
const FAKE_TURNSTILE = `window.turnstile = {
  render(el, o) { el.textContent = "check passed"; setTimeout(() => o.callback("XXXX.DUMMY.TOKEN.XXXX"), 50); return "w1"; },
  reset() {}, remove() {},
};`;
async function fakeCloudflare(page) {
  const asked = [];
  await page
    .context()
    .route("https://challenges.cloudflare.com/**", (route) => {
      asked.push(route.request().url());
      route.fulfill({
        status: 200,
        contentType: "text/javascript",
        body: FAKE_TURNSTILE,
      });
    });
  return asked;
}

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

const count = (page, t) => page.locator(`[data-test=${t}]`).count();

// Your profile: the You tab (your face in the bar) opens it
async function openProfile(page) {
  await page.click("[data-test=home-account-card]");
  await page.waitForSelector(
    "[data-test=profile-page] [data-test=account-card]",
  );
}

// the account's actions are Settings' (web 3.1.2): the gear opens it
async function openAccountSettings(page) {
  await page.click("[data-test=home-settings]");
  await page.waitForSelector(
    "[data-test=settings-over] [data-test=account-email]",
  );
}

browserTest("accounts off: Settings shows nothing about them", async () => {
  const page = await open(env, "/settings/", "desktop", { routes: SOCIAL_OFF });
  await page.waitForSelector("[data-test=settings]");
  assert.equal(await count(page, "account"), 0);
  assert.ok(!api.state.calls.length, "the api was not asked");
  assert.deepEqual(page.errors, []);
  await page.context().close();
});

browserTest(
  "the head's SIGN IN: by code, no age box, the newsletter unticked, the first card on the profile page, sign out, delete",
  async () => {
    const ctx = await env.browser.newContext({
      viewport: { width: 1280, height: 768 },
    });
    const page = await ctx.newPage();
    page.errors = [];
    page.on("pageerror", (e) => page.errors.push(e.message));
    const cloudflare = await fakeCloudflare(page);
    await page.goto(`${env.base}/play/?social=accounts&nohowto=1`);
    await page.waitForSelector("body[data-ready='1']");
    await page.waitForSelector("[data-test=home-signin]");
    assert.equal(cloudflare.length, 0, "Turnstile waits for the sheet");

    await page.click("[data-test=home-signin]");
    await page.waitForSelector("[data-test=signin-sheet]");
    await page.waitForFunction(() =>
      document
        .querySelector("[data-test=signin-turnstile]")
        ?.textContent.includes("check passed"),
    );
    assert.equal(cloudflare.length, 1);
    assert.match(cloudflare[0], /turnstile\/v0\/api\.js\?render=explicit/);
    const send = page.locator("[data-test=signin-send]");
    assert.equal(await send.isDisabled(), true);
    // no age box and no words about age; the newsletter box starts unticked
    assert.equal(await page.locator("[data-test=signin-13]").count(), 0);
    assert.doesNotMatch(
      await page.textContent("[data-test=signin-sheet]"),
      /13|older|\bage\b/i,
    );
    assert.equal(await page.isChecked("[data-test=signin-newsletter]"), false);
    await page.fill("[data-test=signin-email]", EMAIL);
    await page.waitForTimeout(100);
    assert.equal(await send.isDisabled(), false);
    await page.fill("[data-test=signin-email]", "not an address");
    assert.equal(await send.isDisabled(), true);
    await page.fill("[data-test=signin-email]", EMAIL);
    await send.click();

    await page.waitForSelector("[data-test=signin-code]");
    const start = api.state.calls.find(
      (c) => c.key === "POST /api/account/start",
    );
    assert.deepEqual(start.body, {
      email: EMAIL,
      turnstile: "XXXX.DUMMY.TOKEN.XXXX",
      newsletter: false,
    });
    // how long the code works sits under the boxes, with SEND A NEW ONE (SignIn board)
    assert.match(
      await page.textContent("[data-test=signin-works]"),
      /15 minutes\. Send a new one$/,
    );
    const verify = page.locator("[data-test=signin-verify]");
    await page.fill("[data-test=signin-code]", "12345");
    assert.equal(await verify.isDisabled(), true);
    await page.fill("[data-test=signin-code]", "000000");
    await verify.click();
    await page.waitForFunction(() =>
      /didn't work/.test(
        document.querySelector("[data-test=signin-status]")?.textContent ?? "",
      ),
    );
    // a wrong code: the one line in ink, the boxes empty, SEND A NEW CODE under it
    assert.equal(await page.inputValue("[data-test=signin-code]"), "");
    assert.equal(
      await page.textContent("[data-test=signin-again]"),
      "Send a new code",
    );
    await page.fill("[data-test=signin-code]", "123 456");
    await verify.click();

    // a first sign-in: the card (the SignIn board's step 3) over the profile page, the
    // name a field to type ("Your real name or a nickname"), no picker
    await page.waitForSelector("[data-test=card-editor]");
    assert.equal(await count(page, "profile-page"), 1);
    assert.equal(await page.locator("[data-test=card-name-text]").count(), 0);
    assert.equal(await page.inputValue("[data-test=card-name-typed]"), "");
    assert.equal(
      await page.locator("[data-test=card-editor] .tile").count(),
      28,
      "every avatar",
    );
    const save = page.locator("[data-test=card-save]");
    assert.equal(await save.isDisabled(), true);
    await page.click("[data-test=king-tile-mars-kubb]");
    // the city is optional (2.1.2): an avatar is enough to save
    assert.equal(await save.isDisabled(), false, "an avatar is enough");
    assert.equal(await page.isHidden("[data-test=card-city-remove]"), true);
    await page.fill("[data-test=card-city-search]", "Sai");
    await page.click("[data-test=card-place-0]");
    assert.equal(
      await page.textContent("[data-test=card-city]"),
      "Saint Paul, Minnesota, United States",
    );
    // REMOVE takes it off again, and back on
    await page.click("[data-test=card-city-remove]");
    assert.equal(await page.isHidden("[data-test=card-city]"), true);
    assert.equal(await save.isDisabled(), false);
    await page.fill("[data-test=card-city-search]", "Sai");
    await page.click("[data-test=card-place-0]");
    // the name, typed
    const shuffled = "Marta Lund";
    await page.fill("[data-test=card-name-typed]", shuffled);
    await save.click();
    await page.waitForSelector("[data-test=account-card-name]");
    assert.deepEqual(api.state.account.card, {
      name: shuffled,
      king: "mars-kubb",
      city: CITY,
    });
    assert.match(
      await page.textContent("[data-test=account-card]"),
      /Mars kubb · Saint Paul/,
    );
    // a typed name is the profile's alone: the device keeps its generated name, the
    // guest's (docs/CLIENT.md "Your name, signed in")
    assert.notEqual(
      await page.evaluate(() => JSON.parse(localStorage.getItem("kubb:name"))),
      shuffled,
    );
    await openAccountSettings(page);
    assert.match(
      await page.textContent("[data-test=account-email]"),
      /player@/,
    );

    // the newsletter (its row opens a card of the choices), then signed in still after
    // a reload
    await page.click("[data-test=account-newsletter]");
    await page.click('[data-test=account-newsletter-pick] [data-value="on"]');
    await page.waitForFunction(
      () =>
        document.querySelector("[data-test=account-newsletter-value]")
          ?.textContent === "On",
    );
    assert.equal(api.state.account.newsletter, true);
    // a card kept as a scene's id (made before the 28) shows picked as that scene's king
    api.state.account.card.king = "night";
    await page.reload();
    await openProfile(page);
    await page.click("[data-test=account-card-edit]");
    await page.waitForSelector("[data-test=card-editor]");
    assert.equal(
      await page.getAttribute(
        "[data-test=king-tile-night-king]",
        "aria-checked",
      ),
      "true",
    );
    await page.reload();
    await openProfile(page);

    // EDIT: the city taken off (optional, 2.1.2); the profile's line is the
    // avatar alone (the Camping king, set above), with no city
    await page.click("[data-test=account-card-edit]");
    await page.waitForSelector("[data-test=card-editor]");
    await page.click("[data-test=card-city-remove]");
    await page.click("[data-test=card-save]");
    await page.waitForFunction(
      () => !document.querySelector("[data-test=card-editor]"),
    );
    assert.equal(api.state.account.card.city, null);
    assert.equal(
      await page.textContent("[data-test=account-card-line]"),
      "Camping king",
    );
    assert.doesNotMatch(
      await page.textContent("[data-test=account-card]"),
      /Saint Paul/,
    );

    // what the profile opens over itself (the card editor) closes by its own buttons
    // and leaves the profile; so does a confirm over Settings; then PLAY closes the
    // profile, and Pitches works again
    await page.click("[data-test=account-card-edit]");
    await page.waitForSelector("[data-test=card-editor]");
    await page.click("[data-test=card-back]");
    assert.equal(await count(page, "card-editor"), 0, "card-editor closed");
    assert.equal(await count(page, "profile-page"), 1, "the profile stays");
    await openAccountSettings(page);
    await page.click("[data-test=account-delete]");
    await page.waitForSelector("[data-test=delete-confirm]");
    await page.click("[data-test=delete-no]");
    assert.equal(await count(page, "delete-confirm"), 0, "the confirm closed");
    assert.equal(await count(page, "settings-over"), 1, "Settings stays");
    await page.click("[data-test=settings-back]");
    await page.waitForFunction(
      () => !document.querySelector("[data-test=settings-over]"),
    );
    assert.equal(await count(page, "profile-page"), 1, "back on the profile");
    await page.click("[data-test=tab-play]");
    await page.waitForFunction(
      () => !document.querySelector("[data-test=profile-page]"),
    );
    await page.click("[data-test=tab-pitches]");
    assert.equal(
      await page.evaluate(() => document.querySelector(".pick")?.inert),
      false,
      "the list works again",
    );
    await openProfile(page);
    assert.ok(api.state.account, "nothing deleted");

    // signing out (in Settings) closes the profile page; SIGN IN in the head
    await openAccountSettings(page);
    await page.click("[data-test=account-signout]");
    await page.waitForSelector("[data-test=home-signin]");
    assert.equal(await count(page, "profile-page"), 0);
    assert.equal(api.state.session, false);

    // sign in again; SIGN OUT EVERYWHERE asks first, as DELETE ACCOUNT does
    api.state.session = true;
    await page
      .context()
      .addCookies([{ name: "tw_session", value: "s1", url: env.base }]);
    await page.reload();
    await openAccountSettings(page);
    await page.click("[data-test=account-signout-all]");
    await page.waitForSelector("[data-test=signout-all-confirm]");
    await page.click("[data-test=signout-all-no]");
    assert.equal(await count(page, "signout-all-confirm"), 0);
    assert.equal(api.state.session, true, "STAY SIGNED IN stays");
    await page.click("[data-test=account-signout-all]");
    await page.click("[data-test=signout-all-yes]");
    await page.waitForSelector("[data-test=home-signin]");
    assert.equal(api.state.session, false);

    // sign in again, then delete
    api.state.session = true;
    await page
      .context()
      .addCookies([{ name: "tw_session", value: "s1", url: env.base }]);
    await page.reload();
    await openAccountSettings(page);
    await page.click("[data-test=account-delete]");
    await page.waitForSelector("[data-test=delete-confirm]");
    await page.click("[data-test=delete-no]");
    assert.equal(await count(page, "delete-confirm"), 0);
    assert.ok(api.state.account, "KEEP IT keeps it");
    await page.click("[data-test=account-delete]");
    await page.click("[data-test=delete-yes]");
    await page.waitForSelector("[data-test=home-signin]");
    assert.equal(api.state.account, null);
    assert.deepEqual(page.errors, []);
    await ctx.close();
  },
);

browserTest(
  "/signin/#t=: shows the address, then SIGN IN uses the link",
  async () => {
    api.state.account = {
      id: "a1",
      email: EMAIL,
      newsletter: false,
      card: { name: "Bold Birch", king: "day", city: CITY },
      created: "2026-12-08",
    };
    api.state.session = false;
    const page = await open(env, `/signin/?social=accounts#t=${TOKEN}`);
    await page.waitForFunction(() =>
      /Sign in as player@example\.com\?/.test(
        document.querySelector("[data-test=signin-page-lead]")?.textContent ??
          "",
      ),
    );
    // the token has left the address bar
    assert.equal(new URL(page.url()).hash, "");
    await Promise.all([
      page.waitForURL((u) => !u.pathname.startsWith("/signin")),
      page.click("[data-test=signin-page-go]"),
    ]);
    assert.ok(
      api.state.calls.some(
        (c) => c.key === "POST /api/account/verify" && c.body.token === TOKEN,
      ),
    );
    assert.equal(api.state.session, true);
    await page.context().close();

    // with accounts off the page asks the api nothing
    const before = api.state.calls.length;
    const off = await open(env, `/signin/#t=${TOKEN}`, "desktop", {
      routes: SOCIAL_OFF,
    });
    assert.match(
      await off.textContent("[data-test=signin-page-lead]"),
      /not open yet/,
    );
    assert.equal(api.state.calls.length, before);
    await off.context().close();
  },
);

browserTest(
  "typed names (3.0): the profile types a name, the api's refusal gives chips, the device keeps its own",
  async () => {
    // a first sign-in, so the profile opens
    api.state.account = null;
    api.state.session = false;
    const ctx = await env.browser.newContext({
      viewport: { width: 1280, height: 768 },
    });
    const page = await ctx.newPage();
    page.errors = [];
    page.on("pageerror", (e) => page.errors.push(e.message));
    await fakeCloudflare(page);
    await page.goto(`${env.base}/play/?social=accounts,typedNames&nohowto=1`);
    await page.waitForSelector("body[data-ready='1']");
    await page.click("[data-test=home-signin]");
    await page.waitForFunction(() =>
      document
        .querySelector("[data-test=signin-turnstile]")
        ?.textContent.includes("check passed"),
    );
    await page.fill("[data-test=signin-email]", EMAIL);
    await page.click("[data-test=signin-send]");
    await page.fill("[data-test=signin-code]", "123456");
    await page.click("[data-test=signin-verify]");
    await page.waitForSelector("[data-test=card-editor]");
    if (await page.isVisible("[data-test=card-save]:disabled"))
      await page.click("[data-test=king-tile-mars-kubb]");

    // typed names on: the box alone, no picker and no swap (the SignIn board)
    assert.equal(await page.isVisible("[data-test=card-name-typed]"), true);
    assert.equal(await count(page, "card-name-swap"), 0);
    assert.equal(await count(page, "card-name-text"), 0);
    // the engine's shape check, as it is typed
    await page.fill("[data-test=card-name-typed]", "Ab");
    assert.equal(
      await page.textContent("[data-test=card-name-typed-said]"),
      "That name is too short.",
    );
    // the api's refusal: its words and three chips
    await page.fill("[data-test=card-name-typed]", "Grumpy Grandma");
    await page.click("[data-test=card-save]");
    await page.waitForSelector("[data-test=card-name-typed-chip]");
    assert.equal(
      await page.textContent("[data-test=card-name-typed-said]"),
      "Pick another name. That one isn't kind.",
    );
    assert.equal(await count(page, "card-name-typed-chip"), 3);
    await page.click("[data-test=card-name-typed-chip] >> nth=1");
    assert.equal(
      await page.inputValue("[data-test=card-name-typed]"),
      "Grandma Jo",
    );
    await page.click("[data-test=card-save]");
    await page.waitForSelector("[data-test=account-card]");
    assert.equal(api.state.account.card.name, "Grandma Jo");
    // the device's name stays a generated one
    const device = await page.evaluate(() =>
      JSON.parse(localStorage.getItem("kubb:name")),
    );
    assert.ok(device && device !== "Grandma Jo", device);
    // EDIT opens a typed name on the box
    await page.click("[data-test=account-card-edit]");
    await page.waitForSelector("[data-test=card-editor]");
    assert.equal(
      await page.inputValue("[data-test=card-name-typed]"),
      "Grandma Jo",
    );
    await page.click("[data-test=card-save]");
    await page.waitForFunction(
      () => !document.querySelector("[data-test=card-editor]"),
    );

    // Settings is this device's alone (Jamie, 2026-12-11: "your profile and the game
    // settings should be two diff things"): signed in, no name picker and no profile
    await page.goto(`${env.base}/settings/?social=accounts,typedNames`);
    await page.waitForSelector("[data-test=settings-heading]");
    const title = () => page.textContent("[data-test=settings-title]");
    assert.equal(await title(), "Settings");
    assert.equal(await count(page, "settings-name-row"), 0, "no name picker");
    assert.equal(await count(page, "account"), 0, "no profile");

    // the Backyard: your seat is the profile's name, no picker; the match is played
    // under it
    await page.goto(
      `${env.base}/p/abcdefgh?solo=1&nohowto=1&social=accounts,typedNames`,
    );
    await page.waitForFunction(
      () =>
        document.querySelector("[data-test=by-you-name]")?.textContent ===
        "Grandma Jo",
    );
    assert.equal(await page.locator("[data-test=solo-name]").count(), 0);
    await page.click("[data-test=start]");
    await page.waitForFunction(() => !!window.__kubb?.game?.trail?.start);
    assert.equal(
      await page.evaluate(
        () => JSON.parse(window.__kubb.game.trail.start).opts.teams.A.name,
      ),
      "Grandma Jo",
    );

    // signed out (in Settings over the game): Settings has the device's own name to pick
    await page.goto(`${env.base}/play/?social=accounts,typedNames&nohowto=1`);
    await openAccountSettings(page);
    await page.click("[data-test=account-signout]");
    await page.waitForSelector("[data-test=home-signin]");
    await page.goto(`${env.base}/settings/?social=accounts,typedNames`);
    await page.waitForSelector("[data-test=settings-name-text]");
    assert.equal(await title(), "Settings");
    assert.equal(
      await page.textContent("[data-test=settings-name-text]"),
      device,
    );
    assert.deepEqual(page.errors, []);
    await ctx.close();
  },
);
