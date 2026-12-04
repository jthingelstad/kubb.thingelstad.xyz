// The throw's nudge in a real browser (src/game/nudge.js, src/render/nudge.js) was a
// ghost throw on the clock or the linear meter for a stuck player. Since web 1.26.0
// the one throw (the timed release) teaches on its own display instead: the hint at the
// foot on touch, the bar's prompt with a mouse. The ghost never starts, however long a
// new device waits, and a timed throw still counts toward learning (throwsMade), which
// is what puts the hint away.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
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

for (const [kind, touch] of [
  ["portrait", true],
  ["desktop", false],
]) {
  browserTest(
    `a new device waits with no ghost, and its throws count (${kind})`,
    async () => {
      const page = await open(env, "/practice/?nohowto=1", kind, {
        prefs: { throwsMade: 0 },
      });
      try {
        await waitPhase(page, "aim", 10000);
        // the waits shortened far below a second: still nothing
        await page.evaluate(() =>
          Object.assign(window.__kubb.game.nudge.tune, {
            wait: 0.1,
            idle: 0.1,
          }),
        );
        await page.waitForTimeout(800);
        await nextFrame(page);
        const st = await page.evaluate(() => ({
          nudge: window.__kubb.game.nudgeState().showing,
          prompt: window.__kubb.game.meterShown?.prompt,
        }));
        assert.equal(st.nudge, false, "no ghost throw");
        assert.ok(st.prompt, "the throw's own words");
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
