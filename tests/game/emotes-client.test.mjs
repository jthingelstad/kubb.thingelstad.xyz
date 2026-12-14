// Emotes on a pitch in real browsers (docs/EMOTES.md), against the pitch server and
// api on this machine (tools/pitch-dev.mjs with badges, so emotes, on): two signed-in
// players and a signed-in watcher, on the local ?social=emotes, each send one from the
// Emotes button; the others see it at its place (the other player's at the top, a
// watcher's with the crowd), the sender at once at the bottom, and the button rests.
// The thrower sends one during its own aim without touching the throw, and a player
// sends one from the end card after the match.
// A guest watching sees them with no button. The Holler is gone. With the sound on, an
// emote's sound comes with its animation, checked against the sound index, and is
// decoded to play (docs/EMOTES.md "Sound"). Skipped with a notice when Playwright's
// Chromium is not installed.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
import {
  serve,
  VIEWPORTS,
  played,
  signedOutAsk,
  sweep,
  swing,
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
    "# tests/game/emotes-client.test.mjs SKIPPED: no Playwright Chromium (npx playwright install chromium)",
  );
const browserTest = available ? test : test.skip;

// The emotes' sounds (and animations) are not in git: they live in the site bucket
// and a checkout pulls them for local play (tools/emotes.mjs pull). Say so plainly
// rather than time out waiting for a sound that was never here.
const SOUNDS = JSON.parse(
  fs.readFileSync("public/art/emotes/sound-index.json", "utf8"),
);
const soundsHere = () =>
  Object.values(SOUNDS.emotes).every((e) =>
    fs.existsSync(`public/art/emotes/${e.asset}`),
  );

let env, rooms;
before(async () => {
  if (!available) return;
  assert.ok(
    soundsHere(),
    "the emote sounds are not in this checkout: node tools/emotes.mjs pull",
  );
  rooms = await startPitchServer({ badges: true });
  env = await serve({ build: true, api: rooms.httpUrl });
});
after(async () => {
  if (env) await env.close();
  if (rooms) await rooms.close();
});

const over = () =>
  `nohowto=1&social=emotes&pitchserver=${encodeURIComponent(rooms.url)}`;

async function newPage(name) {
  const ctx = await env.browser.newContext(VIEWPORTS.desktop);
  await played(ctx);
  await ctx.addInitScript((n) => {
    localStorage.setItem("kubb:name", JSON.stringify(n));
    localStorage.setItem("kubb:howtoSeen", "true");
  }, name);
  const page = await ctx.newPage();
  page.errors = [];
  page.on("console", (m) => {
    if (m.type() === "error" && !signedOutAsk(m)) page.errors.push(m.text());
  });
  page.on("pageerror", (e) => page.errors.push(e.message));
  // what the page fetched of the emotes' sounds: path -> [status, content type]
  page.sounds = new Map();
  page.on("response", (r) => {
    const path = new URL(r.url()).pathname;
    if (/^\/art\/emotes\/(sound-index\.json|sounds\/)/.test(path))
      page.sounds.set(path, [r.status(), r.headers()["content-type"] ?? ""]);
  });
  return page;
}

// A test account's address (the reserved example domain; none written in this repo)
const testAddress = (local) => [local, "example.com"].join("@");

