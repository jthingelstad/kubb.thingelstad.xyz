// A shared pitch in real browsers (docs/MULTIPLAYER.md): the pitch server and the api
// (tools/pitch-dev.mjs) and the preview (tools/preview.mjs) on free
// 127.0.0.1 ports, and one browser context per player on one /p/<code>,
// each passed the servers with ?pitchserver= and ?api= (honoured only on 127.0.0.1).
// Skipped with a notice when Playwright's Chromium is not installed.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
import {
  serve,
  sweep,
  swing,
  VIEWPORTS,
  played,
  signedOutAsk,
  skipBadgeMoment,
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
    "# tests/game/multiplayer.test.mjs SKIPPED: no Playwright Chromium (npx playwright install chromium)",
  );
const browserTest = available ? test : test.skip;

const socketOnlyCode = makePitchCode();
let env, rooms;
before(async () => {
  if (!available) return;
  // a finished match's result verified as on AWS (API.md "Verified results")
  rooms = await startPitchServer({ verifier: true });
  env = await serve({
    build: true,
    page: (html, { url }) =>
      url.pathname === `/p/${socketOnlyCode}`
        ? html.replace('"apiUrl":"/api"', '"apiUrl":null')
        : html,
  });
});
after(async () => {
  if (env) await env.close();
  if (rooms) await rooms.close();
});

const SHOTS = process.env.KUBB_MP_SHOTS; // a directory: also take screenshots

// A player: their own context (own member id), on the pitch's lobby.
async function join(
  code,
  name,
  kind = "desktop",
  { lobby = true, query = "", hash = "" } = {},
) {
  const ctx = await env.browser.newContext(VIEWPORTS[kind]);
  await played(ctx);
  // a name remembered from before, for a browser that skips the lobby
  if (!lobby)
    await ctx.addInitScript(
      (n) => localStorage.setItem("kubb:name", JSON.stringify(n)),
      name,
    );
  const page = await ctx.newPage();
  // badges on: a badge moment over a winner card is skipped, as a player would
  await skipBadgeMoment(page);
  page.errors = [];
  page.on("console", (m) => {
    if (m.type() === "error" && !signedOutAsk(m)) page.errors.push(m.text());
  });
  page.on("pageerror", (e) => page.errors.push(e.message));
  const url = `${env.base}/p/${code}?nohowto=1&pitchserver=${encodeURIComponent(rooms.url)}&api=${encodeURIComponent(rooms.apiUrl)}${query}${hash}`;
  await page.goto(url);
  await page.waitForSelector("body[data-ready='1']", { timeout: 30000 });
  if (lobby) {
    await page.waitForSelector("[data-test=lobby]");
    // the name a player picks in the lobby's name row
    await page.evaluate((n) => window.__kubb.game.setPlayerName(n), name);
  }
  await page.waitForFunction(
    () => window.__kubb.pitch?.state().status === "open",
    null,
    { timeout: 10000 },
  );
  return page;
}

const pst = (page) => page.evaluate(() => window.__kubb.pitch.state());

// The api keeps a finished match's replay once the pitch server has pushed both halves
// (its kept log and its final snapshot): wait for it.
async function keptReplay(code, ms = 20000) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    const r = await rooms.api.store.getReplay(code);
    if (r) return r;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`the api never kept a replay of ${code}`);
}

async function waitFor(page, fn, arg, ms = 20000) {
  try {
    await page.waitForFunction(fn, arg, { timeout: ms, polling: 50 });
  } catch (err) {
    const st = await page
      .evaluate(() => JSON.stringify(window.__kubb.pitch?.state()))
      .catch(() => "?");
    throw new Error(`waiting for ${String(fn).slice(0, 160)}\n${st}`, {
      cause: err,
    });
  }
}

// Wait until this browser may throw (closing its own hand-off card).
async function myThrow(page, ms = 30000) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    const ok = await page.evaluate(() => {
      const g = window.__kubb.game;
      return (
        g.phase === "aim" && g.need?.kind === "throw" && g.mayAct() && !g.modal
      );
    });
    if (ok) return;
    await page.waitForTimeout(80);
  }
  throw new Error("never this browser's throw");
}

