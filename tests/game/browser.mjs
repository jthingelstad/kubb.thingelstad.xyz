// Helpers for the browser tests (tests/game/client.test.mjs) and the
// screenshot and swing-feel runs: build dist once, serve it through
// tools/preview.mjs on a free 127.0.0.1 port, and drive the game's meter (the
// dial or the linear one, whichever the page shows) with a scripted pointer.
import fs from "node:fs/promises";
import { chromium, devices } from "playwright";
import { buildSite } from "../../tools/build.mjs";
import { startPreview } from "../../tools/preview.mjs";
import { linearGeometry, armY } from "../../src/render/linear.js";
import { timedTune } from "../../src/game/timed.js";

export const VIEWPORTS = {
  desktop: { viewport: { width: 1280, height: 768 }, deviceScaleFactor: 1 },
  // a computer under the wide layouts' size (src/ui/wide.js): one column, as a phone
  laptop: { viewport: { width: 1024, height: 700 }, deviceScaleFactor: 1 },
  // Headless Chrome keeps a window at least ~500 px wide: a phone is emulated
  // with isMobile and touch, which lays the page out at the device's width.
  portrait: {
    ...devices["iPhone 13"],
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  },
  swipe: {
    viewport: { width: 540, height: 900 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  },
  landscape: {
    ...devices["iPhone 13 landscape"],
    viewport: { width: 844, height: 390 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  },
};

// The browser tests play only against servers on this machine: a pitch server or api
// anywhere else (the production Worker pushes into the live games bucket) is refused
// before a page is opened. 2026-11-22: a QA run's pages opened four pitches on the
// cloud dev Worker (removed 2026-12-02), whose starts and actions are now in the
// recorded games for good.
const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);
export function assertLocal(address, what = "server") {
  if (address == null || address === "") return;
  let host;
  try {
    host = new URL(address, "http://127.0.0.1").hostname;
  } catch {
    throw new Error(
      `The browser tests refuse a ${what} they cannot read: ${address}`,
    );
  }
  if (!LOCAL_HOSTS.has(host))
    throw new Error(
      `The browser tests play only against servers on this machine; this ${what} is ${address}. ` +
        'A pitch on a server in the cloud is recorded with the live games (AGENTS.md "Recorded games").',
    );
}

// A page path's own overrides (?pitchserver=, ?api=) must be local too.
export function assertLocalPath(pathAndQuery) {
  const url = new URL(pathAndQuery, "http://127.0.0.1");
  assertLocal(url.searchParams.get("pitchserver"), "pitch server");
  assertLocal(url.searchParams.get("api"), "api");
}

// The pitch server and api a built page is given (its kubb-config block): local only.
export async function assertLocalBuild(root) {
  const html = await fs.readFile(`${root}/pitch/index.html`, "utf8");
  const m = html.match(
    /<script type="application\/json" id="kubb-config">([\s\S]*?)<\/script>/,
  );
  if (!m) throw new Error(`${root}/pitch/index.html carries no kubb-config`);
  const config = JSON.parse(m[1]);
  assertLocal(config.pitchUrl, "pitch server");
  // the api is the page's own origin ("/api"), which the test's preview serves
  assertLocal(config.apiUrl, "api");
}

// Each test file runs in its own process, so two may build at once: the build
// runs under a lock, and each process serves its own copy of what it built
// (build/test-dist-<pid>, removed on close), so another file's rebuild never
// changes the files under a running test.
// page: a stand-in for the pages function (tools/preview.mjs). api: a local api
// stand-in's http://127.0.0.1:<port> origin, which the page's own /api/* goes on to.
// args: Chromium's own flags (a test with several pages that each draw and throw passes
// the ones that keep a page behind the others drawing frames).
export async function serve({
  build = true,
  page = null,
  args = [],
  togo = false,
  api = null,
} = {}) {
  let root = "dist";
  if (build) {
    root = `build/test-dist-${process.pid}`;
    await withLock("build/dist.lock", async () => {
      await buildSite({ quiet: true });
      await fs.rm(root, { recursive: true, force: true });
      await fs.cp("dist", root, { recursive: true });
    });
  }
  await assertLocalBuild(root);
  // api: a local stand-in's origin, which /api/* goes on to (tools/preview.mjs)
  assertLocal(api, "api");
  const server = await startPreview({ port: 0, root, page, api });
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch(args.length ? { args } : {});
  // Every page starts its matches without the throw to go (engine 1.4) unless the test
  // is about it (togo: true here, or its own init script setting `kubb:testTogo` to
  // anything but "off"): the older tests open on the first throw's hand-off.
  // Nor does one end its matches on the badge moment (2.1.2, the MatchEnd board: it comes
  // before the winner card and waits for a tap) unless it is about badges (its prefs
  // setting `testMoment` to "on"). Nor does a new pitch's maker see the card that makes
  // it (2.1.2: scene, who can find it, PIN) unless the test sets `testMakePitch`.
  const newContext = browser.newContext.bind(browser);
  browser.newContext = async (...a) => {
    const ctx = await newContext(...a);
    await ctx.addInitScript((togo) => {
      if (!togo && localStorage.getItem("kubb:testTogo") === null)
        localStorage.setItem("kubb:testTogo", '"off"');
      if (localStorage.getItem("kubb:testMoment") === null)
        localStorage.setItem("kubb:testMoment", '"off"');
      if (localStorage.getItem("kubb:testMakePitch") === null)
        localStorage.setItem("kubb:testMakePitch", '"off"');
    }, togo);
    return ctx;
  };
  return {
    base,
    browser,
    // the folder served, and the server itself (a test of the installed game edits a
    // file there, or stops the server to be offline)
    root,
    server,
    async close() {
      await browser.close();
      if (server.listening) await new Promise((r) => server.close(r));
      if (root !== "dist") await fs.rm(root, { recursive: true, force: true });
    },
  };
}

async function withLock(dir, fn, staleMs = 180000) {
  await fs.mkdir("build", { recursive: true });
  for (;;) {
    try {
      await fs.mkdir(dir);
      break;
    } catch (err) {
      if (err.code !== "EEXIST") throw err;
      const st = await fs.stat(dir).catch(() => null);
      if (st && Date.now() - st.mtimeMs > staleMs)
        await fs.rm(dir, { recursive: true, force: true });
      await new Promise((r) => setTimeout(r, 200));
    }
  }
  try {
    return await fn();
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

// A device that has played before (the `throwsMade` pref the nudge counts): a pitch
// link then opens on its lobby, not on the welcome card a device new to the game sees
// first (src/ui/welcome.js). For the pitch tests' own contexts; a test that sets the
// pref itself keeps its value.
export async function played(ctx) {
  await ctx.addInitScript(() => {
    if (localStorage.getItem("kubb:throwsMade") === null)
      localStorage.setItem("kubb:throwsMade", "1");
  });
}

// Settings asks GET /api/account whenever accounts are on (on for everyone on the web
// since 2026-12-09, docs/CLIENT.md "Accounts"), and a signed-out answer (the api's 401,
// or 404 from a preview with no api) is a "Failed to load resource" line in the
// console, not a fault of the page: that one line is not counted as an error. The same
// holds, with `pitches` on (docs/MULTIPLAYER.md "Finding a game"), for a pitch page's
// asks of its own origin's api: the card token (401 signed out), the pitch's place and
// its record (404 before it has one, or from a preview with no api); and, with `badges` on, for
// the badge moment's ask of a guest's badges, which the local api (tools/pitch-dev.mjs,
// run without badges) answers 503 badges-off.
const OWN_API_ASKS = [
  [/^\/api\/account$/, ["401", "404"]],
  [/^\/api\/account\/card-token$/, ["401", "404"]],
  [/^\/api\/pitch\/[a-z2-9]+\/place$/, ["401", "404"]],
  [/^\/api\/pitch\/[a-z2-9]+$/, ["404"]],
  [/^\/api\/account\/badges$/, ["401", "404", "503"]],
  // emotes (docs/EMOTES.md): the chips answer says whether this account sees them
  // early, and the shop is shut (403) until chips are on
  [/^\/api\/account\/chips$/, ["401", "404", "503"]],
  [/^\/api\/account\/emotes$/, ["401", "403", "404", "503"]],
];
export function signedOutAsk(m) {
  const status =
    /^Failed to load resource: the server responded with a status of (\d{3})\b/.exec(
      m.text(),
    )?.[1];
  if (!status) return false;
  const path = new URL(m.location().url || "http://x/").pathname.replace(
    /\/$/,
    "",
  );
  return OWN_API_ASKS.some(
    ([re, answers]) => re.test(path) && answers.includes(status),
  );
}

// The switch-off path of the social release (src/net/social.js): the site's own
// /versions.json answered with every `social` part false, the rest of the file as
// built. A test of behaviour that exists only with a switch off (the open games list, revision 2 joins, "computer" words) passes these routes to
// open() or puts them on a context it makes itself with socialOff(context).
export const SOCIAL_OFF = Object.freeze({
  "**/versions.json": async (route) => {
    let file = {};
    try {
      file = await (await route.fetch()).json();
    } catch {
      file = { schema: 1 };
    }
    const social = Object.fromEntries(
      Object.keys(file.social ?? {}).map((k) => [k, false]),
    );
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ ...file, social }),
    });
  },
});
export async function socialOff(context) {
  for (const [glob, handler] of Object.entries(SOCIAL_OFF))
    await context.route(glob, handler);
  return context;
}

