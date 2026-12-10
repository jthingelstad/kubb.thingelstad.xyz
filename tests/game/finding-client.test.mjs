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
import { serve, VIEWPORTS, played, socialOff } from "./browser.mjs";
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
  { off = false, where = null } = {},
) {
  // where: a device location the browser already shares with the page
  const ctx = await env.browser.newContext({
    ...VIEWPORTS.desktop,
    ...(where ? { geolocation: where, permissions: ["geolocation"] } : {}),
  });
  if (off) await socialOff(ctx);
  await played(ctx);
  await ctx.addInitScript((n) => {
    localStorage.setItem("kubb:name", JSON.stringify(n));
    localStorage.setItem("kubb:howtoSeen", "true");
  }, name);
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
    data: { email, turnstile: "pass", over13: true, newsletter: false },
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

const close = (...pages) => Promise.all(pages.map((p) => p.context().close()));

browserTest(
  "switch off: the home keeps its open games list, a pitch joins with revision 2",
  async () => {
    const page = await newPage(undefined, { off: true });
    try {
      await page.goto(`${env.base}/play/?${over("")}`);
      await page.waitForSelector("body[data-ready='1']", { timeout: 30000 });
      assert.equal(await page.$("[data-test=playing-now]"), null);
      assert.ok(await page.$("#online [data-pitchserver]"));
      const code = makePitchCode();
      await openPitch(page, code, "");
      assert.equal(await page.evaluate(() => window.__kubb.pitch.room.rev), 2);
      assert.equal(await page.$("[data-test=seat-bot]"), null);
      assert.equal(
        await page.$eval("[data-test=lobby-finding]", (e) => e.hidden),
        true,
      );
      assert.deepEqual(page.errors, []);
    } finally {
      await close(page);
    }
  },
);

browserTest(
  "switch on: Playing now shows the three house pitches by name, and one opens",
  async () => {
    const page = await newPage();
    try {
      await page.goto(`${env.base}/play/?${over("pitches")}#online`);
      await page.waitForSelector("[data-test=playing-now]", { timeout: 30000 });
      // the classic list gives way
      assert.equal(await page.$("#online [data-pitchserver]"), null);
      await page.waitForFunction(
        () =>
          document.querySelectorAll("[data-test=find-house] li").length === 3,
      );
      await page.waitForFunction(() =>
        document
          .querySelector("[data-test=find-house]")
          .textContent.includes("Sapling Meadow"),
      );
      const rows = await page.$$eval("[data-test=find-house] li", (els) =>
        els.map((e) => [e.dataset.level, e.dataset.pitch, e.textContent]),
      );
      assert.deepEqual(
        rows.map((r) => r[0]),
        ["beginner", "club", "pro"],
      );
      assert.equal(rows[1][1], "kubbhaus2cub");
      assert.ok(rows[1][2].includes("Clubhouse Green · Club"), rows[1][2]);
      assert.ok(rows[1][2].includes("Nobody on now"));
      // signed out, no location shared: near me asks for it, and asks the browser nothing
      assert.ok(
        (await page.textContent("[data-test=find-near-status]")).includes(
          "Use your location",
        ),
      );
      assert.equal(
        await page.$eval("[data-test=find-near-use]", (e) => e.hidden),
        false,
      );
      await page.click("[data-test=house-club]");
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
      await page.click("[data-test=join-A]");
      await page.click("[data-test=add-computer-B]");
      await page.waitForSelector("[data-test=seat-bot]");
      assert.equal(await page.textContent("[data-test=seat-bot]"), "BOT");
      assert.deepEqual(page.errors, []);
    } finally {
      await close(page);
    }
  },
);

browserTest(
  "a signed-in player's card shows to the others, and FOLLOW keeps the pitch",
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
      // the card shows on a team's roster
      await maker.click("[data-test=join-A]");
      await openPitch(guest, code, "pitches");
      await guest.waitForSelector("[data-test=member-card]", {
        timeout: 15000,
      });
      const card = await guest.textContent("[data-test=member-card]");
      assert.ok(card.includes("king"), card);
      assert.ok(card.includes("United States"), card);
      assert.ok(await guest.$("[data-test=member-signed-in]"));
      // the guest has no account: no FOLLOW, and the line says to sign in; the maker has one
      assert.equal(
        await guest.$eval("[data-test=pitch-watch]", (e) => e.hidden),
        true,
      );
      assert.equal(
        await guest.textContent("[data-test=pitch-watch-note]"),
        "Sign in to follow this pitch.",
      );
      await maker.waitForSelector("[data-test=pitch-watch]:not([hidden])");
      assert.ok(
        (await maker.textContent("[data-test=pitch-watch-note]")).includes(
          "Your iPhone tells you when this one is playing",
        ),
      );
      await maker.click("[data-test=pitch-watch]");
      await maker.waitForFunction(
        () =>
          document
            .querySelector("[data-test=pitch-watch]")
            .getAttribute("aria-pressed") === "true",
      );
      assert.equal(
        await maker.textContent("[data-test=pitch-watch]"),
        "FOLLOWING ✓",
      );
      const list = await maker.request.get(`${env.base}/api/account/watch`, {
        headers: { origin: env.base },
      });
      assert.ok((await list.json()).watching.some((w) => w.code === code));
      assert.deepEqual(maker.errors, []);
      assert.deepEqual(guest.errors, []);
    } finally {
      await close(maker, guest);
    }
  },
);

