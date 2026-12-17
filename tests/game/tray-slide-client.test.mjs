// A slide on the tray's ARC and TILT (SPIN) plates (src/game/tray.js bindSlide;
// the owner, 2026-12-14: "I'd like to be able to change spin, angle, arc without
// multiple taps. Just slide on it"): the plate opens under the stroke, the value
// moves as far as the finger does from where it was, letting go closes it again,
// and nothing reaches the pitch (no aim, no throw). A tap still opens the plate.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
import { serve, open, state, waitPhase, nextFrame } from "./browser.mjs";

let available = false;
try {
  available = fs.existsSync(chromium.executablePath());
} catch {
  available = false;
}
if (!available)
  console.log(
    "# tests/game/tray-slide-client.test.mjs SKIPPED: no Playwright Chromium (npx playwright install chromium)",
  );
const browserTest = available ? test : test.skip;

let env;
before(async () => {
  if (available) env = await serve({ build: true });
});
after(async () => {
  if (env) await env.close();
});

// A plate's centre once the tray stands still on the screen (the HUD places it
// a frame or two after the aim begins).
async function centre(page, key) {
  await page.waitForFunction(
    (key) => {
      const r = document
        .querySelector(`[data-test=${key}-plate]`)
        .getBoundingClientRect();
      const at = `${r.left},${r.top}`;
      const on =
        r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.width > 0;
      const still = on && window.__plateAt === at;
      window.__plateAt = at;
      return still;
    },
    key,
    { polling: "raf" },
  );
  return page.evaluate((key) => {
    const r = document
      .querySelector(`[data-test=${key}-plate]`)
      .getBoundingClientRect();
    return [r.left + r.width / 2, r.top + r.height / 2];
  }, key);
}

const isOpen = (page, key) =>
  page.evaluate(
    (key) =>
      document
        .querySelector(`[data-test=plate-${key}]`)
        .hasAttribute("data-open"),
    key,
  );

// Press on a plate's centre, move by each [dx, dy] in turn (a frame a step),
// then call the returned release(). A finger by CDP touch, or the mouse.
async function slide(page, key, moves, { touch = false } = {}) {
  const [x, y] = await centre(page, key);
  if (!touch) {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await nextFrame(page);
    for (const [dx, dy] of moves) {
      await page.mouse.move(x + dx, y + dy);
      await nextFrame(page);
    }
    return async () => {
      await page.mouse.up();
      await nextFrame(page);
      await nextFrame(page);
    };
  }
  const cdp = await page.context().newCDPSession(page);
  const tp = (px, py) => [
    { x: px, y: py, id: 3, radiusX: 8, radiusY: 8, force: 1 },
  ];
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: tp(x, y),
  });
  await nextFrame(page);
  for (const [dx, dy] of moves) {
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: tp(x + dx, y + dy),
    });
    await nextFrame(page);
  }
  return async () => {
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    await cdp.detach();
    await nextFrame(page);
    await nextFrame(page);
  };
}

const span = (page, which) =>
  page.evaluate((which) => {
    const r = document
      .querySelector(`[data-test=${which}] .slider-run`)
      .getBoundingClientRect();
    return which === "arc" ? r.height : r.width;
  }, which);

