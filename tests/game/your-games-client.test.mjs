// Your games in a real browser (src/ui/your-games.js, the 3.0 polish's Games board): the
// log from account/games, one game from its tag and its pitch's record, the empty log,
// and a guest's games of today with the wood strip. The api is answered in the browser
// (page routes); nothing leaves this machine.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
import { serve, open } from "./browser.mjs";

let available = false;
try {
  available = fs.existsSync(chromium.executablePath());
} catch {
  available = false;
}
if (!available)
  console.log(
    "# tests/game/your-games-client.test.mjs SKIPPED: no Playwright Chromium",
  );
const browserTest = available ? test : test.skip;

let env;
before(async () => {
  if (available) env = await serve({ build: true });
});
after(async () => {
  if (env) await env.close();
});

const HOUR = 6e4; // a minute: every game is today
const NOW = Date.now();
const ME = { name: "Marta Lindqvist", king: "snow-king", tag: "#MARTA234" };
const KAI = { name: "Kai Halvorsen", king: "day-king", tag: "#KAZ23456" };
const JO = { name: "Jo Berg", king: "beach-king", tag: "#JBERG234" };
const NOOR = { name: "Noor Haddad", king: "night-king", tag: "#NHADD234" };
const ACCOUNT = {
  id: "a1",
  tag: ME.tag,
  card: { name: ME.name, king: ME.king },
};

export const LOG = [
  {
    tag: "#GAME2345",
    at: NOW - HOUR,
    kind: "pitch",
    won: true,
    pitch: {
      tag: "#FRST2345",
      name: "Frosty Lantern",
      scene: "snow",
      code: "frostyla",
      faded: false,
    },
    with: [KAI],
    vs: [JO, NOOR],
  },
  {
    tag: "#GAME3456",
    at: NOW - 2 * HOUR,
    kind: "device",
    won: true,
    pitch: null,
    with: [],
    vs: [{ name: "Club Bot", bot: "club", tag: null }],
  },
  {
    tag: "#GAME4567",
    at: NOW - 3 * HOUR,
    kind: "watched",
    won: null,
    pitch: {
      tag: "#CPFNKKK2",
      name: "Cup Final",
      scene: "tournament",
      code: null,
      faded: true,
    },
    with: [],
    vs: [{ name: "Ana" }, { name: "Lukas" }],
  },
];

const GAME = {
  kind: "game",
  game: {
    tag: "#GAME2345",
    n: 3,
    at: NOW - HOUR,
    sealed: true,
    pitch: { tag: "#FRST2345", name: "Frosty Lantern" },
    result: { teams: {}, winner: "A", turn: 11, how: "king", computer: null },
    players: [
      { side: "A", name: ME.name, tag: ME.tag },
      { side: "A", name: KAI.name, tag: KAI.tag, withYou: 14 },
      { side: "B", name: JO.name, tag: JO.tag, withYou: 9 },
      { side: "B", name: null, tag: NOOR.tag, gone: true },
    ],
    expired: false,
  },
  replay: { v: 1 },
};

// a signed-in player's Backyard game (the api's deviceGameByTag): no replay of its own
const DEVICE_GAME = {
  kind: "game",
  game: {
    tag: "#GAME3456",
    n: null,
    at: NOW - 2 * HOUR,
    sealed: false,
    pitch: null,
    result: {
      teams: null,
      winner: "A",
      turn: null,
      how: null,
      computer: { side: "B", level: "club" },
    },
    players: [
      { side: "A", name: ME.name, tag: ME.tag, bot: false },
      { side: "B", name: "Club Bot", tag: null, bot: true, level: "club" },
    ],
    expired: true,
  },
  replay: null,
};