async function throwOnce(page) {
  const p = await page.evaluate(() => window.__kubb.game.out.aim.plan);
  assert.ok(p, "an aim plan");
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

// Every action committed and every browser on the room's hash.
async function inStep(pages, ms = 20000) {
  const deadline = Date.now() + ms;
  let last;
  while (Date.now() < deadline) {
    last = await Promise.all(pages.map(pst));
    const h = last[0].docHash;
    if (
      h &&
      last.every(
        (s) =>
          s.hash === h &&
          s.docHash === h &&
          s.local.seq === s.docSeq &&
          !s.pending &&
          !s.queued,
      )
    )
      return last;
    await pages[0].waitForTimeout(100);
  }
  throw new Error(`not in step: ${JSON.stringify(last)}`);
}

// Play on (settling raises and punishment kubbs where this browser may)
// until `until(state)` holds in the first page.
async function settle(page) {
  await page.evaluate(() => {
    const g = window.__kubb.game;
    if (g.phase === "play") g.skip();
    if (g.phase === "raise" && g.mayAct())
      document.querySelector("[data-test=raise-auto]")?.click();
    if (g.phase === "punish" && g.mayAct()) g.punish();
  });
}

async function shot(page, name) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

browserTest("two browsers on opposite teams play the same throws", async () => {
  const code = makePitchCode();
  const host = await join(code, "Happy Hazel");
  const guest = await join(code, "Gentle Ginkgo");
  await host.click("[data-test=join-A]");
  await guest.click("[data-test=join-B]");
  await waitFor(host, () =>
    document
      .querySelector("[data-test=team-B]")
      ?.textContent.includes("Gentle Ginkgo"),
  );
  await waitFor(guest, () =>
    document
      .querySelector("[data-test=waiting]")
      ?.textContent.includes("Happy Hazel"),
  );
  // the guest sees the options read-only and no START
  assert.equal(
    await guest.locator("[data-test=lobby-start]").isVisible(),
    false,
  );
  assert.ok(await guest.locator(".lobby-options .opt-value").count());
  await host.click(".lobby-options [data-key=wind] [data-value=light]");
  await waitFor(guest, () =>
    document.querySelector(".lobby-options")?.textContent.includes("Light"),
  );
  await shot(host, "lobby-host-1280");
  await shot(guest, "lobby-guest-1280");

  await host.click("[data-test=lobby-start]");
  await waitFor(guest, () => window.__kubb.pitch.state().mode === "match");
  let [h, g] = await inStep([host, guest]);
  assert.equal(h.playing, "A");
  assert.equal(g.playing, "B");
  assert.deepEqual(h.control, { sides: ["A", "B"], cpu: true });
  assert.deepEqual(g.control, { sides: ["B"], cpu: false });

  // the host throws; the guest watches the same throw
  await myThrow(host);
  assert.equal(g.mayAct, false);
  await waitFor(
    host,
    () =>
      document.querySelector("[data-test=status]")?.textContent ===
      "YOUR THROW",
  );
  await waitFor(
    guest,
    () =>
      document.querySelector("[data-test=status]")?.textContent ===
      "HAPPY HAZEL THROWS",
  );
  await guest.evaluate(() => {
    window.__played = 0;
    const g = window.__kubb.game;
    const start = g.startPlayback.bind(g);
    g.startPlayback = (rec, local, out) => {
      window.__played++;
      return start(rec, local, out);
    };
  });
  await throwOnce(host);
  await waitFor(guest, () => window.__played === 1);
  await shot(guest, "guest-watching-1280");
  [h, g] = await inStep([host, guest]);
  assert.equal(h.local.seq, 1);
  assert.equal(g.hash, h.hash, "the same hash after the same throw");
  assert.ok(
    (await guest.evaluate(() => window.__kubb.pitch.log)).some(
      (e) => e[1] === "apply" && e[3] === "ok",
    ),
    "the guest applied the action (not adopted)",
  );

  // the host's second baton, then the turn passes to the guest
  await host.evaluate(
    () => window.__kubb.game.phase === "play" && window.__kubb.game.skip(),
  );
  await myThrow(host);
  await throwOnce(host);
  await inStep([host, guest]);
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    await settle(host);
    await settle(guest);
    const s = await pst(guest);
    if (s.mayAct && s.phase === "aim") break;
    await host.waitForTimeout(100);
  }
  await myThrow(guest);
  const before = (await pst(host)).local.seq;
  await host.evaluate(() => {
    window.__played = 0;
    const g = window.__kubb.game;
    const start = g.startPlayback.bind(g);
    g.startPlayback = (rec, local, out) => {
      window.__played++;
      return start(rec, local, out);
    };
  });
  await throwOnce(guest);
  await waitFor(host, () => window.__played === 1);
  [h, g] = await inStep([host, guest]);
  assert.ok(h.local.seq > before, "the guest's throw reached the host");
  assert.equal(h.hash, g.hash);
  assert.deepEqual(host.errors, []);
  assert.deepEqual(guest.errors, []);

  // a third browser arrives mid-match: it adopts at once and watches
  const late = await join(code, "Faithful Fir", "desktop", { lobby: false });
  await waitFor(late, () => window.__kubb.pitch.state().mode === "match");
  const [, , l] = await inStep([host, guest, late]);
  assert.equal(l.playing, null);
  assert.equal(l.mayAct, false);
  await waitFor(late, () =>
    document.querySelector("[data-test=net]")?.textContent.includes("WATCHING"),
  );
  assert.equal(await late.locator("[data-test=lobby]").count(), 0);
  assert.deepEqual(late.errors, []);

  // hollers (the Hollers board). The late arrival watches, never aims: HOLLER opens
  // one sheet, every group in a row, no tabs
  assert.equal(await late.textContent("[data-test=shout]"), "HOLLER");
  await late.click("[data-test=shout]");
  assert.deepEqual(
    await late.$$eval(".holler-group", (gs) => gs.map((g) => g.dataset.group)),
    ["cheers", "groans", "calls", "banter"],
  );
  assert.equal(await late.locator(".holler-tab").count(), 0);
  await late.click("[data-shout='TOK!']");
  assert.equal(
    await late.locator("[data-test=holler-panel]").count(),
    0,
    "one tap sends and closes",
  );
  // it pops from the sender's name, on its own screen and the others' (held on a
  // screen whose player aims, until the throw is let go)
  const popped = (word) =>
    [...document.querySelectorAll(".holler-pops .shout")].some(
      (e) =>
        e.textContent.includes("Faithful Fir") && e.textContent.includes(word),
    ) || window.__kubb.pitch.hollerWait.length > 0;
  for (const p of [late, host, guest]) await waitFor(p, popped, "TOK!");
  // while this browser aims: no HOLLER, hollers held, no moment row
  await late.evaluate(() => {
    const p = window.__kubb.pitch;
    p.aimingWas = p.aiming;
    p.aiming = () => true;
  });
  await waitFor(late, () => document.querySelector(".shout-bar")?.hidden);
  await late.evaluate(() => {
    const p = window.__kubb.pitch;
    // a long aim saves up only the newest four
    for (let i = 0; i < 5; i++) p.showShout(p.room.host, { phrase: "TOK!" });
    p.showShout(p.room.host, { phrase: "NICE!" });
    p.onLanded({ flag: "MISS", king: false, inkast: false });
  });
  assert.equal(
    await late.evaluate(() => window.__kubb.pitch.hollerWait.length),
    4,
  );
  assert.equal(await late.locator("[data-test=moment-row]").isVisible(), false);
  await late.evaluate(() => {
    const p = window.__kubb.pitch;
    p.aiming = p.aimingWas;
  });
  await waitFor(late, () =>
    [...document.querySelectorAll(".holler-pops .shout")].some((e) =>
      e.textContent.includes("NICE!"),
    ),
  );
  assert.equal(await late.locator("[data-test=shout]").isVisible(), true);
  // the moment row: after a throw that knocked two down, three that fit and MORE
  await late.evaluate(() =>
    window.__kubb.pitch.onLanded({
      flag: "2 DOWN",
      king: false,
      inkast: false,
    }),
  );
  const row = late.locator("[data-test=moment-row]");
  await row.waitFor({ state: "visible" });
  assert.match(
    await late.textContent("[data-test=moment-kicker]"),
    /KNOCKED DOWN MORE THAN ONE$/,
  );
  assert.deepEqual(
    await row
      .locator(".moment-btn")
      .evaluateAll((bs) => bs.map((b) => b.textContent)),
    ["DOUBLE!", "HOLY COW!", "🎉"],
  );
  await late.waitForTimeout(750); // the gap between one browser's hollers
  await row.locator("[data-shout-e='🎉']").click();
  assert.equal(await row.isVisible(), false, "a tap sends and the row goes");
  for (const p of [late, host, guest]) await waitFor(p, popped, "🎉");
  // a cast that is not on the list is never drawn
  const drawn = await host.locator(".shout").count();
  await guest.evaluate(() => {
    const room = window.__kubb.pitch.room;
    room.cast({ t: "shout", w: "ANYTHING I LIKE" }, true);
    room.cast({ t: "shout", e: "💩" }, true);
  });
  await host.waitForTimeout(400);
  assert.ok((await host.locator(".shout").count()) <= drawn);
  assert.equal(
    await host.evaluate(() =>
      [...document.querySelectorAll(".shout")].some(
        (e) =>
          e.textContent.includes("ANYTHING") || e.textContent.includes("💩"),
      ),
    ),
    false,
  );

  // the guest's connection drops: it comes back and is still in step
  await guest.evaluate(() => window.__kubb.pitch.room.ws.close());
  await waitFor(guest, () => window.__kubb.pitch.state().status === "open");
  await inStep([host, guest, late]);

  // the guest resigns: everyone gets the winner card, only the host REMATCH
  await guest.evaluate(() => {
    const g = window.__kubb.game;
    if (g.phase === "play") g.skip();
  });
  await waitFor(guest, () => window.__kubb.game.phase !== "play");
  // (a resignation during a raise waits for it: the engine's resignPending)
  await guest.evaluate(() => window.__kubb.game.resign("B"));
  const end = Date.now() + 30000;
  while (Date.now() < end) {
    await settle(host);
    await settle(guest);
    const over = await Promise.all(
      [host, guest, late].map((p) =>
        p.evaluate(() => !!document.querySelector("[data-test=winner]")),
      ),
    );
    if (over.every(Boolean)) break;
    await host.waitForTimeout(100);
  }
  for (const p of [host, guest, late])
    await waitFor(p, () => !!document.querySelector("[data-test=winner]"));
  // (engine 1.13.1) every player has PLAY AGAIN (the MatchEnd board's go, on a pitch
  // too; NEXT GAME before) and LOBBY, not only the host
  for (const p of [host, guest, late]) {
    assert.equal(
      await p.locator("[data-test=rematch]").textContent(),
      "PLAY AGAIN",
    );
    assert.equal(await p.locator("[data-test=winner-lobby]").count(), 1);
  }
  // LOBBY, from a guest: everyone back to the lobby with the same teams, nothing started
  await guest.click("[data-test=winner-lobby]");
  for (const p of [host, guest, late])
    await waitFor(p, () => !!document.querySelector("[data-test=lobby]"));
  const back = await pst(guest);
  assert.equal(back.mode, "lobby");
  assert.equal(back.side, "B", "the same teams for the rematch");
  await host.waitForTimeout(500);
  assert.equal((await pst(host)).mode, "lobby", "LOBBY starts nothing");
  assert.deepEqual(guest.errors, []);

  for (const p of [host, guest, late]) await p.context().close();
});