// The score sheet of a finished match: since the 3.0 polish's end card (the MatchEnd
// board) it is on MENU, which stays above the card.
export async function openScoreSheet(page) {
  await page.click("[data-test=menu]");
  await page.click("[data-test=menu-sheet]");
}

// With `badges` on, a finished match may turn the player's card over (the badge moment,
// docs/CLIENT.md "Badges") on top of the winner card a moment after it shows. A test
// about something else skips it as a player would (SKIP), whenever it is in the way of
// one of the test's actions (Playwright's locator handler).
export async function skipBadgeMoment(page) {
  await page.addLocatorHandler(
    page.locator("[data-test=badge-moment]"),
    async () => {
      await page.locator("[data-test=badge-skip]").click();
    },
  );
  return page;
}

// A page on `path`, with its console errors collected in page.errors.
// prefs: the player's saved choices (src/game/prefs.js), set before it loads.
// init: a script run before the page's own (addInitScript), given initArg; context:
// more of the context's options (reducedMotion, ...); routes: { "<glob>": handler }
// answered in the context before the page loads (page.route's handlers).
export async function open(
  env,
  path,
  kind = "desktop",
  {
    prefs = {},
    init = null,
    initArg = undefined,
    context = {},
    routes = {},
  } = {},
) {
  const ctx = await env.browser.newContext({ ...VIEWPORTS[kind], ...context });
  for (const [glob, handler] of Object.entries(routes))
    await ctx.route(glob, handler);
  if (init) await ctx.addInitScript(init, initArg);
  await ctx.addInitScript((prefs) => {
    for (const [k, v] of Object.entries(prefs))
      localStorage.setItem(`kubb:${k}`, JSON.stringify(v));
  }, prefs);
  assertLocalPath(path);
  const page = await ctx.newPage();
  page.errors = [];
  page.on("console", (m) => {
    if (m.type() === "error" && !signedOutAsk(m)) page.errors.push(m.text());
  });
  page.on("pageerror", (e) => page.errors.push(e.message));
  await page.goto(env.base + path);
  await page.waitForSelector("body[data-ready='1']", { timeout: 30000 });
  return page;
}

