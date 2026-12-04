// The whole pitch in the thrower's view (the default since web 1.39.0, src/game/pitch-view.js) in a real
// browser: practice drawn through the page's camera, a click anywhere on the pitch
// aims there, a throw plays through the same camera, and ?view=off gives the engine's
// camera back. Skipped with a notice when Chromium is not installed.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
import {
  openPlate,
  serve,
  open,
  state,
  swing,
  sweep,
  waitPhase,
  watchThrows,
} from "./browser.mjs";

let available = false;
try {
  available = fs.existsSync(chromium.executablePath());
} catch {
  available = false;
}
if (!available)
  console.log(
    "# tests/game/pitch-view-client.test.mjs SKIPPED: no Playwright Chromium (npx playwright install chromium)",
  );
const browserTest = available ? test : test.skip;

let env;
before(async () => {
  if (available) env = await serve({ build: true });
});
after(async () => {
  if (env) await env.close();
});

// The camera the aim is drawn and un-projected through, and the screen point of a
// ground spot under it.
const shown = (page, x, y) =>
  page.evaluate(
    ({ x, y }) => {
      const g = window.__kubb.game;
      const c = g.aimCameraShown();
      return { kind: c?.kind ?? null, fit: g.fit, at: g.screenOf({ x, y }) };
    },
    { x, y },
  );

browserTest(
  "practice shows the whole pitch, and a click on a far corner aims there",
  async () => {
    const page = await open(env, "/practice/?nohowto=1", "desktop", {
      prefs: { meter: "clock" },
    });
    await waitPhase(page, "aim", 10000);
    const s = await shown(page, -2.2, 7.8);
    assert.equal(s.kind, "pitch");
    assert.equal(s.fit, null);
    // the far corner and the near corners are on the canvas
    for (const [x, y] of [
      [-2.5, 8],
      [2.5, 8],
      [-2.5, 0],
      [2.5, 0],
    ]) {
      const { at } = await shown(page, x, y);
      assert.ok(
        at && at.x >= 0 && at.x <= 1280 && at.y >= 0 && at.y <= 768,
        `${x},${y}`,
      );
    }
    await page.mouse.click(s.at.x, s.at.y);
    await page.waitForFunction(
      () => Math.abs((window.__kubb.game.out?.aim?.marker?.x ?? 0) + 2.2) < 0.3,
      null,
      { timeout: 5000 },
    );
    const m = (await state(page)).marker;
    assert.ok(
      Math.abs(m.y - 7.8) < 0.3,
      `the target went to the far corner: ${m.x}, ${m.y}`,
    );
    // the camera did not move with the aim
    const again = await shown(page, -2.2, 7.8);
    assert.ok(
      Math.abs(again.at.x - s.at.x) < 0.5 &&
        Math.abs(again.at.y - s.at.y) < 0.5,
    );
    // a throw plays through the same camera
    await watchThrows(page);
    const p = (await state(page)).plan;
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
    const drawn = await page.evaluate(() => window.__kubb.game.pitchCam.kind);
    assert.equal(drawn, "pitch");
    assert.deepEqual(page.errors, []);
    await page.context().close();
  },
);

browserTest("opening ARC swings out to the side view and back", async () => {
  const page = await open(env, "/practice/?nohowto=1", "desktop");
  await waitPhase(page, "aim", 10000);
  const eyes = () =>
    page.evaluate(() => {
      const c = window.__kubb.game.aimCameraShown();
      return { kind: c.kind, px: c.px };
    });
  assert.equal((await eyes()).px, 0);
  await openPlate(page, "arc");
  await page.waitForTimeout(900);
  const out = await eyes();
  assert.equal(out.kind, "pitch");
  // the engine's shoulder camera stands 2.6 m to the thrower's right
  assert.ok(out.px > 1.5, `the side view: eyes at x ${out.px}`);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(900);
  assert.equal((await eyes()).px, 0);
  assert.deepEqual(page.errors, []);
  await page.context().close();
});

browserTest(
  "?view=off gives the engine's camera back, and it is kept",
  async () => {
    const page = await open(env, "/practice/?nohowto=1&view=off", "desktop");
    await waitPhase(page, "aim", 10000);
    const s = await shown(page, 0, 8);
    assert.equal(s.kind, null);
    assert.equal(
      await page.evaluate(() => localStorage.getItem("kubb:view")),
      '"off"',
    );
    await page.context().close();
  },
);

// The default since web 1.39.0 on a computer (the owner, 2026-12-04): no query and no
// pref is the whole pitch, and so is a device that kept the trial's "pitch".
for (const prefs of [{}, { view: "pitch" }])
  browserTest(
    `the whole pitch is the default (${prefs.view ?? "no pref"})`,
    async () => {
      const page = await open(env, "/practice/?nohowto=1", "desktop", {
        prefs,
      });
      await waitPhase(page, "aim", 10000);
      assert.equal((await shown(page, 0, 8)).kind, "pitch");
      await page.context().close();
    },
  );

// A phone (the owner's pick of 2026-12-04, after a match in Safari on an iPhone): the
// engine's aim camera by default, as the iPhone app shows, at a Safari window's size;
// ?view=pitch asks for the whole pitch there, ?view=auto goes back. And no focus ring
// stands where the hidden throw bar's home is (it drew an empty outlined box).
browserTest(
  "a phone in Safari opens on the engine's aim camera, with no box at the bar's home",
  async () => {
    const safari = { context: { viewport: { width: 393, height: 659 } } };
    const page = await open(
      env,
      "/p/abcdefgh?solo=1&play=1&nohowto=1",
      "portrait",
      safari,
    );
    await waitPhase(page, "aim", 10000);
    assert.equal((await shown(page, 0, 8)).kind, null);
    await page.waitForTimeout(600);
    const focus = await page.evaluate(
      () => document.activeElement?.dataset?.test ?? null,
    );
    assert.notEqual(focus, "meter-proxy");
    await page.context().close();

    const whole = await open(
      env,
      "/practice/?nohowto=1&view=pitch",
      "portrait",
      safari,
    );
    await waitPhase(whole, "aim", 10000);
    assert.equal((await shown(whole, 0, 8)).kind, "pitch");
    assert.equal(
      await whole.evaluate(() => localStorage.getItem("kubb:view")),
      '"whole"',
    );
    await whole.goto(whole.url().replace("view=pitch", "view=auto"));
    await whole.waitForSelector("body[data-ready='1']");
    await waitPhase(whole, "aim", 10000);
    assert.equal((await shown(whole, 0, 8)).kind, null);
    assert.deepEqual(whole.errors, []);
    await whole.context().close();
  },
);