browserTest(
  "the home says who is signed in: SIGN IN, then the card's name and king",
  async () => {
    const out = await newPage("Bold Birch");
    const signed = await newPage("Mighty Maple");
    const off = await newPage("Bold Birch", { off: true });
    try {
      await out.goto(`${env.base}/play/?${over("accounts")}`);
      await out.waitForSelector("[data-test=home-signin]", { timeout: 30000 });
      assert.equal(await out.textContent("[data-test=home-signin]"), "SIGN IN");
      await out.click("[data-test=home-signin]");
      await out.waitForSelector("[data-test=signin-sheet]");

      await signIn(signed, testAddress("home"), "Mighty Maple");
      await signed.goto(`${env.base}/play/?${over("accounts")}`);
      await signed.waitForSelector("[data-test=home-account-name]", {
        timeout: 30000,
      });
      assert.equal(
        await signed.textContent("[data-test=home-account-name]"),
        "Mighty Maple",
      );
      assert.equal(
        await signed.getAttribute("[data-test=home-account-card]", "href"),
        "/settings/",
      );

      await off.goto(`${env.base}/play/?${over("")}`);
      await off.waitForSelector("body[data-ready='1']", { timeout: 30000 });
      await off.waitForTimeout(300);
      assert.equal(
        await off.$eval("[data-test=home-account]", (e) => e.hidden),
        true,
      );
      assert.deepEqual(signed.errors, []);
      assert.deepEqual(off.errors, []);
    } finally {
      await close(out, signed, off);
    }
  },
);

