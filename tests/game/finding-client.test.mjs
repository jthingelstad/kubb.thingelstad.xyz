// Finding a game (2.1) in real browsers, against the pitch server and api on this
// machine (tools/pitch-dev.mjs with the house pitches and Playing now switched on, as
// the Worker's HOUSE_PITCHES and PLAYING_NOW): with the `pitches` switch off the home
// keeps its open games list and a pitch joins with revision 2; with it on (the local
// ?social=pitches) the home shows Playing now with the three house pitches by their
// engine names, a signed-in player joins with their card and another player sees its
// king, country and signed-in mark, a computer seat carries the bot mark, and WATCH THIS
// PITCH puts the pitch on the account's watch list.
// Skipped with a notice when Playwright's Chromium is not installed.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
import {
  drawnPicture,
  serve,
  VIEWPORTS,
  played,
  socialOff,
  sit,
  lobbyOptions,
  lobbyMenu,
  addBot,
  youCard,
} from "./browser.mjs";
import { startPitchServer } from "../../tools/pitch-dev.mjs";
import { FAKE_PLACES } from "../../backend/api/accounts-services.mjs";
import { makePitchCode } from "../../src/net/pitch-client.js";

let available = false;
try {
  available = fs.existsSync(chromium.executablePath());
} catch {
  available = false;
}
if (!available)
  console.log(
    "# tests/game/finding-client.test.mjs SKIPPED: no Playwright Chromium (npx playwright install chromium)",
  );
const browserTest = available ? test : test.skip;

let env, rooms;
before(async () => {
  if (!available) return;
  rooms = await startPitchServer({
    env: { HOUSE_PITCHES: "on", PLAYING_NOW: "on", HOUSE_COPIES: "3" },
    // the PIN (PROTOCOL.md 4c): asks nothing until a host sets one
    options: { pin: true },
  });
  env = await serve({ build: true, api: rooms.httpUrl });
});
after(async () => {
  if (env) await env.close();
  if (rooms) await rooms.close();
});

const over = (social) =>
  `nohowto=1&pitchserver=${encodeURIComponent(rooms.url)}${social ? `&social=${social}` : ""}`;

// off: the site's /versions.json with every social part off (the switch-off path);
// otherwise the site's own file, which has them on, and ?social= adds nothing to it
async function newPage(
  name = "Bold Birch",
  { off = false, where = null, make = false, kind = "desktop" } = {},
) {
  // where: a device location the browser already shares with the page
  const ctx = await env.browser.newContext({
    ...VIEWPORTS[kind],
    ...(where ? { geolocation: where, permissions: ["geolocation"] } : {}),
  });
  if (off) await socialOff(ctx);
  await played(ctx);
  await ctx.addInitScript((n) => {
    localStorage.setItem("kubb:name", JSON.stringify(n));
    localStorage.setItem("kubb:howtoSeen", "true");
  }, name);
  // make: a new pitch's maker is asked its scene, who can find it and a PIN
  // (src/ui/make-pitch.js), as a player is
  if (make)
    await ctx.addInitScript(() =>
      localStorage.setItem("kubb:testMakePitch", '"on"'),
    );
  const page = await ctx.newPage();
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  return page;
}

// A test account's address, made here (no address is written into this public
// repository; the domain is the reserved example one)
const testAddress = (local) => [local, "example.com"].join("@");

// A signed-in account with a card, through the local api (its sign-in mail is kept in
// `rooms.mails`), the cookie in the page's context.
async function signIn(page, email, name) {
  await page.goto(`${env.base}/settings/?${over("")}`);
  const headers = { origin: env.base };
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
  if (name === null) return; // signed in with no profile yet
  const c = await page.request.put(`${env.base}/api/account/card`, {
    headers,
    data: { name, king: "beach", city: FAKE_PLACES[0] },
  });
  assert.equal(c.status(), 200, await c.text());
}

async function openPitch(page, code, social) {
  await page.goto(`${env.base}/p/${code}?${over(social)}`);
  await page.waitForSelector("body[data-ready='1']", { timeout: 30000 });
  await page.waitForSelector("[data-test=lobby]");
  await page.waitForFunction(
    () => window.__kubb.pitch?.state().status === "open",
  );
}

// A new pitch made through its card (src/ui/make-pitch.js): the scene, who can find it
// (Open, nearby with the device's location), a PIN; then the lobby.
async function makePitch(
  page,
  code,
  social,
  { scene = null, mode = "invite", pin = null } = {},
) {
  await page.goto(`${env.base}/p/${code}?${over(social)}`);
  await page.waitForSelector("body[data-ready='1']", { timeout: 30000 });
  await page.waitForSelector("[data-test=make-pitch]", { timeout: 30000 });
  if (scene) await page.click(`[data-test=make-pitch-scene-${scene}]`);
  await page.click(`.make-pitch .seg [data-value="${mode}"]`);
  if (mode === "nearby") {
    await page.click("[data-test=make-pitch-here]");
    await page.waitForFunction(() =>
      /about 1 km/.test(
        document.querySelector("[data-test=make-pitch-where]")?.textContent ??
          "",
      ),
    );
  }
  if (pin) {
    // the PIN is Off, then On and its four boxes (the MakePitch board)
    await page.click('[data-test=make-pitch-pin-row] .seg [data-value="on"]');
    await page.fill("[data-test=make-pitch-pin]", pin);
  }
  await page.click("[data-test=make-pitch-go]");
  await page.waitForSelector("[data-test=lobby]");
  await page.waitForFunction(
    () => window.__kubb.pitch?.state().status === "open",
  );
}

const close = (...pages) => Promise.all(pages.map((p) => p.context().close()));

// Pick a pitch's list (GET /api/pitches/list, src/ui/pick-pitch.js) answered by a route
// mock: the api's list is its own tests' (tests/api/); here the page's side of it.
async function mockList(page, answer) {
  const asked = [];
  await page.route("**/api/pitches/list**", async (route) => {
    const q = Object.fromEntries(new URL(route.request().url()).searchParams);
    asked.push(q);
    const a = await answer(q);
    await route.fulfill({
      status: a?.status ?? 200,
      contentType: "application/json",
      body: JSON.stringify(a?.status ? a.body : a),
    });
  });
  return asked;
}
const listRow = (over) => ({
  tag: null,
  name: null,
  scene: "day",
  mode: "open",
  house: null,
  level: null,
  pin: false,
  quick: false,
  players: 0,
  watchers: 0,
  seats: 0,
  free: 0,
  state: "lobby",
  friends: [],
  games: 0,
  why: "open",
  ...over,
});
const listOf = (pitches) => ({
  pitches,
  next: null,
  total: pitches.length,
  fallback: [],
});

browserTest("switch off: a pitch joins with revision 2", async () => {
  const page = await newPage(undefined, { off: true });
  try {
    const code = makePitchCode();
    await openPitch(page, code, "");
    assert.equal(await page.evaluate(() => window.__kubb.pitch.room.rev), 2);
    assert.equal(await page.$("[data-test=seat-bot]"), null);
    // the pitch's place and FOLLOW are on its card, never in the lobby (web 3.1.4)
    assert.equal(await page.$("[data-test=lobby-finding]"), null);
    assert.deepEqual(page.errors, []);
  } finally {
    await close(page);
  }
});
browserTest(
  "switch on: a house pitch on Pick a pitch goes by the engine's name, and opens at its level",
  async () => {
    const page = await newPage();
    try {
      await mockList(page, () =>
        listOf([
          listRow({
            code: "kubbhaus2cub",
            house: true,
            level: "club",
            seats: 12,
            free: 12,
            why: "house",
          }),
        ]),
      );
      await page.goto(`${env.base}/play/?${over("pitches")}#pitches`);
      const row = '[data-test=pick-row][data-code="kubbhaus2cub"]';
      await page.waitForSelector(row, { timeout: 30000 });
      // the house's name comes once the engine has loaded (pitch.houseNames)
      await page.waitForFunction(
        (r) =>
          document.querySelector(`${r} .pick-row-name`)?.textContent ===
          "Clubhouse Green",
        row,
        { timeout: 30000 },
      );
      assert.match(await page.textContent(row), /House · Club/);
      await page.click(`${row} [data-test=pick-row-join]`);
      await page.waitForSelector("[data-test=lobby]", { timeout: 30000 });
      await page.waitForFunction(
        () => window.__kubb.pitch?.state().status === "open",
      );
      assert.equal(
        await page.evaluate(() => window.__kubb.pitch.room.doc?.house?.level),
        "club",
      );
      assert.equal(await page.evaluate(() => window.__kubb.pitch.room.rev), 3);
      // the bots at the house's level, marked as bots once a seat is added
      await sit(page, "A");
      await addBot(page, "B", "club");
      // the seat is named by its level (engine 3.0.3), so it carries no bot mark
      await page.waitForSelector("[data-seat]");
      assert.equal(
        await page.textContent("[data-seat] [data-test=player-name]"),
        "Club Bot",
      );
      assert.deepEqual(page.errors, []);
    } finally {
      await close(page);
    }
  },
);
browserTest(
  "a signed-in player's card shows to the others, in the lobby and its player sheet",
  async () => {
    const code = makePitchCode();
    const maker = await newPage("Mighty Maple");
    const guest = await newPage("Bold Birch");
    try {
      await signIn(maker, testAddress("maker"), "Mighty Maple");
      await openPitch(maker, code, "pitches,accounts");
      assert.deepEqual(
        await maker.evaluate(() => window.__kubb.pitch.room.cardStatus),
        { taken: true },
      );
      // the card shows on a team's roster as the avatar before the name, and in full in
      // the player's sheet (the LobbySheets board)
      await sit(maker, "A");
      await openPitch(guest, code, "pitches");
      const face = "[data-test=team-A] [data-member] [data-test=seat-face]";
      await guest.waitForSelector(face, { timeout: 15000 });
      await guest.waitForFunction(
        (f) => !document.querySelector(f).classList.contains("guest-face"),
        face,
      );
      const seat = "[data-test=team-A] [data-member] [data-test=player-name]";
      assert.equal(await guest.textContent(seat), "Mighty Maple");
      await guest.click(seat);
      await guest.waitForSelector("[data-test=lobby-person]");
      await guest.waitForFunction(() =>
        /United States/.test(
          document.querySelector("[data-test=lobby-card-line]")?.textContent,
        ),
      );
      assert.ok(await guest.$("[data-test=lobby-view-profile]"));
      await guest.click("[data-test=lobby-person-close]");
      // no FOLLOW in the lobby (3.0 polish): it is the pitch's card's
      assert.equal(await guest.$("[data-test=pitch-watch]"), null);
      assert.equal(await maker.$("[data-test=pitch-watch]"), null);
      assert.deepEqual(maker.errors, []);
      assert.deepEqual(guest.errors, []);
    } finally {
      await close(maker, guest);
    }
  },
);