// `who` resigns `side`'s match on its own turn and both browsers reach the winner card.
async function resign(who, side, pages) {
  await waitFor(who, () => window.__kubb.game.mayAct());
  await who.evaluate(() => {
    const g = window.__kubb.game;
    if (g.phase === "play") g.skip();
  });
  await waitFor(who, () => window.__kubb.game.phase !== "play");
  await who.evaluate((s) => window.__kubb.game.resign(s), side);
  for (const p of pages)
    await waitFor(
      p,
      () => !!document.querySelector("[data-test=winner]"),
      null,
      30000,
    );
}

const matchN = (p, n) =>
  waitFor(
    p,
    (k) => {
      const s = window.__kubb.pitch.state();
      return s.mode === "match" && s.local.n === k;
    },
    n,
  );

browserTest(
  "a 2.0 host's best of 3 on the pitch: the web shows its games one by one, PLAY AGAIN each time, no Games row and no series line",
  async () => {
    const code = makePitchCode();
    const host = await join(code, "Mighty Maple");
    const guest = await join(code, "Plucky Pine");
    const both = [host, guest];
    await host.click("[data-test=join-A]");
    await guest.click("[data-test=join-B]");
    // what a 2.0 host's lobby writes (the web has no Games row since 2.1.2)
    await host.evaluate(async () => {
      await window.__kubb.pitch.setOption("togo", "off");
      await window.__kubb.pitch.setOption("games", "3");
    });
    await waitFor(guest, () => window.__kubb.pitch.room.doc?.series?.of === 3);
    for (const p of both)
      assert.equal(await p.locator("[data-test=lobby-opt-games]").count(), 0);
    await host.click("[data-test=lobby-start]");
    for (const p of both) await matchN(p, 1);
    // game 1, A opens: the host resigns it, B wins; one game, PLAY AGAIN, no series line
    await resign(host, "A", both);
    assert.equal(await guest.locator("[data-test=winner-series]").count(), 0);
    assert.equal(
      await guest.locator("[data-test=rematch]").textContent(),
      "PLAY AGAIN",
    );
    // the guest's PLAY AGAIN: the host's browser starts game 2; the engine's series
    // plays on underneath (B opens game 2, as the 2.0 apps expect)
    await guest.click("[data-test=rematch]");
    for (const p of both) await matchN(p, 2);
    const doc = await host.evaluate(() => window.__kubb.pitch.room.doc);
    assert.deepEqual(doc.series.games, [{ n: 1, win: "B" }]);
    await waitFor(host, () => window.__kubb.game.need?.side === "B");
    await resign(guest, "B", both);
    assert.equal(await host.locator("[data-test=winner-series]").count(), 0);
    assert.equal(
      await host.locator("[data-test=rematch]").textContent(),
      "PLAY AGAIN",
    );
    // back to the lobby: the guest opens THIS PITCH'S GAMES, and the host's START takes
    // it away with the lobby (Codex on #336), leaving the match to play
    await host.click("[data-test=winner-lobby]");
    for (const p of both)
      await waitFor(p, () => !!document.querySelector("[data-test=lobby]"));
    await waitFor(
      guest,
      () => !document.querySelector("[data-test=pitch-games]")?.hidden,
      null,
      30000,
    );
    await guest.click("[data-test=pitch-games-open]");
    await guest.waitForSelector("[data-test=pitch-games-sheet]");
    await host.click("[data-test=lobby-start]");
    for (const p of both) await matchN(p, 3);
    await waitFor(
      guest,
      () =>
        !document.querySelector("[data-test=pitch-games-sheet]") &&
        ![...document.getElementById("ui").children].some((el) => el.inert),
    );
    assert.deepEqual(host.errors, []);
    for (const p of both) await p.context().close();
  },
);

