// A shared match checked move by move, in real browsers on the local pitch server
// (engine 1.5.0; docs/MULTIPLAYER.md "Checked move by move"). Each refusal as the player
// sees it: a throw for the other side, a resignation for the other team and a throw the
// dial cannot make are refused by the browser that receives them, which stays on the
// last good state and shows the one out-of-step card; an action from a member who does
// not play the match is refused by the pitch and nobody is troubled; a forged head
// snapshot is rebuilt from the log, not adopted; the host takes a player off from the
// lobby and from the card.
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
  socialOff,
} from "./browser.mjs";
import { startPitchServer } from "../../tools/pitch-dev.mjs";
import { makePitchCode } from "../../src/net/pitch-client.js";
import { carriedEngines } from "../../tools/lua-bundle.mjs";

// the newest engine, the one two web pages play (docs/ENGINES.md)
const NEWEST = carriedEngines()[0].mm;
import { OUT_OF_STEP_WORDS, KICK_WORDS } from "../../src/ui/out-of-step.js";

let available = false;
try {
  available = fs.existsSync(chromium.executablePath());
} catch {
  available = false;
}
if (!available)
  console.log(
    "# tests/game/trust-pitch.test.mjs SKIPPED: no Playwright Chromium (npx playwright install chromium)",
  );
const browserTest = available ? test : test.skip;

// a throw action's shape, from the kept replay fixture: refused for its sender before
// anything of it is looked at
const FIXTURE = JSON.parse(
  fs.readFileSync(
    new URL("../fixtures/replay-north-south.json", import.meta.url),
    "utf8",
  ),
);
const A_THROW = FIXTURE.log[0].a;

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

async function join(
  code,
  name,
  { kind = "desktop", observe = false, lobby = !observe, social = true } = {},
) {
  const ctx = await env.browser.newContext(VIEWPORTS[kind]);
  await played(ctx);
  if (!social) await socialOff(ctx);
  const page = await ctx.newPage();
  page.errors = [];
  page.on("console", (m) => {
    if (m.type() === "error" && !signedOutAsk(m)) page.errors.push(m.text());
  });
  page.on("pageerror", (e) => page.errors.push(e.message));
  await page.goto(
    `${env.base}/p/${code}?nohowto=1${observe ? "&observe=1" : ""}&pitchserver=${encodeURIComponent(rooms.url)}&api=${encodeURIComponent(rooms.apiUrl)}`,
  );
  await page.waitForSelector("body[data-ready='1']", { timeout: 30000 });
  if (lobby) await page.waitForSelector("[data-test=lobby]");
  if (!observe)
    await page.evaluate((n) => window.__kubb.game.setPlayerName(n), name);
  await page.waitForFunction(
    () => window.__kubb.pitch?.state().status === "open",
    null,
    { timeout: 10000 },
  );
  return page;
}

const pst = (page) => page.evaluate(() => window.__kubb.pitch.state());
const waitFor = (page, fn, arg, ms = 20000) =>
  page.waitForFunction(fn, arg, { timeout: ms, polling: 50 });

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
          s.local.seq === s.docSeq &&
          !s.pending &&
          !s.queued &&
          !s.rebuildWait,
      )
    )
      return last;
    await pages[0].waitForTimeout(100);
  }
  throw new Error(`not in step: ${JSON.stringify(last)}`);
}

// This page announces only `carries` from here on (an iPhone build that carries less).
const only = (page, carries) =>
  page.evaluate((c) => {
    const p = window.__kubb.pitch;
    p.carries = c;
    p.roomKey = null;
    p.renderLobby();
  }, carries);