browserTest(
  "the home says who is signed in: Sign in in the bar; signed in, You opens the profile in its tab; the gear for everyone",
  async () => {
    const out = await newPage("Bold Birch");
    const signed = await newPage("Mighty Maple");
    const off = await newPage("Bold Birch", { off: true });
    try {
      await out.goto(`${env.base}/play/?${over("accounts")}`);
      await out.waitForSelector("[data-test=home-signin]", { timeout: 30000 });
      assert.equal(await out.textContent("[data-test=home-signin]"), "Sign in");
      // Sign in sits in the top bar (web 3.1.1), where the chips go, the gear beside it
      const inBar = await out.$eval("[data-test=home-signin]", (e) =>
        Boolean(e.closest("[data-test=look-topbar], [data-test=look-widebar]")),
      );
      assert.ok(inBar, "Sign in is in the bar");
      assert.ok(await out.locator("[data-test=home-settings]").isVisible());
      // signed out: Pitches and PLAY
      assert.deepEqual(
        await out.$$eval("[data-tab]", (els) => els.map((e) => e.dataset.tab)),
        ["pitches", "play"],
      );
      await out.click("[data-test=home-signin]");
      await out.waitForSelector("[data-test=signin-sheet]");

      await signIn(signed, testAddress("home"), "Mighty Maple");
      await signed.goto(`${env.base}/play/?${over("accounts")}`);
      await signed.waitForSelector("[data-test=home-account-name]", {
        timeout: 30000,
      });
      // the You tab shows the whole name, and its label says it too
      assert.equal(
        await signed.textContent("[data-test=home-account-name]"),
        "Mighty Maple",
      );
      assert.match(
        await signed.getAttribute(
          "[data-test=home-account-card]",
          "aria-label",
        ),
        /Mighty Maple/,
      );
      // the gear to Settings shows signed in too (Jamie, 2026-12-11)
      assert.ok(await signed.locator("[data-test=home-settings]").isVisible());

      // You opens Your profile in the middle, the bars kept, no game page; its own
      // address, so the browser's back returns to the tab before (web 3.1.2); the next
      // tab closes it
      const path = new URL(signed.url()).pathname;
      const depth = await signed.evaluate(() => history.length);
      await signed.click("[data-test=home-account-card]");
      await signed.waitForSelector("[data-test=profile-page]");
      await signed.waitForSelector("[data-test=account-card]");
      assert.equal(new URL(signed.url()).pathname, path, "no game page loads");
      assert.equal(new URL(signed.url()).hash, "#you");
      assert.equal(await signed.evaluate(() => history.length), depth + 1);
      assert.equal(
        await signed.getAttribute(
          "[data-test=home-account-card]",
          "aria-current",
        ),
        "page",
      );
      const look = await signed.$eval("[data-test=profile-page]", (e) => {
        const r = e.getBoundingClientRect();
        const bar = document
          .querySelector("[data-test=look-widebar], [data-test=look-topbar]")
          .getBoundingClientRect();
        const sheet = e.querySelector(".lk-page-paper");
        return {
          page: e.classList.contains("lk-page") && !e.closest(".scrim"),
          w: r.width,
          top: r.top,
          bar: bar.bottom,
          bottom: r.bottom,
          bg: getComputedStyle(sheet).backgroundColor,
          paper: getComputedStyle(document.body).getPropertyValue("--paper"),
        };
      });
      assert.ok(look.page, "a tab's page, not a sheet");
      assert.equal(look.w, 1280);
      assert.ok(look.top >= look.bar - 1, "under the bar");
      assert.ok(look.bottom <= 768);
      const paper = await signed.evaluate((v) => {
        const d = document.createElement("div");
        d.style.color = v;
        document.body.append(d);
        const c = getComputedStyle(d).color;
        d.remove();
        return c;
      }, look.paper.trim());
      assert.equal(look.bg, paper, "on the paper, not the green game");
      // Settings is not in it
      assert.equal(await signed.$("[data-test=settings-heading]"), null);
      // PLAY closes it
      await signed.click("[data-test=tab-play]");
      await signed.waitForSelector("[data-test=profile-page]", {
        state: "detached",
      });
      assert.ok(await signed.locator("[data-test=look-play]").isVisible());

      await off.goto(`${env.base}/play/?${over("")}`);
      await off.waitForSelector("body[data-ready='1']", { timeout: 30000 });
      await off.waitForTimeout(300);
      // accounts off: no Sign in, no face, the two tabs and the gear
      assert.equal(await off.$("[data-test=home-signin]"), null);
      assert.equal(await off.$("[data-test=home-account-card]"), null);
      assert.equal(await off.locator("[data-tab]").count(), 2);
      assert.ok(await off.locator("[data-test=home-settings]").isVisible());
      assert.deepEqual(signed.errors, []);
      assert.deepEqual(off.errors, []);
    } finally {
      await close(out, signed, off);
    }
  },
);

browserTest(
  "the bars (web 3.1.1): your name on You, the gear a 44 px control in the bar; Pitches has NEW PITCH beside its title and the field under it (web 3.1.2); it holds at 390",
  async () => {
    for (const kind of ["portrait", "desktop"]) {
      const page = await newPage("Mighty Maple", { kind });
      try {
        await signIn(page, testAddress(`head-${kind}`), "Mighty Maple");
        await page.goto(`${env.base}/play/?${over("accounts")}#pitches`);
        await page.waitForSelector("[data-test=home-account-card]", {
          timeout: 30000,
        });
        const m = await page.evaluate(() => {
          const q = (sel) => document.querySelector(sel);
          const box = (sel) => q(sel)?.getBoundingClientRect() ?? null;
          const name = q("[data-test=home-account-name]");
          const head = q(".pick-head");
          return {
            width: innerWidth,
            height: innerHeight,
            you: box("[data-test=home-account-card]"),
            field: box("[data-test=pick-find]"),
            newBtn: box("[data-test=pick-new]"),
            gear: box("[data-test=home-settings]"),
            newInHead: head.contains(q("[data-test=pick-new]")),
            gearInBar: !!q("[data-test=home-settings]").closest(
              "[data-test=look-topbar], [data-test=look-widebar]",
            ),
            nameShown: getComputedStyle(name).display !== "none",
            nameText: name.textContent,
          };
        });
        const at = `${kind} ${m.width}`;
        assert.ok(m.you.right <= m.width, `${at}: You fits`);
        assert.ok(m.you.bottom <= m.height, `${at}: You is on screen`);
        assert.ok(m.gear.width >= 44 && m.gear.height >= 44, `${at}: 44 px`);
        assert.ok(m.gearInBar, `${at}: the gear is in the bar`);
        assert.ok(m.gear.right <= m.width, `${at}: the gear fits`);
        assert.ok(m.newInHead, `${at}: NEW PITCH beside the title`);
        assert.ok(m.newBtn.bottom <= m.field.top, `${at}: the field under it`);
        assert.ok(m.newBtn.right <= m.width, `${at}: NEW PITCH fits`);
        assert.ok(m.nameShown, `${at}: the name shows`);
        assert.equal(m.nameText, "Mighty Maple");
        // the field's words fit whole: a narrow field drops the magnifier (web 3.0.16)
        const hint = await page.evaluate(() => {
          const input = document.querySelector("[data-test=pick-field]");
          const st = getComputedStyle(input);
          const c = document.createElement("canvas").getContext("2d");
          c.font = `${st.fontWeight} ${st.fontSize} ${st.fontFamily}`;
          const icon = input.parentElement.querySelector("svg");
          return {
            text: c.measureText(input.placeholder).width,
            room:
              input.clientWidth -
              parseFloat(st.paddingLeft) -
              parseFloat(st.paddingRight),
            field: input.parentElement.getBoundingClientRect().width,
            icon: getComputedStyle(icon).display !== "none",
          };
        });
        assert.ok(
          hint.text <= hint.room,
          `${at}: the hint fits: ${JSON.stringify(hint)}`,
        );
        assert.equal(
          hint.icon,
          hint.field > 220,
          `${at}: the magnifier only when the field is wide`,
        );
        assert.equal(
          await page.textContent("[data-test=pick-new]"),
          "New pitch",
        );
        assert.deepEqual(page.errors, []);
      } finally {
        await close(page);
      }
    }
    // signed in with no profile yet (LATER on the first editor): You, on screen
    const bare = await newPage("Mighty Maple", { kind: "portrait" });
    try {
      await signIn(bare, testAddress("narrow-bare"), null);
      await bare.goto(`${env.base}/play/?${over("accounts")}`);
      await bare.waitForSelector("[data-test=home-make-card]", {
        timeout: 30000,
      });
      const m = await bare.evaluate(() => {
        const make = document.querySelector("[data-test=home-make-card]");
        return {
          right: make.getBoundingClientRect().right,
          text: make.innerText.trim(),
          label: make.getAttribute("aria-label"),
          width: innerWidth,
        };
      });
      assert.equal(m.text, "You");
      assert.ok(m.right <= m.width, `You fits: ${m.right}`);
      assert.deepEqual(bare.errors, []);
    } finally {
      await close(bare);
    }
  },
);