browserTest("one person against the computer through the room", async () => {
  const code = makePitchCode();
  const solo = await join(code, "Agreeable Ash", "portrait");
  await solo.click("[data-test=join-B]");
  await waitFor(solo, () =>
    document
      .querySelector(".team-a")
      ?.textContent.includes("A bot plays this side"),
  );
  await shot(solo, "lobby-host-390");
  await solo.click("[data-test=lobby-start]");
  await waitFor(solo, () => window.__kubb.pitch.state().mode === "match");
  // A throws first: the computer, in this (the host's) browser
  await waitFor(solo, () => window.__kubb.game.need?.cpu === true);
  await waitFor(
    solo,
    () =>
      document.querySelector("[data-test=status]")?.textContent ===
      "BOT THROWS",
  );
  const deadline = Date.now() + 90000;
  let mine = false;
  while (Date.now() < deadline && !mine) {
    await settle(solo);
    const s = await pst(solo);
    mine = s.mayAct && s.phase === "aim";
    if (!mine) await solo.waitForTimeout(100);
  }
  assert.ok(mine, "back to the person after the computer's turn");
  const s = (await inStep([solo]))[0];
  assert.ok(
    s.local.seq >= 2,
    `the computer's batons were committed (${s.local.seq})`,
  );
  await myThrow(solo);
  await throwOnce(solo);
  await inStep([solo]);
  assert.deepEqual(solo.errors, []);
  await solo.context().close();
});

