// The pitch link's welcome (the Throwing Wood 1.0 design, "Pitch link welcome";
// src/ui/welcome.js) in a real browser on the local pitch server: a device that has
// never played sees one card before the lobby, naming who invited it, with two
// sentences on kubb, its generated name and SHUFFLE, JOIN THE GAME and the quiet JUST
// WATCH and HOW TO THROW; a device that has played, and the host who made the pitch,
// go straight to the lobby. Skipped with a notice when Playwright's Chromium is not
// installed.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
import { drawnPicture, serve, VIEWPORTS, sit, youCard } from "./browser.mjs";
import { startPitchServer } from "../../tools/pitch-dev.mjs";
import { makePitchCode } from "../../src/net/pitch-client.js";
import { WELCOME_WORDS } from "../../src/ui/welcome.js";

let available = false;
try {
  available = fs.existsSync(chromium.executablePath());
} catch {
  available = false;
}
if (!available)
  console.log(
    "# tests/game/welcome-client.test.mjs SKIPPED: no Playwright Chromium (npx playwright install chromium)",
  );
const browserTest = available ? test : test.skip;

let env, rooms;
before(async () => {
  if (!available) return;
  rooms = await startPitchServer();
  env = await serve({ build: true });
});
after(async () => {
  if (env) await env.close();
  if (rooms) await rooms.close();
});

// A page on the pitch, with these prefs kept on the device before it loads.
async function arrive(code, prefs, kind = "desktop") {
  const ctx = await env.browser.newContext(VIEWPORTS[kind]);
  await ctx.addInitScript((prefs) => {
    for (const [k, v] of Object.entries(prefs))
      localStorage.setItem(`kubb:${k}`, JSON.stringify(v));
  }, prefs);
  const page = await ctx.newPage();
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  await page.goto(
    `${env.base}/p/${code}?pitchserver=${encodeURIComponent(rooms.url)}&api=${encodeURIComponent(rooms.apiUrl)}`,
  );
  await page.waitForSelector("body[data-ready='1']", { timeout: 30000 });
  return page;
}
// The pitch's members as the server has them: [role, connected], sorted.
const members = (code) =>
  [...rooms.pitch(code).members.values()]
    .map((m) => [m.role, Boolean(m.conn)])
    .sort();
const visible = (page, t) => page.isVisible(`[data-test=${t}]`);
const text = (page, t) => page.textContent(`[data-test=${t}]`);

browserTest(
  "a device new to the game: the welcome first, naming the host; JOIN THE GAME is the lobby",
  async () => {
    const code = makePitchCode();
    // the host made the pitch, and has played before
    const host = await arrive(code, {
      name: "Cheerful Cedar",
      throwsMade: 4,
      howtoSeen: true,
    });
    const guest = await arrive(code, {}, "portrait");
    try {
      await host.waitForSelector("[data-test=lobby]");
      assert.equal(await visible(host, "welcome"), false);

      await guest.waitForSelector("[data-test=welcome]");
      assert.equal(await visible(guest, "lobby"), false, "before the lobby");
      // the pitch first (the Join board): its scene's picture, its name and line,
      // then "Jump in as a guest?" over the name the game picked
      await guest.waitForFunction(
        () =>
          /^Park/.test(
            document.querySelector("[data-test=welcome-pitch-line]")
              ?.textContent ?? "",
          ),
        null,
        { timeout: 10000 },
      );
      assert.equal(await text(guest, "welcome-title"), WELCOME_WORDS.title);
      assert.equal(await visible(guest, "welcome-scene"), true);
      // the scene's own picture (src/ui/scene-picture.js), drawn
      await guest.waitForFunction(
        drawnPicture,
        "[data-test=welcome-scene] .scene-pic",
      );
      // the auto how-to waits: the card offers it
      assert.equal(await visible(guest, "howto"), false);
      // their generated name, nothing typed
      const rolled = await text(guest, "welcome-name-text");
      assert.equal(
        await guest.evaluate(
          (n) => window.__kubb.game.names.valid("player", n).ok,
          rolled,
        ),
        true,
      );
      assert.equal(
        await text(guest, "welcome-name-note"),
        WELCOME_WORDS.picked,
      );
      assert.equal(await guest.locator("[data-test=welcome] input").count(), 0);
      const picked = rolled;
      // the buttons: PLAY AS GUEST the one go, JUST WATCH and HOW TO THROW quiet,
      // each at least 44 px tall to a finger
      const kinds = await guest.$$eval("[data-test=welcome] .btn", (bs) =>
        bs.map((b) => ({
          t: b.dataset.test,
          go: b.classList.contains("go"),
          quiet: b.classList.contains("quiet"),
          h: b.getBoundingClientRect().height,
        })),
      );
      assert.deepEqual(
        kinds.filter((k) => k.go).map((k) => k.t),
        ["welcome-join"],
      );
      for (const t of ["welcome-watch", "welcome-howto"])
        assert.ok(kinds.find((k) => k.t === t).quiet, t);
      assert.ok(
        kinds.every((k) => k.h >= 44),
        JSON.stringify(kinds),
      );
      // HOW TO THROW, and back to the welcome
      await guest.click("[data-test=welcome-howto]");
      await guest.waitForSelector("[data-test=howto]");
      await guest.click("[data-test=howto-close]");
      await guest.waitForSelector("[data-test=welcome]");
      // JOIN THE GAME: the lobby, under the name picked; the host sees it
      await guest.click("[data-test=welcome-join]");
      await guest.waitForSelector("[data-test=lobby]");
      assert.equal(await visible(guest, "welcome"), false);
      await youCard(guest);
      assert.equal(await text(guest, "lobby-you-name"), picked);
      await guest.keyboard.press("Escape");
      await sit(guest, "B");
      await host.waitForFunction(
        (n) =>
          [
            ...document.querySelectorAll(
              "[data-test=team-B] [data-test=player-name]",
            ),
          ].some((e) => e.textContent === n),
        picked,
        { timeout: 10000 },
      );
      // one visitor, one member: the player that joined behind the welcome is the one
      // that took the side
      assert.deepEqual(members(code), [
        ["player", true],
        ["player", true],
      ]);
      assert.deepEqual([...host.errors, ...guest.errors], []);
    } finally {
      await host.context().close();
      await guest.context().close();
    }
  },
);