browserTest(
  "a pitch's place is a point: made Open, nearby with USE MY LOCATION, then it is near a player nearby",
  async () => {
    const code = makePitchCode();
    // two spots in Minneapolis about 4 km apart
    const maker = await newPage("Mighty Maple", {
      where: { latitude: 44.97771, longitude: -93.26511 },
      make: true,
    });
    const nearby = await newPage("Bold Birch", {
      where: { latitude: 44.95, longitude: -93.25 },
    });
    try {
      await signIn(maker, testAddress("placer"), "Mighty Maple");
      await maker.goto(`${env.base}/p/${code}?${over("pitches,accounts")}`);
      await maker.waitForSelector("[data-test=make-pitch]", { timeout: 30000 });
      // the card asks once: Invite only to begin with, the place only for nearby, and
      // the town search there has no REMOVE (the profile's alone)
      assert.equal(
        await maker.getAttribute(
          ".make-pitch .seg [aria-checked=true]",
          "data-value",
        ),
        "invite",
      );
      assert.equal(
        await maker.locator("[data-test=make-pitch-place]").isHidden(),
        true,
      );
      await maker.click('.make-pitch .seg [data-value="nearby"]');
      assert.equal(
        await maker
          .locator("[data-test=make-pitch-place] [data-test=card-city-remove]")
          .isHidden(),
        true,
      );
      // MAKE with no place yet: asked where it is, nothing made
      await maker.click("[data-test=make-pitch-go]");
      assert.match(
        await maker.textContent("[data-test=make-pitch-said]"),
        /Set where it is/,
      );
      assert.equal(
        await maker.evaluate(() => window.__kubb.pitch.state().open),
        false,
      );
      await maker.click("[data-test=make-pitch-here]");
      await maker.waitForFunction(() =>
        /about 1 km/.test(
          document.querySelector("[data-test=make-pitch-where]")?.textContent ??
            "",
        ),
      );
      await maker.click("[data-test=make-pitch-go]");
      await maker.waitForSelector("[data-test=lobby]");
      // the lobby's head says it is nearby (the record made before 3.0, from an older
      // link, reads its document), and offers no change
      await maker.waitForFunction(() =>
        / · Nearby$/.test(
          document.querySelector("[data-test=lobby-head-line]")?.textContent ??
            "",
        ),
      );
      assert.equal(await maker.$("[data-test=pitch-visibility]"), null);
      assert.equal(await maker.$("[data-test=pitch-place-edit]"), null);
      assert.equal(
        await maker.evaluate(() => window.__kubb.pitch.state().open),
        true,
        "Open, nearby is open",
      );
      // the api kept the point to 0.01 degree, and tells only its maker
      const mine = await maker.request.get(
        `${env.base}/api/pitch/${code}/place`,
      );
      const kept = (await mine.json()).place;
      assert.deepEqual(kept.point, { lat: 44.98, lon: -93.27 });
      assert.equal(kept.listed, true);

      // signed out, the browser already sharing: Near me asks the list by the device's
      // point, to 0.01 degree, and the row says how far
      const asked = await mockList(nearby, (q) =>
        q.filter === "near"
          ? listOf([listRow({ code, name: "Acorn Green", games: 3, km: 3.6 })])
          : listOf([]),
      );
      await nearby.goto(`${env.base}/play/?${over("pitches")}#pitches`);
      // Near me is in MORE's card (web 3.1.2)
      await nearby.waitForSelector("[data-test=pick-filters-more]", {
        timeout: 30000,
      });
      await nearby.click("[data-test=pick-filters-more]");
      await nearby.click("[data-test=pick-filter-near]");
      const row = `[data-test=pick-row][data-code="${code}"]`;
      await nearby.waitForSelector(row);
      assert.deepEqual(
        {
          filter: asked.at(-1).filter,
          lat: asked.at(-1).lat,
          lon: asked.at(-1).lon,
        },
        { filter: "near", lat: "44.95", lon: "-93.25" },
      );
      assert.match(await nearby.textContent(row), /4 km/);
      assert.deepEqual(maker.errors, []);
      assert.deepEqual(nearby.errors, []);
    } finally {
      await close(maker, nearby);
    }
  },
);

// With the social parts off the page joins with revision 2, which cannot set a PIN
// (PROTOCOL.md 4c): the card offers none, nor Open, nearby.
browserTest(
  "making a pitch with the switch off: no PIN step, no Open, nearby",
  async () => {
    const page = await newPage("Mighty Maple", { off: true, make: true });
    try {
      const code = makePitchCode();
      await page.goto(`${env.base}/p/${code}?${over("")}`);
      await page.waitForSelector("[data-test=make-pitch]", { timeout: 30000 });
      assert.equal(await page.$("[data-test=make-pitch-pin]"), null);
      assert.equal(
        await page.$('.make-pitch .seg [data-value="nearby"]'),
        null,
      );
      await page.click('.make-pitch .seg [data-value="open"]');
      await page.click("[data-test=make-pitch-go]");
      await page.waitForSelector("[data-test=lobby]");
      await page.waitForFunction(
        () => window.__kubb.pitch?.state().status === "open",
      );
      assert.equal(await page.evaluate(() => window.__kubb.pitch.room.rev), 2);
      assert.equal(
        await page.evaluate(() => window.__kubb.pitch.state().open),
        true,
      );
      assert.deepEqual(page.errors, []);
    } finally {
      await close(page);
    }
  },
);

browserTest(
  "making a pitch: a refused listing makes nothing and the card stays; a guest starts a Quick Pitch",
  async () => {
    const code = makePitchCode();
    const maker = await newPage("Mighty Maple", {
      where: { latitude: 44.97771, longitude: -93.26511 },
      make: true,
    });
    const out = await newPage("Bold Birch", { make: true });
    try {
      await signIn(maker, testAddress("placer2"), "Mighty Maple");
      const placeAt = `**/api/pitch/${code}/place`;
      await maker.route(placeAt, (r) =>
        (r.request().method() === "PUT" ? r.abort() : r.continue()).catch(
          () => {},
        ),
      );
      await maker.goto(`${env.base}/p/${code}?${over("pitches,accounts")}`);
      await maker.waitForSelector("[data-test=make-pitch]", { timeout: 30000 });
      await maker.click('.make-pitch .seg [data-value="nearby"]');
      await maker.click("[data-test=make-pitch-here]");
      await maker.waitForFunction(() =>
        /about 1 km/.test(
          document.querySelector("[data-test=make-pitch-where]")?.textContent ??
            "",
        ),
      );
      await maker.click("[data-test=make-pitch-go]");
      await maker.waitForFunction(() =>
        /Could not reach/.test(
          document.querySelector("[data-test=make-pitch-said]")?.textContent ??
            "",
        ),
      );
      assert.ok(await maker.$("[data-test=make-pitch]"), "the card stays");
      assert.equal(
        await maker.evaluate(() => window.__kubb.pitch.state().open),
        false,
        "nothing written",
      );
      // the listing goes through on the next try
      await maker.unroute(placeAt);
      await maker.click("[data-test=make-pitch-go]");
      await maker.waitForSelector("[data-test=lobby]");
      assert.equal(
        await maker.evaluate(() => window.__kubb.pitch.state().open),
        true,
      );

      // a guest (3.0; Jamie, 2026-12-10): a Quick Pitch at once, no sign-in wall. The
      // scene only: Invite only, no PIN, nothing listed; SIGN IN offers a lasting one
      const other = makePitchCode();
      await out.goto(`${env.base}/p/${other}?${over("pitches,accounts")}`);
      await out.waitForSelector("[data-test=make-pitch]", { timeout: 30000 });
      assert.match(
        await out.textContent("[data-test=make-pitch-quick]"),
        /Quick Pitch.*friends you send the link to.*Sign in to make a pitch that lasts/s,
      );
      assert.equal(await out.$(".make-pitch .seg"), null, "no mode to pick");
      assert.equal(await out.$("[data-test=make-pitch-pin]"), null, "no PIN");
      // SIGN IN opens the sign-in sheet; closing it keeps the Quick Pitch card
      await out.click("[data-test=make-pitch-sign-in-go]");
      await out.waitForSelector("[data-test=signin-sheet]");
      // a tap outside the sheet closes it
      await out.click(".account-scrim", { position: { x: 4, y: 4 } });
      await out.waitForFunction(() =>
        /You can still start a Quick Pitch/.test(
          document.querySelector("[data-test=make-pitch-said]")?.textContent ??
            "",
        ),
      );
      assert.ok(await out.$("[data-test=make-pitch]"), "the card stays");
      await out.click("[data-test=make-pitch-scene-snow]");
      await out.click("[data-test=make-pitch-go]");
      await out.waitForSelector("[data-test=lobby]");
      await out.waitForFunction(
        () => window.__kubb.pitch?.state().status === "open",
      );
      assert.equal(
        await out.evaluate(() => window.__kubb.pitch.state().open),
        false,
        "Invite only",
      );
      assert.equal(
        await out.evaluate(() => window.__kubb.pitch.room.pinOn),
        false,
      );
      assert.equal(
        await out.evaluate(() => window.__kubb.pitch.room.doc.settings?.scene),
        "snow",
      );
      // no place for a Quick Pitch
      const none = await out.request.get(
        `${env.base}/api/pitch/${other}/place`,
      );
      assert.equal(
        none.ok() ? ((await none.json()).place ?? null) : null,
        null,
      );
      assert.deepEqual(maker.errors, []);
      assert.deepEqual(out.errors, []);
    } finally {
      await close(maker, out);
    }
  },
);