browserTest(
  "a pitch's place is a point: USE MY LOCATION, then it is near a player nearby",
  async () => {
    const code = makePitchCode();
    // two spots in Minneapolis about 4 km apart
    const maker = await newPage("Mighty Maple", {
      where: { latitude: 44.97771, longitude: -93.26511 },
    });
    const nearby = await newPage("Bold Birch", {
      where: { latitude: 44.95, longitude: -93.25 },
    });
    try {
      await signIn(maker, testAddress("placer"), "Mighty Maple");
      await openPitch(maker, code, "pitches,accounts");
      // Who can find it (2.1.2): one choice, Invite only to begin with; the lobby's own
      // Who can join row has given way to it
      const vis = () =>
        maker.getAttribute(
          "[data-test=pitch-visibility] [aria-checked=true]",
          "data-value",
        );
      await maker.waitForSelector("[data-test=pitch-visibility]:not([hidden])");
      assert.equal(await vis(), "invite");
      assert.equal(await maker.$("[data-test=lobby-access]"), null);
      // Open, nearby with no place yet: where it is first, then it is listed
      await maker.click('[data-test=pitch-visibility] [data-value="nearby"]');
      await maker.waitForSelector(
        "[data-test=pitch-place-editor]:not([hidden])",
      );
      // the town search here has no REMOVE (the profile's alone: a pitch's place needs one)
      assert.equal(
        await maker
          .locator(
            "[data-test=pitch-place-editor] [data-test=card-city-remove]",
          )
          .isHidden(),
        true,
      );
      await maker.click("[data-test=pitch-place-here]");
      await maker.waitForFunction(() =>
        /about 1 km/.test(
          document.querySelector("[data-test=pitch-place-where]")
            ?.textContent ?? "",
        ),
      );
      await maker.click("[data-test=pitch-place-save]");
      await maker.waitForFunction(
        () =>
          document
            .querySelector("[data-test=pitch-visibility] [aria-checked=true]")
            ?.getAttribute("data-value") === "nearby",
      );
      assert.equal(
        await maker.evaluate(() => window.__kubb.pitch.state().open),
        true,
        "Open, nearby is open",
      );
      // the api kept the point to 0.01 degree, and tells only its maker
      const mine = await maker.request.get(
        `${env.base}/api/pitch/${code}/place`,
      );
      assert.deepEqual((await mine.json()).place.point, {
        lat: 44.98,
        lon: -93.27,
      });

      // signed out, the browser already sharing: near me lists it at once
      await nearby.goto(`${env.base}/play/?${over("pitches")}#online`);
      await nearby.waitForFunction(
        (c) =>
          [...document.querySelectorAll("[data-test=find-near] li")].some(
            (li) => li.querySelector(`a[href*="${c}"]`),
          ),
        code,
        { timeout: 30000 },
      );
      const line = await nearby.textContent("[data-test=find-near]");
      assert.match(line, /4 km/); // 44.98, -93.27 to 44.95, -93.25
      assert.match(
        await nearby.textContent("[data-test=find-near-how]"),
        /where you are/,
      );
      assert.equal(
        await nearby.$eval("[data-test=find-near-use]", (e) => e.hidden),
        true,
      );
      // Open: still open, no longer listed for Pitches near me
      await maker.click('[data-test=pitch-visibility] [data-value="open"]');
      await maker.waitForFunction(
        () =>
          document
            .querySelector("[data-test=pitch-visibility] [aria-checked=true]")
            ?.getAttribute("data-value") === "open",
      );
      const after = await maker.request.get(
        `${env.base}/api/pitch/${code}/place`,
      );
      assert.equal((await after.json()).place.listed, false);
      assert.equal(
        await maker.evaluate(() => window.__kubb.pitch.state().open),
        true,
      );
      assert.deepEqual(maker.errors, []);
      assert.deepEqual(nearby.errors, []);
    } finally {
      await close(maker, nearby);
    }
  },
);

