// Browser smoke scenarios run on every pull request by tools/check.mjs.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
import {
  serve,
  VIEWPORTS,
  played,
  state,
  swingInPage,
  sweep,
  waitPhase,
  joinPitch,
} from "./browser.mjs";
import { startPitchServer } from "../../tools/pitch-dev.mjs";
import { makePitchCode } from "../../src/net/pitch-client.js";

const available = fs.existsSync(chromium.executablePath());
const browserTest = available ? test : test.skip;
if (!available) console.log("# browser-smoke: SKIPPED, no Playwright Chromium");
let env, rooms;
before(async () => {
  if (!available) return;
  rooms = await startPitchServer();
  env = await serve();
});
after(async () => {
  if (env) await env.close();
  if (rooms) await rooms.close();
});

// Two tabs on one device, each playing the computer: one kept match a device, the
// newest wins. A match live in one tab is never offered for RESUME in another; a newer
// match takes the slot, and the older tab is told once and stops being kept.
browserTest("two tabs never resume or clear each other's match", async () => {
  const ctx = await env.browser.newContext(VIEWPORTS.desktop);
  await ctx.addInitScript(() => {
    if (localStorage.getItem("kubb:throwsMade") === null) {
      localStorage.setItem("kubb:throwsMade", "5");
      localStorage.setItem("kubb:howtoSeen", "true");
    }
  });
  const url = `${env.base}/p/abcdefgh?solo=1&nohowto=1`;
  const tab = async () => {
    const p = await ctx.newPage();
    p.errors = [];
    p.on("pageerror", (e) => p.errors.push(e.message));
    await p.goto(url);
    await p.waitForSelector("body[data-ready='1']", { timeout: 30000 });
    return p;
  };
  // Keep the pointer moves on consecutive foreground frames. The save changes
  // on a tracked action; a slow flick after switching tabs may produce none.
  const throwAndTrack = async (page) => {
    const before = await page.evaluate(
      () => window.__kubb.game.trail.actions.length,
    );
    const p = (await state(page)).plan;
    await swingInPage(
      page,
      sweep({
        back: (p.powerLo + p.powerHi) / 2,
        stop: p.release,
        backDps: 900,
        flickDps: 3600,
      }),
    );
    await page.waitForFunction(
      (n) => window.__kubb.game.trail.actions.length > n,
      before,
    );
  };
  const slotId = (p) =>
    p.evaluate(() => JSON.parse(localStorage.getItem("kubb:soloMatch"))?.id);
  // A match claims the slot once its tab holds the match's lock (an async Web Lock,
  // src/game/match-lock.js), a moment after START: wait for the claim, never read it
  // at once. (The practice behind the options card is already in "aim", so waiting
  // for that phase does not wait for the match.)
  const claimed = (p, id) =>
    p.waitForFunction(
      (want) => JSON.parse(localStorage.getItem("kubb:soloMatch"))?.id === want,
      id,
      { timeout: 10000, polling: 50 },
    );
  const myId = (p) =>
    p.evaluate(() => {
      const o = JSON.parse(window.__kubb.game.trail.start).opts;
      const s = o.start;
      return `${o.seed}@${s.year}-${s.month}-${s.day}T${s.hour}:${s.min}`;
    });
  try {
    const a = await tab();
    await a.click("[data-test=start]");
    await a.waitForFunction(() => window.__kubb.game.mode === "match");
    await waitPhase(a, "aim", 10000);
    const idA = await myId(a);
    await claimed(a, idA);
    // B: A's match is live there, so it is not offered: the options card
    const b = await tab();
    await b.waitForSelector("[data-test=options]");
    assert.equal(await b.locator("[data-test=resume]").count(), 0);
    await b.click("[data-test=start]");
    await b.waitForFunction(() => window.__kubb.game.mode === "match");
    await waitPhase(b, "aim", 10000);
    const idB = await myId(b);
    await claimed(b, idB); // the newest wins
    // Bring the player's tab back into view before driving its animation-frame meter.
    // A's next action finds the slot taken: told once, and B's save stands.
    await a.bringToFront();
    await waitPhase(a, "aim", 10000);
    await throwAndTrack(a);
    await a.waitForSelector("[data-test=kept-elsewhere]");
    assert.equal(await slotId(a), idB);
    await a.click("[data-test=kept-elsewhere] .btn");
    await a.evaluate(() => window.__kubb.game.skip());
    await waitPhase(a, "aim", 10000);
    await throwAndTrack(a);
    await a.waitForTimeout(300);
    assert.equal(await a.locator("[data-test=kept-elsewhere]").count(), 0);
    assert.equal(await slotId(a), idB);
    // B closed: its match is offered to the next tab; A's, still live, never was
    await b.close();
    const c = await tab();
    await c.waitForSelector("[data-test=resume]");
    const stale = await tab();
    await stale.waitForSelector("[data-test=resume]");
    await c.bringToFront();
    await c.click("[data-test=resume-go]");
    await c.waitForFunction(() => window.__kubb.game.mode === "match");
    await stale.bringToFront();
    await stale.click("[data-test=resume-go]");
    await stale.waitForSelector("[data-test=options]");
    assert.equal(
      await slotId(stale),
      idB,
      "the second resume leaves the owner's save intact",
    );
    assert.equal(await myId(c), idB);
    for (const p of [a, c]) assert.deepEqual(p.errors, []);
  } finally {
    await ctx.close();
  }
});