// Listed, then the document not written: the listing is undone, and a try again as
// Invite only leaves nothing in Pitches near me.
browserTest(
  "making a pitch: listed nearby but not made, the listing is taken back",
  async () => {
    const code = makePitchCode();
    const maker = await newPage("Mighty Maple", {
      where: { latitude: 44.97771, longitude: -93.26511 },
      make: true,
    });
    try {
      await signIn(maker, testAddress("placer4"), "Mighty Maple");
      await maker.goto(`${env.base}/p/${code}?${over("pitches,accounts")}`);
      await maker.waitForSelector("[data-test=make-pitch]", { timeout: 30000 });
      // the document write fails, as a lost connection's would
      await maker.evaluate(() => {
        window.__kubb.pitch.write = async () => null;
      });
      await maker.click('.make-pitch .seg [data-value="nearby"]');
      await maker.click("[data-test=make-pitch-here]");
      await maker.waitForFunction(() =>
        /about 1 km/.test(
          document.querySelector("[data-test=make-pitch-where]")?.textContent ??
            "",
        ),
      );
      await maker.click("[data-test=make-pitch-go]");
      await maker.waitForFunction(() =>
        /Couldn't make the pitch/.test(
          document.querySelector("[data-test=make-pitch-said]")?.textContent ??
            "",
        ),
      );
      const placeOf = async () =>
        (
          await (
            await maker.request.get(`${env.base}/api/pitch/${code}/place`)
          ).json()
        ).place;
      assert.equal((await placeOf()).listed, false, "taken back");
      // again, as Invite only, with the write working
      await maker.evaluate(() => {
        delete window.__kubb.pitch.write;
      });
      await maker.click('.make-pitch .seg [data-value="invite"]');
      await maker.click("[data-test=make-pitch-go]");
      await maker.waitForSelector("[data-test=lobby]");
      assert.equal(
        await maker.evaluate(() => window.__kubb.pitch.state().open),
        false,
      );
      assert.equal((await placeOf()).listed, false, "still not listed");
      assert.deepEqual(maker.errors, []);
    } finally {
      await close(maker);
    }
  },
);

// 2.1.2 (Jamie, 2026-12-10): a pitch's scene, who can find it and its PIN are chosen
// when it is made and never change. A host who took over from its maker keeps them, and
// the lobby offers nobody a way to change them; the game's options stay the host's.
browserTest(
  "made, then fixed: a host who took over sees the pitch as made, with no way to change it",
  async () => {
    const code = makePitchCode();
    const maker = await newPage("Mighty Maple", {
      where: { latitude: 44.97771, longitude: -93.26511 },
      make: true,
    });
    const next = await newPage("Bold Birch");
    try {
      await signIn(maker, testAddress("placer3"), "Mighty Maple");
      await makePitch(maker, code, "pitches,accounts", {
        scene: "snow",
        mode: "nearby",
        pin: "2468",
      });
      const head = "Snow · Nearby · PIN";
      const scene = "snow";
      const fixed = async (page, owner = false) => {
        // the head says it (the Lobby board): the scene, Nearby, the lock and PIN
        await page.waitForFunction(
          (h) =>
            document
              .querySelector("[data-test=lobby-head-line]")
              ?.textContent.startsWith(h),
          head,
        );
        assert.equal(
          await page.getAttribute("[data-test=lobby]", "data-scene"),
          scene,
        );
        // nothing to change them with (the owner's CHANGE SCENE aside)
        if (!owner)
          assert.equal(
            await page.locator("[data-test=lobby-scene-change]").isVisible(),
            false,
          );
        for (const sel of [
          "[data-test=pitch-visibility] .seg",
          "[data-test=lobby-access] .seg",
          "[data-test=pitch-place-edit]",
          "[data-test=pitch-pin-input]",
          "[data-test=pitch-pin-clear]",
        ])
          assert.equal(await page.$(sel), null, sel);
      };
      await fixed(maker, true);
      // the owner's CHANGE SCENE (the Pickers board's Change scene): a tile, DONE, and
      // the pitch is in it for everyone
      // the game's options are still the host's
      await lobbyOptions(maker);
      assert.ok(await maker.$("[data-test=lobby-opt-wind] .seg"));
      // a bar is one Tab stop; the arrow keys and Home pick as they go (Codex on #474)
      const sides = "[data-test=lobby-opt-sides] .seg-btn";
      await maker.focus(`${sides}[aria-checked=true]`);
      await maker.keyboard.press("ArrowRight");
      await maker.waitForFunction(
        () => window.__kubb.pitch.room.doc?.sides === 2,
      );
      await maker.waitForSelector(
        `${sides}[data-value="2"][aria-checked=true]`,
      );
      assert.equal(
        await maker.evaluate(() => document.activeElement?.dataset.value),
        "2",
      );
      await maker.keyboard.press("Home");
      await maker.waitForFunction(
        () => (window.__kubb.pitch.room.doc?.sides ?? 1) === 1,
      );
      await maker.click("[data-test=lobby-options-done]");
      await next.goto(`${env.base}/p/${code}?${over("pitches,accounts")}`);
      await next.waitForSelector("[data-test=pin-gate]", { timeout: 30000 });
      await next.keyboard.type("2468");
      await next.keyboard.press("Enter");
      await next.waitForSelector("[data-test=lobby]");
      await maker.context().close();
      // the pitch hands the host on
      await next.waitForFunction(
        () => {
          const s = window.__kubb.pitch.state();
          return s.host === s.you;
        },
        null,
        { timeout: 60000 },
      );
      await fixed(next);
      assert.equal(
        await next.evaluate(() => window.__kubb.pitch.state().open),
        true,
      );
      // the PIN: the head says it has one; its digits are on the owner's card only
      assert.equal(await next.$("[data-test=pitch-pin-show]"), null);
      // still listed: the listing is the pitch's, as made
      const place = await (
        await next.request.get(`${env.base}/api/pitch/${code}/place`)
      ).json();
      assert.equal(place.place.listed, true);
      assert.deepEqual(next.errors, []);
    } finally {
      await close(next);
    }
  },
);

browserTest(
  "the owner's CHANGE SCENE (the Pickers board): the nine tiles, DONE, kept in the record",
  async () => {
    const maker = await newPage("Mighty Maple");
    const guest = await newPage("Bold Birch");
    try {
      await signIn(maker, testAddress("scene-owner"), "Mighty Maple");
      const made = await maker.request.post(`${env.base}/api/pitches`, {
        headers: { origin: env.base },
        data: { name: "Acorn Green", scene: "snow", mode: "invite" },
      });
      assert.equal(made.status(), 201, await made.text());
      const { code } = (await made.json()).pitch;
      await openPitch(maker, code, "pitches,accounts");
      await openPitch(guest, code, "pitches");
      // the head reads the record's mode (the local pitch server reads no record, so
      // its pitch stays in Park)
      for (const p of [maker, guest])
        await p.waitForFunction(() =>
          document
            .querySelector("[data-test=lobby-head-line]")
            ?.textContent.startsWith("Park · Invite only"),
        );
      // the owner's, in the pitch menu; nobody else's
      await lobbyMenu(guest, "lobby-options-open");
      assert.equal(
        await guest.locator("[data-test=lobby-scene-change]").count(),
        0,
      );
      await guest.keyboard.press("Escape");
      await lobbyMenu(maker, "lobby-scene-change");
      await maker.waitForSelector("[data-test=lobby-scene-picker]");
      // CANCEL by Escape puts it back
      await maker.click("[data-test=lobby-scene-picker] [data-value=beach]");
      await maker.keyboard.press("Escape");
      await maker.waitForSelector("[data-test=lobby-scene-picker]", {
        state: "detached",
      });
      assert.equal(
        await maker.getAttribute("[data-test=lobby]", "data-scene"),
        "day",
      );
      // a tile, its line, DONE: PUT pitch/<code>/scene, kept in the record
      await lobbyMenu(maker, "lobby-scene-change");
      await maker.click("[data-test=lobby-scene-picker] [data-value=beach]");
      assert.match(
        await maker.textContent("[data-test=lobby-scene-picker-tile-line]"),
        /^Beach · /,
      );
      await maker.click("[data-test=lobby-scene-picker-go]");
      await maker.waitForSelector("[data-test=lobby-scene-picker]", {
        state: "detached",
      });
      await maker.waitForFunction(
        async (c) =>
          (await (await fetch(`/api/pitch/${c}`)).json()).pitch?.scene ===
          "beach",
        code,
        { timeout: 10000, polling: 200 },
      );
      // the menu's This pitch opens the pitch's card, one of the lobby's sheets: it
      // goes when the lobby does (a match starting), never left over the pitch
      await lobbyMenu(maker, "lobby-pic");
      await maker.waitForSelector("[data-test=pitch-card]");
      await maker.evaluate(() => window.__kubb.pitch.lobby.hide());
      await maker.waitForSelector("[data-test=pitch-card]", {
        state: "detached",
      });
      assert.deepEqual(maker.errors, []);
      assert.deepEqual(guest.errors, []);
    } finally {
      await close(maker, guest);
    }
  },
);

