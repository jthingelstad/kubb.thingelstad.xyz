// A live older engine on a pitch (docs/ENGINES.md "Play on the newest and the live,
// replays for 28 days") through the real controller, the built site and the local
// pitch server and api (tools/pitch-dev.mjs). The site's own live older engine is used
// when it carries one (the first of them, newest first, stands for the older engine).
// When it carries none (web 3.2.0 carries 3.2 alone, docs/ENGINES.md), the built site
// is given one after it is built: a second engine
// made at test time (tests/engine/engine-fixture.mjs: the vendored sources with only the
// version changed, one minor below the newest) as a bundle beside the newest's, marked
// `live` in every page's engines map as tools/build.mjs marks one pinned live. A web
// tab and a peer announcing only that engine (an App Store iPhone a release behind,
// stood in for by a page that announces less than it carries) play on it; two web tabs
// play the newest; and the lobby says nothing about versions either way.
// Skipped with a notice when Playwright's Chromium is not installed.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright";
import {
  serve,
  sweep,
  swing,
  VIEWPORTS,
  played,
  signedOutAsk,
  sit,
} from "./browser.mjs";
import { startPitchServer } from "../../tools/pitch-dev.mjs";
import { makePitchCode } from "../../src/net/pitch-client.js";
import { bundleText, carriedEngines } from "../../tools/lua-bundle.mjs";
import { writeEngineTree } from "../engine/engine-fixture.mjs";

let available = false;
try {
  available = fs.existsSync(chromium.executablePath());
} catch {
  available = false;
}
if (!available)
  console.log(
    "# tests/game/live-engines.test.mjs SKIPPED: no Playwright Chromium (npx playwright install chromium)",
  );
const browserTest = available ? test : test.skip;

const pinned = JSON.parse(
  fs.readFileSync(new URL("../../vendor/engine.json", import.meta.url), "utf8"),
);
const V = pinned.tag.replace(/^v/, "");
const [major, minor] = V.split(".").map(Number);
const NEW = `${major}.${minor}`;
// the site's own live older engine, newest first, or none
const LIVE = carriedEngines().find(
  (e) => e.mm !== NEW && pinned.older?.[e.mm]?.live === true,
);
const OLD = LIVE?.mm ?? `${major}.${minor - 1}`;
const OLD_VERSION = LIVE?.version ?? `${OLD}.9`;
// what a page announces: the newest and every live older engine, newest first, or the
// newest and the one made here
const ALL = LIVE
  ? [
      NEW,
      ...carriedEngines()
        .filter((e) => e.mm !== NEW && pinned.older?.[e.mm]?.live === true)
        .map((e) => e.mm),
    ]
  : [NEW, OLD];

// The built site at root given a live older engine: its bundle under assets/, and an
// entry in every page's engines map.
function addLiveEngine(root) {
  const tree = fs.mkdtempSync(path.join(os.tmpdir(), "kubb-live-engine-"));
  try {
    writeEngineTree(tree, OLD_VERSION);
    const file = `assets/lua-sources-${OLD}-test.json`;
    fs.writeFileSync(path.join(root, file), bundleText(tree).text);
    const block =
      /(<script type="application\/json" id="kubb-config">)([^<]*)(<\/script>)/;
    let pages = 0;
    for (const e of fs.readdirSync(root, {
      recursive: true,
      withFileTypes: true,
    })) {
      if (!e.isFile() || !e.name.endsWith(".html")) continue;
      const html = path.join(e.parentPath, e.name);
      const text = fs.readFileSync(html, "utf8");
      const m = text.match(block);
      if (!m) continue;
      const config = JSON.parse(m[2]);
      if (!config.engines?.[NEW]) continue;
      config.engines[OLD] = {
        version: OLD_VERSION,
        luaUrl: `/${file}`,
        live: true,
      };
      const json = JSON.stringify(config).replace(/</g, "\\u003c");
      fs.writeFileSync(html, text.replace(block, `$1${json}$3`));
      pages++;
    }
    if (!pages) throw new Error("no game page with an engines map");
  } finally {
    fs.rmSync(tree, { recursive: true, force: true });
  }
}

let env, rooms;
before(async () => {
  if (!available) return;
  rooms = await startPitchServer();
  env = await serve({ build: true });
  if (!LIVE) addLiveEngine(env.root);
});
after(async () => {
  if (env) await env.close();
  if (rooms) await rooms.close();
});

async function join(code, name) {
  const ctx = await env.browser.newContext(VIEWPORTS.desktop);
  await played(ctx);
  const page = await ctx.newPage();
  page.errors = [];
  page.on("console", (m) => {
    if (m.type() === "error" && !signedOutAsk(m)) page.errors.push(m.text());
  });
  page.on("pageerror", (e) => page.errors.push(e.message));
  await page.goto(
    `${env.base}/p/${code}?nohowto=1&pitchserver=${encodeURIComponent(rooms.url)}&api=${encodeURIComponent(rooms.apiUrl)}`,
  );
  await page.waitForSelector("body[data-ready='1']", { timeout: 30000 });
  await page.waitForSelector("[data-test=lobby]");
  await page.evaluate((n) => window.__kubb.game.setPlayerName(n), name);
  await page.waitForFunction(
    () => window.__kubb.pitch?.state().status === "open",
  );
  return page;
}

