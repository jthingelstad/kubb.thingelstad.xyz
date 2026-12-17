// The throw's nudge in a real browser (src/game/nudge.js's trigger): a stuck player is
// shown a ghost of the one throw (render/throw-hud.js drawThrowGhost; the owner,
// 2026-12-04: "it will be really important to give the user a hint, similar to what we
// did before if no activity is happening"): a fingertip pulls the knob to the stripes,
// lets go and taps on the solid mark. A press stops it, and a timed throw counts toward
// learning (throwsMade).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
import { descentFor, sweepFor } from "../../src/game/timed.js";
import { ghostAt } from "../../src/render/throw-hud.js";
import {
  serve,
  open,
  state,
  swing,
  sweep,
  waitPhase,
  nextFrame,
} from "./browser.mjs";

let available = false;
try {
  available = fs.existsSync(chromium.executablePath());
} catch {
  available = false;
}
if (!available)
  console.log(
    "# tests/game/nudge-client.test.mjs SKIPPED: no Playwright Chromium (npx playwright install chromium)",
  );
const browserTest = available ? test : test.skip;

let env;
before(async () => {
  if (available) env = await serve({ build: true });
});
after(async () => {
  if (env) await env.close();
});

// The Backyard's "Your throw" lasts one match. The engine sets the bands from
// that player's entry. Both the idle demonstration and THROW must use its pace.
for (const [device, level, togo] of [
  ["standard", "easy", false],
  ["easy", "hard", false],
  ["easy", "standard", true], // Standard has no throw field in the lineup
]) {
  browserTest(
    `the ghost and both taps follow ${level} with ${device} saved`,
    async () => {
      const page = await open(env, "/p/abcdefgh?solo=1&nohowto=1", "desktop", {
        prefs: { throw: device, testTogo: togo ? "on" : "off", throwsMade: 0 },
      });
      try {
        await page.click("[data-test=by-throw]");
        await page.click(`[data-test=by-throw-pick-${level}]`);
        await page.click("[data-test=start]");
        await waitPhase(page, "aim", 10000);
        const { need, dial } = await state(page);
        assert.equal(need.kind, togo ? "togo" : "throw");
        assert.equal(need.setup.thrower.throw ?? "standard", level);
        const descent = descentFor(level);
        const sweep = sweepFor(level);
        await page.evaluate(() => {
          const g = window.__kubb.game;
          g.nudge.tune.wait = 0.1;
          g.nudgeFreeze = 1;
        });
        await page.waitForFunction(
          () => window.__kubb.game.nudgeState().showing,
          null,
          { timeout: 5000 },
        );
        const arm = await page.evaluate(
          () => window.__kubb.game.nudgeState().frame.arm,
        );
        assert.ok(
          Math.abs(arm - ghostAt(1, dial, sweep, { descent }).arm) < 1e-6,
        );
        await page.keyboard.press("Space");
        const stroke = await page.evaluate(() => window.__kubb.game.timedSwing);
        assert.equal(stroke.descent, descent);
        assert.equal(stroke.sweep, sweep);
        assert.equal(
          await page.evaluate(() =>
            JSON.parse(localStorage.getItem("kubb:throw")),
          ),
          device,
        );
        assert.deepEqual(page.errors, []);
      } finally {
        await page.context().close();
      }
    },
  );
}

for (const [kind, touch] of [
  ["portrait", true],
  ["desktop", false],
]) {
  browserTest(
    `a new device is shown the throw's ghost, a press stops it, and its throws count (${kind})`,
    async () => {
      const page = await open(env, "/practice/?nohowto=1", kind, {
        prefs: { throwsMade: 0 },
      });
      try {
        await waitPhase(page, "aim", 10000);
        // the wait shortened: the ghost comes, and goes through the whole gesture
        await page.evaluate(() =>
          Object.assign(window.__kubb.game.nudge.tune, { wait: 0.3 }),
        );
        await page.waitForFunction(
          () => window.__kubb.game.nudgeState().showing,
          null,
          { timeout: 5000 },
        );
        // the timed backswing's ghost (render/throw-hud.js ghostAt): THROW, the ring
        // down to the stripes, the release swing, done
        const steps = [];
        for (let t = 0.1; t < 3.2; t += 0.1) {
          await page.evaluate((t) => (window.__kubb.game.nudgeFreeze = t), t);
          await nextFrame(page);
          await nextFrame(page);
          steps.push(
            await page.evaluate(() => window.__kubb.game.nudgeState().frame),
          );
        }
        const order = steps
          .map((f) => f.step)
          .filter((s, i, a) => s !== a[i - 1]);
        assert.deepEqual(order, ["throw", "power", "tap", "done"]);
        const deepest = Math.min(...steps.map((f) => f.arm));
        assert.ok(deepest < -60, "down to the stripes");
        assert.ok(steps.at(-1).arm > 30, "swung up to the solid mark");
        // on touch the THROW button presses in at the ghost's taps (no fingertip on
        // the canvas: the button is over it); with a mouse it never does
        assert.equal(
          steps.some((f) => f.press),
          touch,
          "the button shows the ghost's taps on touch only",
        );
        await page.evaluate(() => (window.__kubb.game.nudgeFreeze = null));
        // a throw counts toward learning
        const p = (await state(page)).plan;
        await swing(
          page,
          sweep({ back: (p.powerLo + p.powerHi) / 2, stop: p.release }),
          { touch },
        );
        await waitPhase(page, "play", 5000);
        await page.waitForFunction(
          () => localStorage.getItem("kubb:throwsMade") === "1",
          null,
          { timeout: 5000 },
        );
        assert.deepEqual(page.errors, []);
      } finally {
        await page.context().close();
      }
    },
  );
}