browserTest(
  "tap a name (the Player board): a player's sheet and profile, a guest's, a bot's",
  async () => {
    const code = makePitchCode();
    const maker = await newPage("Mighty Maple");
    const guest = await newPage("Bold Birch");
    try {
      await signIn(maker, testAddress("player-sheet"), "Mighty Maple");
      await openPitch(maker, code, "pitches,accounts");
      await sit(maker, "A");
      await addBot(maker, "B", "club");
      await openPitch(guest, code, "pitches");
      await sit(guest, "B");
      // the maker's line shows their face once the pitch has their card
      await guest.waitForSelector(
        "[data-member] [data-test=seat-face]:not(.guest-face)",
        { timeout: 15000 },
      );
      // the maker's name, from the guest's lobby: their sheet
      await guest
        .locator("[data-member] [data-test=player-name]", {
          hasText: "Mighty Maple",
        })
        .click();
      await guest.waitForSelector("[data-test=lobby-person]");
      assert.match(
        await guest.textContent("[data-test=lobby-card-line]"),
        /king.*United States/,
      );
      // the lobby under it is inert while it is up
      assert.equal(
        await guest.$eval(
          "[data-test=lobby-seats]",
          (e) => !!e.closest("[inert]"),
        ),
        true,
      );
      // never KICK on the sheet
      assert.equal(
        await guest
          .locator("[data-test=lobby-person] [data-test=member-kick]")
          .count(),
        0,
      );
      // VIEW PROFILE: their Player page, from their tag (face, name, badges, pitches)
      await guest.click("[data-test=lobby-view-profile]");
      await guest.waitForSelector("[data-test=player-page-top-name]");
      assert.equal(
        (await guest.textContent("[data-test=player-page-top-name]")).trim(),
        "Mighty Maple",
      );
      await guest.waitForSelector(
        "[data-test=player-page] [data-test=you-badges]",
      );
      await guest.waitForSelector("[data-test=player-page-pitches]");
      await guest.click("[data-test=player-done]");
      assert.equal(await guest.locator("[data-test=player-page]").count(), 0);
      assert.equal(await guest.locator("[data-test=lobby-person]").count(), 0);
      assert.equal(
        await guest.$eval(
          "[data-test=lobby-seats]",
          (e) => !!e.closest("[inert]"),
        ),
        false,
      );
      // the guest, from the maker's lobby: no profile yet
      await maker
        .locator("[data-member] [data-test=player-name]", {
          hasText: "Bold Birch",
        })
        .click();
      await maker.waitForSelector("[data-test=lobby-person]");
      assert.match(
        await maker.textContent("[data-test=lobby-card-line]"),
        /^guest · /,
      );
      assert.equal(
        await maker.textContent("[data-test=lobby-no-profile]"),
        "No profile yet.",
      );
      assert.equal(await maker.$("[data-test=lobby-view-profile]"), null);
      await maker.click("[data-test=lobby-person-close]");
      // the bot's seat: its level
      await maker
        .locator("[data-seat] [data-test=player-name]")
        .first()
        .click();
      await maker.waitForSelector("[data-test=lobby-bot]");
      assert.match(
        await maker.textContent("[data-test=lobby-bot]"),
        /Club Bot.*Hits its share/,
      );
      await maker.keyboard.press("Escape");
      await maker.waitForSelector("[data-test=lobby-bot]", {
        state: "detached",
      });
      // Emotes are on (/versions.json's social.emotes, web 3.0.25) and replace the
      // Holler (docs/EMOTES.md "No more Holler"): no hollers between games, and no
      // MUTE HOLLERS on a person's sheet
      for (const p of [maker, guest])
        assert.equal(
          await p.locator("[data-test=lobby-hollers]").isVisible(),
          false,
        );
      await maker
        .locator("[data-member] [data-test=player-name]", {
          hasText: "Bold Birch",
        })
        .click();
      await maker.waitForSelector("[data-test=lobby-person]");
      assert.equal(await maker.locator("[data-test=player-mute]").count(), 0);
      await maker.click("[data-test=lobby-person-close]");
      // a member on no side (SIT OUT): the others read them under Watching, by name
      await youCard(guest);
      await guest.click("[data-test=sit-out]");
      await maker.waitForFunction(() =>
        /Bold Birch/.test(
          document.querySelector("[data-test=watchers-names]")?.textContent,
        ),
      );
      // nobody mutes a bot
      await maker
        .locator("[data-seat] [data-test=player-name]")
        .first()
        .click();
      await maker.waitForSelector("[data-test=lobby-bot]");
      assert.equal(await maker.locator("[data-test=player-mute]").count(), 0);
      await maker.keyboard.press("Escape");
      assert.deepEqual(maker.errors, []);
      assert.deepEqual(guest.errors, []);
    } finally {
      await close(maker, guest);
    }
  },
);

browserTest(
  "the PIN (the Pin board): the host sets one; someone new is asked, a wrong PIN says so, the right one joins",
  async () => {
    const code = makePitchCode();
    const host = await newPage("Mighty Maple", { make: true });
    const guest = await newPage("Bold Birch");
    try {
      await signIn(host, testAddress("pin-host"), "Mighty Maple");
      // Your profile (the You tab, web 3.1.2): the face and name, no Settings and no
      // account rows (those are Settings'), and no stray "null"
      await host.goto(`${env.base}/play/?${over("pitches,accounts")}`);
      await host.click("[data-test=home-account-card]", { timeout: 30000 });
      await host.waitForSelector("[data-test=account-card]");
      assert.equal(await host.$("[data-test=account-email]"), null);
      assert.equal(await host.$("[data-test=settings-heading]"), null);
      assert.doesNotMatch(
        await host.textContent("[data-test=profile-page]"),
        /\bnull\b/,
      );
      // the PIN is asked when the pitch is made (2.1.2), four numbers or none
      await makePitch(host, code, "pitches,accounts", { pin: "4071" });
      await sit(host, "A");
      await host.waitForFunction(() => window.__kubb.pitch.room.pinOn === true);
      // the lobby's head says it has one, a lock before PIN (the Lobby board); no
      // digits and no way to change it in the lobby
      const headPin = (page) =>
        page.waitForFunction(() =>
          / · PIN$/.test(
            document.querySelector("[data-test=lobby-head-line]")
              ?.textContent ?? "",
          ),
        );
      await headPin(host);
      assert.ok(await host.$("[data-test=lobby-head-line] .lobby-lock"));
      assert.equal(await host.$("[data-test=pitch-pin-input]"), null);
      assert.equal(await host.$("[data-test=pitch-pin-value]"), null);
      // someone new: the gate, the pitch and its host, no member made
      await guest.goto(`${env.base}/p/${code}?${over("pitches")}`);
      await guest.waitForSelector("[data-test=pin-gate]", { timeout: 30000 });
      assert.match(
        await guest.textContent("[data-test=pin-has]"),
        /^Ask Mighty Maple for it\.$/,
      );
      assert.equal(await guest.isDisabled("[data-test=pin-join]"), true);
      // a wrong PIN: said, the digits stay
      // a computer types (the number pad is a touchscreen's)
      assert.equal(
        await guest.locator("[data-test=pin-pad]").isVisible(),
        false,
      );
      await guest.keyboard.type("1111");
      await guest.click("[data-test=pin-join]");
      await guest.waitForSelector("[data-test=pin-said]:not([hidden])");
      assert.match(
        await guest.textContent("[data-test=pin-said]"),
        /^That is not it\.$/,
      );
      assert.equal(await guest.textContent("[data-test=pin-boxes]"), "1111");
      // Enter on a focused BACK is BACK's, never JOIN
      const joinsBefore = await guest.evaluate(
        () => window.__kubb.pitch.room.pinJoins,
      );
      await guest.focus("[data-test=pin-cancel]");
      await guest.evaluate(() => {
        const b = document.querySelector("[data-test=pin-cancel]");
        b.onclick = null;
        window.__cancelled = 0;
        b.addEventListener(
          "click",
          (e) => {
            e.stopImmediatePropagation();
            window.__cancelled++;
          },
          true,
        );
      });
      await guest.keyboard.press("Enter");
      assert.equal(await guest.evaluate(() => window.__cancelled), 1);
      assert.equal(
        await guest.evaluate(() => window.__kubb.pitch.room.pinJoins),
        joinsBefore,
        "no join from CANCEL's Enter",
      );
      // the right one, typed in the boxes: in, and the lobby
      await guest.focus("[data-test=pin-boxes]");
      for (let i = 0; i < 4; i++) await guest.keyboard.press("Backspace");
      await guest.keyboard.type("4071");
      await guest.keyboard.press("Enter");
      await guest.waitForFunction(
        () => window.__kubb.pitch?.state().status === "open",
        null,
        { timeout: 15000 },
      );
      assert.equal(await guest.locator("[data-test=pin-gate]").count(), 0);
      await guest.waitForSelector("[data-test=lobby]");
      // asked again on a later reconnect (its place given up): the gate goes once that
      // join is taken, not only on the first
      await guest.evaluate(() => {
        const p = window.__kubb.pitch;
        p.askPin({ why: "needed", retry: null, pitch: null });
        p.room.setStatus("reconnecting");
        p.room.setStatus("open");
      });
      assert.equal(await guest.locator("[data-test=pin-gate]").count(), 0);
      // a player who is not the host reads the same head, never the digits
      await headPin(guest);
      assert.equal(await guest.$("[data-test=pitch-pin-value]"), null);
      // a join that then fails for good (a full pitch, say): its notice, not the gate
      const third = await newPage("Gentle Ginkgo");
      try {
        await third.goto(`${env.base}/p/${code}?${over("pitches")}`);
        await third.waitForSelector("[data-test=pin-gate]", { timeout: 30000 });
        await third.evaluate(() => {
          const p = window.__kubb.pitch;
          p.joinFailed(Object.assign(new Error("Full."), { code: "full" }));
        });
        assert.equal(await third.locator("[data-test=pin-gate]").count(), 0);
        assert.equal(
          await third.evaluate(() =>
            [...document.querySelectorAll("#ui > *")].some((e) => e.inert),
          ),
          false,
          "nothing left inert",
        );
      } finally {
        await close(third);
      }
      // another member sets a new PIN (a 2.0 app's host after this one): the digits
      // this device remembered go, and the row says the pitch has one
      await host.evaluate(() =>
        window.__kubb.pitch.room.frame({
          t: "pin",
          pin: true,
          by: "someone-else",
        }),
      );
      await headPin(host);
      assert.deepEqual(host.errors, []);
      assert.deepEqual(guest.errors, []);
    } finally {
      await close(host, guest);
    }
  },
);