const pst = (page) => page.evaluate(() => window.__kubb.pitch.state());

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

// This page announces only `carries` from here on (a client that carries less).
const only = (page, carries) =>
  page.evaluate((c) => {
    const p = window.__kubb.pitch;
    p.carries = c;
    p.roomKey = null;
    p.renderLobby();
  }, carries);

const roomEngine = (page) =>
  page.evaluate(() => {
    const p = window.__kubb.pitch;
    p.roomKey = null;
    return p.roomEngine().engine;
  });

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

async function inStep(pages, ms = 20000) {
  const deadline = Date.now() + ms;
  let last;
  while (Date.now() < deadline) {
    last = await Promise.all(pages.map(pst));
    const h = last[0].docHash;
    if (
      h &&
      last[0].docSeq > 0 &&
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

// Nothing in the lobby about versions: no blocked line, START on, no update words.
// (START is the host's alone.)
async function calmLobby(page, { host = true } = {}) {
  if (host) {
    await page.waitForSelector("[data-test=lobby-start]");
    assert.equal(
      await page.evaluate(
        () => document.querySelector("[data-test=lobby-start]").disabled,
      ),
      false,
    );
  }
  assert.equal(await page.isHidden("[data-test=lobby-engine]"), true);
  const text = await page.textContent("[data-test=lobby]");
  assert.doesNotMatch(text, /update|older version|newer version|reload/i);
}

const close = (...pages) => Promise.all(pages.map((p) => p.context().close()));

async function seat(host, guest) {
  await sit(host, "A");
  await sit(guest, "B");
  await waitFor(host, () => window.__kubb.pitch.room.doc?.teams.B.length === 1);
}

browserTest(
  "a web tab and a peer announcing only the live older engine play on the older one",
  async () => {
    const code = makePitchCode();
    const host = await join(code, "Happy Hazel");
    const guest = await join(code, "Lucky Larch");
    try {
      // what a page carries: the newest and the live older ones, newest first
      assert.deepEqual(
        await host.evaluate(() => window.__kubb.engines.live()),
        ALL,
      );
      await seat(host, guest);
      await only(guest, [OLD]);
      await waitFor(
        host,
        (e) =>
          window.__kubb.pitch.room.members.some(
            (m) => m.id !== window.__kubb.pitch.you && m.me.engine === e,
          ),
        `${OLD}+engines`,
      );
      assert.equal(await roomEngine(host), OLD);
      // the host speaks down to the room's engine (Pitch.speak)
      await waitFor(
        host,
        (e) => window.__kubb.pitch.room.me.engine === e,
        `${OLD}+engines`,
      );
      await calmLobby(host);
      await host.click("[data-test=lobby-start]");
      for (const p of [host, guest])
        await waitFor(
          p,
          (e) => window.__kubb.pitch.state().matchEngine === e,
          OLD,
        );
      for (const p of [host, guest])
        assert.equal(
          await p.evaluate(() => window.__kubb.game.engine.version),
          OLD_VERSION,
        );
      // a throw on the older engine, checked move by move on both
      const thrower = (await host.evaluate(() => window.__kubb.game.mayAct()))
        ? host
        : guest;
      await myThrow(thrower);
      await throwOnce(thrower);
      await inStep([host, guest]);
      for (const p of [host, guest]) assert.deepEqual(p.errors, []);
    } finally {
      await close(host, guest);
    }
  },
);

browserTest(
  "two web tabs with a live older engine play the newest, and the lobby says nothing of versions",
  async () => {
    const code = makePitchCode();
    const host = await join(code, "Happy Hazel");
    const guest = await join(code, "Lucky Larch");
    try {
      await seat(host, guest);
      await waitFor(
        guest,
        ([n, all]) =>
          // the whole version since engine 3.0.3 ("3.0.3+engines")
          window.__kubb.pitch.room.me.engine.startsWith(`${n}.`) &&
          window.__kubb.pitch.room.me.engine.endsWith("+engines") &&
          window.__kubb.pitch.room.me.engines.join() === all,
        [NEW, ALL.join()],
      );
      assert.equal(await roomEngine(host), NEW);
      await calmLobby(host);
      await calmLobby(guest, { host: false });
      await host.click("[data-test=lobby-start]");
      for (const p of [host, guest])
        await waitFor(
          p,
          (e) => window.__kubb.pitch.state().matchEngine === e,
          NEW,
        );
      assert.equal(await host.evaluate(() => window.__kubb.engine.version), V);
      // the older engine was never needed
      assert.deepEqual(
        await host.evaluate((o) => !!window.__kubb.engines.loaded(o), OLD),
        false,
      );
      for (const p of [host, guest]) assert.deepEqual(p.errors, []);
    } finally {
      await close(host, guest);
    }
  },
);
