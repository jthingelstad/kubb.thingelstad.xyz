// Where the thrower stands, in a real browser. STAND replaced WALK, the Playdate's held
// A (Jamie, 2026-11-19: "It is all a hangover from us starting on play date"), and since
// web 1.26.0 STAND has no plate either (the owner, 2026-12-04: "I think stand, we're
// going to make a 2-finger scroll, and ... left and right scroll on the web"): two
// fingers dragged on the pitch walk the stance (sideways along the line, up forward,
// down back; src/game/game.js twoFingers, standBy), a sideways scroll walks it along the
// line, A/D/W/S still step, and the pitch's own presses (a tap aims, a drag moves the
// circle, a pull throws) are as before.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
import {
  serve,
  open,
  state,
  waitPhase,
  nextFrame,
  sweep,
  swing,
} from "./browser.mjs";

let available = false;
try {
  available = fs.existsSync(chromium.executablePath());
} catch {
  available = false;
}
if (!available)
  console.log(
    "# tests/game/stand-client.test.mjs SKIPPED: no Playwright Chromium (npx playwright install chromium)",
  );
const browserTest = available ? test : test.skip;

let env;
before(async () => {
  if (available) env = await serve({ build: true });
});
after(async () => {
  if (env) await env.close();
});

const aimOf = (page) =>
  page.evaluate(() => {
    const a = window.__kubb.game.out.aim;
    return {
      thrower: a.thrower,
      marker: { x: a.marker.x, y: a.marker.y },
      span: {
        projectile: a.projectile,
        lineY: a.lineY,
        forwardY: a.forwardY,
        halfWidth: a.halfWidth,
        backMax: a.backMax,
      },
    };
  });

// Two fingers down on the pitch, both moved by (dx, dy) CSS px in a few steps, lifted.
async function twoFingers(
  page,
  dx,
  dy,
  { at = [0.3, 0.3], keep = false } = {},
) {
  const r = await page.evaluate(() => {
    const b = window.__kubb.game.canvas.getBoundingClientRect();
    return { x: b.left, y: b.top, w: b.width, h: b.height };
  });
  const f1 = [r.x + r.w * at[0], r.y + r.h * at[1]];
  const f2 = [f1[0] + r.w * 0.25, f1[1]];
  const cdp = await page.context().newCDPSession(page);
  const tp = (d, e) => [
    { x: f1[0] + d, y: f1[1] + e, id: 1, radiusX: 8, radiusY: 8, force: 1 },
    { x: f2[0] + d, y: f2[1] + e, id: 2, radiusX: 8, radiusY: 8, force: 1 },
  ];
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [tp(0, 0)[0]],
  });
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: tp(0, 0),
  });
  await nextFrame(page);
  for (let k = 1; k <= 6; k++) {
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: tp((dx * k) / 6, (dy * k) / 6),
    });
    await nextFrame(page);
  }
  const end = async () => {
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    await cdp.detach();
    await nextFrame(page);
    await nextFrame(page);
  };
  if (keep) return end;
  await end();
  return null;
}

const near = (a, b, tol = 0.02) =>
  Math.abs(a.x - b.x) < tol && Math.abs(a.y - b.y) < tol;

browserTest("there is no WALK button and no STAND plate", async () => {
  const page = await open(env, "/practice/?nohowto=1", "desktop");
  try {
    await waitPhase(page, "aim", 10000);
    assert.equal(await page.locator("[data-test=walk]").count(), 0);
    assert.equal(await page.isVisible("[data-test=plate-stand]"), false);
    assert.equal(await page.isVisible("[data-test=plate-arc]"), true);
    assert.deepEqual(page.errors, []);
  } finally {
    await page.context().close();
  }
});

browserTest(
  "two fingers walk the thrower: sideways along the line, up and down, held to it",
  async () => {
    const page = await open(env, "/practice/?nohowto=1", "portrait");
    try {
      await waitPhase(page, "aim", 10000);
      const a0 = await aimOf(page);
      assert.equal(a0.thrower.set, false, "the stance follows the target");
      // held: the stance walks, and the caption says where
      const end = await twoFingers(page, 80, 0, { keep: true });
      let a = await aimOf(page);
      assert.ok(a.thrower.x > a0.thrower.x + 0.3, JSON.stringify(a.thrower));
      assert.equal(a.thrower.set, true);
      const cap = await page.evaluate(() => {
        const el = document.querySelector("[data-test=plan-caption]");
        return { shown: !el.hidden, text: el.textContent };
      });
      assert.equal(cap.shown, true, "the caption says where");
      await end();
      // down the screen steps back
      const a1 = await aimOf(page);
      await twoFingers(page, 0, 120);
      a = await aimOf(page);
      assert.ok(a.thrower.y < a1.thrower.y - 0.2, JSON.stringify(a.thrower));
      // far past the right: the line's right end
      await twoFingers(page, 600, 0, { at: [0.1, 0.3] });
      a = await aimOf(page);
      assert.ok(Math.abs(a.thrower.x - 2.5) < 0.02, JSON.stringify(a.thrower));
      // far up: no advantage line, so the engine holds it to the line
      await twoFingers(page, 0, -600, { at: [0.3, 0.8] });
      a = await aimOf(page);
      assert.ok(Math.abs(a.thrower.y) < 0.02, JSON.stringify(a.thrower));
      assert.ok(
        near(a.marker, a0.marker, 0.3),
        "the circle stays on its target",
      );
      assert.equal((await state(page)).phase, "aim", "nothing was thrown");
      assert.deepEqual(page.errors, []);
    } finally {
      await page.context().close();
    }
  },
);