// The owner shares (the 3.0 polish's Join board): a pitch with a PIN asks one thing, may
// this link skip it? On, the PIN rides in the link's fragment (#pin=NNNN, never shown),
// and a friend who opens it goes straight in, the fragment gone from the address.
browserTest(
  "a link that skips the PIN: the owner's share sheet, and a friend straight in",
  async () => {
    const code = makePitchCode();
    const host = await newPage("Mighty Maple", { make: true });
    const guest = await newPage("Bold Birch");
    try {
      await signIn(host, testAddress("pin-link"), "Mighty Maple");
      await makePitch(host, code, "pitches,accounts", { pin: "5302" });
      await sit(host, "A");
      await host.waitForFunction(() => window.__kubb.pitch.room.pinOn === true);
      // a card takes the keyboard's focus, and gives it back to its opener on close
      // (Codex on #474)
      await host.focus("[data-test=lobby-menu]");
      await host.keyboard.press("Enter");
      await host.waitForSelector("[data-test=lobby-menu-card]");
      await host.waitForFunction(() =>
        document.activeElement?.closest("[data-test=lobby-menu-card]"),
      );
      await host.keyboard.press("Escape");
      await host.waitForFunction(
        () => document.activeElement?.dataset.test === "lobby-menu",
      );
      await lobbyMenu(host, "share");
      await host.waitForSelector("[data-test=share-pitch]");
      // the share card takes the menu's place (Codex on #474)
      await host.waitForSelector("[data-test=lobby-menu-card]", {
        state: "detached",
      });
      assert.equal(await host.isChecked("[data-test=share-skip]"), true);
      assert.match(
        await host.textContent("[data-test=share-note]"),
        /^Anyone with this link gets in\./,
      );
      // the link as shown never carries the digits
      assert.doesNotMatch(
        await host.textContent("[data-test=share-link]"),
        /pin|5302/,
      );
      await host.uncheck("[data-test=share-skip]");
      assert.equal(
        await host.textContent("[data-test=share-note]"),
        "They will need the PIN from you.",
      );
      await host.click("[data-test=share-close]");
      assert.equal(await host.locator("[data-test=share-pitch]").count(), 0);

      await guest.goto(`${env.base}/p/${code}?${over("pitches")}#pin=5302`);
      await guest.waitForSelector("body[data-ready='1']", { timeout: 30000 });
      await guest.waitForFunction(
        () => window.__kubb?.pitch?.state().status === "open",
        null,
        { timeout: 30000 },
      );
      await guest.waitForSelector("[data-test=lobby]");
      assert.equal(await guest.locator("[data-test=pin-gate]").count(), 0);
      assert.equal(await guest.evaluate(() => location.hash), "");
      assert.deepEqual(host.errors, []);
      assert.deepEqual(guest.errors, []);
    } finally {
      await close(host, guest);
    }
  },
);

browserTest(
  "typed names (3.0): the making card's name is typed or empty, never spun; a refusal is said under it",
  async () => {
    const from = makePitchCode();
    const maker = await newPage("Mighty Maple");
    try {
      await signIn(maker, testAddress("typed-maker"), "Mighty Maple");
      await maker.goto(
        `${env.base}/p/${from}?make=1&${over("pitches,accounts,typedNames")}`,
      );
      await maker.waitForSelector("[data-test=make-pitch]", { timeout: 30000 });
      // the box is there at once, optional; nothing spun, no SHUFFLE
      assert.equal(
        await maker
          .locator("[data-test=make-pitch-name-typed-field]")
          .isVisible(),
        true,
      );
      assert.equal(
        await maker.locator("[data-test=make-pitch-shuffle]").count(),
        0,
      );
      assert.equal(
        await maker.inputValue("[data-test=make-pitch-name-typed]"),
        "",
      );
      assert.match(
        await maker.textContent("[data-test=make-pitch-name]"),
        /Name\s*\(you can skip it\)/,
      );
      assert.equal(
        await maker.textContent("[data-test=make-pitch-name-typed-said]"),
        "Leave it empty and the pitch goes by its tag. We check every name is kind.",
      );
      await maker.fill("[data-test=make-pitch-name-typed]", "Ab");
      assert.equal(
        await maker.textContent("[data-test=make-pitch-name-typed-said]"),
        "That name is too short.",
      );
      // MAKE with a short name: nothing asked
      await maker.click("[data-test=make-pitch-go]");
      assert.equal(
        await maker.evaluate(() => !!window.__kubb.pitch.room),
        false,
      );
      // the api refuses one (this machine's stand-in judge: "grumpy"): said under the
      // box with names to try, and the card stays
      await maker.fill("[data-test=make-pitch-name-typed]", "Grumpy Garden");
      await maker.click("[data-test=make-pitch-go]");
      await maker.waitForFunction(() =>
        /family friendly/.test(
          document.querySelector("[data-test=make-pitch-name-typed-said]")
            ?.textContent ?? "",
        ),
      );
      assert.ok(
        (await maker
          .locator("[data-test=make-pitch-name-typed-chip]")
          .count()) > 0,
      );
      assert.equal(
        await maker.evaluate(() => !!window.__kubb.pitch.room),
        false,
      );
      // emptied, the pitch is made with no name: it goes by its tag, shown once
      await maker.fill("[data-test=make-pitch-name-typed]", "");
      await maker.click("[data-test=make-pitch-go]");
      await maker.waitForSelector("[data-test=lobby]");
      await maker.waitForFunction(
        () => !!window.__kubb.pitch.room?.doc?.pitchTag,
      );
      const doc = await maker.evaluate(() => window.__kubb.pitch.room.doc);
      assert.equal(doc.pitchName ?? null, null);
      assert.equal(
        await maker.textContent("[data-test=lobby-pitch-name-text]"),
        doc.pitchTag,
      );
      assert.equal(
        await maker.locator("[data-test=lobby-pitch-tag]").isHidden(),
        true,
      );

      // a typed name (this machine's api judges it with a stand-in): the lobby's
      // title, its tag under it
      await maker.goto(
        `${env.base}/p/${makePitchCode()}?make=1&${over("pitches,accounts,typedNames")}`,
      );
      await maker.waitForSelector("[data-test=make-pitch]", { timeout: 30000 });
      await maker.fill("[data-test=make-pitch-name-typed]", "Grandma's Garden");
      await maker.click("[data-test=make-pitch-go]");
      await maker.waitForSelector("[data-test=lobby]");
      await maker.waitForFunction(
        () =>
          document.querySelector("[data-test=lobby-pitch-name-text]")
            ?.textContent === "Grandma's Garden",
      );
      const named = await maker.evaluate(() => window.__kubb.pitch.room.doc);
      assert.equal(named.pitchName, "Grandma's Garden");
      assert.match(
        await maker.textContent("[data-test=lobby-pitch-tag]"),
        new RegExp(named.pitchTag),
      );
      assert.deepEqual(maker.errors, []);
    } finally {
      await maker.context().close();
    }
  },
);