browserTest(
  "a device that has played goes straight to the lobby; so does a new host; JUST WATCH watches",
  async () => {
    const code = makePitchCode();
    // a host new to the game made this pitch: no welcome for them
    const host = await arrive(code, { name: "Cheerful Cedar" });
    const back = await arrive(code, { name: "Plucky Plum", throwsMade: 2 });
    const fresh = await arrive(code, {});
    try {
      await host.waitForSelector("[data-test=lobby]");
      assert.equal(await visible(host, "welcome"), false, "the host");
      await back.waitForSelector("[data-test=lobby]");
      assert.equal(await visible(back, "welcome"), false, "a returning device");
      // JUST WATCH: the same link as an observer
      await fresh.waitForSelector("[data-test=welcome]");
      await fresh.click("[data-test=welcome-watch]");
      await fresh.waitForURL(/[?&]observe=1/);
      await fresh.waitForSelector("body[data-ready='1']");
      assert.equal(
        await fresh.evaluate(() => window.__kubb.pitch?.observe),
        true,
      );
      // QA play-through 2026-12-02: the player member that joined behind the welcome
      // stayed on, away, beside the observer ("Plucky Poplar, Plucky Poplar II"). It
      // leaves first: the pitch has the host, the returning player and one observer,
      // all connected, and the host's Watching line names the visitor once.
      await fresh.waitForFunction(
        () => window.__kubb.pitch?.state().status === "open",
        null,
        { timeout: 10000 },
      );
      assert.deepEqual(members(code), [
        ["observer", true],
        ["player", true],
        ["player", true],
      ]);
      const watcher = await fresh.evaluate(() => window.__kubb.game.playerName);
      await host.waitForFunction(
        (n) =>
          document
            .querySelector("[data-test=watchers]")
            ?.textContent.includes(n),
        watcher,
        { timeout: 10000 },
      );
      const line = await text(host, "watchers");
      assert.equal(line.split(watcher).length - 1, 1, line);
      assert.ok(!line.includes(`${watcher} II`), line);
      // and back: JOIN THIS PITCH leaves the observer member before joining as a player
      await fresh.evaluate(() => window.__kubb.pitch.joinPitch());
      await fresh.waitForURL((u) => !u.searchParams.has("observe"));
      await fresh.waitForSelector("body[data-ready='1']");
      await fresh.waitForFunction(
        () => window.__kubb.pitch?.state().status === "open",
        null,
        { timeout: 10000 },
      );
      assert.deepEqual(members(code), [
        ["player", true],
        ["player", true],
        ["player", true],
      ]);
      assert.deepEqual([...host.errors, ...back.errors], []);
    } finally {
      await host.context().close();
      await back.context().close();
      await fresh.context().close();
    }
  },
);

// Join with a code (web 1.91.0, Pick a pitch's one field): the whole code as the host
// read it out, or a pasted link, opens that pitch. A code read out is searched as a name
// first and joins when no pitch is called that.
browserTest(
  "Pick a pitch's field: the whole code read out, or a pasted link, opens the pitch",
  async () => {
    const code = makePitchCode();
    const host = await arrive(code, {
      name: "Cheerful Cedar",
      throwsMade: 4,
      howtoSeen: true,
    });
    const ctx = await env.browser.newContext(VIEWPORTS.portrait);
    await ctx.addInitScript(() => {
      localStorage.setItem("kubb:throwsMade", "4");
      localStorage.setItem("kubb:howtoSeen", "true");
    });
    const page = await ctx.newPage();
    page.errors = [];
    page.on("pageerror", (e) => page.errors.push(e.message));
    // the list (GET /api/pitches/list) finds no pitch by those words
    await page.route("**/api/pitches/list**", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ pitches: [], next: null, total: 0 }),
      }),
    );
    const home = `${env.base}/play/?pitchserver=${encodeURIComponent(rooms.url)}&api=${encodeURIComponent(rooms.apiUrl)}#pitches`;
    try {
      await host.waitForSelector("[data-test=lobby]");
      // a pasted link: straight there
      await page.goto(home);
      // The first visit opens a modal over the field. Enter belongs to
      // the intro until it closes.
      await page.locator("dialog.opening").waitFor({ state: "detached" });
      await page.fill(
        "[data-test=pick-field]",
        `Come throw! https://play.throwingwood.com/p/${code}`,
      );
      await page.press("[data-test=pick-field]", "Enter");
      await page.waitForURL((u) => u.pathname === `/p/${code}`);
      // the whole code read out, in fours
      await page.goto(home);
      const spoken = code.toUpperCase().replace(/(.{4})(?=.)/g, "$1 ");
      await page.fill("[data-test=pick-field]", spoken);
      await page.press("[data-test=pick-field]", "Enter");
      await page.waitForURL((u) => u.pathname === `/p/${code}`);
      await page.waitForSelector("[data-test=lobby]", { timeout: 30000 });
      await page.waitForFunction(
        () => window.__kubb.pitch?.state().status === "open",
      );
      assert.deepEqual(page.errors, []);
    } finally {
      await host.context().close();
      await ctx.close();
    }
  },
);