// An archived position belongs to its snapshot's engine, even when the page
// has started a fresh match on the newest one.
export async function adoptFixture(page, snapshot) {
  await page.evaluate(async (snap) => {
    const { game, engines } = window.__kubb;
    const { match } = JSON.parse(snap).engine;
    game.useEngine(await engines.loadEngine(match));
    game.adopt(snap);
  }, snapshot);
}

export const state = (page) =>
  page.evaluate(() => {
    const g = window.__kubb.game;
    return {
      phase: g.phase,
      need: g.need,
      modal: g.modal,
      marker: g.out?.aim?.marker,
      dial: g.out?.dial,
      plan: g.out?.aim?.plan,
    };
  });

export async function dialGeometry(page) {
  return page.evaluate(() => {
    const g = window.__kubb.game;
    const d = g.L.dial;
    // the same as render/dial dialGeometry
    const pad = Math.min(d.width, d.height) * 0.04;
    const r = Math.max(
      4,
      Math.min((d.width - 2 * pad) / 2.12, (d.height - 2 * pad) / 2.54),
    );
    return { cx: d.x + d.width / 2, cy: d.y + d.height - pad - r * 1.06, r };
  });
}

function at(g, arm, R) {
  const a = (arm * Math.PI) / 180;
  return [g.cx + R * Math.sin(a), g.cy + R * Math.cos(a)];
}

