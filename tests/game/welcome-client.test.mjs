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
import { serve, VIEWPORTS } from "./browser.mjs";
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
      // the pitch first (2.1.2, the Arriving board): its scene and name, then who
      // invited them, once the pitch says (the title is the pitch's name when it has
      // one, else who invited them)
      await guest.waitForFunction(
        ([invited, asked]) =>
          document.querySelector("[data-test=welcome-title]")?.textContent ===
            invited ||
          document.querySelector("[data-test=welcome-asked]")?.textContent ===
            asked,
        [
          WELCOME_WORDS.invited("Cheerful Cedar"),
          WELCOME_WORDS.asked("Cheerful Cedar"),
        ],
        { timeout: 10000 },
      );
      assert.equal(
        await text(guest, "welcome-kicker"),
        "YOU'RE INVITED · PARK",
      );
      assert.equal(await visible(guest, "welcome-scene"), true);
      await guest.waitForFunction(() =>
        [...document.querySelectorAll("[data-test=welcome-scene] canvas")].some(
          (c) => {
            const d = c
              .getContext("2d")
              .getImageData(0, 0, c.width, c.height).data;
            for (let i = 3; i < d.length; i += 4) if (d[i]) return true;
            return false;
          },
        ),
      );
      const card = await text(guest, "welcome");
      assert.ok(card.includes(WELCOME_WORDS.kubb), "two sentences on kubb");
      // the auto how-to waits: the card offers it
      assert.equal(await visible(guest, "howto"), false);
      // their generated name (no steppers, no KEEP, no CHANGE)
      const rolled = await text(guest, "welcome-name-text");
      assert.equal(
        await guest.evaluate(
          (n) => window.__kubb.game.names.valid("player", n).ok,
          rolled,
        ),
        true,
      );
      assert.equal(
        await guest.textContent("[data-test=welcome-you] .you-caption"),
        "You'll play as",
      );
      assert.equal(
        await guest.locator("[data-test=welcome] [data-test*=prev]").count(),
        0,
      );
      // no CHANGE here: a guest changes their name in Settings (Jamie, 2026-12-10)
      assert.equal(
        await guest.locator("[data-test=welcome-name-change]").count(),
        0,
      );
      assert.equal(
        await guest.textContent("[data-test=welcome-name-note]"),
        "Change your name in Settings.",
      );
      // SETTINGS opens Settings over the card; DONE comes back to it
      await guest.click("[data-test=welcome-name-settings]");
      await guest.waitForSelector("[data-test=settings-done]");
      await guest.click("[data-test=settings-done]");
      await guest.waitForSelector("[data-test=settings]", {
        state: "detached",
      });
      assert.equal(await visible(guest, "welcome"), true);
      const picked = rolled;
      // the buttons: JOIN THE GAME the one go, JUST WATCH and HOW TO THROW quiet,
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
      assert.equal(await text(guest, "lobby-name-text"), picked);
      await guest.click("[data-test=join-B]");
      await host.waitForFunction(
        (n) =>
          [
            ...document.querySelectorAll("[data-test=team-B] .member-name"),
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

// Join with a code (2.1.2, the Arriving board): the home's JOIN WITH A CODE takes the
// whole code as the host read it out, or a pasted link, and opens that pitch; a code
// that cannot be one says so under the field and keeps the letters.
browserTest(
  "JOIN WITH A CODE: the whole code read out, or a pasted link, opens the pitch",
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
    try {
      await host.waitForSelector("[data-test=lobby]");
      await page.goto(
        `${env.base}/play/?pitchserver=${encodeURIComponent(rooms.url)}&api=${encodeURIComponent(rooms.apiUrl)}#online`,
      );
      await page.waitForSelector("[data-test=home-join-code]:not([hidden])", {
        timeout: 30000,
      });
      await page.click("[data-test=home-join-code]");
      await page.waitForSelector("[data-test=join-code]");
      assert.equal(
        await page.evaluate(() => document.activeElement?.dataset.test),
        "join-code-field",
      );
      // not a code: said under the field, the letters kept, JOIN off
      await page.fill("[data-test=join-code-field]", "hello there");
      await page.locator("[data-test=join-code-field]").blur();
      assert.match(
        await page.textContent("[data-test=join-code-said]"),
        /^No pitch with that code/,
      );
      assert.equal(
        await page.inputValue("[data-test=join-code-field]"),
        "hello there",
      );
      assert.equal(await page.isDisabled("[data-test=join-code-go]"), true);
      // a pasted link: the pitch shown as soon as it reads as one
      await page.fill(
        "[data-test=join-code-field]",
        `Come throw! https://play.throwingwood.com/p/${code}`,
      );
      assert.equal(
        await page.textContent("[data-test=join-code-said]"),
        `Pitch ${code.toUpperCase()}`,
      );
      // the whole code read out, in fours: JOIN opens it
      const spoken = code.toUpperCase().replace(/(.{4})(?=.)/g, "$1 ");
      await page.fill("[data-test=join-code-field]", spoken);
      await page.click("[data-test=join-code-go]");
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