// Signed in through the local api (its mail kept in rooms.mails), with a profile
async function signIn(page, local, name) {
  // Sign in through this context's request client before its first navigation.
  // A guest Settings lookup in flight can clear the newly issued cookie.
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

async function openPitch(page, code, query = "") {
  await page.goto(`${env.base}/p/${code}?${over()}${query}`);
  await page.waitForSelector("body[data-ready='1']", { timeout: 30000 });
  await page.waitForFunction(
    () => window.__kubb.pitch?.state().status === "open",
    null,
    { timeout: 30000 },
  );
}

const inMatch = (page) =>
  page.waitForFunction(
    () => window.__kubb.pitch?.state().mode === "match",
    null,
    {
      timeout: 30000,
    },
  );

// The emote shown at a place: its id, or null while the place is empty
const shownAt = (page, place) =>
  page.evaluate((p) => {
    const el = document.querySelector(`[data-test=emote-${p}]`);
    return el && !el.hidden ? el.dataset.emote : null;
  }, place);

const waitShown = (page, place, id) =>
  page.waitForFunction(
    ([p, want]) => {
      const el = document.querySelector(`[data-test=emote-${p}]`);
      return !!el && !el.hidden && el.dataset.emote === want;
    },
    [place, id],
    { timeout: 10000, polling: 50 },
  );

async function sendEmote(page, id) {
  await page.click("[data-test=emote-button]", { timeout: 15000 });
  await page.waitForSelector("[data-test=emote-picker]");
  await page.click(`[data-test=emote-picker] [data-emote="${id}"]`);
}

// One baton thrown by the player whose throw it is (tests/game/observer.test.mjs)
async function throwOnce(page) {
  await page.waitForFunction(
    () => {
      const g = window.__kubb.game;
      return g.phase === "aim" && g.need?.kind === "throw" && g.mayAct();
    },
    null,
    { timeout: 30000 },
  );
  const p = await page.evaluate(() => window.__kubb.game.out.aim.plan);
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

// `who` resigns `side` on its own turn and every page reaches the winner card
async function resign(who, side, pages) {
  await who.waitForFunction(() => window.__kubb.game.mayAct(), null, {
    timeout: 30000,
  });
  await who.evaluate(() => {
    const g = window.__kubb.game;
    if (g.phase === "play") g.skip();
  });
  await who.waitForFunction(() => window.__kubb.game.phase !== "play", null, {
    timeout: 30000,
  });
  await who.evaluate((s) => window.__kubb.game.resign(s), side);
  for (const p of pages)
    await p.waitForSelector("[data-test=winner]", { timeout: 30000 });
}

browserTest(
  "two players and a watcher send emotes; everyone sees them at their places",
  { timeout: 150000 },
  async () => {
    const code = makePitchCode();
    const a = await newPage("Bold Birch");
    const b = await newPage("Brave Ash");
    const w = await newPage("Calm Elm");
    const g = await newPage("Quiet Oak");
    try {
      await Promise.all([
        signIn(a, "emotes-a", "Ada Birch"),
        signIn(b, "emotes-b", "Bo Ashby"),
        signIn(w, "emotes-w", "Wes Elmer"),
      ]);
      await openPitch(a, code);
      await a.waitForSelector("[data-test=lobby]");
      await a.click("[data-test=join-A]");
      await openPitch(b, code);
      await b.click("[data-test=join-B]");
      await a.waitForSelector("[data-test=lobby-start]:not([disabled])");
      await a.click("[data-test=lobby-start]");
      await Promise.all([inMatch(a), inMatch(b)]);
      await openPitch(w, code, "&observe=1");
      await openPitch(g, code, "&observe=1");
      await Promise.all([inMatch(w), inMatch(g)]);

      // revision 3 joins that carry emotes: 1 (PROTOCOL.md section 4)
      for (const p of [a, b, w])
        assert.equal(await p.evaluate(() => window.__kubb.pitch.room.rev), 3);

      // the Holler is gone with emotes on; a guest has no Emotes button
      for (const p of [a, b, w, g])
        assert.equal(await p.locator("[data-test=shout]").isVisible(), false);
      await w.waitForSelector("[data-test=emote-button]", { state: "visible" });
      assert.equal(
        await g.locator("[data-test=emote-button]").isVisible(),
        false,
      );

      // B (not throwing): the quick eight are the free eight, the rest empty
      await sendEmote(b, "crown-tip");
      assert.equal(
        await shownAt(b, "near"),
        "crown-tip",
        "the sender's, at once",
      );
      assert.match(
        (await b.getAttribute("[data-test=emote-button]", "class")) ?? "",
        /resting/,
      );
      await waitShown(a, "far", "crown-tip");
      // the sender's sound is on: the index and the emote's WAV came, and it decoded
      await b.waitForFunction(
        () => window.__kubb.pitch.emotePlaces?.sounds?.decoded.size > 0,
        null,
        { timeout: 15000 },
      );
      assert.equal(b.sounds.get("/art/emotes/sound-index.json")?.[0], 200);
      const wav = [...b.sounds].find(([p]) =>
        /^\/art\/emotes\/sounds\/crown-tip\.[0-9a-f]{12}\.wav$/.test(p),
      );
      assert.ok(wav, "crown-tip's sound fetched");
      assert.equal(wav[1][0], 200);
      assert.match(wav[1][1], /audio\/wav/);
      // a watcher sees each team's on its own side of the pitch, never the crowd's
      const nearW = await w.evaluate(() => window.__kubb.pitch.nearSide());
      await waitShown(w, nearW === "B" ? "near" : "far", "crown-tip");
      await waitShown(g, nearW === "B" ? "near" : "far", "crown-tip");
      assert.match(
        await a.textContent("[data-test=emote-far] .emote-who"),
        /Bo Ashby/i,
      );

      // the watcher's: with the crowd for everyone else, and on its own screen at
      // once. This pitch server takes no crowd hollers (CROWD_HOLLERS off, as
      // deployed): a watcher's emotes go regardless. (This took over from observer
      // test's "the crowd hollers", gone with the Holler.)
      await sendEmote(w, "pitch-wave");
      assert.equal(await shownAt(w, "crowd"), "pitch-wave");
      // one in 2 s: the resting button opens no picker (force: it says it is
      // disabled, and a tap on it must still do nothing)
      await w.click("[data-test=emote-button]", { force: true });
      assert.equal(await w.locator("[data-test=emote-picker]").count(), 0);
      for (const p of [a, b, g]) await waitShown(p, "crowd", "pitch-wave");
      assert.match(
        await b.textContent("[data-test=emote-crowd] .emote-who"),
        /Wes Elmer/i,
      );

      // A, during its own aim: the button stays, and a tap on it or the picker
      // neither starts, moves nor releases the throw, nor freezes the aim
      await a.waitForFunction(
        () => {
          const g = window.__kubb.game;
          return g.phase === "aim" && g.need?.kind === "throw" && g.mayAct();
        },
        null,
        { timeout: 30000 },
      );
      await a.waitForSelector("[data-test=emote-button]", {
        state: "visible",
      });
      const aimBefore = await aimState(a);
      await sendEmote(a, "ready");
      assert.deepEqual(await aimState(a), aimBefore, "the aim is untouched");
      await waitShown(b, "far", "ready");
      await waitShown(w, nearW === "A" ? "near" : "far", "ready");
      assert.equal(
        await a.evaluate(
          () => !!document.elementFromPoint(640, 600)?.closest(".emote-places"),
        ),
        false,
        "the places never take a touch",
      );
      await throwOnce(a);

      // between games: on the end card a member sends, and the others see it at
      // the sender's place (PROTOCOL.md: the server relays it, tallied, not kept)
      await resign(a, "A", [a, b, w, g]);
      await b.waitForSelector("[data-test=emote-button]", { state: "visible" });
      await sendEmote(b, "pitch-wave");
      assert.equal(await shownAt(b, "near"), "pitch-wave");
      await waitShown(a, "far", "pitch-wave");
      await waitShown(g, nearW === "B" ? "near" : "far", "pitch-wave");
      assert.equal(
        await g.locator("[data-test=emote-button]").isVisible(),
        false,
        "still no button for a guest",
      );

      for (const p of [a, b, w, g]) assert.deepEqual(p.errors, []);
    } finally {
      await Promise.all(
        [a, b, w, g].map((p) =>
          p
            .context()
            .close()
            .catch(() => {}),
        ),
      );
    }
  },
);