// A pitch with Happy Hazel (the host, Team A) and Gentle Ginkgo (Team B), its match
// started and in step on `mm`'s engine, waiting for A's first throw.
async function started(mm = NEWEST) {
  const code = makePitchCode();
  const host = await join(code, "Happy Hazel");
  const guest = await join(code, "Gentle Ginkgo", { kind: "portrait" });
  if (mm !== NEWEST) for (const p of [host, guest]) await only(p, [mm]);
  await host.click("[data-test=join-A]");
  await guest.click("[data-test=join-B]");
  if (mm !== NEWEST)
    await waitFor(
      host,
      (mm) => {
        const p = window.__kubb.pitch;
        p.roomKey = null;
        return p.roomEngine().engine === mm;
      },
      mm,
    );
  await waitFor(host, () =>
    window.__kubb.pitch.room.members.every((m) => m.connected),
  );
  await host.click("[data-test=lobby-start]");
  await waitFor(guest, () => window.__kubb.pitch.state().mode === "match");
  const [h] = await inStep([host, guest]);
  assert.equal(h.matchEngine, mm);
  await waitFor(host, () => window.__kubb.game.need?.kind === "throw");
  return { code, host, guest };
}

// Send an action as this page's member, raw, the next after the head it holds: what a
// modified client could send. The pitch relays it with this member as `m`.
const sendRaw = (page, a) =>
  page.evaluate((a) => {
    const p = window.__kubb.pitch;
    const g = window.__kubb.game;
    p.room.act({
      n: p.local.n,
      seq: p.local.seq + 1,
      a,
      h: g.engine.hash().hash,
      snap: g.engine.snapshot(),
    });
  }, a);

async function outOfStep(page, ms = 15000) {
  await page.waitForSelector("[data-test=out-of-step]", { timeout: ms });
  return pst(page);
}

async function close(...pages) {
  for (const p of pages)
    await p
      .context()
      .close()
      .catch(() => {});
}