// A finished pitch (docs/CLIENT.md "Replays"): the player's winner card offers WATCH
// REPLAY; a browser that opens the link after the end gets the result with WATCH REPLAY
// as its main action, plays the match again through its own engine (read only) to the
// same end, and goes back to the pitch; after REMATCH the lobby offers the last match.
browserTest("a finished pitch plays its match again", async () => {
  const code = makePitchCode();
  const solo = await join(code, "Agreeable Ash");
  await solo.click("[data-test=join-B]");
  await waitFor(solo, () =>
    document
      .querySelector(".team-a")
      ?.textContent.includes("A bot plays this side"),
  );
  await solo.click("[data-test=lobby-start]");
  await waitFor(solo, () => window.__kubb.pitch.state().mode === "match");
  const deadline = Date.now() + 90000;
  let mine = false;
  while (Date.now() < deadline && !mine) {
    await settle(solo);
    const s = await pst(solo);
    mine = s.mayAct && s.phase === "aim";
    if (!mine) await solo.waitForTimeout(100);
  }
  assert.ok(mine, "the person's throw");
  await myThrow(solo);
  await throwOnce(solo);
  await inStep([solo]);
  await waitFor(solo, () => window.__kubb.game.phase !== "play");
  await solo.evaluate(() => window.__kubb.game.resign("B"));
  await waitFor(solo, () => !!document.querySelector("[data-test=winner]"));
  // the card does not wait for the resignation's ok: the pitch's head catches up
  await waitFor(solo, () => {
    const s = window.__kubb.pitch.state();
    return s.pending === 0 && s.docHash === s.hash;
  });
  const played = await pst(solo);
  // the player: PLAY AGAIN leads, WATCH REPLAY beside it
  await waitFor(
    solo,
    () => !!document.querySelector("[data-test=watch-replay]"),
  );
  assert.equal(
    await solo.getAttribute("[data-test=rematch]", "data-default"),
    "",
  );
  // the pitch server kept it: the api holds its replay
  await keptReplay(code);

  // a visitor after the end
  const late = await join(code, "Eager Elm", "desktop", { lobby: false });
  await waitFor(late, () => !!document.querySelector("[data-test=winner]"));
  assert.equal(
    await late.getAttribute("[data-test=watch-replay]", "data-default"),
    "",
    "WATCH REPLAY is the main action",
  );
  assert.match(
    await late.textContent("[data-test=winner-teams]"),
    /Agreeable Ash/,
  );
  await shot(late, "replay-arrived");
  await late.click("[data-test=watch-replay]");
  await late.waitForSelector("[data-test=replay-bar]");
  assert.equal((await pst(late)).mode, "replay");
  // read only: the engine refuses an action from outside
  const refused = await late.evaluate(() => {
    try {
      window.__kubb.engine.apply({ type: "resign", side: "A" });
      return "taken";
    } catch (e) {
      return String(e.message);
    }
  });
  assert.match(refused, /read only/);
  // pause, then NEXT THROW plays one throw and holds
  await late.click("[data-test=replay-play]");
  const before = await late.evaluate(() => window.__kubb.engine.replayInfo());
  await late.click("[data-test=replay-next]");
  await waitFor(late, () => window.__kubb.game.phase !== "play");
  const after1 = await late.evaluate(() => window.__kubb.engine.replayInfo());
  assert.equal(after1.thrown, before.thrown + 1, "one throw on");
  await late.waitForTimeout(400);
  assert.equal(
    (await late.evaluate(() => window.__kubb.engine.replayInfo())).i,
    after1.i,
    "and held there",
  );
  assert.match(
    await late.textContent("[data-test=replay-count]"),
    /THROW 1 OF \d+/,
  );
  // no SEND FEEDBACK in a replay: its throws are the log's, not played here
  await late.click("[data-test=menu]");
  await late.waitForSelector("[data-test=menu-card]");
  assert.equal(await late.locator("[data-test=report]").count(), 0);
  await late.keyboard.press("Escape");
  await waitFor(late, () => !document.querySelector("[data-test=menu-card]"));
  // BACK in the first turn: the start of the match
  await late.click("[data-test=replay-back]");
  assert.equal(
    (await late.evaluate(() => window.__kubb.engine.replayInfo())).i,
    0,
  );
  // on at 4x to the end
  await late.click("[data-speed='4']");
  await late.click("[data-test=replay-play]");
  await shot(late, "replay-playing");
  await waitFor(
    late,
    () =>
      document.querySelector("[data-test=watch-replay]")?.textContent ===
      "REPLAY AGAIN",
    undefined,
    90000,
  );
  const end = await late.evaluate(() => ({
    info: window.__kubb.engine.replayInfo(),
    hash: window.__kubb.engine.hash().hash,
    differs: !document.querySelector("[data-test=replay-differs]").hidden,
  }));
  assert.equal(end.info.done, true);
  assert.equal(end.differs, false);
  assert.equal(end.hash, played.docHash, "the same end as the match");
  await shot(late, "replay-end");
  // REPLAY AGAIN, paused, and NEXT THROW to the end: the log ends on a resignation,
  // which plays nothing back, and the end card still comes
  await late.click("[data-test=watch-replay]");
  await late.waitForSelector("[data-test=replay-bar]");
  await late.click("[data-test=replay-play]");
  for (let i = 0; i < 40; i++) {
    if (await late.locator("[data-test=winner]").count()) break;
    await waitFor(late, () => window.__kubb.game.phase !== "play");
    await late.click("[data-test=replay-next]");
    await late.waitForTimeout(50);
  }
  await waitFor(
    late,
    () =>
      document.querySelector("[data-test=watch-replay]")?.textContent ===
      "REPLAY AGAIN",
  );
  assert.equal(
    (await late.evaluate(() => window.__kubb.engine.replayInfo())).done,
    true,
  );
  // and back to the pitch from the end card: the finished match, the room's own state
  await late.click("[data-test=replay-back-to-pitch]");
  await waitFor(late, () => !!document.querySelector("[data-test=winner]"));
  const back = await pst(late);
  assert.equal(back.mode, "match");
  assert.equal(back.hash, played.docHash);
  assert.equal(await late.locator("[data-test=replay-bar]").count(), 0);
  assert.ok(
    await late.evaluate(() => !!window.__kubb.menu.hooks.report),
    "SEND FEEDBACK is back",
  );

  // LOBBY (PLAY AGAIN would start the next match at once): the lobby offers the last
  // match
  await solo.click("[data-test=winner-lobby]");
  await waitFor(solo, () => !!document.querySelector("[data-test=lobby]"));
  await waitFor(
    solo,
    () => !document.querySelector("[data-test=lobby-replay]")?.hidden,
  );

  // a phone: the bar fits, no sideways scroll
  const phone = await join(code, "Kind Oak", "portrait", { lobby: false });
  await waitFor(
    phone,
    () => !document.querySelector("[data-test=lobby-replay]")?.hidden,
  );
  await phone.click("[data-test=lobby-replay]");
  await phone.waitForSelector("[data-test=replay-bar]");
  const fits = await phone.evaluate(() => {
    const r = document
      .querySelector("[data-test=replay-bar]")
      .getBoundingClientRect();
    return (
      r.left >= 0 &&
      r.right <= innerWidth &&
      document.documentElement.scrollWidth <= innerWidth
    );
  });
  assert.ok(fits, "the replay bar fits a phone");
  await shot(phone, "replay-phone");
  await phone.click("[data-test=replay-close]");
  await waitFor(phone, () => !!document.querySelector("[data-test=lobby]"));

  for (const p of [solo, late, phone]) {
    assert.deepEqual(p.errors, []);
    await p.context().close();
  }
});