for (const kind of ["portrait", "landscape"]) {
  browserTest(
    `a finger slides ARC and TILT on their plates: ${kind}`,
    async () => {
      const page = await open(env, "/practice/?nohowto=1", kind);
      try {
        await waitPhase(page, "aim", 10000);
        const s0 = await state(page);
        assert.equal(await isOpen(page, "arc"), false);

        // ARC: up 70 px in all (the first 8 are the slop and do not count)
        const release = await slide(
          page,
          "arc",
          [
            [0, -4],
            [0, -10],
            [0, -40],
            [0, -70],
          ],
          { touch: true },
        );
        assert.equal(await isOpen(page, "arc"), true, "open while held");
        assert.equal(
          await page.evaluate(() => window.__kubb.game.planWanted()),
          true,
          "the side view while held",
        );
        const arcSpan = await span(page, "arc");
        const held = (await state(page)).plan;
        await release();
        const s1 = await state(page);
        assert.equal(await isOpen(page, "arc"), false, "closed on let go");
        assert.equal(s1.phase, "aim", "no throw");
        assert.deepEqual(s1.marker, s0.marker, "no aim");
        const c = await page.evaluate(
          () => window.__kubb.game.out.aim.controls.arc,
        );
        assert.ok(s1.plan.release > s0.plan.release + 5, "a higher arc");
        assert.equal(s1.plan.release, held.release, "kept where let go");
        // as far as the finger moved past the slop, on the open track's scale
        const moved = (62 / arcSpan) * (c.max - c.min);
        assert.ok(
          s1.plan.release - s0.plan.release < moved * 1.6 + 2,
          `${s0.plan.release} -> ${s1.plan.release}, ~${moved}`,
        );

        // TILT: across to the left, no jump at the start
        const r2 = await slide(
          page,
          "side",
          [
            [-6, 0],
            [-20, 2],
            [-45, 3],
          ],
          { touch: true },
        );
        const sideSpan = await span(page, "side");
        await r2();
        const t = (await state(page)).plan.tilt;
        const want = -(37 / sideSpan) * 40;
        assert.ok(t < -1, `tilt left: ${t}`);
        assert.ok(Math.abs(t - want) < 3, `${t} ~ ${want}`);
        assert.equal(await isOpen(page, "side"), false);
        assert.deepEqual((await state(page)).marker, s0.marker, "no aim");

        // a slide the wrong way (down on TILT) changes nothing and opens nothing
        const r3 = await slide(
          page,
          "side",
          [
            [0, 10],
            [1, 30],
          ],
          { touch: true },
        );
        await r3();
        assert.equal((await state(page)).plan.tilt, t);
        assert.equal(await isOpen(page, "side"), false);

        // a tap still opens the plate
        const [x, y] = await centre(page, "arc");
        await page.touchscreen.tap(x, y);
        await nextFrame(page);
        await nextFrame(page);
        assert.equal(await isOpen(page, "arc"), true, "a tap opens it");
        assert.equal((await state(page)).phase, "aim");
        assert.deepEqual(page.errors, []);
      } finally {
        await page.context().close();
      }
    },
  );
}

browserTest(
  "the mouse drags TILT and ARC on their plates; an open plate stays open",
  async () => {
    const page = await open(env, "/practice/?nohowto=1", "desktop");
    try {
      await waitPhase(page, "aim", 10000);
      const s0 = await state(page);
      const r = await slide(page, "side", [
        [10, 0],
        [30, 0],
        [60, 0],
      ]);
      await r();
      const t = (await state(page)).plan.tilt;
      assert.ok(t > 2, `tilt right: ${t}`);
      assert.equal(await isOpen(page, "side"), false, "no click left over");
      // opened by a tap first, a slide on its band keeps it open
      await page.click("[data-test=side-plate]");
      await nextFrame(page);
      assert.equal(await isOpen(page, "side"), true);
      const r2 = await slide(page, "side", [
        [-10, 0],
        [-30, 0],
      ]);
      await r2();
      assert.ok((await state(page)).plan.tilt < t, "less tilt");
      assert.equal(await isOpen(page, "side"), true, "still open");
      await page.keyboard.press("Escape");
      await nextFrame(page);
      // one quick move past the slop counts all but the slop (no events between)
      const a0 = (await state(page)).plan.release;
      const r3 = await slide(page, "arc", [[0, -60]]);
      const arcSpan = await page.evaluate(
        () =>
          document
            .querySelector("[data-test=arc] .slider-run")
            .getBoundingClientRect().height,
      );
      await r3();
      const c = await page.evaluate(
        () => window.__kubb.game.out.aim.controls.arc,
      );
      const a1 = (await state(page)).plan.release;
      const want = (52 / arcSpan) * (c.max - c.min);
      assert.ok(a1 - a0 > want * 0.5, `${a0} -> ${a1}, ~${want}`);
      assert.equal(await isOpen(page, "arc"), false);
      const s1 = await state(page);
      assert.equal(s1.phase, "aim");
      assert.deepEqual(s1.marker, s0.marker);
      assert.deepEqual(page.errors, []);
    } finally {
      await page.context().close();
    }
  },
);