// Where the pointer goes for each arm angle on the meter the page shows:
// round the dial at `radius` of its own (past 1.25, outside the ring: the
// finger track), or up and down the linear meter's channel from its knob.
// from: [x, y], a stroke on the linear meter that starts there instead of
// on the knob (the throw zone), at the meter's own scale.
async function pointsFor(page, arms, radius, from = null) {
  const L = await page.evaluate(() => {
    const { meter, dial, meterSide } = window.__kubb.game.L;
    return { meter, dial, meterSide };
  });
  if (L.meter === "linear") {
    const g = linearGeometry(L.dial, L.meterSide);
    if (from) return arms.map((a) => [from[0], from[1] - a * g.scale]);
    return arms.map((a) => [g.cx, armY(g, a)]);
  }
  const g = await dialGeometry(page);
  return arms.map((a) => at(g, a, g.r * radius));
}

// The arm angles of a swing, one a frame: from 6 o'clock back to `back`
// degrees at `backDps`, then forward through the bottom to `stop` at
// `flickDps`. hold: frames held at the stop before letting go.
export function sweep({
  back,
  stop,
  backDps = 450,
  flickDps = 1800,
  hold = 0,
}) {
  const arms = [0];
  for (let a = 0; a > -back;)
    arms.push((a = Math.max(-back, a - backDps / 60)));
  for (let i = 0; i < 3; i++) arms.push(-back);
  for (let a = -back; a < stop;)
    arms.push((a = Math.min(stop, a + flickDps / 60)));
  for (let i = 0; i < hold; i++) arms.push(stop);
  return arms;
}