// A game's link on a pitch left at its last winner card (QA 2026-12-05: everyone closed
// the page at the end, so the pitch never went back to the lobby): /p/<code>#1 opens
// game 1's replay over that card, not the last game's result, and BACK returns to it.
browserTest(
  "a game's link opens its replay when the pitch was left at the winner card",
  async () => {
    const code = makePitchCode();
    const solo = await join(code, "Agreeable Ash");
    await solo.click("[data-test=join-B]");
    await waitFor(solo, () =>
      document
        .querySelector(".team-a")
        ?.textContent.includes("A bot plays this side"),
    );
    for (const n of [1, 2]) {
      if (n === 1) await solo.click("[data-test=lobby-start]");
      else await solo.click("[data-test=rematch]");
      await waitFor(
        solo,
        (n) =>
          window.__kubb.pitch.state().mode === "match" &&
          window.__kubb.pitch.local?.n === n,
        n,
      );
      await settle(solo);
      await solo.evaluate(() => window.__kubb.game.resign("B"));
      await waitFor(solo, () => !!document.querySelector("[data-test=winner]"));
      const deadline = Date.now() + 20000;
      // its replay kept, and its result verified (the list shows who won only then)
      while (!(await rooms.api.store.getGame(code, n))?.checked?.ok) {
        if (Date.now() > deadline) throw new Error(`no replay of game ${n}`);
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    }
    const late = await join(code, "Eager Elm", "portrait", {
      lobby: false,
      hash: "#1",
    });
    await late.waitForSelector("[data-test=replay-bar]", { timeout: 20000 });
    assert.ok(
      await late.evaluate(() =>
        window.__kubb.pitch.log.some((e) => e[1] === "replay" && e[2] === 1),
      ),
      "game 1's replay",
    );
    await late.click("[data-test=replay-close]");
    await waitFor(late, () => !!document.querySelector("[data-test=winner]"));
    assert.equal(
      await late.evaluate(() => window.__kubb.pitch.state().mode),
      "match",
    );
    for (const p of [solo, late]) {
      assert.deepEqual(p.errors, []);
      await p.context().close();
    }
  },
);

// Every game on a pitch keeps its own replay (Jamie, 2026-12-04): two games, the
// lobby lists both, /p/<code>#1 opens the first game's replay after the second has
// ended, and the player's home lists both under Your online games, each with its link.
browserTest(
  "each game on a pitch has its own replay and link, and the player's home lists them",
  async () => {
    const code = makePitchCode();
    const solo = await join(code, "Agreeable Ash");
    await solo.click("[data-test=join-B]");
    await waitFor(solo, () =>
      document
        .querySelector(".team-a")
        ?.textContent.includes("A bot plays this side"),
    );
    for (const n of [1, 2]) {
      await solo.click("[data-test=lobby-start]");
      await waitFor(
        solo,
        (n) =>
          window.__kubb.pitch.state().mode === "match" &&
          window.__kubb.pitch.local?.n === n,
        n,
      );
      await settle(solo);
      await solo.evaluate(() => window.__kubb.game.resign("B"));
      await waitFor(solo, () => !!document.querySelector("[data-test=winner]"));
      const deadline = Date.now() + 20000;
      while (!(await rooms.api.store.getGame(code, n))) {
        if (Date.now() > deadline) throw new Error(`no replay of game ${n}`);
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      await solo.click("[data-test=winner-lobby]");
      await waitFor(solo, () => !!document.querySelector("[data-test=lobby]"));
    }
    // THIS PITCH'S GAMES, in place of WATCH THE LAST MATCH, opens both games
    await waitFor(
      solo,
      () => !document.querySelector("[data-test=pitch-games]").hidden,
    );
    assert.equal(
      await solo.locator("[data-test=lobby-replay]").isHidden(),
      true,
    );
    await solo.click("[data-test=pitch-games-open]");
    await waitFor(
      solo,
      () => document.querySelectorAll("[data-test=pitch-game]").length === 2,
    );
    assert.match(
      await solo.textContent("[data-test=pitch-game][data-n='1']"),
      /^1(Team [AB] won|Over).+ v .+REPLAYSHARE$/,
    );
    const firstTag = await solo.getAttribute(
      "[data-test=pitch-game][data-n='1'] .tag-text",
      "data-tag",
    );
    // grouped by evening: both games tonight, under tonight's running score
    assert.equal(await solo.locator("[data-test=pitch-evening]").count(), 1);
    assert.match(
      await solo.textContent("[data-test=pitch-evening] .pitch-evening-title"),
      /^TONIGHT · TEAM A \d · TEAM B \d$/,
    );
    // A legacy pitch has a scene but no record from which to give a closing date.
    assert.match(
      await solo.textContent("[data-test=pitch-games-sheet] h2"),
      /games$/,
    );
    assert.match(
      await solo.textContent("[data-test=pitch-games-sheet] .pitch-games-sub"),
      /^Park$/,
    );
    await shot(solo, "pitch-games");
    await solo.click("[data-test=pitch-games-done]");
    await waitFor(
      solo,
      () => !document.querySelector("[data-test=pitch-games-sheet]"),
    );
    // the lobby's tonight line counts both games once the api has verified them (it
    // plays each match again): the page asks again while a result is pending
    await waitFor(
      solo,
      () => {
        const m = /^Tonight: Team A (\d) · Team B (\d)$/.exec(
          document.querySelector("[data-test=lobby-tonight]")?.textContent ??
            "",
        );
        return !!m && Number(m[1]) + Number(m[2]) === 2;
      },
      null,
      30000,
    );
    await shot(solo, "lobby-tonight");

    // game 1's link: its replay, after game 2 ended
    const late = await join(code, "Eager Elm", "desktop", {
      lobby: false,
      hash: "#1",
    });
    await late.waitForSelector("[data-test=replay-bar]", { timeout: 20000 });
    assert.ok(
      await late.evaluate(() =>
        window.__kubb.pitch.log.some((e) => e[1] === "replay" && e[2] === 1),
      ),
      "game 1's replay",
    );
    // Opening the numbered link gives game 1's canonical tag link.
    const link = await late.evaluate(() => window.__kubb.pitch.replay.link);
    assert.equal(new URL(link).pathname, `/t/${firstTag.slice(1)}`);

    // Your games, on this device's home: a guest's games of today, both, newest first,
    // each opening its replay (src/ui/your-games.js)
    const home = await solo.context().newPage();
    await home.goto(`${env.base}/play/#games`);
    await home.waitForSelector("[data-test=games-row]");
    const rows = await home.evaluate(() =>
      [...document.querySelectorAll("[data-test=games-row]")].map((li) => ({
        href: li
          .querySelector("[data-test=games-row-replay]")
          ?.getAttribute("href"),
        text: li.textContent,
      })),
    );
    assert.deepEqual(
      rows.map((r) => r.href),
      [`/p/${code}#2`, `/p/${code}#1`],
    );
    assert.match(rows[0].text, /Lost/);

    for (const p of [solo, late, home]) {
      assert.deepEqual(p.errors ?? [], []);
    }
    await solo.context().close();
    await late.context().close();
  },
);

// A browser that arrives after the end, with every player gone, has no log of its own:
// the pitch gives it the finished match, and its replay is the one the api keeps.
browserTest(
  "after the players leave, a finished pitch offers the replay the api keeps",
  async () => {
    const code = makePitchCode();
    const solo = await join(code, "Agreeable Ash");
    await solo.click("[data-test=join-B]");
    await waitFor(solo, () =>
      document
        .querySelector(".team-a")
        ?.textContent.includes("A bot plays this side"),
    );
    await solo.click("[data-test=lobby-start]");
    await waitFor(solo, () => window.__kubb.pitch.state().mode === "match");
    await settle(solo);
    await solo.evaluate(() => window.__kubb.game.resign("B"));
    await waitFor(solo, () => !!document.querySelector("[data-test=winner]"));
    // the api keeps a replay of that match
    await keptReplay(code);
    const played = await pst(solo);
    await solo.context().close();

    const late = await join(code, "Eager Elm", "desktop", { lobby: false });
    await waitFor(late, () => !!document.querySelector("[data-test=winner]"));
    await waitFor(
      late,
      () => !!document.querySelector("[data-test=watch-replay]"),
    );
    // the replay is the api's kept one, or (engine 1.5) the match made again from the
    // log the pitch sent with the whole match, which this page then holds itself
    assert.ok(
      await late.evaluate(() =>
        window.__kubb.pitch.log.some(
          (e) => e[1] === "kept" || e[1] === "rebuilt",
        ),
      ),
    );
    assert.match(
      await late.textContent("[data-test=winner-teams]"),
      /Agreeable Ash/,
    );
    await late.click("[data-test=watch-replay]");
    await late.waitForSelector("[data-test=replay-bar]");
    await late.click("[data-speed='4']");
    await waitFor(
      late,
      () =>
        document.querySelector("[data-test=watch-replay]")?.textContent ===
        "REPLAY AGAIN",
      undefined,
      60000,
    );
    assert.equal(
      await late.evaluate(() => window.__kubb.engine.hash().hash),
      played.docHash,
      "the recorded result",
    );
    assert.deepEqual(late.errors, []);
    await late.context().close();
  },
);

browserTest("the lobby on a phone, as a guest", async () => {
  const code = makePitchCode();
  const host = await join(code, "Happy Hazel");
  await host.click("[data-test=join-A]");
  const guest = await join(code, "Gentle Ginkgo", "portrait");
  await guest.click("[data-test=join-B]");
  await waitFor(guest, () =>
    document
      .querySelector("[data-test=team-A]")
      ?.textContent.includes("Happy Hazel"),
  );
  const over = await guest.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  assert.ok(over <= 0, "no sideways scroll");
  await shot(guest, "lobby-guest-390");
  const land = await join(code, "Delightful Pine", "landscape");
  await shot(land, "lobby-guest-landscape");
  assert.ok(await land.locator("[data-test=waiting]").isVisible());
  // a phone: one column, the board's order (the games and the match under the teams)
  const cols = (p) =>
    p.evaluate(() => {
      const box = (s) => document.querySelector(s).getBoundingClientRect();
      const teams = box(".lobby .teams");
      const match = box("[data-test=lobby-options]");
      const start = box(".start-row");
      return {
        beside: match.left >= teams.right,
        startBelow: start.top >= teams.bottom,
      };
    });
  assert.equal((await cols(guest)).beside, false, "a phone: one column");
  // a wide screen (the Desktop board): the match and About this pitch beside the teams,
  // START across the foot
  const c = await cols(host);
  assert.equal(c.beside, true, "a desktop: two columns");
  assert.equal(c.startBelow, true);
  for (const p of [host, guest, land]) await p.context().close();
});

browserTest(
  "an open game: listed on the home page, joined from the list, taken off when a 2.0 app's host makes it invite only",
  async () => {
    const code = makePitchCode();
    const host = await join(code, "Happy Hazel", "desktop", {
      query: "&open=1",
    });
    // Who can find it, read only in the lobby's head line (2.1.2: chosen when the
    // pitch is made; "Park · Open", the 3.0 Lobby board)
    const access = () =>
      host.evaluate(() =>
        document
          .querySelector("[data-test=lobby-head-line]")
          ?.textContent.split(" · ")
          .at(-1),
      );
    await waitFor(host, () => window.__kubb.pitch.state().open === true);
    assert.equal(await access(), "Open");

    // the landing page, where the web game's page now is, as someone passing by
    const ctx = await env.browser.newContext(VIEWPORTS.portrait);
    await played(ctx);
    const home = await ctx.newPage();
    home.errors = [];
    home.on("console", (m) => {
      if (m.type() === "error" && !signedOutAsk(m)) home.errors.push(m.text());
    });
    const look = async () => {
      await home.goto(
        `${env.base}/?pitchserver=${encodeURIComponent(rooms.url)}&api=${encodeURIComponent(rooms.apiUrl)}`,
      );
      await home.waitForFunction(
        () =>
          document.querySelector("[data-open-list]").children.length ||
          /No open games/.test(
            document.querySelector("[data-open-status]").textContent,
          ),
        null,
        { timeout: 10000 },
      );
      return home.evaluate(() =>
        [...document.querySelectorAll(".open-game")].map((li) => ({
          text: li.querySelector(".open-game__text").textContent,
          href: li.querySelector("a").getAttribute("href"),
        })),
      );
    };
    // the host says so on its next tick: look until it shows
    let rows = [];
    let mine = null;
    for (let i = 0; i < 20 && !mine; i++) {
      if (i) await home.waitForTimeout(250);
      rows = await look();
      mine = rows.find((r) => r.href.startsWith(`/p/${code}`));
    }
    assert.ok(mine, JSON.stringify(rows));
    assert.match(
      mine.text,
      /^1 of 12 on the pitch · waiting to start · made just now$/,
    );
    assert.ok(!mine.text.includes("Happy Hazel"), "no names");

    // JOIN from the list: the guest lands in the lobby, which says it is open
    await home.click(`a[href^="/p/${code}"]`);
    await home.waitForSelector("[data-test=lobby]", { timeout: 30000 });
    await waitFor(home, () => window.__kubb.pitch?.state().status === "open");
    assert.match(
      await home.textContent("[data-test=lobby-head-line]"),
      / · Open$/,
    );
    await waitFor(host, () => window.__kubb.pitch.state().members === 2);
    const guestPage = home;
    const ctx2 = await env.browser.newContext(VIEWPORTS.desktop);
    await played(ctx2);
    const passer = await ctx2.newPage();
    const lookAgain = async () => {
      await passer.goto(
        `${env.base}/?pitchserver=${encodeURIComponent(rooms.url)}&api=${encodeURIComponent(rooms.apiUrl)}`,
      );
      await passer.waitForFunction(
        () =>
          document.querySelector("[data-open-list]").children.length ||
          /No open games/.test(
            document.querySelector("[data-open-status]").textContent,
          ),
        null,
        { timeout: 10000 },
      );
      return passer.evaluate(() =>
        [...document.querySelectorAll(".open-game")].map((li) =>
          li.querySelector("a").getAttribute("href"),
        ),
      );
    };
    // two on the pitch now
    let count = "";
    for (let i = 0; i < 20 && !/^2 of 12/.test(count); i++) {
      if (i) await passer.waitForTimeout(250);
      await lookAgain();
      count = await passer.evaluate(
        (c) =>
          document.querySelector(`.open-game:has(a[href^="/p/${c}"])`)
            ?.textContent ?? "",
        code,
      );
    }
    assert.match(count, /^2 of 12 on the pitch/);

    // the web offers no change (2.1.2)
    assert.equal(await host.$("[data-test=pitch-visibility] .seg"), null);
    // a host on the App Store's 2.0 app still may (its Who can join switch; the pitch
    // server keeps taking it): the document says invite only, and it is off the list
    await host.evaluate(() =>
      window.__kubb.pitch.room.update((d) => ({ ...d, open: false })),
    );
    await waitFor(host, () => window.__kubb.pitch.state().open === false);
    assert.equal(await access(), "Invite");
    for (let i = 0; i < 20; i++) {
      if (i) await passer.waitForTimeout(250);
      rows = await lookAgain();
      if (!rows.some((h) => h.startsWith(`/p/${code}`))) break;
    }
    assert.ok(!rows.some((h) => h.startsWith(`/p/${code}`)));
    await waitFor(guestPage, () =>
      / · Invite$/.test(
        document.querySelector("[data-test=lobby-head-line]")?.textContent,
      ),
    );
    assert.deepEqual(host.errors, []);
    assert.deepEqual(guestPage.errors, []);
    for (const c of [host.context(), ctx, ctx2]) await c.close();
  },
);

browserTest(
  "an invalid pitch link and a missing live server keep their own messages",
  async () => {
    const ctx = await env.browser.newContext(VIEWPORTS.desktop);
    await played(ctx);
    const page = await ctx.newPage();
    try {
      const missing = await page.goto(`${env.base}/p/bad-code/`);
      assert.equal(missing.status(), 404);
      assert.equal(await page.locator("h1").textContent(), "Out of bounds");

      // The API confirms there is no sealed game. Only the live server is down.
      await page.goto(
        `${env.base}/p/abcdefgh?nohowto=1&pitchserver=ws://127.0.0.1:1&api=${encodeURIComponent(rooms.apiUrl)}`,
      );
      await page.waitForSelector("[data-test=lobby]");
      assert.match(await page.textContent("[data-test=lobby]"), /connecting/i);
    } finally {
      await ctx.close();
    }
  },
);

browserTest(
  "a socket-only build joins directly without a replay lookup",
  async () => {
    const ctx = await env.browser.newContext(VIEWPORTS.desktop);
    await played(ctx);
    const page = await ctx.newPage();
    const url = `${env.base}/p/${socketOnlyCode}?nohowto=1&pitchserver=${encodeURIComponent(rooms.url)}`;
    let lookups = 0;
    page.on("request", (r) => {
      if (new URL(r.url()).pathname === "/api/replay") lookups++;
    });
    try {
      await page.goto(url);
      await page.waitForSelector("[data-test=lobby]");
      await page.waitForFunction(
        () => window.__kubb?.pitch?.room?.status === "open",
      );
      assert.equal(
        await page.evaluate(() => window.__kubb.config.apiUrl),
        null,
      );
      assert.equal(lookups, 0);
    } finally {
      await ctx.close();
    }
  },
);

// QA, 2026-11-22: when the member whose turn it was dropped, everyone else's screen
// went on saying it was their throw. The line under the status pill now says they are
// away and what happens: waiting, or who throws for them (the engine's seats: a
// teammate, else the host, and the pitch hands the host on after 15 s). It clears
// when they come back.
browserTest(
  "the others are told when the player whose turn it is goes away, and when they are back",
  async () => {
    const code = makePitchCode();
    const host = await join(code, "Happy Hazel");
    const guest = await join(code, "Gentle Ginkgo");
    try {
      await host.click("[data-test=join-A]");
      await guest.click("[data-test=join-B]");
      await waitFor(host, () =>
        document
          .querySelector("[data-test=team-B]")
          ?.textContent.includes("Gentle Ginkgo"),
      );
      await host.click("[data-test=lobby-start]");
      await waitFor(guest, () => window.__kubb.pitch.state().mode === "match");
      // the host's turn: the host's socket goes and stays gone
      await waitFor(guest, () => window.__kubb.game.need?.kind === "throw");
      const net = (p) =>
        p.evaluate(() => document.querySelector(".hud.net")?.textContent ?? "");
      assert.equal(await net(guest), "");
      await host.context().setOffline(true);
      await host.evaluate(() => window.__kubb.pitch.room.ws?.close());
      await waitFor(
        guest,
        () =>
          document.querySelector(".hud.net")?.textContent ===
          "HAPPY HAZEL IS AWAY. WAITING FOR THEM TO COME BACK.",
        null,
        10000,
      );
      // past the host's grace the host is the guest's, who throws for them
      await waitFor(
        guest,
        () =>
          document.querySelector(".hud.net")?.textContent ===
          "HAPPY HAZEL IS AWAY. YOU THROW FOR THEM.",
        null,
        30000,
      );
      // back: the line clears
      await host.context().setOffline(false);
      await waitFor(
        guest,
        () => document.querySelector(".hud.net")?.textContent === "",
        null,
        30000,
      );
      assert.deepEqual(guest.errors, []);
    } finally {
      await host.context().close();
      await guest.context().close();
    }
  },
);
