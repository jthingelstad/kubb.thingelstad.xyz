// The gift card in a real browser (src/ui/look/gift.jsx; API.md "Gifts"), against the
// api on this machine (tools/pitch-dev.mjs with badges on and its own gifts): a
// signed-in player opening the home gets the card once, focus on its go button; Escape
// is LATER and marks it seen, so the next load has none; a guest never gets one. On a
// phone, an emote gift's SEE IT IN THE LOCKER opens the Locker on the emote's card,
// marked owned. Skipped with
// a notice when Playwright's Chromium is not installed.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
import { serve, VIEWPORTS, played, signedOutAsk } from "./browser.mjs";
import { startPitchServer } from "../../tools/pitch-dev.mjs";

let available = false;
try {
  available = fs.existsSync(chromium.executablePath());
} catch {
  available = false;
}
if (!available)
  console.log(
    "# tests/game/gifts-client.test.mjs SKIPPED: no Playwright Chromium (npx playwright install chromium)",
  );
const browserTest = available ? test : test.skip;

const DAY = 86_400_000;
const window_ = () => ({
  from: new Date(Date.now() - DAY).toISOString(),
  until: new Date(Date.now() + 30 * DAY).toISOString(),
  who: "all",
});
const CHIPS = () => ({
  id: "test-chips",
  chips: 1000,
  title: "Merry Christmas",
  message: "Thank you for playing this year.",
  ...window_(),
});
const EMOTE = "popcorn-kubb";
const EMOTE_GIFT = () => ({
  id: "test-emote",
  chips: 0,
  emote: EMOTE,
  title: "Thank you",
  message: "A thank-you for testing.",
  ...window_(),
});

// the gifts the api gives now: read again on each settle
let gifts = [];
let env, rooms;
before(async () => {
  if (!available) return;
  rooms = await startPitchServer({ badges: true, gifts: () => gifts });
  env = await serve({ build: true, api: rooms.httpUrl });
});
after(async () => {
  if (env) await env.close();
  if (rooms) await rooms.close();
});

const HOME = () => `${env.base}/play/?social=accounts,emotes&nohowto=1`;

async function newPage(view = VIEWPORTS.desktop) {
  const ctx = await env.browser.newContext(view);
  await played(ctx);
  const page = await ctx.newPage();
  page.errors = [];
  page.on("console", (m) => {
    if (m.type() === "error" && !signedOutAsk(m)) page.errors.push(m.text());
  });
  page.on("pageerror", (e) => page.errors.push(e.message));
  page.seen = [];
  page.on("request", (r) => {
    if (r.url().endsWith("/api/account/news/seen"))
      page.seen.push(JSON.parse(r.postData() ?? "{}").ids);
  });
  return page;
}

// A test account's address (the reserved example domain; none written in this repo)
const testAddress = (local) => [local, "example.com"].join("@");

async function signIn(page, local, name) {
  const headers = { origin: env.base };
  const email = testAddress(local);
  const start = await page.request.post(`${env.base}/api/account/start`, {
    headers,
    data: { email, turnstile: "pass", newsletter: false },
  });
  assert.equal(start.status(), 202, await start.text());
  const mail = rooms.mails.filter((m) => m.to === email).at(-1);
  const code = /code: (\d{3} \d{3})/.exec(mail.text)[1].replace(" ", "");
  const v = await page.request.post(`${env.base}/api/account/verify`, {
    headers,
    data: { email, code },
  });
  assert.equal(v.status(), 200, await v.text());
  const c = await page.request.put(`${env.base}/api/account/card`, {
    headers,
    data: { name, king: "beach" },
  });
  assert.equal(c.status(), 200, await c.text());
}

// waits (at most 10 s) for what this side heard
async function until(fn, ms = 10000) {
  const end = Date.now() + ms;
  while (!fn() && Date.now() < end) await new Promise((r) => setTimeout(r, 50));
}

const ready = (page) =>
  page.waitForSelector("body[data-ready='1']", { timeout: 30000 });

