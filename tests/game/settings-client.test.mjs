// The settings in a real browser, where each lives by its scope (docs/CLIENT.md
// "Settings"): the device's (your name, a generated one picked in the name row; the
// meter and its side, the sound; no level of your own since engine 0.13, though a
// stored one is kept)
// in one place, MENU in every mode and the /settings/ page from the web game's page;
// a match's options on the solo card, the practice MENU and the lobby, nowhere else;
// the part-way raising on the raise panel and MENU's Raising row. The 1.0 design: the
// name row is the name and SHUFFLE (no KEEP, no pickers), with a stepper per word in
// Settings only; every two to four way choice is a segmented bar, one Tab stop with
// the arrow keys inside. Skipped with a notice when Playwright's Chromium is not
// installed.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
import {
  serve,
  open,
  VIEWPORTS,
  SOCIAL_OFF,
  socialOff,
  pickScene,
  sit,
  youCard,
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
    "# tests/game/settings-client.test.mjs SKIPPED: no Playwright Chromium (npx playwright install chromium)",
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

const has = (page, name) =>
  page.locator(`[data-test=${name}]`).count().then(Boolean);
const pref = (page, k) =>
  page.evaluate((k) => JSON.parse(localStorage.getItem(`kubb:${k}`)), k);
const pick = (page, row, value) =>
  page.click(`[data-test=${row}] [data-value="${value}"]`);

const text = (page, t) => page.textContent(`[data-test=${t}]`);
const visible = (page, t) => page.locator(`[data-test=${t}]`).isVisible();
// Settings' SHUFFLE: a new made name; returns it
async function shuffleName(page, before) {
  await page.click("[data-test=settings-name-shuffle]");
  await page.waitForFunction(
    (n) =>
      document.querySelector("[data-test=settings-name-text]")?.textContent !==
      n,
    before,
  );
  return text(page, "settings-name-text");
}
// MENU, then its SETTINGS: the device's rows
async function openSettings(page) {
  await page.click("[data-test=menu]");
  await page.click("[data-test=menu-settings]");
  await page.waitForSelector(
    "[data-test=settings] [data-test=settings-name-row]",
  );
}
const valid = (page, name) =>
  page.evaluate(
    (n) =>
      window.__kubb.names?.valid("player", n).ok ??
      window.__kubb.game.names.valid("player", n).ok,
    name,
  );

browserTest(
  "/settings/ from the landing page: a typed name from before is replaced; the rows are kept for the game",
  async () => {
    // a device from before: a typed name, and the level only on its solo card
    const ctx = await env.browser.newContext(VIEWPORTS.desktop);
    // the switch-off path: Settings' steppers (above)
    await socialOff(ctx);
    await ctx.addInitScript(() => {
      if (!localStorage.getItem("kubb:solo")) {
        localStorage.setItem("kubb:name", JSON.stringify("Aspen"));
        localStorage.setItem(
          "kubb:solo",
          JSON.stringify({ name: "Aspen", level: "pro", wind: "light" }),
        );
      }
    });
    const page = await ctx.newPage();
    page.errors = [];
    page.on("pageerror", (e) => page.errors.push(e.message));
    try {
      await page.goto(env.base + "/");
      await page.click('a[href="/settings/"]');
      await page.waitForSelector("[data-test=settings-name-row]");
      // the typed name is never shown: a generated one stands in its place
      const shown = await text(page, "settings-name-text");
      assert.notEqual(shown, "Aspen");
      assert.equal(await valid(page, shown), true);
      assert.equal(await pref(page, "name"), shown);
      assert.equal(
        await page.locator("[data-test=settings] input").count(),
        0,
        "no text field anywhere",
      );
      // no match option here, and no level of your own (engine 0.13: one meter)
      for (const t of [
        "menu-surface",
        "menu-scene",
        "menu-raise",
        "menu-level",
      ])
        assert.equal(await has(page, t), false, t);
      // SHUFFLE spins another made name (the Settings board)
      const before = await text(page, "settings-name-text");
      const picked = await shuffleName(page, before);
      assert.equal(await valid(page, picked), true, picked);
      assert.equal(await pref(page, "name"), picked);
      await pick(page, "menu-side", "left");
      await pick(page, "mute", "off");
      await page.click("[data-test=settings-done]");
      // DONE goes HOME, the landing page's #play
      await page.waitForURL(/\/#play$/);

      // the game reads them as Settings left them
      await page.goto(env.base + "/practice/?nohowto=1");
      await page.waitForSelector("body[data-ready='1']");
      const g = await page.evaluate(() => {
        const { game, sound } = window.__kubb;
        return {
          name: game.playerName,
          level: game.level,
          side: game.meterSide,
          muted: sound.muted,
        };
      });
      assert.deepEqual(g, {
        name: picked,
        // the older choice is kept, never reset, though nothing sets it now
        level: "pro",
        side: "left",
        muted: true,
      });
      assert.deepEqual(page.errors, []);
    } finally {
      await page.context().close();
    }
  },
);

browserTest(
  "the first run rolls a name; Settings shows it by the guest's face with SHUFFLE, which spins another, by keyboard",
  async () => {
    const page = await open(env, "/settings/", "desktop", { prefs: {} });
    try {
      await page.waitForSelector("[data-test=settings-name-row]");
      const first = await text(page, "settings-name-text");
      assert.equal(await valid(page, first), true, first);
      assert.equal(await pref(page, "name"), first, "rolled and kept");
      // the 3.0 polish's Settings board: no word pickers, no text field, no picker
      // sheet; the name, the face it plays with and SHUFFLE
      for (const sel of ["input", "select", ".name-word", ".name-suggest"])
        assert.equal(
          await page.locator(`[data-test=settings-name-row] ${sel}`).count(),
          0,
          `no ${sel}`,
        );
      assert.equal(
        await page.textContent("[data-test=settings-name-shuffle]"),
        "SHUFFLE",
      );
      assert.ok(await page.$("[data-test=settings-name-row] .you-face"));
      await page.focus("[data-test=settings-name-shuffle]");
      await page.keyboard.press("Enter");
      await page.waitForFunction(
        (n) =>
          document.querySelector("[data-test=settings-name-text]")
            ?.textContent !== n,
        first,
      );
      const next = await text(page, "settings-name-text");
      assert.equal(await valid(page, next), true, next);
      assert.equal(await pref(page, "name"), next);
      // SHUFFLE is at least 44 px tall to a finger
      const b = await page
        .locator("[data-test=settings-name-shuffle]")
        .boundingBox();
      assert.ok(b.height >= 44, JSON.stringify(b));
      assert.deepEqual(page.errors, []);
    } finally {
      await page.context().close();
    }
  },
);

browserTest(
  "a segmented bar is one Tab stop: the arrow keys move the choice inside it, Home and End too",
  async () => {
    const page = await open(env, "/settings/", "desktop", {
      prefs: { name: "Brave Birch" },
    });
    try {
      await page.waitForSelector("[data-test=menu-throw] .seg");
      const bar = "[data-test=menu-throw] .seg";
      assert.equal(await page.getAttribute(bar, "role"), "radiogroup");
      assert.equal(await page.getAttribute(bar, "aria-label"), "Throw");
      // the chosen part alone takes Tab; the others are out of the Tab order
      const tabs = await page.$$eval(`${bar} .seg-btn`, (bs) =>
        bs.map((b) => [
          b.dataset.value,
          b.tabIndex,
          b.getAttribute("aria-checked"),
        ]),
      );
      assert.deepEqual(tabs, [
        ["easy", -1, "false"],
        ["standard", 0, "true"],
        ["hard", -1, "false"],
      ]);
      // the bar after it is one Tab stop away: Shift+Tab from it lands on the chosen part
      await page.focus("[data-test=menu-side] .seg-btn[aria-checked=true]");
      await page.keyboard.press("Shift+Tab");
      assert.equal(
        await page.evaluate(() => document.activeElement.dataset.value),
        "standard",
      );
      // the arrow keys pick, and the focus follows the choice (the rows are drawn
      // again after a pick)
      await page.keyboard.press("ArrowRight");
      assert.equal(await pref(page, "throw"), "hard");
      assert.equal(
        await page
          .evaluate(() => [
            document.activeElement.dataset.value,
            document.activeElement.getAttribute("aria-checked"),
          ])
          .then((v) => v.join()),
        "hard,true",
      );
      await page.keyboard.press("ArrowRight"); // round to the first
      assert.equal(await pref(page, "throw"), "easy");
      await page.keyboard.press("End");
      assert.equal(await pref(page, "throw"), "hard");
      await page.keyboard.press("Home");
      assert.equal(await pref(page, "throw"), "easy");
      await page.keyboard.press("ArrowLeft");
      assert.equal(await pref(page, "throw"), "hard");
      await page.keyboard.press("Tab");
      assert.notEqual(
        await page.evaluate(() =>
          document.activeElement.closest("[data-test=menu-throw]") ? 1 : 0,
        ),
        1,
        "Tab leaves the bar",
      );
      // the chosen part is ink with paper type; the focus ring is 3 px of ink, 2 px off
      const look = await page.$eval(`${bar} [aria-checked=true]`, (b) => {
        const c = getComputedStyle(b);
        return [c.backgroundColor, c.color];
      });
      assert.deepEqual(look, ["rgb(22, 19, 15)", "rgb(247, 240, 222)"]);
      await page.focus(`${bar} [aria-checked=true]`);
      await page.keyboard.press("ArrowRight");
      const ring = await page.$eval(bar, (el) => {
        const c = getComputedStyle(el);
        return [
          c.outlineStyle,
          c.outlineWidth,
          c.outlineOffset,
          c.outlineColor,
        ];
      });
      assert.deepEqual(ring, ["solid", "3px", "2px", "rgb(22, 19, 15)"]);
      assert.deepEqual(page.errors, []);
    } finally {
      await page.context().close();
    }
  },
);

browserTest(
  "MENU: the grid, Settings with the device's rows and DONE, the practice pitch's options in practice only, Raising in a match by hand",
  async () => {
    const prefs = { name: "Brave Birch", howtoSeen: true, throwsMade: 3 };
    const practice = await open(env, "/practice/?nohowto=1", "desktop", {
      prefs,
    });
    const solo = await open(
      env,
      `/p/abcdefgh?solo=1&nohowto=1&pitchserver=${encodeURIComponent(rooms.url)}&api=${encodeURIComponent(rooms.apiUrl)}`,
      "desktop",
      {
        prefs,
      },
    );
    try {
      // MENU is a word in the header's plate
      assert.equal(
        await practice.locator("[data-test=rail] [data-test=menu]").count(),
        1,
      );
      await practice.click("[data-test=menu]");
      for (const t of ["menu-settings", "menu-howto", "menu-scene"])
        assert.ok(await has(practice, t), `practice MENU has ${t}`);
      // no Surface row in any scene (engine 1.10.0: a scene, its surface and its
      // set are one unit), Black & White included: it plays grass
      assert.equal(await has(practice, "menu-surface"), false);
      await pickScene(
        practice,
        "menu-scene-plate-change",
        "menu-scene-picker",
        "bw",
      );
      await practice.waitForFunction(
        () => window.__kubb.game.viewData?.scene === "bw",
      );
      assert.equal(await has(practice, "menu-surface"), false);
      assert.equal(
        await practice.evaluate(() => window.__kubb.game.viewData.surface),
        "grass",
      );
      await pickScene(
        practice,
        "menu-scene-plate-change",
        "menu-scene-picker",
        "day",
      );
      // practice has no match: no score sheet, no Raising, no RESIGN
      for (const t of [
        "menu-sheet",
        "menu-raising",
        "menu-resign",
        "menu-level",
      ])
        assert.equal(
          await has(practice, t),
          false,
          `practice MENU has no ${t}`,
        );
      assert.equal(
        await practice.textContent("[data-test=menu-back]"),
        "BACK TO THE PITCH",
      );
      await practice.click("[data-test=menu-settings]");
      for (const t of ["settings-name-row", "menu-side", "mute"])
        assert.ok(await has(practice, t), `Settings has ${t}`);
      assert.equal(
        await practice.textContent("[data-test=settings-name-text]"),
        "Brave Birch",
      );
      // DONE, at the bottom right, back to the menu; Escape closes the menu
      await practice.click("[data-test=settings-done]");
      assert.equal(await has(practice, "settings"), false);
      assert.ok(await practice.isVisible("[data-test=menu-card]"));
      await practice.keyboard.press("Escape");
      assert.equal(await has(practice, "menu-card"), false);

      await solo.waitForSelector("[data-test=options]");
      await solo.click("[data-test=start]");
      await solo.waitForFunction(() => window.__kubb.game.mode === "match");
      await solo.click("[data-test=menu]");
      // BACK TO THE PITCH, then the rows in their order, Raising, RESIGN, HOME (the
      // MMenu board)
      const grid = await solo.$$eval(
        "[data-test=menu-card] .menu-grid .btn",
        (bs) => bs.map((b) => b.textContent),
      );
      assert.deepEqual(grid.slice(0, 3), [
        "Settings",
        "Score sheet",
        "How to throw",
      ]);
      assert.ok(await has(solo, "menu-raising"), "a match raising by hand");
      assert.equal(
        await solo.textContent("[data-test=menu-back]"),
        "BACK TO THE PITCH",
      );
      assert.ok(await has(solo, "menu-resign"));
      assert.ok(await has(solo, "menu-home"));
      for (const t of [
        "menu-surface",
        "menu-scene",
        "menu-level",
        "settings-name-row",
      ])
        assert.equal(await has(solo, t), false, `match MENU has no ${t}`);
      // Raising: Automatic hands every raise to the engine, as REST OF GAME does
      await pick(solo, "menu-raising", "auto");
      assert.equal(
        await solo.evaluate(() => window.__kubb.game.autoRaise.game),
        true,
      );
      await pick(solo, "menu-raising", "hand");
      assert.equal(
        await solo.evaluate(() => window.__kubb.game.autoRaise.game),
        false,
      );
      // the buttons' kinds: BACK TO THE PITCH the one go, RESIGN and HOME quiet
      const kinds = await solo.$$eval("[data-test=menu-card] .btn", (bs) =>
        bs.map((b) => [b.dataset.test, b.className]),
      );
      assert.equal(kinds.filter(([, c]) => /\bgo\b/.test(c)).length, 1);
      assert.match(Object.fromEntries(kinds)["menu-resign"], /quiet/);
      assert.match(Object.fromEntries(kinds)["menu-home"], /quiet/);
      assert.deepEqual([...practice.errors, ...solo.errors], []);
    } finally {
      await practice.context().close();
      await solo.context().close();
    }
  },
);

browserTest(
  "the Backyard's seat: a guest's name, changed in Settings, is the device's and the match's name",
  async () => {
    const page = await open(
      env,
      `/p/abcdefgh?solo=1&nohowto=1&pitchserver=${encodeURIComponent(rooms.url)}&api=${encodeURIComponent(rooms.apiUrl)}`,
      "desktop",
      {
        prefs: { howtoSeen: true },
        // the switch-off path: Settings' steppers (above)
        routes: SOCIAL_OFF,
      },
    );
    try {
      await page.waitForSelector("[data-test=by-you-name]");
      // a new device: a rolled name, already on your seat; no text field, no picker
      // (a guest's name changes in Settings, Jamie, 2026-12-10)
      const rolled = await text(page, "by-you-name");
      assert.equal(await valid(page, rolled), true, rolled);
      assert.equal(await page.locator("[data-test=options] input").count(), 0);
      for (const t of [
        "solo-name-word-0",
        "solo-name-shuffle",
        "solo-name-change",
      ])
        assert.equal(await has(page, t), false, t);
      await page.click("[data-test=start]");
      await page.waitForFunction(() => window.__kubb.game.mode === "match");
      assert.equal(await pref(page, "name"), rolled);
      // the match options are kept for the next card, the name is not among them
      assert.equal((await pref(page, "solo")).name, undefined);
      const teamA = await page.evaluate(
        () => JSON.parse(window.__kubb.game.engine.snapshot()).opts.teams.A,
      );
      assert.equal(teamA.name, rolled);
      assert.equal(teamA.players[0].name, rolled);

      // MENU's row during the match changes the device's name; the Backyard (a
      // rematch) shows it
      await openSettings(page);
      assert.equal(await text(page, "settings-name-text"), rolled);
      const fromMenu = await shuffleName(page, rolled);
      // Escape closes Settings, then the menu
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");
      assert.equal(await has(page, "menu-card"), false);
      assert.equal(await pref(page, "name"), fromMenu);
      await page.evaluate(() => window.__kubb.game.resign("A"));
      await page.waitForSelector("[data-test=rematch]");
      await page.click("[data-test=rematch]");
      await page.waitForSelector("[data-test=by-you]");
      assert.equal(await text(page, "by-you-name"), fromMenu);
      await page.click("[data-test=start]");
      await page.waitForFunction(() => window.__kubb.game.mode === "match");
      const again = await page.evaluate(
        () =>
          JSON.parse(window.__kubb.game.engine.snapshot()).opts.teams.A.name,
      );
      assert.equal(again, fromMenu);
      assert.deepEqual(page.errors, []);
    } finally {
      await page.context().close();
    }
  },
);

browserTest(
  "the lobby's You row: a guest's name with SHUFFLE until they sit; a new name reaches the room",
  async () => {
    const code = makePitchCode();
    const url = `/p/${code}?nohowto=1&pitchserver=${encodeURIComponent(rooms.url)}&api=${encodeURIComponent(rooms.apiUrl)}`;
    const page = await open(env, url, "desktop", {
      prefs: { name: "Brave Birch", howtoSeen: true },
    });
    try {
      // with no seat, your row under Watching opens your card (the LGuest board)
      await page.waitForFunction(
        () => window.__kubb.pitch?.state().status === "open",
      );
      await youCard(page);
      assert.equal(await text(page, "lobby-you-name"), "Brave Birch");
      assert.equal(await page.locator("[data-test=lobby] input").count(), 0);
      await page.waitForFunction(
        () => window.__kubb.pitch?.state().status === "open",
      );
      // SHUFFLE before you take a seat (the Names board): a new made name
      assert.equal(await visible(page, "lobby-name-shuffle"), true);
      await page.click("[data-test=lobby-name-shuffle]");
      await page.waitForFunction(
        () =>
          document.querySelector("[data-test=lobby-you-name]")?.textContent !==
          "Brave Birch",
      );
      const shuffled = await text(page, "lobby-you-name");
      assert.equal(await pref(page, "name"), shuffled);
      await page.keyboard.press("Escape");
      await sit(page, "A");
      await page.waitForSelector("[data-test=team-A] [data-test=player-name]");
      assert.equal(
        await page.textContent("[data-test=team-A] [data-test=player-name]"),
        shuffled,
      );
      // seated: your card has no NEW NAME
      await youCard(page);
      assert.equal(await visible(page, "lobby-name-shuffle"), false);
      // a new name from Settings (the device's name) reaches the row and the room
      const now = "Plucky Pine";
      await page.evaluate((n) => window.__kubb.game.setPlayerName(n), now);
      await page.waitForFunction(
        (n) =>
          document.querySelector("[data-test=lobby-you-name]")?.textContent ===
          n,
        now,
      );
      await page.keyboard.press("Escape");
      await page.waitForFunction(
        (n) =>
          document.querySelector("[data-test=team-A] [data-test=player-name]")
            ?.textContent === n,
        now,
        { timeout: 10000 },
      );
      assert.equal(await pref(page, "name"), now);
      assert.deepEqual(page.errors, []);
    } finally {
      await page.context().close();
    }
  },
);

// QA, 2026-11-22: on a 320 px window the name row was wider than the card, so its
// buttons ran off the screen. The picker's words and names to take wrap inside it.
browserTest("the name picker stays inside a 320 px window", async () => {
  for (const width of [320, 390]) {
    const page = await open(env, "/settings/", "portrait", {
      context: { viewport: { width, height: 700 } },
    });
    try {
      await page.waitForSelector("[data-test=settings-name-row]");
      const r = await page.evaluate(() => {
        const card = document
          .querySelector("[data-test=settings]")
          .getBoundingClientRect();
        const row = document.querySelector("[data-test=settings-name-row]");
        const out = [...row.querySelectorAll("button")]
          .map((b) => b.getBoundingClientRect())
          .filter(
            (b) => b.right > card.right + 0.5 || b.left < card.left - 0.5,
          );
        return {
          out: out.length,
          hscroll: document.documentElement.scrollWidth - innerWidth,
        };
      });
      assert.equal(r.out, 0, `${width}: buttons past the card`);
      assert.equal(r.hscroll, 0);
      // the page's one h1 is the card's title (QA, 2026-11-22: it had none)
      assert.deepEqual(
        await page.$$eval("h1", (hs) => hs.map((x) => x.textContent)),
        ["Settings"],
      );
      assert.deepEqual(page.errors, []);
    } finally {
      await page.context().close();
    }
  }
});