browserTest(
  "a sideways scroll walks the thrower along the line; an up and down scroll does not",
  async () => {
    const page = await open(env, "/practice/?nohowto=1", "desktop");
    try {
      await waitPhase(page, "aim", 10000);
      const a0 = await aimOf(page);
      const { W, H } = await page.evaluate(() => ({
        W: window.__kubb.game.W,
        H: window.__kubb.game.H,
      }));
      await page.mouse.move(W * 0.3, H * 0.3);
      await page.mouse.wheel(0, 200);
      await nextFrame(page);
      await nextFrame(page);
      let a = await aimOf(page);
      assert.ok(near(a.thrower, a0.thrower, 1e-6), "up and down: no walk");
      await page.mouse.wheel(-256, 0);
      await nextFrame(page);
      await nextFrame(page);
      a = await aimOf(page);
      // the screen's width is the whole line (5 m): 256 px of 1280 is a metre
      assert.ok(
        Math.abs(a.thrower.x - (a0.thrower.x - (256 / W) * 5)) < 0.05,
        JSON.stringify(a.thrower),
      );
      assert.ok(near(a.marker, a0.marker, 0.3), "the scroll did not aim");
      assert.deepEqual(page.errors, []);
    } finally {
      await page.context().close();
    }
  },
);

browserTest(
  "the pitch's presses are unchanged: a tap aims, a drag moves the circle, and neither walks",
  async () => {
    const page = await open(env, "/practice/?nohowto=1", "portrait");
    try {
      await waitPhase(page, "aim", 10000);
      await twoFingers(page, -60, 0);
      const a0 = await aimOf(page);
      // a tap on the far half of the pitch puts the circle there
      await page.touchscreen.tap(390 * 0.3, 844 * 0.33);
      await page.waitForFunction(
        (x) => window.__kubb.game.out?.aim?.marker?.x !== x,
        a0.marker.x,
        { timeout: 3000, polling: 50 },
      );
      let a = await aimOf(page);
      assert.ok(a.marker.x < a0.marker.x, "the tap aimed");
      assert.ok(near(a.thrower, a0.thrower, 1e-6), "the tap did not walk");
      // a finger's drag elsewhere on the pitch moves the circle
      const m1 = a.marker;
      const cdp = await page.context().newCDPSession(page);
      const tp = (x, y) => [{ x, y, id: 4, radiusX: 8, radiusY: 8, force: 1 }];
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: tp(200, 300),
      });
      for (let i = 1; i <= 8; i++) {
        await cdp.send("Input.dispatchTouchEvent", {
          type: "touchMove",
          touchPoints: tp(200 + i * 10, 300),
        });
        await nextFrame(page);
      }
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchEnd",
        touchPoints: [],
      });
      await cdp.detach();
      await nextFrame(page);
      a = await aimOf(page);
      assert.ok(a.marker.x > m1.x, "the drag moved the circle");
      assert.ok(near(a.thrower, a0.thrower, 1e-6), "the drag did not walk");
      assert.deepEqual(page.errors, []);
    } finally {
      await page.context().close();
    }
  },
);

browserTest(
  "after two fingers walk, a throw leaves from where they put the thrower",
  async () => {
    const page = await open(env, "/practice/?nohowto=1", "portrait");
    try {
      await waitPhase(page, "aim", 10000);
      await twoFingers(page, -100, 100);
      const a = await aimOf(page);
      assert.ok(
        a.thrower.x < -0.5 && a.thrower.y < -0.3,
        JSON.stringify(a.thrower),
      );
      const p = (await state(page)).plan;
      await swing(
        page,
        sweep({
          back: (p.powerLo + p.powerHi) / 2,
          stop: p.release,
          backDps: 900,
          flickDps: 3600,
        }),
        { touch: true },
      );
      await waitPhase(page, "play", 5000);
      // the throw is kept once it is computed (engine 1.7.0's sliced throws)
      await page.waitForFunction(() => !window.__kubb.game.engine.job);
      const thrown = await page.evaluate(() => {
        const ops = window.__kubb.game.trail.ops;
        return ops[ops.length - 1];
      });
      assert.equal(thrown.type, "throw");
      assert.ok(
        near(thrown.stance, a.thrower, 1e-4),
        `the throw left from where they walked it: ${JSON.stringify(thrown.stance)}`,
      );
      assert.deepEqual(page.errors, []);
    } finally {
      await page.context().close();
    }
  },
);

browserTest("A/D and W/S still walk", async () => {
  const page = await open(env, "/practice/?nohowto=1", "desktop");
  try {
    await waitPhase(page, "aim", 10000);
    const a1 = await aimOf(page);
    await page.evaluate(() => document.activeElement?.blur());
    await page.keyboard.down("KeyA");
    await page.waitForTimeout(400);
    await page.keyboard.up("KeyA");
    await nextFrame(page);
    const a2 = await aimOf(page);
    assert.ok(a2.thrower.x < a1.thrower.x - 0.1, "A walked left");
    await page.keyboard.down("KeyS");
    await page.waitForTimeout(400);
    await page.keyboard.up("KeyS");
    await nextFrame(page);
    const a3 = await aimOf(page);
    assert.ok(a3.thrower.y < a2.thrower.y - 0.1, "S stepped back");
    assert.deepEqual(page.errors, []);
  } finally {
    await page.context().close();
  }
});
