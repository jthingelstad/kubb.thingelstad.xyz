// The throw's coach line in a real browser (src/game/coach.js, Hud.showCoach;
// a tester, 2026-11-19: "Does it matter how quickly or slowly I track my
// finger"): shown to a new device and after a SLOW flick, over the meter's
// prompt, clear of the plan, the minimap and MENU, and gone for a learned
// device.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
import { serve, open, waitPhase, nextFrame } from "./browser.mjs";

let available = false;
try {
  available = fs.existsSync(chromium.executablePath());
} catch {
  available = false;
}
if (!available)
  console.log(
    "# tests/game/coach-client.test.mjs SKIPPED: no Playwright Chromium (npx playwright install chromium)",
  );
const browserTest = available ? test : test.skip;

let env;
before(async () => {
  if (available) env = await serve({ build: true });
});
after(async () => {
  if (env) await env.close();
});

const coach = (page) =>
  page.evaluate(() => {
    const box = (el) => {
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    };
    const el = document.querySelector("[data-test=coach]");
    const lead = el.querySelector(".coach-lead");
    return {
      shown: !el.hidden,
      line: el.querySelector(".coach-line").textContent,
      lead: lead.hidden ? null : lead.textContent,
      box: box(el),
      // one style (the 1.0 design): one inverted ink chip, lead and line in it
      chips: el.querySelectorAll(".coach-chip").length,
      ink: getComputedStyle(el.querySelector(".coach-chip")).backgroundColor,
      plans: [...document.querySelectorAll("[data-test=plans] > *")].map(box),
      menu: box(document.querySelector("[data-test=menu]")),
    };
  });

// Since web 1.26.0 the one throw teaches on its own display (src/game/timed.js
// timedPrompt, render/throw-hud.js): the coach's stroke lines were for the clock and
// the linear meter, so the chip stays down; it still carries the king in the line
// (king-line-client.test.mjs).
for (const [kind, words, name] of [
  ["portrait", "PULL DOWN TO THROW", "a phone: the hint at the foot"],
  ["desktop", "PULL, LET GO, TAP", "a wide screen: the bar's own prompt"],
]) {
  browserTest(
    `a new device is taught by the throw itself: ${name}`,
    async () => {
      const page = await open(env, "/practice/?nohowto=1", kind, {
        prefs: { throwsMade: 0 },
      });
      try {
        await waitPhase(page, "aim", 10000);
        await nextFrame(page);
        await nextFrame(page);
        const c = await coach(page);
        assert.equal(c.shown, false, "no coach chip");
        const shown = await page.evaluate(() => window.__kubb.game.meterShown);
        assert.equal(shown.prompt, words);
        // a SLOW flick has no meaning for the timed release: still no chip
        await page.evaluate(() => (window.__kubb.game.coachSlow = true));
        await nextFrame(page);
        assert.equal((await coach(page)).shown, false);
        assert.deepEqual(page.errors, []);
      } finally {
        await page.context().close();
      }
    },
  );
}