// The throw (the timed release, src/game/timed.js; the one throw since web 1.26.0),
// from a swing's arm angles: the deepest backswing is the pull and the last angle the
// release. The pull is made with the mouse (or touch, via CDP touch events) a frame at a
// time: a press on the bar's knob (on touch, low on the screen, which summons the bar),
// drawn down, let go, which starts the sweep. The tap is then given the moment the sweep
// reaches the release exactly (the page's own timedTap), so a test's throw does not
// depend on how fast the browser runs. A swing that never comes forward is a pull let go
// and tapped at once: early, nothing thrown.
export async function swing(page, arms, { touch = false } = {}) {
  const back = Math.max(0, -Math.min(...arms));
  const stop = arms[arms.length - 1];
  const p = await page.evaluate(() => {
    const g = window.__kubb.game;
    const r = g.canvas.getBoundingClientRect();
    let x, y;
    if (g.hiddenOn()) {
      x = g.W * 0.7;
      y = g.H * 0.62;
    } else if (g.L.meter === "linear") {
      const L = g.linearG();
      x = L.cx;
      y = L.y0;
    } else {
      const d = g.L.dial;
      x = d.x + d.width / 2;
      y = d.y + d.height / 2;
    }
    return { x: x + r.left, y: y + r.top, hidden: g.hiddenOn() };
  });
  // A scripted swipe and the POWER tap after it take more frames than a player's
  // hands in a busy headless browser, and the ring drops at the forward swing's speed
  // (400°/s since web 3.1.6): slow it for the stroke, then put it back. The throw
  // depends only on where POWER lands, never on the speed of the drop.
  await page.evaluate(() => {
    window.__kubb.timedTune.descent = 60;
  });
  // THROW, as a player makes it: a press on the bar (a mouse), or with the bar hidden
  // a short swipe down (it summons the bar), by touch or a mouse
  if (!touch) {
    await page.mouse.move(p.x, p.y);
    await page.mouse.down();
    if (p.hidden)
      for (let i = 1; i <= 4; i++) {
        await page.mouse.move(p.x, p.y + i * 8);
        await nextFrame(page);
      }
    await page.mouse.up();
  } else {
    const cdp = await page.context().newCDPSession(page);
    const tp = ([x, y]) => [{ x, y, id: 1, radiusX: 8, radiusY: 8, force: 1 }];
    const pts = [0, 1, 2, 3, 4].map((i) => [p.x, p.y + i * 8]);
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: tp(pts[0]),
    });
    for (const q of pts.slice(1)) {
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: tp(q),
      });
      await nextFrame(page);
    }
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    await cdp.detach();
  }
  // POWER at the moment the descending ring reaches `back`, then the release
  await powerAt(page, back);
  await tapAt(page, stop);
  await page.evaluate((d) => {
    window.__kubb.timedTune.descent = d;
  }, timedTune.descent);
}

// The power tap at the moment the descending ring reaches `back` degrees: the page
// waits for that moment in real time (the ring is drawn and its aim sent meanwhile, as
// a player's would be), then taps at it exactly.
export async function powerAt(page, back) {
  const depth = Math.max(timedTune.minBack, back);
  return page.evaluate(async (depth) => {
    const g = window.__kubb.game;
    const s = g.timedSwing;
    if (!s || s.phase !== "descent") return false;
    // the page's own descent speed (swing slows it for the stroke)
    const at = s.t0 + depth / window.__kubb.timedTune.descent;
    while (performance.now() / 1000 < at - 0.02)
      await new Promise((r) => setTimeout(r, 10));
    if (g.timedSwing !== s) return false;
    g.timedSwing = null;
    g.timedPowerTap(s, at);
    return g.timedSwing === s;
  }, depth);
}

// The tap at the moment the sweep reaches `stop` degrees, waited for in real time.
export async function tapAt(page, stop) {
  return page.evaluate(async (stop) => {
    const g = window.__kubb.game;
    const s = g.timedSwing;
    if (!s) return false;
    const at = s.swingAt + (stop + s.back) / s.sweep;
    while (performance.now() / 1000 < at - 0.02)
      await new Promise((r) => setTimeout(r, 10));
    if (g.timedSwing !== s) return false;
    g.timedSwing = null;
    g.timedTap(s, at);
    return true;
  }, stop);
}

// The same throw for callers that drove the old meter from inside the page (the
// swing-feel runs): the timed release has no swing to feel, so it is swing().
export async function swingInPage(page, arms, { type = "mouse" } = {}) {
  return swing(page, arms, { touch: type === "touch" });
}

export const nextFrame = (page) =>
  page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r())));