browserTest(
  "Who can find it: a later choice drops a waiting nearby, and a failed unlist keeps it nearby",
  async () => {
    const code = makePitchCode();
    const maker = await newPage("Mighty Maple", {
      where: { latitude: 44.97771, longitude: -93.26511 },
    });
    try {
      await signIn(maker, testAddress("placer2"), "Mighty Maple");
      // the place can't be read: no visibility change until it can
      const blocked = `**/api/pitch/${code}/place`;
      await maker.route(blocked, (r) => r.abort().catch(() => {}));
      await openPitch(maker, code, "pitches,accounts");
      const vis = () =>
        maker.getAttribute(
          "[data-test=pitch-visibility] [aria-checked=true]",
          "data-value",
        );
      const until = (v) =>
        maker.waitForFunction(
          (want) =>
            document
              .querySelector("[data-test=pitch-visibility] [aria-checked=true]")
              ?.getAttribute("data-value") === want,
          v,
        );
      const listed = async () =>
        (
          await (
            await maker.request.get(`${env.base}/api/pitch/${code}/place`)
          ).json()
        ).place?.listed ?? false;
      await maker.waitForSelector("[data-test=pitch-visibility]:not([hidden])");
      await maker.click('[data-test=pitch-visibility] [data-value="nearby"]');
      await maker.waitForFunction(() =>
        /Couldn't check where this pitch is listed/.test(
          document.body.textContent,
        ),
      );
      assert.equal(await vis(), "invite");
      assert.equal(
        await maker.evaluate(() => window.__kubb.pitch.state().open),
        false,
      );
      await maker.unroute(blocked);
      // Open, nearby opens the editor; Invite only while it is open wins on save
      await maker.click('[data-test=pitch-visibility] [data-value="nearby"]');
      await maker.waitForSelector(
        "[data-test=pitch-place-editor]:not([hidden])",
      );
      await maker.click('[data-test=pitch-visibility] [data-value="invite"]');
      await until("invite");
      await maker.click("[data-test=pitch-place-here]");
      await maker.waitForFunction(() =>
        /about 1 km/.test(
          document.querySelector("[data-test=pitch-place-where]")
            ?.textContent ?? "",
        ),
      );
      await maker.click("[data-test=pitch-place-save]");
      await maker.waitForSelector("[data-test=pitch-place-editor][hidden]", {
        state: "attached",
      });
      assert.equal(await vis(), "invite");
      assert.equal(await listed(), false, "saved unlisted");
      assert.equal(
        await maker.evaluate(() => window.__kubb.pitch.state().open),
        false,
      );

      // a slow listing write: Invite only picked while Open, nearby is still out
      // waits for it, then takes the place off the list again
      await maker.route(`**/api/pitch/${code}/place`, async (r) => {
        if (r.request().method() === "PUT")
          await new Promise((ok) => setTimeout(ok, 800));
        await r.continue().catch(() => {});
      });
      await maker.click('[data-test=pitch-visibility] [data-value="nearby"]');
      await maker.click('[data-test=pitch-visibility] [data-value="invite"]');
      // both writes land (the slow one first) before the choice settles
      await maker.waitForTimeout(2500);
      assert.equal(await vis(), "invite");
      assert.equal(await listed(), false, "never listed under Invite only");
      await maker.unroute(`**/api/pitch/${code}/place`);

      // now nearby (it has a place)
      await maker.click('[data-test=pitch-visibility] [data-value="nearby"]');
      await until("nearby");
      assert.equal(await listed(), true);

      // a slow SAVE from the place editor, then Invite only (a quick write): the
      // save goes first and the unlist after it, so it ends unlisted
      let puts = 0;
      await maker.route(`**/api/pitch/${code}/place`, async (r) => {
        if (r.request().method() === "PUT")
          await new Promise((ok) => setTimeout(ok, puts++ ? 50 : 1200));
        await r.continue().catch(() => {});
      });
      await maker.click("[data-test=pitch-place-edit]");
      await maker.waitForSelector(
        "[data-test=pitch-place-editor]:not([hidden])",
      );
      await maker.click("[data-test=pitch-place-save]");
      await maker.click('[data-test=pitch-visibility] [data-value="invite"]');
      await maker.waitForTimeout(2500);
      assert.equal(await vis(), "invite");
      assert.equal(await listed(), false, "a late SAVE never relists it");
      await maker.unroute(`**/api/pitch/${code}/place`);

      // nearby again, then the unlist fails: it stays nearby
      await maker.click('[data-test=pitch-visibility] [data-value="nearby"]');
      await until("nearby");
      assert.equal(await listed(), true);
      await maker.route(`**/api/pitch/${code}/place`, (r) =>
        (r.request().method() === "PUT" ? r.abort() : r.continue()).catch(
          () => {},
        ),
      );
      await maker.click('[data-test=pitch-visibility] [data-value="invite"]');
      await maker.waitForFunction(() =>
        /Could not reach/.test(
          document.querySelector(".pitch-place [role=status]")?.textContent ??
            document.body.textContent,
        ),
      );
      assert.equal(await vis(), "nearby");
      assert.equal(
        await maker.evaluate(() => window.__kubb.pitch.state().open),
        true,
        "still open: never shown Invite only while listed",
      );
      assert.equal(await listed(), true);
      await maker.unroute(`**/api/pitch/${code}/place`);
    } finally {
      await close(maker);
    }
  },
);