// routes: the api as the contract answers it; signedIn: an account, else 401
function api({
  signedIn = true,
  log = LOG,
  watching = [],
  gamesFail = 0,
} = {}) {
  const asked = [];
  const json = (route, status, body) =>
    route.fulfill({
      status,
      contentType: "application/json",
      body: JSON.stringify(body),
    });
  return {
    asked,
    routes: {
      "**/api/**": (route) => {
        const url = new URL(route.request().url());
        const path = url.pathname.replace(/^\/api\//, "");
        const method = route.request().method();
        asked.push(`${method} ${path}`);
        if (path === "account")
          return signedIn
            ? json(route, 200, { account: ACCOUNT })
            : json(route, 401, { error: "signed-out" });
        if (path === "pitches/list")
          return json(route, 200, { pitches: [], next: null, total: 0 });
        if (path === "account/games") {
          if (gamesFail > 0) {
            gamesFail -= 1;
            return json(route, 500, { error: "server" });
          }
          return json(route, 200, { games: log, next: null });
        }
        if (path === "tag/GAME2345") return json(route, 200, GAME);
        if (path === "tag/GAME3456") return json(route, 200, DEVICE_GAME);
        if (path === "pitch/frostyla")
          return json(route, 200, {
            pitch: {
              code: "frostyla",
              name: "Frosty Lantern",
              scene: "snow",
              maker: KAI,
            },
          });
        if (path === "account/watch") return json(route, 200, { watching });
        if (path === "account/watch/frostyla" && method === "PUT")
          return json(route, 200, { watching: true });
        return json(route, 404, { error: "not-found" });
      },
    },
  };
}

const texts = (page, sel) =>
  page.$$eval(sel, (els) => els.map((e) => e.textContent.trim()));

browserTest(
  "Your games: the log, one game with FOLLOW and its people, then back",
  async () => {
    const a = api();
    const page = await open(env, "/play/#games", "portrait", {
      routes: a.routes,
    });
    await page.waitForSelector("[data-test=games-row]");
    const rows = await texts(page, "[data-test=games-row]");
    assert.equal(rows.length, 3);
    assert.match(
      rows[0],
      /Frosty Lantern\s*Won with Kai Halvorsen · vs Jo Berg, Noor Haddad\s*Today/,
    );
    assert.match(rows[1], /Backyard\s*Won vs Club Bot/);
    assert.match(rows[2], /Cup Final\s*Watched · Ana vs Lukas/);
    assert.equal(await page.$("[data-test=games-guest]"), null);

    await page.click("[data-test=games-row] button");
    await page.waitForSelector("[data-test=games-line]");
    assert.equal((await page.textContent(".games-result")).trim(), "You won");
    assert.match(
      await page.textContent("[data-test=games-line]"),
      /^Today at .+ · 2 v 2 · king down on turn 11\.$/,
    );
    assert.match(
      await page.textContent("[data-test=games-pitch]"),
      /Frosty Lantern\s*Snow · made by Kai Halvorsen/,
    );
    await page.waitForSelector("[data-test=games-follow]");
    const people = await texts(page, ".games-person");
    assert.deepEqual(
      people.map((t) => t.replace(/\s+/g, " ")),
      [
        "Marta LindqvistYou",
        "Kai Halvorsen14 games with you›",
        "Jo Berg9 games with you›",
        "#NHADD234",
      ].map((t) => t.replace(/\s+/g, " ")),
    );
    // a person's chevron goes to their profile; you and a deleted account have none
    assert.deepEqual(
      await page.$$eval("[data-test=games-person-open]", (els) =>
        els.map((e) => e.getAttribute("href")),
      ),
      ["/t/KAZ23456", "/t/JBERG234"],
    );
    assert.equal(
      await page.getAttribute("[data-test=games-replay]", "href"),
      "/p/frostyla#3",
    );
    assert.equal(
      await page.getAttribute("[data-test=games-again]", "href"),
      "/p/frostyla",
    );
    await page.click("[data-test=games-follow]");
    await page.waitForFunction(
      () =>
        document.querySelector("[data-test=games-follow]")?.textContent ===
        "FOLLOWING",
    );
    assert.ok(a.asked.includes("PUT account/watch/frostyla"));
    await page.click("[data-test=games-back]");
    await page.waitForSelector("[data-test=games-row]");
    assert.deepEqual(page.errors, [], a.asked.join(", "));
    await page.context().close();
  },
);

browserTest(
  "Your games: a faded pitch has no FOLLOW and no PLAY HERE AGAIN; the empty log has the Backyard",
  async () => {
    const faded = {
      ...LOG[0],
      pitch: { ...LOG[0].pitch, code: null, faded: true },
    };
    const page = await open(env, "/play/#games", "portrait", {
      routes: api({ log: [faded] }).routes,
    });
    await page.click("[data-test=games-row] button");
    await page.waitForSelector("[data-test=games-line]");
    assert.ok(await page.$(".games-pitch .games-faded"));
    assert.equal(await page.$("[data-test=games-again]"), null);
    assert.equal(await page.$("[data-test=games-follow]"), null);
    assert.ok(await page.$("[data-test=games-replay]"));
    await page.context().close();

    const empty = await open(env, "/play/#games", "portrait", {
      routes: api({ log: [] }).routes,
    });
    await empty.waitForSelector("[data-test=games-backyard]");
    assert.match(
      await empty.textContent(".games-empty"),
      /Games you play show here/,
    );
    await empty.context().close();
  },
);

browserTest(
  "Your games: a guest sees today's games on this device and the wood strip",
  async () => {
    const today = [
      {
        kind: "device",
        at: NOW - HOUR,
        won: true,
        vs: ["Beginner Bot"],
        with: [],
        pitch: null,
        scene: "beach",
      },
      {
        kind: "pitch",
        at: NOW - 2 * HOUR,
        won: false,
        vs: ["Kai Halvorsen"],
        with: [],
        pitch: { name: null, tag: "#PM5PQ9BJ", scene: "day" },
        code: "quickpit",
        n: 1,
      },
    ];
    const a = api({ signedIn: false });
    const page = await open(env, "/play/#games", "portrait", {
      routes: a.routes,
      prefs: { guestGames: today },
    });
    await page.waitForSelector("[data-test=games-guest]");
    const rows = await texts(page, "[data-test=games-row]");
    assert.match(rows[0], /Backyard\s*Won vs Beginner Bot\s*Today/);
    assert.match(rows[1], /#PM5PQ9BJ\s*Lost vs Kai Halvorsen\s*Today/);
    assert.match(
      await page.textContent("[data-test=games-guest]"),
      /Sign in to keep your games\.\s*Today's two come with you\.\s*SIGN IN/,
    );
    assert.deepEqual(page.errors, [], a.asked.join(", "));
    await page.context().close();
  },
);

browserTest(
  "Your games: a Backyard game has no REPLAY; a log that did not load says so, with TRY AGAIN",
  async () => {
    const page = await open(env, "/play/#games", "portrait", {
      routes: api({ log: [LOG[1]] }).routes,
    });
    await page.click("[data-test=games-row] button");
    await page.waitForSelector("[data-test=games-line]");
    assert.equal(await page.$("[data-test=games-replay]"), null);
    assert.ok(await page.$("[data-test=games-share]"));
    assert.deepEqual(page.errors, []);
    await page.context().close();

    const failed = await open(env, "/play/#games", "portrait", {
      routes: api({ gamesFail: 1 }).routes,
    });
    await failed.waitForSelector("[data-test=games-retry]");
    assert.match(
      await failed.textContent("[data-your-games]"),
      /Your games did not load\. Try again in a moment\./,
    );
    assert.equal(await failed.$(".games-empty"), null);
    assert.equal(await failed.$("[data-test=games-backyard]"), null);
    await failed.click("[data-test=games-retry]");
    await failed.waitForSelector("[data-test=games-row]");
    assert.equal((await failed.$$("[data-test=games-row]")).length, 3);
    await failed.context().close();
  },
);