// Wait for the game's phase (polling), up to ms.
export async function waitPhase(page, phases, ms = 20000) {
  const want = [].concat(phases);
  await page.waitForFunction(
    (w) => w.includes(window.__kubb.game.phase),
    want,
    { timeout: ms, polling: 50 },
  );
}

// The throw playing is computed (engine 1.7.0 computes it in slices: until then the
// playback has no recording, only what is computed so far).
export const landed = (page) =>
  page.waitForFunction(() => !window.__kubb.game.engine.job, null, {
    timeout: 20000,
    polling: 10,
  });

// Record what the game saw of the last throw: the recording's result.
export async function watchThrows(page) {
  await page.evaluate(() => {
    const g = window.__kubb.game;
    window.__throws = [];
    const start = g.startPlayback.bind(g);
    g.startPlayback = (rec, local, out) => {
      // (null: a throw computed in slices, engine 1.7.0: seen once its recording comes)
      if (rec)
        window.__throws.push({
          local,
          result: rec.result,
          duration: rec.duration,
        });
      return start(rec, local, out);
    };
    const fill = g.fillPlayback.bind(g);
    g.fillPlayback = (rec) => {
      const local = g.play?.local;
      const ok = fill(rec);
      if (ok)
        window.__throws.push({
          local,
          result: rec.result,
          duration: rec.duration,
        });
      return ok;
    };
  });
}

// Open a plate of the tray (src/game/tray.js) if it is closed: which "arc",
// "side" or "stand". Its control shows only while it is open.
export async function openPlate(page, which) {
  const open = await page.evaluate(
    (which) =>
      document
        .querySelector(`[data-test=plate-${which}]`)
        ?.hasAttribute("data-open"),
    which,
  );
  if (open) return;
  await page.click(`[data-test=${which}-plate]`);
  await nextFrame(page);
  await nextFrame(page);
}

// A plan slider's point for place f (0..1: bottom to top for ARC, left to
// right for TILT), in CSS px; which: "arc" | "side". `across` (0..1) is
// where across the body the pointer goes. Its plate is opened first.
export async function sliderPoint(page, which, f, across = 0.5) {
  await openPlate(page, which);
  return page.evaluate(
    ({ which, f, across }) => {
      const el = document.querySelector(`[data-test=${which}]`);
      const run = el.querySelector(".slider-run").getBoundingClientRect();
      const body = el.querySelector(".slider-body").getBoundingClientRect();
      if (which === "arc")
        return [body.left + body.width * across, run.bottom - run.height * f];
      return [run.left + run.width * f, body.top + body.height * across];
    },
    { which, f, across },
  );
}

// Drag a plan slider through the places fs, a frame a step, with the mouse
// or a finger (CDP touch). keep: leave it held (call the returned release()).
export async function dragSlider(
  page,
  which,
  fs,
  { touch = false, keep = false } = {},
) {
  const pts = [];
  for (const f of fs) pts.push(await sliderPoint(page, which, f));
  let release;
  if (!touch) {
    await page.mouse.move(...pts[0]);
    await page.mouse.down();
    await nextFrame(page);
    for (const p of pts.slice(1)) {
      await page.mouse.move(...p);
      await nextFrame(page);
    }
    release = () => page.mouse.up();
  } else {
    const cdp = await page.context().newCDPSession(page);
    const tp = ([x, y]) => [{ x, y, id: 2, radiusX: 8, radiusY: 8, force: 1 }];
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: tp(pts[0]),
    });
    await nextFrame(page);
    for (const p of pts.slice(1)) {
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: tp(p),
      });
      await nextFrame(page);
    }
    release = async () => {
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchEnd",
        touchPoints: [],
      });
      await cdp.detach();
    };
  }
  await nextFrame(page);
  if (!keep) await release();
  return release;
}

