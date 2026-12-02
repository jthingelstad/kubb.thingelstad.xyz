// Helpers for the browser tests (tests/game/client.test.mjs) and the
// screenshot and swing-feel runs: build dist once, serve it through
// tools/preview.mjs on a free 127.0.0.1 port, and drive the game's meter (the
// dial or the linear one, whichever the page shows) with a scripted pointer.
import fs from "node:fs/promises";
import { chromium, devices } from "playwright";
import { buildSite } from "../../tools/build.mjs";
import { startPreview } from "../../tools/preview.mjs";
import { linearGeometry, armY } from "../../src/render/linear.js";

export const VIEWPORTS = {
  desktop: { viewport: { width: 1280, height: 768 }, deviceScaleFactor: 1 },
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
// page: a stand-in for the pages function (tools/preview.mjs).
// args: Chromium's own flags (a test with several pages that each draw and throw passes
// the ones that keep a page behind the others drawing frames).
export async function serve({
  build = true,
  page = null,
  args = [],
  togo = false,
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
  const server = await startPreview({ port: 0, root, page });
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch(args.length ? { args } : {});
  // Every page starts its matches without the throw to go (engine 1.4) unless the test
  // is about it (togo: true here, or its own init script setting `kubb:testTogo` to
  // anything but "off"): the older tests open on the first throw's hand-off.
  if (!togo) {
    const newContext = browser.newContext.bind(browser);
    browser.newContext = async (...a) => {
      const ctx = await newContext(...a);
      await ctx.addInitScript(() => {
        if (localStorage.getItem("kubb:testTogo") === null)
          localStorage.setItem("kubb:testTogo", '"off"');
      });
      return ctx;
    };
  }
  return {
    base,
    browser,
    async close() {
      await browser.close();
      await new Promise((r) => server.close(r));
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

// A page on `path`, with its console errors collected in page.errors.
// prefs: the player's saved choices (src/game/prefs.js), set before it loads.
// init: a script run before the page's own (addInitScript), given initArg; context:
// more of the context's options (reducedMotion, ...).
export async function open(
  env,
  path,
  kind = "desktop",
  { prefs = {}, init = null, initArg = undefined, context = {} } = {},
) {
  const ctx = await env.browser.newContext({ ...VIEWPORTS[kind], ...context });
  if (init) await ctx.addInitScript(init, initArg);
  await ctx.addInitScript((prefs) => {
    for (const [k, v] of Object.entries(prefs))
      localStorage.setItem(`kubb:${k}`, JSON.stringify(v));
  }, prefs);
  assertLocalPath(path);
  const page = await ctx.newPage();
  page.errors = [];
  page.on("console", (m) => {
    if (m.type() === "error") page.errors.push(m.text());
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

// Drive the dial with the mouse (or touch, via CDP touch events), a frame
// at a time: press at the first arm, move through the rest, let go.
export async function swing(
  page,
  arms,
  { touch = false, radius = 0.7, from = null } = {},
) {
  const pts = await pointsFor(page, arms, radius, from);
  if (!touch) {
    await page.mouse.move(pts[0][0], pts[0][1]);
    await page.mouse.down();
    for (const [x, y] of pts.slice(1)) {
      await page.mouse.move(x, y);
      await nextFrame(page);
    }
    await page.mouse.up();
  } else {
    const cdp = await page.context().newCDPSession(page);
    const tp = ([x, y]) => [{ x, y, id: 1, radiusX: 8, radiusY: 8, force: 1 }];
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: tp(pts[0]),
    });
    for (const p of pts.slice(1)) {
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: tp(p),
      });
      await nextFrame(page);
    }
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    await cdp.detach();
  }
}

// The same swing from inside the page: one pointer event each animation
// frame, as a browser delivers a real drag (coalesced to the frame). The
// Playwright mouse above needs two frames a step (a round trip each), so
// this is the one the swing-feel numbers use.
export async function swingInPage(
  page,
  arms,
  { radius = 0.7, type = "mouse" } = {},
) {
  const pts = await pointsFor(page, arms, radius);
  await page.evaluate(
    ({ pts, type }) =>
      new Promise((done) => {
        const c = document.getElementById("pitch");
        const ev = (name, [x, y]) =>
          c.dispatchEvent(
            new PointerEvent(name, {
              clientX: x,
              clientY: y,
              pointerId: 7,
              pointerType: type,
              isPrimary: true,
              bubbles: true,
              cancelable: true,
              buttons: name === "pointerup" ? 0 : 1,
            }),
          );
        ev("pointerdown", pts[0]);
        let i = 1;
        const step = () => {
          if (i < pts.length) {
            ev("pointermove", pts[i++]);
            requestAnimationFrame(step);
          } else {
            ev("pointerup", pts[pts.length - 1]);
            done();
          }
        };
        requestAnimationFrame(step);
      }),
    { pts, type },
  );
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