const SHOTS = process.env.KUBB_MP_SHOTS;

browserTest(
  "pitch lookup failures allow retry on the same link before opening a socket",
  async () => {
    const ctx = await env.browser.newContext(VIEWPORTS.portrait);
    await played(ctx);
    const page = await ctx.newPage();
    const code = makePitchCode();
    const url = `${env.base}/p/${code}?nohowto=1&pitchserver=${encodeURIComponent(rooms.url)}`;
    const sockets = [],
      errors = [];
    page.on("websocket", (socket) => sockets.push(socket.url()));
    page.on("pageerror", (error) => errors.push(error.message));
    let answer;
    await page.route("**/api/replay?pitch=*", (route) => answer(route));
    try {
      let release;
      const held = new Promise((resolve) => {
        release = resolve;
      });
      answer = async (route) => {
        await held;
        await route.fulfill({ status: 503, json: { error: "unavailable" } });
      };
      await page.goto(url);
      await page.waitForSelector("[data-test=pitch-lookup]");
      assert.equal(sockets.length, 0);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/pitch-opening.png` });
      release();
      await page.waitForSelector("[data-test=join-lookup]");
      if (SHOTS)
        await page.screenshot({ path: `${SHOTS}/pitch-lookup-retry.png` });
      for (const failure of [
        (route) => route.abort(),
        (route) => route.fulfill({ json: {} }),
        (route) =>
          route.fulfill({ json: { pitch: "another-code", sealed: false } }),
      ]) {
        answer = failure;
        await page.getByRole("button", { name: "TRY AGAIN" }).click();
        await page.waitForSelector("[data-test=join-lookup]");
        assert.equal(page.url(), url);
        assert.equal(sockets.length, 0);
      }
      answer = (route) =>
        route.fulfill({
          json: { pitch: code, v: 0, sealed: false, replay: null },
        });
      await page.getByRole("button", { name: "TRY AGAIN" }).click();
      await page.waitForSelector("[data-test=lobby]");
      await page.waitForFunction(
        () => window.__kubb?.pitch?.room?.status === "open",
      );
      assert.equal(sockets.length, 1);
      assert.equal(page.url(), url);
      assert.deepEqual(errors, []);
      // A lookup that specifically refuses the code retains the bad-link message.
      answer = (route) =>
        route.fulfill({ status: 400, json: { error: "bad-pitch" } });
      await page.reload();
      await page.waitForSelector("[data-test=join-bad-room]");
      assert.match(
        await page.textContent("[data-test=join-bad-room]"),
        /No such pitch/,
      );
      assert.equal(sockets.length, 1);
    } finally {
      await ctx.close();
    }
  },
);

browserTest(
  "join advertises the engines; START refuses a mismatch until the other tab reloads",
  async () => {
    const code = makePitchCode();
    const host = await joinPitch(env, rooms, code);
    const guest = await joinPitch(env, rooms, code);
    try {
      await host.click("[data-test=join-A]");
      await guest.click("[data-test=join-B]");
      await host.waitForFunction(
        () => window.__kubb.pitch.room.doc?.teams.B.length === 1,
      );
      const newest = await guest.evaluate(() =>
        window.__kubb.engine.version.split(".").slice(0, 2).join("."),
      );
      // since engine 3.0.3 the announcement names the whole version ("3.0.3+engines")
      // and says it takes bot names
      const whole = await guest.evaluate(() => window.__kubb.engine.version);
      await guest.waitForFunction(
        (v) => window.__kubb.pitch.room.me.engine === `${v}+engines`,
        whole,
      );
      assert.deepEqual(
        await guest.evaluate(() => window.__kubb.pitch.room.me.features),
        ["botNames"],
      );
      assert.deepEqual(
        await guest.evaluate(() => window.__kubb.pitch.room.me.engines),
        await guest.evaluate(() => window.__kubb.engines.carried()),
      );
      // an older tab of the guest's: a lone engine the host carries no longer
      await guest.evaluate(() => {
        window.__kubb.pitch.speak = () => {};
        window.__kubb.pitch.room.setMe({ engine: "0.3" });
      });
      await host.waitForFunction(() =>
        window.__kubb.pitch.room.members.some((m) => m.me.engine === "0.3"),
      );
      await host.waitForSelector("[data-test=lobby-engine]:not([hidden])");
      assert.match(
        await host.textContent("[data-test=lobby-engine]"),
        /needs to update Throwing Wood before this pitch can start\./,
      );
      await host.evaluate(() => window.__kubb.pitch.start());
      assert.equal(
        await host.evaluate(() => window.__kubb.pitch.room.doc.started),
        false,
      );
      await guest.reload();
      await host.waitForFunction(
        (v) =>
          window.__kubb.pitch.room.members.some(
            (m) =>
              m.id !== window.__kubb.pitch.you &&
              m.connected &&
              m.me.engine === `${v}+engines`,
          ),
        whole,
      );
      await host.waitForSelector("[data-test=lobby-engine]", {
        state: "hidden",
      });
      await host.click("[data-test=lobby-start]");
      await host.waitForFunction(
        (mm) => window.__kubb.pitch.room.doc.match?.engine === mm,
        newest,
      );
      await guest.waitForFunction(() => window.__kubb.pitch.mode === "match");
      assert.deepEqual(host.errors, []);
      assert.deepEqual(guest.errors, []);
    } finally {
      await host.context().close();
      await guest.context().close();
    }
  },
);