// Open a new player on the local pitch and collect browser diagnostics.
export async function joinPitch(env, rooms, code, kind = "desktop") {
  const context = await env.browser.newContext(VIEWPORTS[kind]);
  await played(context);
  const page = await context.newPage();
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  page.on("console", (m) => {
    if (["error", "warning"].includes(m.type()) && !signedOutAsk(m))
      page.errors.push(m.text());
  });
  await page.goto(
    `${env.base}/p/${code}?nohowto=1&pitchserver=${encodeURIComponent(rooms.url)}&api=${encodeURIComponent(rooms.apiUrl)}`,
  );
  await page.waitForFunction(
    () => window.__kubb?.pitch?.room?.status === "open",
  );
  return page;
}

// A name row's CHANGE (src/ui/name-row.js nameRow): opens the picker over the card,
// takes one of its names to take that is not the name shown, SAVE. The new name.
export async function pickName(page, key) {
  const before = await page.textContent(`[data-test=${key}-text]`);
  await page.click(`[data-test=${key}-change]`);
  await page.waitForSelector(`[data-test=${key}-pick-card]`);
  const offered = await page.$$eval(
    `[data-test=${key}-pick-suggest] button`,
    (bs) => bs.map((b) => b.textContent),
  );
  const i = offered.findIndex((n) => n !== before);
  await page.click(`[data-test=${key}-pick-suggest-${i}]`);
  await page.click(`[data-test=${key}-pick-save]`);
  await page.waitForSelector(`[data-test=${key}-pick-card]`, {
    state: "detached",
  });
  return page.textContent(`[data-test=${key}-text]`);
}

// The name picker's word in `slot` (src/ui/name-row.js namePicker): its sheet, then the
// first word there that is not the one shown. The new word.
export async function chooseWord(page, key, slot) {
  const was = await page.textContent(`[data-test=${key}-word-${slot}]`);
  await page.click(`[data-test=${key}-word-${slot}]`);
  await page.waitForSelector(`[data-test=${key}-sheet]`);
  const word = await page.$$eval(
    `[data-test=${key}-choice]`,
    (bs, w) => bs.map((b) => b.dataset.word).find((x) => x !== w),
    was,
  );
  await page.click(`[data-test=${key}-choice][data-word="${word}"]`);
  await page.waitForSelector(`[data-test=${key}-sheet]`, { state: "detached" });
  return word;
}

// A scene plate's CHANGE, then a scene in the picker it opens, then its go button
// (src/ui/scene-tiles.js: scenePlate, openScenePicker, every scene picker since web
// 3.0.11).
export async function pickScene(page, change, picker, value) {
  await page.click(`[data-test=${change}]`);
  await page.waitForSelector(`[data-test=${picker}]`);
  await page.click(`[data-test=${picker}] [data-value=${value}]`);
  await page.click(`[data-test=${picker}-go], [data-test=${picker}-close]`);
  await page.waitForSelector(`[data-test=${picker}]`, { state: "detached" });
}

// For page.waitForFunction(drawnPicture, selector): the scene picture at `selector`
// (src/ui/scene-picture.js) shows its drawn postcard, not the sky over ground it stands
// on until then.
export const drawnPicture = (sel) => {
  const el = document.querySelector(sel);
  const img = el?.querySelector(":scope > img");
  return !!(
    el?.dataset.drawn === "1" &&
    img?.complete &&
    img.naturalWidth > 0 &&
    img.src.startsWith("data:image/png")
  );
};

// ---------- the pitch's lobby (web 3.1.4, src/ui/lobby.jsx) ----------
// Seats are tapped: an open seat opens "Fill this seat" (SIT HERE, INVITE, a bot by
// level); your own seat opens your card (MOVE TO THEM, SIT OUT); the rest of the lobby
// is in the pitch menu (the burger at the top right).

