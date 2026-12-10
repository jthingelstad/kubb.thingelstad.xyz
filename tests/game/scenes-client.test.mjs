// The Scene in a real browser (src/render/scenes.js, docs/SCENES.md): a match option
// on engine 0.9, a look only. The solo card keeps it with its options and the pitch
// behind shows the pick; MENU sets the practice pitch's; on a pitch the host sets it
// in the lobby (the room's `settings.scene`) and every page draws it. ?scene= picks
// one off a pitch, never on one. (A pitch on 0.8 had no Scene row; the site carries the
// newest engine alone since 2026-11-21, so that test went with 0.8.)
// Skipped with a notice when Playwright's Chromium is not installed.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
import {
  serve,
  open,
  waitPhase,
  VIEWPORTS,
  played,
  swing,
  sweep,
  signedOutAsk,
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
    "# tests/game/scenes-client.test.mjs SKIPPED: no Playwright Chromium (npx playwright install chromium)",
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

const matchOpts = (page) =>
  page.evaluate(() => JSON.parse(window.__kubb.game.engine.snapshot()).opts);
// what the page draws now: the Stage's scene, the view's and the page's skin
const drawn = (page) =>
  page.evaluate(async () => {
    await new Promise((r) => requestAnimationFrame(() => r()));
    await new Promise((r) => requestAnimationFrame(() => r()));
    const g = window.__kubb.game;
    return {
      stage: g.stage.id,
      view: g.viewData?.scene ?? null,
      page: document.documentElement.dataset.scene ?? "day",
    };
  });
const checked = (page, test) =>
  page.getAttribute(`[data-test=${test}] [aria-checked=true]`, "data-value");
// the scene a plate shows (src/ui/scene-tiles.js scenePlate)
const plate = (page, test) =>
  page.getAttribute(`[data-test=${test}]`, "data-scene");

browserTest(
  "solo: PLAY A BOT opens on the scene picker, in three labelled rows; the pitch behind shows each tile, the card's plate the pick, the match carries it",
  async () => {
    // (a computer under the wide size: the picker over the card; wide, the tiles are on
    // the card itself, the next test)
    const page = await open(env, "/p/abcdefgh?solo=1&nohowto=1", "laptop", {
      prefs: { solo: { name: "Brave Birch", scene: "neon" } },
      // this test is about scene first (tests/game/browser.mjs)
      init: () => localStorage.setItem("kubb:testScenePick", '"on"'),
    });
    try {
      await page.waitForSelector("[data-test=solo-scene-picker]");
      const P = "[data-test=solo-scene-picker]";
      assert.equal(await page.textContent(`${P} h2`), "Pick a scene");
      // three labelled rows, Everyday to Unreal, each three tiles named by the engine's
      // rows (pitch.optionRows), each the game's own drawing of the pitch in that scene
      assert.deepEqual(
        await page.$$eval(`${P} .tile-group`, (gs) =>
          gs.map((g) => [
            g.querySelector(".tile-group-name").textContent,
            [...g.querySelectorAll(".tile-name")].map((t) => t.textContent),
          ]),
        ),
        [
          ["Everyday", ["Park", "Beach", "Camping"]],
          ["Demanding", ["Tournament", "Court", "Snow"]],
          ["Unreal", ["Black & White", "Techno", "Mars"]],
        ],
      );
      await page.waitForFunction(
        (P) =>
          [...document.querySelectorAll(`${P} .tile canvas`)].every(
            (c) => c.width === 192,
          ),
        P,
      );
      // nine different pictures, none blank: each canvas's pixels summed
      const painted = await page.$$eval(`${P} .tile canvas`, (cs) =>
        cs.map((c) => {
          const d = c
            .getContext("2d")
            .getImageData(0, 0, c.width, c.height).data;
          let h = 0,
            alpha = 0;
          for (let i = 0; i < d.length; i += 4) {
            h = (h * 31 + d[i] + d[i + 1] * 7 + d[i + 2] * 13) >>> 0;
            alpha += d[i + 3];
          }
          return `${h}:${alpha > 0}`;
        }),
      );
      assert.equal(new Set(painted).size, 9, `nine pictures: ${painted}`);
      assert.ok(
        painted.every((p) => p.endsWith(":true")),
        "drawn, not blank",
      );
      // the saved scene picked, its line under the rows, the go button named by it
      assert.equal(await checked(page, "solo-scene-picker"), "neon");
      assert.match(
        await page.textContent("[data-test=solo-scene-picker-tile-line]"),
        /^Techno, Unreal\. /,
      );
      assert.equal(
        await page.textContent("[data-test=solo-scene-picker-go]"),
        "PLAY TECHNO",
      );
      // the pitch behind the picker shows the saved scene, then each tile pressed
      assert.deepEqual(
        { ...(await drawn(page)), view: null },
        { stage: "neon", view: null, page: "neon" },
      );
      await page.click(`${P} [data-value=night]`);
      assert.equal((await drawn(page)).stage, "night");
      assert.equal(
        await page.textContent("[data-test=solo-scene-picker-go]"),
        "PLAY CAMPING",
      );
      await page.click("[data-test=solo-scene-picker-go]");
      await page.waitForSelector(P, { state: "detached" });
      // the card: the scene as a plate at the top, with CHANGE
      assert.equal(await plate(page, "solo-scene"), "night");
      assert.equal(
        await page.textContent("[data-test=solo-scene-name]"),
        "Camping",
      );
      // CHANGE opens the picker again; CANCEL puts the pitch behind back
      await page.click("[data-test=solo-scene-change]");
      await page.waitForSelector(P);
      await page.click(`${P} [data-value=snow]`);
      assert.equal((await drawn(page)).stage, "snow");
      await page.click("[data-test=solo-scene-picker-cancel]");
      await page.waitForSelector(P, { state: "detached" });
      assert.equal(await plate(page, "solo-scene"), "night");
      assert.equal((await drawn(page)).stage, "night");
      const behind = await drawn(page);
      assert.equal(behind.page, "night");
      await page.click("[data-test=start]");
      await waitPhase(page, "aim", 15000);
      assert.equal((await matchOpts(page)).scene, "night");
      assert.deepEqual(await drawn(page), {
        stage: "night",
        view: "night",
        page: "night",
      });
      assert.equal(
        await page.evaluate(
          () => JSON.parse(localStorage.getItem("kubb:solo")).scene,
        ),
        "night",
      );
      // the trail a share is made from starts with it (src/net/share.js)
      assert.equal(
        await page.evaluate(
          () => JSON.parse(window.__kubb.game.trail.start).opts.scene,
        ),
        "night",
      );
      assert.deepEqual(page.errors, []);
    } finally {
      await page.context().close();
    }
  },
);

browserTest(
  "solo on a wide screen (the Desktop board): the nine scenes on the card beside the options, no picker over it",
  async () => {
    const page = await open(env, "/p/abcdefgh?solo=1&nohowto=1", "desktop", {
      prefs: { solo: { name: "Brave Birch", scene: "day" } },
      init: () => localStorage.setItem("kubb:testScenePick", '"on"'),
    });
    try {
      await page.waitForSelector("[data-test=options].solo-wide");
      assert.equal(
        await page.locator("[data-test=solo-scene-picker]").count(),
        0,
      );
      assert.equal(await page.locator(".solo-scenes button.tile").count(), 9);
      assert.equal(
        await page.locator("[data-test=solo-scene-change]").count(),
        0,
      );
      // the tiles at the left of the options
      const [t, o] = await page.evaluate(() =>
        [".solo-scenes", ".solo-side"].map((s) =>
          document.querySelector(s).getBoundingClientRect().toJSON(),
        ),
      );
      assert.ok(o.left >= t.right, "the options beside the scenes");
      // the window narrows (a tablet turned upright): the tiles stack over the options,
      // nothing wider than the screen, then back
      await page.setViewportSize({ width: 768, height: 1024 });
      const narrow = await page.evaluate(() => ({
        over: document.documentElement.scrollWidth - innerWidth,
        stacked:
          document.querySelector(".solo-side").getBoundingClientRect().top >=
          document.querySelector(".solo-scenes").getBoundingClientRect().bottom,
      }));
      assert.deepEqual(narrow, { over: 0, stacked: true });
      await page.setViewportSize({ width: 1280, height: 768 });
      // a tile: the plate, the pitch behind, and the match
      await page.click("[data-test=solo-tile-snow]");
      assert.equal(await plate(page, "solo-scene"), "snow");
      await page.waitForFunction(
        () => window.__kubb.game.viewData?.scene === "snow",
      );
      await page.click("[data-test=start]");
      await waitPhase(page, "aim", 15000);
      assert.equal((await matchOpts(page)).scene, "snow");
      assert.deepEqual(page.errors, []);
    } finally {
      await page.context().close();
    }
  },
);

browserTest(
  "solo: the day is no scene in the match, and ?scene= is the card's pick over the saved one",
  async () => {
    const page = await open(
      env,
      "/p/abcdefgh?solo=1&nohowto=1&scene=day",
      "desktop",
      { prefs: { solo: { name: "Brave Birch", scene: "night" } } },
    );
    try {
      await page.waitForSelector("[data-test=options]");
      assert.equal(await plate(page, "solo-scene"), "day");
      await page.click("[data-test=start]");
      await waitPhase(page, "aim", 15000);
      const o = await matchOpts(page);
      assert.equal(o.scene, undefined, "a day match starts as every match did");
      assert.deepEqual(await drawn(page), {
        stage: "day",
        view: "day",
        page: "day",
      });
      assert.deepEqual(page.errors, []);
    } finally {
      await page.context().close();
    }
  },
);

browserTest(
  "an unknown saved scene is the day; watching the computer takes the card's scene",
  async () => {
    const page = await open(env, "/p/abcdefgh?solo=1&nohowto=1", "desktop", {
      prefs: { solo: { name: "Brave Birch", scene: "dusk" } },
    });
    try {
      await page.waitForSelector("[data-test=options]");
      assert.equal(await plate(page, "solo-scene"), "day");
      assert.equal((await drawn(page)).stage, "day");
    } finally {
      await page.context().close();
    }
    const watch = await open(env, "/p/abcdefgh?watch=1&nohowto=1", "desktop", {
      prefs: { solo: { name: "Brave Birch", scene: "neon" } },
    });
    try {
      await watch.waitForFunction(
        () => window.__kubb.game.mode === "match",
        null,
        { timeout: 15000 },
      );
      assert.equal((await matchOpts(watch)).scene, "neon");
      assert.equal((await drawn(watch)).stage, "neon");
      assert.deepEqual(watch.errors, []);
    } finally {
      await watch.context().close();
    }
  },
);

browserTest(
  "practice: MENU's Scene starts the pitch again in it, kept for next time",
  async () => {
    const page = await open(env, "/practice/?nohowto=1", "desktop", {
      prefs: { practiceScene: "neon" },
    });
    try {
      await waitPhase(page, "aim", 15000);
      assert.equal((await drawn(page)).view, "neon");
      await page.click("[data-test=menu]");
      await page.waitForSelector("[data-test=menu-scene]");
      const menuScene = () =>
        page.textContent("[data-test=menu-scene-plate-name]");
      assert.equal(await menuScene(), "Techno");
      // the Scene row's CHANGE opens the scene picker
      await page.click("[data-test=menu-scene-plate-change]");
      await page.waitForSelector("[data-test=menu-scene-picker]");
      await page.click("[data-test=menu-scene-picker] [data-value=night]");
      await page.click("[data-test=menu-scene-picker-go]");
      await page.waitForSelector("[data-test=menu-scene-picker]", {
        state: "detached",
      });
      await page.waitForFunction(
        () =>
          document.querySelector("[data-test=menu-scene-plate-name]")
            ?.textContent === "Camping",
      );
      await page.keyboard.press("Escape");
      assert.deepEqual(await drawn(page), {
        stage: "night",
        view: "night",
        page: "night",
      });
      assert.equal(
        await page.evaluate(() =>
          JSON.parse(localStorage.getItem("kubb:practiceScene")),
        ),
        "night",
      );
      assert.deepEqual(page.errors, []);
    } finally {
      await page.context().close();
    }
  },
);

// make: the page that makes the pitch sees the card that asks its scene (2.1.2)
async function join(code, name, { make = false } = {}) {
  const ctx = await env.browser.newContext(VIEWPORTS.desktop);
  await played(ctx);
  if (make)
    await ctx.addInitScript(() =>
      localStorage.setItem("kubb:testMakePitch", '"on"'),
    );
  const page = await ctx.newPage();
  page.errors = [];
  page.on("console", (m) => {
    if (m.type() === "error" && !signedOutAsk(m)) page.errors.push(m.text());
  });
  page.on("pageerror", (e) => page.errors.push(e.message));
  // ?scene= is never a shared pitch's: the host's choice is
  await page.goto(
    `${env.base}/p/${code}?nohowto=1&scene=neon&pitchserver=${encodeURIComponent(rooms.url)}&api=${encodeURIComponent(rooms.apiUrl)}`,
  );
  await page.waitForSelector("body[data-ready='1']", { timeout: 30000 });
  if (make) return page;
  await page.waitForSelector("[data-test=lobby]");
  // the name a player picks in the lobby's name row
  await page.evaluate((n) => window.__kubb.game.setPlayerName(n), name);
  await page.waitForFunction(
    () => window.__kubb.pitch?.state().status === "open",
  );
  return page;
}

// the lobby's scene plate, the same for every player (2.1.2)
const sceneShown = (page, label) =>
  page.waitForFunction(
    (l) =>
      document.querySelector("[data-test=lobby-scene-name]")?.textContent === l,
    label,
    { timeout: 20000, polling: 50 },
  );

browserTest(
  "a pitch on 0.9 or newer: its maker picks the Scene once, a guest and a late joiner see it, nobody changes it, the match draws it on every page",
  async () => {
    const code = makePitchCode();
    const host = await join(code, "Happy Hazel", { make: true });
    const pages = [host];
    try {
      // the card that makes the pitch: the scene first, its tiles grouped as the
      // scene picker's; ?scene= is never a pitch's (the last pick is, else Park)
      await host.waitForSelector("[data-test=make-pitch]", { timeout: 30000 });
      assert.equal(
        await host.getAttribute(
          "[data-test=make-pitch] [role=radio][aria-checked=true]",
          "data-value",
        ),
        "day",
      );
      await host.click("[data-test=make-pitch-scene-night]");
      assert.match(
        await host.textContent("[data-test=make-pitch-scene-line]"),
        /^Camping, Everyday\./,
      );
      await host.click("[data-test=make-pitch-go]");
      await host.waitForSelector("[data-test=lobby]");
      await host.waitForFunction(
        () => window.__kubb.pitch?.state().status === "open",
      );
      const guest = await join(code, "Lucky Larch");
      pages.push(guest);
      await host.click("[data-test=join-A]");
      await sceneShown(guest, "Camping");
      // no CHANGE for anyone: the scene is the pitch's (Jamie, 2026-12-10)
      assert.equal(await host.$("[data-test=lobby-scene-change]"), null);
      assert.equal(await guest.$("[data-test=lobby-scene-change]"), null);
      // the plate is the row: named for a screen reader, no label over it (the board)
      assert.equal(
        await guest.getAttribute("[data-test=lobby-opt-scene]", "aria-label"),
        "Scene",
      );
      assert.match(
        await guest.textContent("[data-test=lobby-scene]"),
        /Camping\s*Everyday · magical/,
      );
      await host.waitForFunction(
        () => window.__kubb.pitch.room.doc?.settings?.scene === "night",
        null,
        { timeout: 20000, polling: 50 },
      );
      const doc = await host.evaluate(() => window.__kubb.pitch.room.doc);
      assert.equal(doc.options.scene, undefined, "not one of the five");
      // the lobby takes the scene's skin on every page
      for (const p of pages) assert.equal((await drawn(p)).page, "night");
      assert.equal(
        await host.evaluate(
          () => JSON.parse(localStorage.getItem("kubb:pitchOptions")).scene,
        ),
        "night",
      );
      const late = await join(code, "Kind Oak");
      pages.push(late);
      await sceneShown(late, "Camping");
      assert.equal((await drawn(late)).page, "night");
      await host.click("[data-test=lobby-start]");
      for (const p of pages)
        await p.waitForFunction(
          () => window.__kubb.pitch.mode === "match",
          null,
          { timeout: 20000 },
        );
      assert.equal(
        // the setup goes in the start's `meta`, not the document (PROTOCOL.md `start`)
        await host.evaluate(() => window.__kubb.pitch.meta?.setup?.scene),
        "night",
      );
      for (const p of pages) {
        assert.equal((await matchOpts(p)).scene, "night");
        assert.deepEqual(await drawn(p), {
          stage: "night",
          view: "night",
          page: "night",
        });
      }
      for (const p of pages) assert.deepEqual(p.errors, []);
    } finally {
      await Promise.all(pages.map((p) => p.context().close()));
    }
  },
);

// QA, 2026-11-22: Team B's violet with white type is 5.87:1, under the 7:1 the dark
// scenes hold. Camping and Techno draw Team B's controls in #6c3483 (8.55:1): the
// header's chip, the WATCH tab and the minimap; Park keeps #8e44ad.
browserTest(
  "Team B is the deeper violet in Camping and Techno only",
  async () => {
    const lum = (rgb) => {
      const c = rgb.map((v) => {
        v /= 255;
        return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    };
    const ratio = (a, b) => {
      const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
      return (x + 0.05) / (y + 0.05);
    };
    for (const [scene, want] of [
      ["night", "rgb(108, 52, 131)"],
      ["neon", "rgb(108, 52, 131)"],
      ["day", "rgb(142, 68, 173)"],
    ]) {
      const page = await open(env, "/p/abcdefgh?solo=1&nohowto=1", "desktop", {
        prefs: { solo: { scene, computer: "kid" }, throwsMade: 5 },
      });
      try {
        await page.click("[data-test=start]");
        await waitPhase(page, "aim", 15000);
        const chip = await page.evaluate(() => {
          const cs = getComputedStyle(
            document.querySelector("[data-test=rail-n-B]"),
          );
          return { bg: cs.backgroundColor, fg: cs.color };
        });
        assert.equal(chip.bg, want, scene);
        const nums = (s) => s.match(/\d+/g).slice(0, 3).map(Number);
        const r = ratio(nums(chip.bg), nums(chip.fg));
        if (scene !== "day") assert.ok(r >= 7, `${scene}: ${r.toFixed(2)}:1`);
        // the computer's WATCH tab draws from the same team colour (the computer is B)
        for (let i = 0; i < 2; i++) {
          await waitPhase(page, "aim", 15000);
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
          await waitPhase(page, "play", 5000);
          await page.evaluate(() => window.__kubb.game.skip());
        }
        await page.waitForFunction(
          () => window.__kubb.game.meterShown?.prompt === "WATCH",
          null,
          { timeout: 20000 },
        );
        const tab = await page.evaluate(
          () => window.__kubb.game.meterShown.promptFill,
        );
        assert.equal(tab, scene === "day" ? "#8e44ad" : "#6c3483", scene);
        assert.deepEqual(page.errors, []);
      } finally {
        await page.context().close();
      }
    }
  },
);