// Two separate slides pick up the last value from the engine. A rounded
// starting fraction used to leave a small spin after equal and opposite moves.
for (const [kind, width] of [
  ["portrait", 162],
  ["desktop", 202],
]) {
  browserTest(
    `paired SPIN slides return to exact neutral: ${kind}`,
    async () => {
      const page = await open(env, "/practice/?nohowto=1", kind);
      try {
        await waitPhase(page, "aim", 10000);
        await page.locator("[data-test=drill]").click();
        await page.waitForFunction(
          () => window.__kubb.game.out?.aim?.projectile === "kubb",
        );
        for (const dx of [1, -1, 2, -9, 6, 15]) {
          // Move past the eight-pixel slop, then back on a new press.
          const travel = dx + Math.sign(dx) * 8;
          const out = await slide(page, "side", [[travel, 0]]);
          assert.equal(await span(page, "side"), width);
          await out();
          assert.ok(
            Math.abs((await state(page)).plan.spin - (dx * 6) / width) < 1e-9,
          );
          const back = await slide(page, "side", [[-travel, 0]]);
          await back();
          assert.equal((await state(page)).plan.spin, 0);
          assert.equal(
            await page
              .locator("[data-test=side-plate]")
              .getAttribute("aria-label"),
            "Spin, none",
          );
        }
        // Even the longest value on a narrow phone clears the slide arrows.
        await page.evaluate(() =>
          window.__kubb.game.setControl("side", true, 0.001),
        );
        await nextFrame(page);
        const room = await page
          .locator("[data-test=side-plate]")
          .evaluate(async (el) => {
            await document.fonts.ready;
            const plate = el.getBoundingClientRect();
            const value = el
              .querySelector(".plate-value")
              .getBoundingClientRect();
            return Math.min(value.left - plate.left, plate.right - value.right);
          });
        assert.ok(room > 5, `clearance ${room}px`);
        assert.deepEqual(page.errors, []);
      } finally {
        await page.context().close();
      }
    },
  );
}

// A tap on the controls' own ground (the bar under a tall pitch, the rail beside a
// wide one) that misses THROW, ARC and TILT never moves the aim (web 3.1.18): a near
// miss of THROW used to put the circle somewhere new. A tap on the pitch still aims.
for (const kind of ["portrait", "landscape"]) {
  browserTest(`a tap beside THROW does not aim: ${kind}`, async () => {
    const page = await open(env, "/practice/?nohowto=1", kind);
    try {
      await waitPhase(page, "aim", 10000);
      await centre(page, "arc");
      const s0 = await state(page);
      // an empty spot of the controls' ground: the canvas itself is on top there
      const spot = await page.evaluate(() => {
        const g = window.__kubb.game;
        const c = g.canvas.getBoundingClientRect();
        const box = g.L.bar ?? g.L.rail;
        for (let fy = 0.1; fy < 1; fy += 0.1)
          for (let fx = 0.05; fx < 1; fx += 0.05) {
            const x = c.left + box.x + box.width * fx;
            const y = c.top + box.y + box.height * fy;
            if (y >= innerHeight - 2 || x >= innerWidth - 2) continue;
            if (document.elementFromPoint(x, y) === g.canvas) return [x, y];
          }
        return null;
      });
      assert.ok(spot, "an empty spot on the controls' ground");
      await page.touchscreen.tap(spot[0], spot[1]);
      await nextFrame(page);
      await nextFrame(page);
      const s1 = await state(page);
      assert.equal(s1.phase, "aim", "no throw");
      assert.deepEqual(s1.marker, s0.marker, "no aim");
      // the pitch, above or beside the controls: a tap there still aims
      const pitch = await page.evaluate(() => {
        const g = window.__kubb.game;
        const c = g.canvas.getBoundingClientRect();
        const p = g.L.pitch;
        return [c.left + (p.x0 + p.x1) / 2 + 30, c.top + p.y1 * 0.45];
      });
      await page.touchscreen.tap(pitch[0], pitch[1]);
      await page.waitForFunction(
        (m) =>
          JSON.stringify(window.__kubb.game.out.aim.marker) !==
          JSON.stringify(m),
        s0.marker,
        { timeout: 3000 },
      );
      assert.deepEqual(page.errors, []);
    } finally {
      await page.context().close();
    }
  });
}