// Take a seat on `side`: an open seat's SIT HERE, else your card's MOVE TO.
export async function sit(page, side) {
  const here = page.locator(`[data-test=join-${side}]`);
  if (!(await here.isVisible())) {
    const seat = page.locator(`[data-test=seat-open-${side}]`).first();
    if (await seat.count()) await seat.click();
    else await page.click("[data-test=lobby-you]");
  }
  await here.click();
  await page.waitForSelector(
    "[data-test=lobby-seat-open], [data-test=lobby-you-card]",
    { state: "detached" },
  );
  // seated once the document says so, and the lobby has drawn it
  await page.waitForFunction((s) => {
    const p = window.__kubb.pitch;
    return (
      !!p.room?.doc?.teams?.[s]?.includes(p.you) &&
      !!document.querySelector(`[data-test=team-${s}] [data-test=lobby-you]`)
    );
  }, side);
}

// Your own card (the LGuest board's you): your seat, or, with no seat, your row
// under Watching.
export async function youCard(page) {
  if (await page.locator("[data-test=lobby-you-card]").isVisible()) return;
  if (await page.locator("[data-test=lobby-you]").count())
    await page.click("[data-test=lobby-you]");
  else {
    await page.click("[data-test=watchers]");
    await page.click("[data-test=watcher][data-you]");
  }
  await page.waitForSelector("[data-test=lobby-you-card]");
}

// The host's bot on `side`: an open seat, then the level. A side already at the
// pitch's size takes the next size first (Sides, in the options card).
export async function addBot(page, side, level) {
  const open = page.locator(`[data-test=seat-open-${side}]`);
  if (!(await open.count())) {
    const [n, other] = await page.evaluate((s) => {
      const t = window.__kubb.pitch.room.doc?.teams ?? {};
      return [t[s]?.length ?? 0, t[s === "A" ? "B" : "A"]?.length ?? 0];
    }, side);
    await setSides(
      page,
      [1, 2, 3, 6].find((x) => x > n && x >= other),
    );
  }
  await open.first().click();
  const before = await page.evaluate(
    (s) => window.__kubb.pitch.room.doc?.teams?.[s]?.length ?? 0,
    side,
  );
  await page.click(`[data-test=add-computer-${side}-${level}]`);
  await page.waitForSelector("[data-test=lobby-seat-open]", {
    state: "detached",
  });
  await page.waitForFunction(
    ([s, n]) =>
      (window.__kubb.pitch.room.doc?.teams?.[s]?.length ?? 0) > n &&
      document.querySelectorAll(`[data-test=team-${s}] .lb-seat-taken`).length >
        n,
    [side, before],
  );
}

// One row of the pitch menu (`lobby-options-open`, `lobby-scene-change`, `share`,
// `lobby-shuffle`, `lobby-replay` ...).
export async function lobbyMenu(page, row) {
  if (!(await page.locator("[data-test=lobby-menu-card]").isVisible()))
    await page.click("[data-test=lobby-menu]");
  await page.click(`[data-test=lobby-menu-card] [data-test=${row}]`);
}

// The game's options card, open (the menu's OPTIONS).
export async function lobbyOptions(page) {
  if (await page.locator("[data-test=lobby-options-sheet]").isVisible()) return;
  await lobbyMenu(page, "lobby-options-open");
  await page.waitForSelector("[data-test=lobby-options-sheet]");
}

// The host sets the pitch's size (Sides: 1 v 1 ... 6 v 6), then closes the card.
export async function setSides(page, n) {
  await lobbyOptions(page);
  await page.click(`[data-test=lobby-opt-sides] .seg-btn[data-value="${n}"]`);
  await page.waitForFunction(
    (x) => (window.__kubb.pitch.room.doc?.sides ?? 1) === x,
    n,
  );
  await page.click("[data-test=lobby-options-done]");
  await page.waitForSelector("[data-test=lobby-options-sheet]", {
    state: "detached",
  });
}

// Close the card open over the lobby (its DONE, or its close button).
export async function closeLobbyCard(page) {
  await page.keyboard.press("Escape");
}