browserTest(
  "a gift of chips: shown once over the home, Escape is LATER and marks it seen",
  async () => {
    gifts = [CHIPS()];
    const guest = await newPage();
    await guest.goto(HOME());
    await ready(guest);

    const page = await newPage();
    await signIn(page, "gift-chips", "Gift Taker");
    await page.goto(HOME());
    await ready(page);
    const card = page.locator("[data-test=gift-card]");
    await card.waitFor({ timeout: 15000 });
    assert.equal(await card.getAttribute("role"), "dialog");
    assert.equal(await card.getAttribute("aria-modal"), "true");
    assert.equal(await card.getAttribute("data-kind"), "chips");
    const words = await card.innerText();
    assert.match(words, /A GIFT FROM THROWING WOOD/);
    assert.match(words, /Merry Christmas/);
    assert.match(words, /\+1,000 chips/);
    assert.match(words, /Thank you for playing this year\./);
    assert.equal(
      await page.locator("[data-test=gift-go]").innerText(),
      "OPEN THE SHOP",
    );
    // the balance after it (a new account's first badge may have paid too)
    const balance = Number(
      (await page.locator("[data-test=gift-balance]").innerText()).replace(
        /\D/g,
        "",
      ),
    );
    assert.ok(balance >= 1000, String(balance));
    // focus is in the card, on its one go button, and Tab stays inside
    assert.equal(
      await page.evaluate(() => document.activeElement?.dataset.test),
      "gift-go",
    );
    await page.keyboard.press("Tab");
    assert.equal(
      await page.evaluate(() => document.activeElement?.dataset.test),
      "gift-later",
    );
    await page.keyboard.press("Tab");
    assert.equal(
      await page.evaluate(() => document.activeElement?.dataset.test),
      "gift-go",
    );
    await page.keyboard.press("Escape");
    await card.waitFor({ state: "detached" });
    await until(() => page.seen.length > 0);
    assert.deepEqual(page.seen, [["test-chips"]]);
    // the answer is in before the next load
    await page.waitForTimeout(300);

    // seen: the next load has no card
    await page.reload();
    await ready(page);
    await page.waitForTimeout(1500);
    assert.equal(await card.count(), 0);
    // nor has a guest's home
    assert.equal(await guest.locator("[data-test=gift-card]").count(), 0);
    assert.deepEqual(page.errors, []);
    assert.deepEqual(guest.errors, []);
    await guest.context().close();
    await page.context().close();
  },
);

browserTest(
  "an emote gift on a phone: the card fits, SEE IT IN THE LOCKER opens its card",
  async () => {
    gifts = [EMOTE_GIFT()];
    const page = await newPage(VIEWPORTS.portrait);
    await signIn(page, "gift-emote", "Emote Taker");
    await page.goto(HOME());
    await ready(page);
    const card = page.locator("[data-test=gift-card]");
    await card.waitFor({ timeout: 15000 });
    assert.equal(await card.getAttribute("data-kind"), "emote");
    const words = await card.innerText();
    assert.match(words, /A new emote/);
    assert.match(words, /CLUB/);
    assert.match(words, /A thank-you for testing\./);
    assert.equal(
      await page.locator("[data-test=gift-go]").innerText(),
      "SEE IT IN THE LOCKER",
    );
    const box = await card.boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= 390, JSON.stringify(box));
    assert.ok(box.y >= 0 && box.y + box.height <= 844, JSON.stringify(box));
    await page.click("[data-test=gift-go]");
    await card.waitFor({ state: "detached" });
    // the Locker, on the gift's own card, marked owned
    const shown = page.locator("[data-test=emote-buy]");
    await shown.waitFor({ timeout: 15000 });
    await page.locator("[data-test=emote-buy-owned]").waitFor();
    assert.equal(await page.locator("[data-test=emote-buy-yes]").count(), 0);
    // its close leaves the Locker
    await page.click("[data-test=emote-buy-close]");
    await shown.waitFor({ state: "detached" });
    await page.locator("[data-test=locker-shop]").waitFor();
    await until(() => page.seen.length > 0);
    assert.deepEqual(page.seen, [["test-emote"]]);
    assert.deepEqual(page.errors, []);
    await page.context().close();
  },
);
