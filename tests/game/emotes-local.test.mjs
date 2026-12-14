// Emotes off a pitch in a real browser (docs/EMOTES.md "Off a pitch"): signed in, on the
// local ?social=emotes, a match against a bot (the Backyard), practice and watching the
// computer each have the Emotes button. A send plays here only: at your place when you
// play, with the crowd when you only watch, and nothing about it is sent. During your own
// aim the button stays and a tap on it or the picker leaves the throw alone; the end card
// keeps it, and the REPLAY it offers plays the match's emotes again. A guest has no
// button anywhere. Against the api and pitch server on this machine
// (tools/pitch-dev.mjs with badges, so emotes, on). Skipped with a notice when
// Playwright's Chromium is not installed.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
import {
  serve,
  VIEWPORTS,
  played,
  signedOutAsk,
  skipBadgeMoment,
} from "./browser.mjs";
import { startPitchServer } from "../../tools/pitch-dev.mjs";

let available = false;
try {
  available = fs.existsSync(chromium.executablePath());
} catch {
  available = false;
}
if (!available)
  console.log(
    "# tests/game/emotes-local.test.mjs SKIPPED: no Playwright Chromium (npx playwright install chromium)",
  );
const browserTest = available ? test : test.skip;

let env, rooms;
before(async () => {
  if (!available) return;
  rooms = await startPitchServer({ badges: true });
  env = await serve({ build: true, api: rooms.httpUrl });
});
after(async () => {
  if (env) await env.close();
  if (rooms) await rooms.close();
});

async function newPage() {
  const ctx = await env.browser.newContext(VIEWPORTS.desktop);
  await played(ctx);
  await ctx.addInitScript(() => localStorage.setItem("kubb:howtoSeen", "true"));
  const page = await ctx.newPage();
  page.errors = [];
  page.on("console", (m) => {
    if (m.type() === "error" && !signedOutAsk(m)) page.errors.push(m.text());
  });
  page.on("pageerror", (e) => page.errors.push(e.message));
  // anything the page sends about an emote (it should send nothing)
  page.emoteWrites = [];
  page.on("request", (r) => {
    if (r.method() !== "GET" && /emote/i.test(r.url() + (r.postData() ?? "")))
      page.emoteWrites.push(`${r.method()} ${new URL(r.url()).pathname}`);
  });
  return skipBadgeMoment(page);
}

// A test account's address (the reserved example domain; none written in this repo)
const testAddress = (local) => [local, "example.com"].join("@");

// Signed in through the local api (its mail kept in rooms.mails), with a profile
async function signIn(page, local, name) {
  await page.goto(`${env.base}/settings/?social=emotes`);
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

async function go(page, path) {
  await page.goto(`${env.base}${path}`);
  await page.waitForSelector("body[data-ready='1']", { timeout: 30000 });
}

const myAim = (page) =>
  page.waitForFunction(
    () => {
      const g = window.__kubb.game;
      return g.phase === "aim" && g.need?.kind === "throw" && g.mayAct();
    },
    null,
    { timeout: 30000 },
  );

// What a tap could disturb of the aim: its phase, whose throw, a press in hand, the
// aim's plan and the modal count (a picker that froze the aim would raise it)
const aimState = (page) =>
  page.evaluate(() => {
    const g = window.__kubb.game;
    return {
      phase: g.phase,
      need: g.need?.kind,
      pressed: !!g.ptr,
      modal: g.modal,
      plan: JSON.stringify(g.out?.aim?.plan ?? null),
    };
  });

const button = (page) => page.locator("[data-test=emote-button]");

async function sendEmote(page, id) {
  await page.waitForFunction(
    () => {
      const b = document.querySelector("[data-test=emote-button]");
      return !!b && !b.classList.contains("resting");
    },
    null,
    { timeout: 15000 },
  );
  await page.click("[data-test=emote-button]", { timeout: 15000 });
  await page.waitForSelector("[data-test=emote-picker]");
  await page.click(`[data-test=emote-picker] [data-emote="${id}"]`);
}

const waitShown = (page, place, id) =>
  page.waitForFunction(
    ([p, want]) => {
      const el = document.querySelector(`[data-test=emote-${p}]`);
      return !!el && !el.hidden && el.dataset.emote === want;
    },
    [place, id],
    { timeout: 10000, polling: 50 },
  );

browserTest(
  "signed in: emotes against a bot, in practice and watching; a guest has none",
  { timeout: 120000 },
  async () => {
    const page = await newPage();
    const guest = await newPage();
    try {
      await signIn(page, "local-emotes", "Ada Birch");

      // against a bot: the button during your own aim, and a tap on the button or
      // the picker leaves the throw alone
      await go(page, "/p/abcdefgh?solo=1&play=1&nohowto=1&social=emotes");
      await myAim(page);
      await button(page).waitFor({ state: "visible", timeout: 15000 });
      const before = await aimState(page);
      await sendEmote(page, "ready");
      await waitShown(page, "near", "ready");
      assert.deepEqual(await aimState(page), before, "the aim is untouched");
      const kept = await page.evaluate(() =>
        window.__kubb.emotes.keptFor(window.__kubb.game.trail),
      );
      assert.equal(kept?.length, 1);
      assert.deepEqual([kept[0].by, kept[0].id], ["A", "ready"]);

      // the end card keeps the button; one sent there plays and is not kept
      await page.evaluate(() => window.__kubb.game.resign("A"));
      await page.waitForSelector("[data-test=winner]", { timeout: 15000 });
      await button(page).waitFor({ state: "visible" });
      await sendEmote(page, "crown-tip");
      await waitShown(page, "near", "crown-tip");
      assert.equal(
        (
          await page.evaluate(() =>
            window.__kubb.emotes.keptFor(window.__kubb.game.trail),
          )
        )?.length,
        1,
      );

      // practice: at your place too
      await go(page, "/practice/?nohowto=1&social=emotes");
      await myAim(page);
      await button(page).waitFor({ state: "visible", timeout: 15000 });
      await sendEmote(page, "pitch-wave");
      await waitShown(page, "near", "pitch-wave");

      // watching the computer: with the crowd
      await go(page, "/p/abcdefgh?watch=1&nohowto=1&social=emotes");
      await button(page).waitFor({ state: "visible", timeout: 15000 });
      await sendEmote(page, "ready");
      await waitShown(page, "crowd", "ready");

      // a guest: no button in a match against a bot, practice or watching
      for (const path of [
        "/p/abcdefgh?solo=1&play=1&nohowto=1&social=emotes",
        "/practice/?nohowto=1&social=emotes",
        "/p/abcdefgh?watch=1&nohowto=1&social=emotes",
      ]) {
        await go(guest, path);
        await guest.waitForTimeout(400);
        assert.equal(await button(guest).isVisible(), false, path);
      }

      assert.deepEqual(page.emoteWrites, [], "a local emote goes nowhere");
      assert.deepEqual(page.errors, []);
      assert.deepEqual(guest.errors, []);
    } finally {
      for (const p of [page, guest])
        await p
          .context()
          .close()
          .catch(() => {});
    }
  },
);