browserTest(
  "the pitch record (3.0): START A PITCH asks the api for the pitch, then joins its code",
  async () => {
    const from = makePitchCode();
    const maker = await newPage("Mighty Maple");
    const guest = await newPage("Bold Birch");
    try {
      await signIn(maker, testAddress("record-maker"), "Mighty Maple");
      // a lasting pitch, signed in: Open, with a PIN
      await maker.goto(
        `${env.base}/p/${from}?make=1&${over("pitches,accounts")}`,
      );
      await maker.waitForSelector("[data-test=make-pitch]", { timeout: 30000 });
      // the card comes before any join
      assert.equal(
        await maker.evaluate(() => !!window.__kubb.pitch.room),
        false,
      );
      await maker.click("[data-test=make-pitch-scene-night]");
      await maker.click('.make-pitch .seg [data-value="open"]');
      await maker.click(
        '[data-test=make-pitch-pin-row] .seg [data-value="on"]',
      );
      await maker.fill("[data-test=make-pitch-pin]", "0420");
      await maker.click("[data-test=make-pitch-go]");
      await maker.waitForSelector("[data-test=lobby]");
      await maker.waitForFunction(
        () => window.__kubb.pitch?.state().status === "open",
      );
      const code = await maker.evaluate(() => window.__kubb.pitch.code);
      assert.match(code, /^[2-9a-hjkmnp-z]{12}$/);
      assert.notEqual(code, from, "the api's code, not the link's");
      const url = new URL(maker.url());
      assert.equal(url.pathname, `/p/${code}`);
      assert.equal(url.searchParams.get("make"), null);
      // the api keeps the record: fixed, Open, with a PIN, the maker's
      const rec = await maker.request.get(`${env.base}/api/pitch/${code}`, {
        headers: { origin: env.base },
      });
      assert.equal(rec.status(), 200, await rec.text());
      const { pitch } = await rec.json();
      assert.equal(pitch.scene, "night");
      assert.equal(pitch.mode, "open");
      assert.equal(pitch.pin, true);
      assert.equal(pitch.quick, false);
      assert.ok(Number.isSafeInteger(pitch.made));
      // the document holds what the record does: no name (nothing is spun), its tag
      await maker.waitForFunction(
        () => window.__kubb.pitch.room.doc?.pitchTag != null,
      );
      const doc = await maker.evaluate(() => window.__kubb.pitch.room.doc);
      assert.equal(doc.settings.scene, "night");
      assert.equal(
        await maker.evaluate(() => window.__kubb.pitch.state().open),
        true,
      );
      assert.equal(pitch.name, null);
      assert.equal(doc.pitchName ?? null, null);
      assert.equal(doc.pitchTag, pitch.tag);
      assert.equal(
        await maker.textContent("[data-test=lobby-pitch-name-text]"),
        pitch.tag,
      );
      assert.equal(
        await maker.locator("[data-test=lobby-pitch-tag]").isHidden(),
        true,
        "the tag once",
      );
      assert.equal(await maker.evaluate(() => window.__kubb.pitch.fixed), true);
      assert.deepEqual(maker.errors, []);

      // a guest's quick pitch: the scene only, no sign-in, no name: its tag
      const quickFrom = makePitchCode();
      await guest.goto(
        `${env.base}/p/${quickFrom}?make=1&${over("pitches,accounts")}`,
      );
      await guest.waitForSelector("[data-test=make-pitch-quick]", {
        timeout: 30000,
      });
      await guest.click("[data-test=make-pitch-go]");
      await guest.waitForSelector("[data-test=lobby]");
      await guest.waitForFunction(
        () => window.__kubb.pitch?.state().status === "open",
      );
      const quick = await guest.evaluate(() => window.__kubb.pitch.code);
      assert.notEqual(quick, quickFrom);
      const c = await guest.request.get(`${env.base}/api/pitch/${quick}`, {
        headers: { origin: env.base },
      });
      assert.equal(c.status(), 200, await c.text());
      const cp = (await c.json()).pitch;
      assert.equal(cp.quick, true);
      assert.equal(cp.name, null);
      assert.match(cp.tag, /^#[2-9A-HJKMNP-TV-Z]{8}$/);
      assert.equal(cp.mode, "invite");
      assert.equal(cp.pin, false);
      assert.deepEqual(guest.errors, []);
    } finally {
      await close(maker, guest);
    }
  },
);

browserTest(
  "your pitches (3.0): Yours on Pick a pitch, a pitch's card, the owner's PIN and PULL UP STAKES",
  async () => {
    const maker = await newPage("Mighty Maple");
    const other = await newPage("Bold Birch");
    const headers = { origin: env.base };
    const home = `${env.base}/play/?${over("pitches,accounts")}#pitches`;
    let yours = [];
    try {
      await signIn(maker, testAddress("yours-maker"), "Mighty Maple");
      await signIn(other, testAddress("yours-other"), "Bold Birch");
      const made = await maker.request.post(`${env.base}/api/pitches`, {
        headers,
        // no name: it goes by its tag
        data: { scene: "night", mode: "open", pin: "0420" },
      });
      assert.equal(made.status(), 201, await made.text());
      const { code, tag } = (await made.json()).pitch;
      assert.match(tag, /^#[2-9A-HJKMNP-TV-Z]{8}$/);
      // the other player follows it
      const follow = await other.request.put(
        `${env.base}/api/account/watch/${code}`,
        { headers },
      );
      assert.ok(follow.status() < 300, await follow.text());

      // the maker's Yours: the row the api sends, by its tag
      yours = [
        listRow({
          code,
          tag,
          scene: "night",
          pin: true,
          mine: true,
          why: "yours",
        }),
      ];
      const asked = await mockList(maker, (q) =>
        q.filter === "yours" ? listOf(yours) : listOf([]),
      );
      await maker.goto(home);
      await maker.waitForSelector("[data-test=home-account-card]", {
        timeout: 30000,
      });
      await maker.click("[data-test=pick-filter-yours]");
      const row = `[data-test=pick-row][data-code="${code}"]`;
      await maker.waitForSelector(row, { timeout: 30000 });
      assert.equal(asked.at(-1).filter, "yours");
      assert.equal(await maker.textContent(`${row} .pick-row-name`), tag);
      assert.match(
        await maker.textContent(row),
        /Camping · .*PIN.* · no games yet/,
      );
      // the row shows its scene's own picture, the drawn postcard, not the sky and
      // ground it stands on until then (src/ui/scene-picture.js)
      await maker.waitForFunction(drawnPicture, `${row} .pick-pic`);
      assert.equal(
        await maker.getAttribute(`${row} .pick-pic`, "data-scene"),
        "night",
      );
      // its card: its tag as its title (shown once), scene and mode, no regulars yet,
      // the PIN for the owner
      await maker.click(`${row} [data-test=pick-row-card]`);
      await maker.waitForSelector("[data-test=pitch-card-name]");
      assert.equal(await maker.textContent("[data-test=pitch-card-name]"), tag);
      assert.equal(
        await maker.locator("[data-test=pitch-card-tag]").count(),
        0,
      );
      assert.match(
        await maker.textContent("[data-test=pitch-card-line]"),
        /^Camping · Open · \s*PIN$/,
      );
      assert.match(
        await maker.textContent("[data-test=pitch-card-games]"),
        /^0 games/,
      );
      // its scene's picture is the same drawn postcard the row shows
      await maker.waitForFunction(
        drawnPicture,
        "[data-test=pitch-card] .scene-pic[data-scene=night]",
      );
      assert.equal(
        await maker.getAttribute(
          "[data-test=pitch-card] .scene-pic > img",
          "src",
        ),
        await maker.getAttribute(`${row} .pick-pic > img`, "src"),
      );
      // CHANGE SCENE: the picker stands over the card (one layer for every sheet,
      // the one opened last on top), each tile the scene's own picture
      await maker.click("[data-test=pitch-card-scene]");
      const picker = "[data-test=pitch-card-scene-picker]";
      await maker.waitForSelector(picker);
      await maker.waitForFunction(
        drawnPicture,
        `${picker} [data-test=pitch-card-scene-picker-tile-beach] .scene-pic`,
      );
      assert.equal(
        await maker.$$eval(
          `${picker} .tile .scene-pic[data-drawn="1"] > img`,
          (imgs) => new Set(imgs.map((i) => i.src)).size,
        ),
        9,
      );
      assert.ok(
        await maker.$eval(picker, (el) => {
          const r = el.getBoundingClientRect();
          const hit = document.elementFromPoint(
            r.left + r.width / 2,
            r.top + r.height / 2,
          );
          return el.contains(hit);
        }),
        "the scene picker is on top of the pitch card",
      );
      // Escape closes the picker alone: the card under it stays
      await maker.keyboard.press("Escape");
      await maker.waitForSelector(picker, { state: "detached" });
      assert.equal(await maker.locator("[data-test=pitch-card]").count(), 1);
      // the nine three by three, as on Make a pitch; DONE closes it
      await maker.click("[data-test=pitch-card-scene]");
      await maker.waitForSelector(picker);
      assert.equal(
        await maker.locator(`${picker} .tiles-flat > .tile`).count(),
        9,
      );
      assert.equal(await maker.locator(`${picker} .tile-group`).count(), 0);
      await maker.click("[data-test=pitch-card-scene-picker-go]");
      await maker.waitForSelector(picker, { state: "detached" });
      assert.equal(
        await maker.textContent("[data-test=pitch-card-pin]"),
        "PIN 0420Only you see it.",
      );
      assert.match(
        await maker.textContent("[data-test=pitch-card-regulars]"),
        // the maker is its first player, before any game
        /^Played here\s*1 player\s*You\s*0 games$/,
      );
      assert.ok(
        (
          await maker.getAttribute("[data-test=pitch-card-open]", "href")
        ).startsWith(`/p/${code}`),
      );
      // the card is a page of its own: the browser's back closes it, and Pick a pitch
      // is as it was, Yours still picked; DONE goes back the same way
      const pages = await maker.evaluate(() => history.length);
      await maker.goBack();
      await maker.waitForSelector("[data-test=pitch-card]", {
        state: "detached",
      });
      assert.equal(
        await maker.getAttribute(
          "[data-test=pick-filter-yours]",
          "aria-pressed",
        ),
        "true",
      );
      assert.equal(await maker.evaluate(() => location.pathname), "/play/");
      await maker.click(`${row} [data-test=pick-row-card]`);
      await maker.waitForSelector("[data-test=pitch-card-pin]");
      await maker.click("[data-test=pitch-card-done]");
      await maker.waitForSelector("[data-test=pitch-card]", {
        state: "detached",
      });
      // DONE took its history entry back off: no entry piles up
      await maker.waitForFunction(
        (n) => history.length <= n && !history.state?.youDepth,
        pages,
      );
      await maker.click(`${row} [data-test=pick-row-card]`);
      await maker.waitForSelector("[data-test=pitch-card-pin]");
      // PULL UP STAKES asks first; KEEP IT goes back
      await maker.click("[data-test=pitch-card-stakes]");
      await maker.waitForSelector("[data-test=stakes-title]");
      // the focus moves on the next frame
      await maker.waitForFunction(
        () => document.activeElement?.dataset.test === "stakes-no",
      );
      await maker.click("[data-test=stakes-no]");
      await maker.waitForSelector("[data-test=pitch-card-pin]");
      await maker.click("[data-test=pitch-card-stakes]");
      yours = [];
      await maker.click("[data-test=stakes-yes]");
      await maker.waitForSelector("[data-test=pitch-card-faded]");
      assert.equal(
        await maker.locator("[data-test=pitch-card-open]").count(),
        0,
      );
      assert.equal(
        await maker.locator("[data-test=pitch-card-stakes]").count(),
        0,
      );
      // faded at once: the record says so, and the list is asked again
      const rec = await maker.request.get(`${env.base}/api/pitch/${code}`, {
        headers,
      });
      assert.ok((await rec.json()).pitch.faded);
      // its link is a dead link now (the Join board): the pitch server refuses a join
      // with `faded` and the pitch's name and scene alone, and its maker, with no record
      // read yet, is offered OPEN AGAIN from the record the page reads then (the local
      // pitch server learns of the fading only from a push, so the page is handed the
      // refusal's card here, its record forgotten)
      const linkPage = await maker.context().newPage();
      try {
        await linkPage.goto(
          `${env.base}/p/${code}?${over("pitches,accounts")}`,
        );
        await linkPage.waitForSelector("body[data-ready='1']", {
          timeout: 30000,
        });
        await linkPage.evaluate(() => {
          const p = window.__kubb.pitch;
          p.record = null;
          return p.showGone("faded", { name: null, scene: "beach" });
        });
        await linkPage.waitForSelector("[data-test=gone-open-again]", {
          timeout: 15000,
        });
        assert.equal(await linkPage.$("[data-test=gone-list]"), null);
      } finally {
        await linkPage.close();
      }
      await maker.click("[data-test=pitch-card-done]");
      await maker.waitForSelector("[data-test=pick-empty]");
      assert.match(
        await maker.textContent("[data-test=pick-empty]"),
        /No pitches yet/,
      );

      // signed out: Yours asks to sign in
      const guest = await newPage("Jolly Pine");
      try {
        await mockList(guest, () => ({
          status: 401,
          body: { error: "signed-out" },
        }));
        await guest.goto(home);
        await guest.waitForSelector("[data-test=pick-filter-yours]", {
          timeout: 30000,
        });
        await guest.click("[data-test=pick-filter-yours]");
        await guest.waitForSelector("[data-test=pick-signed-out]");
      } finally {
        await close(guest);
      }
      assert.deepEqual(maker.errors, []);
    } finally {
      await close(maker, other);
    }
  },
);

browserTest(
  "your pitches (3.0): a pitch you follow, from Following: its card has no PIN and no PULL UP STAKES",
  async () => {
    const maker = await newPage("Mighty Maple");
    const other = await newPage("Bold Birch");
    const headers = { origin: env.base };
    try {
      await signIn(maker, testAddress("follow-maker"), "Mighty Maple");
      await signIn(other, testAddress("follow-other"), "Bold Birch");
      const made = await maker.request.post(`${env.base}/api/pitches`, {
        headers,
        data: {
          name: "Acorn Green",
          scene: "beach",
          mode: "invite",
          pin: "1234",
        },
      });
      assert.equal(made.status(), 201, await made.text());
      const { code } = (await made.json()).pitch;
      await other.request.put(`${env.base}/api/account/watch/${code}`, {
        headers,
      });
      await mockList(other, (q) =>
        q.filter === "following"
          ? listOf([
              listRow({
                code,
                name: "Acorn Green",
                scene: "beach",
                mode: "invite",
                pin: true,
                followed: true,
              }),
            ])
          : listOf([]),
      );
      await other.goto(`${env.base}/play/?${over("pitches,accounts")}#pitches`);
      await other.waitForSelector("[data-test=home-account-card]", {
        timeout: 30000,
      });
      await other.click("[data-test=pick-filters-more]");
      await other.click("[data-test=pick-filter-following]");
      const row = `[data-test=pick-row][data-code="${code}"]`;
      await other.waitForSelector(row, { timeout: 30000 });
      // follow is on the card alone: the row has none
      assert.equal(await other.$(`${row} [data-test*=follow]`), null);
      await other.click(`${row} [data-test=pick-row-card]`);
      await other.waitForSelector("[data-test=pitch-card-name]");
      // its PIN is said by a lock and the word (the PitchCard board), never its digits
      assert.match(
        await other.textContent("[data-test=pitch-card-line]"),
        /^Beach · Invite · \s*PIN$/,
      );
      // signed in: the card says it is followed, with UNFOLLOW
      await other.waitForSelector(
        "[data-test=pitch-card-following][data-following='1']",
      );
      assert.equal(
        await other.textContent("[data-test=pitch-card-follow]"),
        "UNFOLLOW",
      );
      assert.equal(await other.$("[data-test=pitch-card-pin]"), null);
      assert.equal(await other.$("[data-test=pitch-card-stakes]"), null);
      assert.ok(await other.$("[data-test=pitch-card-open]"));
      // Escape closes it (the focus moves into the card on the next frame)
      await other.waitForFunction(() =>
        document.activeElement?.closest("[data-test=pitch-card]"),
      );
      await other.keyboard.press("Escape");
      await other.waitForFunction(
        () => !document.querySelector("[data-test=pitch-card]"),
      );
      assert.deepEqual(other.errors, []);
      // a guest (no account) sees neither FOLLOW nor Following on the same card, and
      // nothing asks them to sign in in its place (Jamie, 2026-12-11: "you can only
      // follow a pitch if you have an account")
      const guest = await newPage("Calm Cedar");
      try {
        await mockList(guest, () =>
          listOf([
            listRow({
              code,
              name: "Acorn Green",
              scene: "beach",
              mode: "invite",
            }),
          ]),
        );
        // six players have played there: the card names four, then SEE ALL 6
        const who = ["Ada", "Bo", "Cy", "Di", "Ed", "Flo"].map((n, i) => ({
          name: `${n} Moss`,
          king: "day",
          tag: `#${"ABCDEFGH".slice(i)}${"23456789".slice(0, i)}`,
          games: 9 - i,
          last: Math.floor(Date.now() / 1000) - i * 3600,
        }));
        // Last played answers slowly, Most games at once: a sort picked while the
        // other is still loading shows its own six rows alone, never both
        await guest.route(`**/api/pitch/${code}/players**`, async (route) => {
          const last =
            new URL(route.request().url()).searchParams.get("sort") === "last";
          if (last && slow) await new Promise((r) => setTimeout(r, 1500));
          await route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({
              players: last ? [...who].reverse() : who,
              total: 6,
              next: null,
            }),
          });
        });
        let slow = false;
        await guest.goto(
          `${env.base}/play/?${over("pitches,accounts")}#pitches`,
        );
        await guest.waitForSelector(row, { timeout: 30000 });
        await guest.click(`${row} [data-test=pick-row-card]`);
        await guest.waitForSelector("[data-test=pitch-card-name]");
        await guest.waitForSelector("[data-test=pitch-card-games]");
        // SEE ALL is a page under the card's: the browser's back goes to the card,
        // and back again to Pick a pitch
        await guest.click("[data-test=pitch-card-players-all]");
        await guest.waitForSelector("[data-test=pitch-players-list] li");
        assert.equal(
          await guest.locator("[data-test=pitch-players-list] li").count(),
          6,
        );
        await guest.goBack();
        await guest.waitForSelector("[data-test=pitch-players]", {
          state: "detached",
        });
        assert.equal(await guest.locator("[data-test=pitch-card]").count(), 1);
        // and BACK does the same
        slow = true;
        await guest.click("[data-test=pitch-card-players-all]");
        const sortBtn = (v) =>
          `[data-test=pitch-players] [data-key=pitch-players-sort] [data-value=${v}]`;
        await guest.click(sortBtn("last"));
        await guest.click(sortBtn("games"));
        await guest.waitForTimeout(2000);
        assert.deepEqual(
          await guest.$$eval("[data-test=pitch-players-list] li", (lis) =>
            lis.map((li) => li.textContent.match(/\w+ Moss/)?.[0]),
          ),
          ["Ada Moss", "Bo Moss", "Cy Moss", "Di Moss", "Ed Moss", "Flo Moss"],
        );
        slow = false;
        // pages stack: the card, who played here, a player (a sheet), one of their
        // pitches' card. Back from that card lands on the player over the first two,
        // which stay (each page entry knows its depth)
        await guest.route("**/api/tag/**", (route) =>
          route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({
              kind: "player",
              player: {
                name: "Ada Moss",
                king: "day",
                tag: who[0].tag,
                badges: {},
                pitchList: [
                  { code, scene: "beach", name: "Acorn Green", games: 3 },
                ],
                pitchesTotal: 1,
              },
            }),
          }),
        );
        await guest.click(
          "[data-test=pitch-players-list] li:first-child button",
        );
        await guest.click("[data-test=player-page-pitch] button");
        await guest.waitForFunction(
          () =>
            document.querySelectorAll("[data-test=pitch-card]").length === 2,
        );
        await guest.goBack();
        await guest.waitForFunction(
          () =>
            document.querySelectorAll("[data-test=pitch-card]").length === 1,
        );
        assert.equal(
          await guest.locator("[data-test=pitch-players]").count(),
          1,
        );
        assert.equal(await guest.locator("[data-test=player-page]").count(), 1);
        await guest.click("[data-test=player-done]");
        await guest.waitForSelector("[data-test=player-page]", {
          state: "detached",
        });
        await guest.click("[data-test=pitch-players-back]");
        await guest.waitForSelector("[data-test=pitch-players]", {
          state: "detached",
        });
        assert.equal(await guest.locator("[data-test=pitch-card]").count(), 1);
        assert.equal(await guest.$("[data-test=pitch-card-follow]"), null);
        assert.equal(await guest.$("[data-test=pitch-card-following]"), null);
        assert.doesNotMatch(
          await guest.textContent("[data-test=pitch-card]"),
          /FOLLOW|Following|SIGN IN/,
        );
        await guest.goBack();
        await guest.waitForSelector("[data-test=pitch-card]", {
          state: "detached",
        });
        await guest.waitForSelector(row);
        assert.deepEqual(guest.errors, []);
      } finally {
        await close(guest);
      }
    } finally {
      await close(maker, other);
    }
  },
);