async function throwOnce(page) {
  await waitFor(
    page,
    () => window.__kubb.game.phase === "aim" && !window.__kubb.game.modal,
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

// the hand-off before A's first throw is a cue that asks for no tap (web 1.33.0):
// a moment for the match to settle
async function clearCards(page) {
  await page.waitForTimeout(300);
}

browserTest(
  "a throw for the other side: refused where it lands, the one calm card, the last good state",
  async () => {
    const { host, guest } = await started();
    try {
      const before = (await pst(host)).hash;
      await sendRaw(guest, { ...A_THROW, seq: 0 });
      const s = await outOfStep(host);
      assert.equal(s.outOfStep.refused, "sender");
      assert.equal(s.outOfStep.why, "a throw for the other side");
      assert.equal(s.hash, before, "the last good state");
      assert.equal(s.trusted, true);
      assert.equal(s.control.sides.length, 0, "nothing more is sent");
      // the host's card: the words, and TAKE OFF for the member it came from
      const text = await host.textContent("[data-test=out-of-step]");
      assert.ok(text.includes(OUT_OF_STEP_WORDS.title), text);
      assert.ok(text.includes(OUT_OF_STEP_WORDS.host), text);
      assert.ok(!/cheat|forg|attack/i.test(text), "no accusation");
      const takeOff = OUT_OF_STEP_WORDS.takeOff("Gentle Ginkgo");
      await host.click(`[data-test=out-of-step] button >> text="${takeOff}"`);
      // the guest is taken off the pitch, in its own words
      await guest.waitForSelector("[data-test=join-kicked]", {
        timeout: 15000,
      });
      assert.match(
        await guest.textContent("[data-test=join-kicked]"),
        /Taken off this pitch/,
      );
      // and the host's card is the same card without that member
      await waitFor(
        host,
        (w) =>
          !document
            .querySelector("[data-test=out-of-step]")
            ?.textContent.includes(w),
        takeOff,
      );
      assert.deepEqual(host.errors, []);
    } finally {
      await close(host, guest);
    }
  },
);

browserTest(
  "a resignation for the other team: refused, out of step, the match not over",
  async () => {
    const { host, guest } = await started();
    try {
      await sendRaw(guest, { type: "resign", side: "A" });
      const s = await outOfStep(host);
      assert.equal(s.outOfStep.refused, "sender");
      assert.match(s.outOfStep.why, /resignation/);
      assert.notEqual(
        await host.evaluate(() => window.__kubb.game.engine.need().kind),
        "over",
      );
      // a player's card says what a player can do
      const text = await host.textContent("[data-test=out-of-step]");
      assert.ok(text.includes(OUT_OF_STEP_WORDS.host), "the host's words");
      assert.deepEqual(host.errors, []);
    } finally {
      await close(host, guest);
    }
  },
);

browserTest(
  "a throw the dial cannot make: the host's own throw bent on its way, refused by the guest",
  async () => {
    const { host, guest } = await started();
    try {
      // the host's browser plays its throw honestly here; what goes to the pitch is
      // bent (a third faster), as a modified client could send it
      await host.evaluate(() => {
        const room = window.__kubb.pitch.room;
        const act = room.act.bind(room);
        room.act = (m) => {
          if (m.a?.type === "throw")
            m = {
              ...m,
              a: {
                ...m.a,
                launch: { ...m.a.launch, speed: m.a.launch.speed * 1.3 },
              },
            };
          return act(m);
        };
      });
      await clearCards(host);
      await throwOnce(host);
      const s = await outOfStep(guest, 30000);
      assert.equal(s.outOfStep.refused, "dial");
      assert.equal(s.local.seq, 0, "the bent throw was not played");
      const text = await guest.textContent("[data-test=out-of-step]");
      assert.ok(text.includes(OUT_OF_STEP_WORDS.text), "a player's words");
      assert.ok(text.includes(OUT_OF_STEP_WORDS.wait));
      assert.ok(text.includes(OUT_OF_STEP_WORDS.leave));
      // WAIT closes the card; the line over the pitch still says it
      await guest
        .locator("[data-test=out-of-step] button", {
          hasText: OUT_OF_STEP_WORDS.wait,
        })
        .click();
      await waitFor(
        guest,
        (w) =>
          !document.querySelector("[data-test=out-of-step]") &&
          document.querySelector("[data-test=net]")?.textContent === w,
        OUT_OF_STEP_WORDS.line,
      );
      assert.deepEqual(guest.errors, []);
    } finally {
      await close(host, guest);
    }
  },
);

browserTest(
  "an action from a member who plays no side: the pitch refuses it, nobody is out of step",
  async () => {
    const { code, host, guest } = await started();
    const watcher = await join(code, "Calm Cedar", { lobby: false });
    try {
      await waitFor(
        watcher,
        () => window.__kubb.pitch.state().mode === "match",
      );
      await sendRaw(watcher, { type: "resign", side: "A" });
      await waitFor(watcher, () =>
        window.__kubb.pitch.log.some((e) => e[1] === "refused"),
      );
      const refusal = await watcher.evaluate(() =>
        window.__kubb.pitch.log.find((e) => e[1] === "refused"),
      );
      assert.equal(refusal[3], "sender", "the pitch's own refusal");
      await host.waitForTimeout(500);
      const [h, g] = await inStep([host, guest]);
      assert.equal(h.outOfStep, null);
      assert.equal(g.outOfStep, null);
      assert.equal(await host.$("[data-test=out-of-step]"), null);
    } finally {
      await close(host, guest, watcher);
    }
  },
);

browserTest(
  "a forged head snapshot: a member arriving mid-match rebuilds the match from its log",
  async () => {
    const { code, host, guest } = await started();
    try {
      // the host's honest throw goes with a made-up snapshot beside it: the head the
      // pitch hands a newcomer
      await host.evaluate(() => {
        const room = window.__kubb.pitch.room;
        const act = room.act.bind(room);
        room.act = (m) => {
          const s = JSON.parse(m.snap);
          s.save.turn = (s.save.turn ?? 1) + 7;
          return act({ ...m, snap: JSON.stringify(s) });
        };
      });
      await clearCards(host);
      await throwOnce(host);
      await waitFor(guest, () => window.__kubb.pitch.state().docSeq >= 1);
      const [h] = await inStep([host, guest], 30000);
      const forged = rooms.pitch(code).match.snap;
      assert.notEqual(
        forged,
        await host.evaluate(() => window.__kubb.game.engine.snapshot()),
        "the pitch holds the forged head",
      );
      const late = await join(code, "Calm Cedar", { observe: true });
      try {
        await waitFor(late, () => window.__kubb.pitch.state().mode === "match");
        const [, l] = await inStep([host, late], 30000);
        assert.equal(l.hash, h.hash, "the rebuilt match, every member's");
        assert.equal(l.outOfStep, null);
        const notes = await late.evaluate(() =>
          window.__kubb.pitch.log.map((e) => e[1]),
        );
        assert.ok(notes.includes("head-refused"), notes.join());
        assert.notEqual(
          await late.evaluate(() => window.__kubb.game.engine.snapshot()),
          forged,
          "never adopted",
        );
        assert.deepEqual(late.errors, []);
      } finally {
        await close(late);
      }
    } finally {
      await close(host, guest);
    }
  },
);

browserTest(
  "the host takes a player off from the lobby, after a question",
  async () => {
    const code = makePitchCode();
    const host = await join(code, "Happy Hazel");
    const guest = await join(code, "Gentle Ginkgo", { kind: "portrait" });
    try {
      await host.click("[data-test=join-A]");
      await guest.click("[data-test=join-B]");
      // the player's sheet (the LobbySheets board): the host's band has REMOVE FROM
      // PITCH; nobody else's sheet has it, and the host's own line opens no band
      const sheetOf = (page, name) =>
        page
          .locator("[data-member] [data-test=player-name]", { hasText: name })
          .click();
      await sheetOf(guest, "Happy Hazel");
      await guest.waitForSelector("[data-test=player-sheet]");
      assert.equal(await guest.$("[data-test=member-kick]"), null);
      await guest.click("[data-test=player-close]");
      await sheetOf(host, "Happy Hazel");
      await host.waitForSelector("[data-test=player-sheet]");
      assert.equal(await host.$("[data-test=member-kick]"), null);
      await host.click("[data-test=player-close]");
      await sheetOf(host, "Gentle Ginkgo");
      await host.waitForSelector("[data-test=player-sheet-band]");
      assert.equal(
        await host.textContent("[data-test=member-kick]"),
        KICK_WORDS.yes,
      );
      await host.click("[data-test=member-kick]");
      await host.waitForSelector("[data-test=kick-ask]");
      const ask = await host.textContent("[data-test=kick-ask]");
      assert.ok(ask.includes(KICK_WORDS.title("Gentle Ginkgo")), ask);
      assert.ok(ask.includes(KICK_WORDS.text("Gentle Ginkgo")), ask);
      await host.click(
        `[data-test=kick-ask] button >> text="${KICK_WORDS.yes}"`,
      );
      await guest.waitForSelector("[data-test=join-kicked]", {
        timeout: 15000,
      });
      await waitFor(host, () => window.__kubb.pitch.room.members.length === 1);
      // the lobby is back, with nobody on Team B
      await host.waitForSelector("[data-test=lobby]");
      assert.equal(await host.locator("[data-test=member-kick]").count(), 0);
      assert.deepEqual(host.errors, []);
    } finally {
      await close(host, guest);
    }
  },
);

browserTest(
  "with social pitches off the host still takes a player off, from a sheet with the name alone",
  async () => {
    const code = makePitchCode();
    const host = await join(code, "Happy Hazel", { social: false });
    const guest = await join(code, "Gentle Ginkgo", {
      kind: "portrait",
      social: false,
    });
    try {
      await host.click("[data-test=join-A]");
      await guest.click("[data-test=join-B]");
      await host
        .locator("[data-member] [data-test=player-name]", {
          hasText: "Gentle Ginkgo",
        })
        .click();
      await host.waitForSelector("[data-test=player-sheet-band]");
      // no profiles with the switch off: no guest mark, no profile line, no VIEW PROFILE
      assert.equal(await host.$(".lobby-sheet .lobby-guest"), null);
      assert.equal(await host.$(".lobby-sheet-line"), null);
      assert.equal(await host.$("[data-test=player-view]"), null);
      await host.click("[data-test=member-kick]");
      await host.click(
        `[data-test=kick-ask] button >> text="${KICK_WORDS.yes}"`,
      );
      await guest.waitForSelector("[data-test=join-kicked]", {
        timeout: 15000,
      });
      assert.deepEqual(host.errors, []);
    } finally {
      await close(host, guest);
    }
  },
);