// Codex on iOS #219: Invite only and Open took the place off the nearby list first, a
// write that is its maker's alone (the api tells the point only to the maker). A host
// who took over after the maker left was refused and could not change who can join at
// all. Now the access write goes through, and the listing stays the maker's.
browserTest(
  "Who can find it: a host who did not make the place still sets who can join",
  async () => {
    const code = makePitchCode();
    const maker = await newPage("Mighty Maple", {
      where: { latitude: 44.97771, longitude: -93.26511 },
    });
    const next = await newPage("Bold Birch");
    try {
      await signIn(maker, testAddress("placer3"), "Mighty Maple");
      await openPitch(maker, code, "pitches,accounts");
      await maker.waitForSelector("[data-test=pitch-visibility]:not([hidden])");
      await maker.click('[data-test=pitch-visibility] [data-value="nearby"]');
      await maker.waitForSelector(
        "[data-test=pitch-place-editor]:not([hidden])",
      );
      await maker.click("[data-test=pitch-place-here]");
      await maker.waitForFunction(() =>
        /about 1 km/.test(
          document.querySelector("[data-test=pitch-place-where]")
            ?.textContent ?? "",
        ),
      );
      await maker.click("[data-test=pitch-place-save]");
      await maker.waitForFunction(
        () =>
          document
            .querySelector("[data-test=pitch-visibility] [aria-checked=true]")
            ?.getAttribute("data-value") === "nearby",
      );
      await openPitch(next, code, "pitches,accounts");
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
      await next.waitForSelector(
        '[data-test=pitch-visibility] [data-value="invite"]',
      );
      await next.click('[data-test=pitch-visibility] [data-value="invite"]');
      await next.waitForFunction(
        () => window.__kubb.pitch.state().open === false,
        null,
        { timeout: 10000 },
      );
      assert.equal(
        await next.textContent("[data-test=pitch-place-status]"),
        "",
        "no refusal",
      );
      // the listing is still its maker's to take off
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
  "tap a name (the Player board): a player's sheet and profile, a guest's, a bot's",
  async () => {
    const code = makePitchCode();
    const maker = await newPage("Mighty Maple");
    const guest = await newPage("Bold Birch");
    try {
      await signIn(maker, testAddress("player-sheet"), "Mighty Maple");
      await openPitch(maker, code, "pitches,accounts");
      await maker.click("[data-test=join-A]");
      await maker.click("[data-test=add-computer-B]");
      await openPitch(guest, code, "pitches");
      await guest.click("[data-test=join-B]");
      await guest.waitForSelector("[data-test=member-card]", {
        timeout: 15000,
      });
      // the maker's name, from the guest's lobby: their sheet
      await guest
        .locator("[data-member] [data-test=player-name]", {
          hasText: "Mighty Maple",
        })
        .click();
      await guest.waitForSelector("[data-test=player-sheet][data-kind=player]");
      assert.match(
        await guest.textContent("[data-test=player-line]"),
        /king.*United States/,
      );
      assert.match(
        await guest.textContent("[data-test=player-team]"),
        /^Team A/,
      );
      // the lobby under it is inert while it is up
      assert.equal(
        await guest.$eval("[data-test=lobby]", (e) => !!e.closest("[inert]")),
        true,
      );
      // never KICK on the sheet
      assert.equal(
        await guest
          .locator("[data-test=player-sheet] [data-test^=kick]")
          .count(),
        0,
      );
      // VIEW PROFILE: their whole profile, every badge (no bars)
      await guest.click("[data-test=player-view]");
      await guest.waitForSelector("[data-test=player-badges]");
      assert.ok(
        (await guest.locator("[data-test=player-badge]").count()) >= 21,
      );
      assert.match(
        await guest.textContent("[data-test=player-levels]"),
        /^\d+ of \d+ levels$/,
      );
      assert.equal(
        await guest.locator("[data-test=player-sheet] .badge-bar").count(),
        0,
      );
      await guest.click("[data-test=player-done]");
      assert.equal(await guest.locator("[data-test=player-sheet]").count(), 0);
      assert.equal(
        await guest.$eval("[data-test=lobby]", (e) => !!e.closest("[inert]")),
        false,
      );
      // the guest, from the maker's lobby: no profile yet
      await maker
        .locator("[data-member] [data-test=player-name]", {
          hasText: "Bold Birch",
        })
        .click();
      await maker.waitForSelector("[data-test=player-sheet][data-kind=guest]");
      assert.match(
        await maker.textContent("[data-test=player-sheet]"),
        /Guest · no profile yet/,
      );
      await maker.click("[data-test=player-close]");
      // the bot's seat: its level
      await maker
        .locator("[data-seat] [data-test=player-name]")
        .first()
        .click();
      await maker.waitForSelector("[data-test=player-sheet][data-kind=bot]");
      assert.match(
        await maker.textContent("[data-test=player-sheet]"),
        /Club Bot.*Plays like a club player/,
      );
      await maker.keyboard.press("Escape");
      assert.equal(await maker.locator("[data-test=player-sheet]").count(), 0);
      // hollers between games (the Hollers board): on the sender's row, for everyone
      await guest.click("[data-test=lobby-hollers] [data-shout='READY!']");
      await maker.waitForSelector(
        "li[data-member]:has-text('Bold Birch') [data-test=lobby-holler]:has-text('READY!')",
      );
      // MUTE HOLLERS from their sheet: theirs stop here only, and the sheet says so
      await maker
        .locator("[data-member] [data-test=player-name]", {
          hasText: "Bold Birch",
        })
        .click();
      await maker.click("[data-test=player-mute]");
      assert.match(
        await maker.textContent("[data-test=player-muted]"),
        /They are not told/,
      );
      assert.equal(
        await maker.textContent("[data-test=player-mute]"),
        "UNMUTE HOLLERS",
      );
      await maker.click("[data-test=player-close]");
      await guest.waitForTimeout(4200); // READY! has gone, and the gap between hollers
      await guest.click("[data-test=lobby-hollers] [data-shout='HANG ON']");
      await guest.waitForSelector(
        "[data-test=lobby-holler]:has-text('HANG ON')",
      );
      await maker.waitForTimeout(600);
      assert.equal(await maker.locator("[data-test=lobby-holler]").count(), 0);
      // a member on no side (SIT OUT): their lobby holler by their name under Watching
      await guest.click("[data-test=sit-out]");
      await guest.waitForSelector("[data-test=watchers] [data-member]");
      await guest.waitForTimeout(800); // the gap between one browser's hollers
      await guest.click("[data-test=lobby-hollers] [data-shout='GOOD GAME!']");
      await guest.waitForSelector(
        "[data-test=watchers] [data-member] [data-test=lobby-holler]:has-text('GOOD GAME!')",
      );
      // nobody mutes a bot
      await maker
        .locator("[data-seat] [data-test=player-name]")
        .first()
        .click();
      await maker.waitForSelector("[data-test=player-sheet][data-kind=bot]");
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
    const host = await newPage("Mighty Maple");
    const guest = await newPage("Bold Birch");
    try {
      await signIn(host, testAddress("pin-host"), "Mighty Maple");
      // Settings on a wide screen (the Desktop board's profile page): the device's rows
      // at the left, the account and profile at the right, and no stray "null"
      await host.goto(`${env.base}/settings/?${over("pitches,accounts")}`);
      await host.waitForSelector("[data-test=account-card]");
      const [dv, ac] = await host.evaluate(() =>
        [".settings-device", ".settings-account"].map((s) =>
          document.querySelector(s).getBoundingClientRect().toJSON(),
        ),
      );
      assert.ok(ac.left >= dv.right, "the account beside the device's rows");
      assert.doesNotMatch(
        await host.textContent(".settings-account"),
        /\bnull\b/,
      );
      await openPitch(host, code, "pitches,accounts");
      await host.click("[data-test=join-A]");
      // the host's row: empty by default, four numbers and SAVE
      await host.waitForSelector("[data-test=pitch-pin-input]");
      assert.equal(await host.inputValue("[data-test=pitch-pin-input]"), "");
      await host.fill("[data-test=pitch-pin-input]", "4071");
      assert.equal(
        await host.inputValue("[data-test=pitch-pin-input]"),
        "4071",
      );
      await host.click("[data-test=pitch-pin-save]");
      await host.waitForFunction(() => window.__kubb.pitch.room.pinOn === true);
      assert.equal(
        await host.inputValue("[data-test=pitch-pin-input]"),
        "4071",
      );
      assert.match(
        await host.textContent("[data-test=pitch-pin-note]"),
        /Anyone new needs the link and this PIN/,
      );
      // someone new: the gate, the pitch and its host, no member made
      await guest.goto(`${env.base}/p/${code}?${over("pitches")}`);
      await guest.waitForSelector("[data-test=pin-gate]", { timeout: 30000 });
      assert.match(
        await guest.textContent("[data-test=pin-has]"),
        /Mighty Maple's pitch has a PIN\. Ask them for it\./,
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
        /That's not the PIN\. Check with Mighty Maple\./,
      );
      assert.equal(await guest.textContent("[data-test=pin-boxes]"), "1111");
      // Enter on a focused CANCEL is CANCEL's, never JOIN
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
      // a player who is not the host is told, never shown the digits
      await guest.waitForSelector("[data-test=pitch-pin-note]");
      assert.match(
        await guest.textContent("[data-test=pitch-pin-note]"),
        /This pitch has a PIN\. Ask the host\./,
      );
      assert.equal(
        await guest.locator("[data-test=pitch-pin-input]").isVisible(),
        false,
      );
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
      // another member sets a new PIN (a host after this one): the digits this device
      // remembered go, and the row says the pitch has one
      await host.evaluate(() =>
        window.__kubb.pitch.room.frame({
          t: "pin",
          pin: true,
          by: "someone-else",
        }),
      );
      assert.equal(await host.inputValue("[data-test=pitch-pin-input]"), "");
      assert.match(
        await host.textContent("[data-test=pitch-pin-note]"),
        /This pitch has a PIN\. Type four numbers to change it/,
      );
      // set again here, then back after a drop: the digits are not shown as the pitch's
      await host.fill("[data-test=pitch-pin-input]", "5555");
      await host.click("[data-test=pitch-pin-save]");
      await host.waitForFunction(
        () =>
          document.querySelector("[data-test=pitch-pin-input]").value ===
          "5555",
      );
      await host.evaluate(() => {
        const r = window.__kubb.pitch.room;
        r.setStatus("reconnecting");
        r.setStatus("open");
      });
      assert.equal(await host.inputValue("[data-test=pitch-pin-input]"), "");
      // CLEAR: the pitch has none
      await host.click("[data-test=pitch-pin-clear]");
      await host.waitForFunction(
        () => window.__kubb.pitch.room.pinOn === false,
      );
      await guest.waitForFunction(
        () => window.__kubb.pitch.room.pinOn === false,
      );
      assert.deepEqual(host.errors, []);
      assert.deepEqual(guest.errors, []);
    } finally {
      await close(host, guest);
    }
  },
);
