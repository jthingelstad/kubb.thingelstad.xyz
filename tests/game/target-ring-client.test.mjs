// A press on the target's ring always aims (the owner, 2026-11-27, of the iPhone app on
// an iPad: "On iPad I'm trying to move the drill target and when I tap it is activating
// the throw instead."), in a real browser: the web's advantage position (a kubb at the
// advantage line, its ring low on an upright screen, in the linear meter's throw zone).
// A finger on the ring, or near its rim, is the aim's, a tap or a drag; the knob still
// strokes; low on the other half of the screen aims and low on the meter's half strokes.
// Since web 3.1.15 no press on the pitch throws on touch: THROW is the button (Jamie,
// 2026-12-14: "I do not like the swipe down to start a throw at all").
// src/game/target-ring.js, Game.down; the iPhone app's TargetRingTests.
// Skipped with a notice when Playwright's Chromium is not installed.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
import { serve, open, adoptFixture } from "./browser.mjs";

let available = false;
try {
  available = fs.existsSync(chromium.executablePath());
} catch {
  available = false;
}
if (!available)
  console.log(
    "# tests/game/target-ring-client.test.mjs SKIPPED: no Playwright Chromium (npx playwright install chromium)",
  );
const browserTest = available ? test : test.skip;

const ADVANTAGE = fs.readFileSync("tests/fixtures/snap-advantage.json", "utf8");

let env;
before(async () => {
  if (!available) return;
  env = await serve({ build: true });
});
after(async () => {
  if (env) await env.close();
});

// A touch press at (x, y) on the canvas, moved by `path` (dx, dy steps), then lifted:
// what the press started as (Game.ptr.kind) and what came of it.
const press = (page, x, y, path = []) =>
  page.evaluate(
    async ({ x, y, path }) => {
      const g = window.__kubb.game;
      const c = document.getElementById("pitch");
      const ev = (name, px, py) =>
        c.dispatchEvent(
          new PointerEvent(name, {
            clientX: px,
            clientY: py,
            pointerId: 9,
            pointerType: "touch",
            isPrimary: true,
            bubbles: true,
            cancelable: true,
            buttons: name === "pointerup" ? 0 : 1,
          }),
        );
      const frame = () => new Promise((r) => requestAnimationFrame(r));
      const m0 = { ...g.out.aim.marker };
      ev("pointerdown", x, y);
      const kind = g.ptr?.kind ?? null;
      let px = x,
        py = y;
      for (const [dx, dy] of path) {
        px += dx;
        py += dy;
        ev("pointermove", px, py);
        await frame();
      }
      ev("pointerup", px, py);
      await frame();
      await frame();
      const m1 = g.out?.aim?.marker;
      return {
        kind,
        swinging: !!g.timedSwing,
        phase: g.phase,
        playing: !!g.play,
        moved: !!m1 && (m1.x !== m0.x || m1.y !== m0.y),
      };
    },
    { x, y, path },
  );

for (const side of ["right", "left"])
  browserTest(
    `upright, the throw at the ${side}: a press on the ring aims, a swipe down never throws, THROW does`,
    async () => {
      // the engine's aim camera (?view=off), where the advantage line's ring stands low
      // in the throw zone; the whole pitch (the default since web 1.39.0) shows it higher
      const page = await open(env, "/p/abcdefgh?solo=1&nohowto=1", "portrait", {
        prefs: { meterSide: side, throwsMade: 9, view: "off" },
      });
      try {
        await page.click("[data-test=start]");
        await adoptFixture(page, ADVANTAGE);
        await page.waitForFunction(() => {
          const g = window.__kubb.game;
          return g.phase === "aim" && !g.modal && g.mayAct();
        });
        const at = await page.evaluate(() => {
          const g = window.__kubb.game;
          const r = g.targetRing();
          const xs = r.outline.map((p) => p.x);
          const ys = r.outline.map((p) => p.y);
          return {
            W: g.L.W,
            H: g.L.H,
            meter: g.L.meter,
            c: r.center,
            minX: Math.min(...xs),
            maxX: Math.max(...xs),
            maxY: Math.max(...ys),
            knob: { x: g.linearG().cx, y: g.linearG().y0 },
            pitchY1: g.L.pitch.y1,
          };
        });
        assert.equal(at.meter, "linear");
        assert.ok(
          at.c.y >= at.H * 0.6,
          `the ring in the zone: ${at.c.y / at.H}`,
        );
        // on the ring: its centre, inside its rim at either end, 8 px outside it, under it
        for (const [x, y] of [
          [at.c.x, at.c.y],
          [at.minX + 1, at.c.y],
          [at.maxX - 1, at.c.y],
          [at.minX - 8, at.c.y],
          [at.maxX + 8, at.c.y],
          [at.c.x, at.maxY + 8],
        ]) {
          const r = await press(page, x, y);
          assert.equal(r.kind, "target", `${side}: (${x}, ${y}) on the ring`);
          assert.equal(r.playing, false, "never a throw");
          assert.equal(r.phase, "aim");
        }
        // a drag from the ring moves the circle and never strokes the meter
        const drag = await press(page, at.c.x, at.c.y, [
          [0, -12],
          [0, -12],
          [0, -12],
          [0, -12],
        ]);
        assert.equal(drag.kind, "target");
        assert.equal(drag.moved, true, "the circle moved");
        assert.equal(drag.playing, false);
        // off the ring, anywhere on the pitch, low on either half or over the bar's
        // home, a press aims (web 3.1.15: the swipe that was THROW is gone); on the
        // tray's own ground under the pitch it does nothing (web 3.1.18)
        const low = at.pitchY1 - 6;
        for (const x of [at.W * 0.1, at.W * 0.5, at.W * 0.9, at.knob.x])
          assert.equal((await press(page, x, low)).kind, "tap", `(${x}, low)`);
        for (const x of [at.W * 0.1, at.W * 0.9]) {
          const r = await press(page, x, at.H - 6);
          assert.equal(r.kind, null, `(${x}, the tray)`);
          assert.equal(r.moved, false, "the tray never aims");
          assert.equal(r.swinging, false, "nor throws");
        }
        // a pull down, from the ring or from anywhere, aims and never throws
        for (const [x, y] of [
          [at.c.x, at.c.y],
          [at.W * 0.7, at.H * 0.5],
        ]) {
          const pull = await press(page, x, y, [
            [0, 12],
            [1, 12],
            [0, 12],
            [0, 12],
          ]);
          assert.equal(pull.swinging, false, `(${x}, ${y}): no swipe throws`);
          assert.equal(pull.moved, true, "the drag moved the circle");
          assert.equal(pull.phase, "aim");
        }
        // the THROW button starts the ring down with one tap, POWER and RELEASE
        // follow on the same button
        const hint = await page.evaluate(() => {
          const r = document
            .querySelector("[data-test=look-hint]")
            .getBoundingClientRect();
          return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
        });
        assert.equal(await page.textContent("[data-test=look-hint]"), "THROW");
        await page.touchscreen.tap(hint.x, hint.y);
        assert.equal(
          await page.evaluate(() => window.__kubb.game.timedSwing?.phase),
          "descent",
          "one tap on THROW: the ring runs",
        );
        await page.waitForFunction(
          () =>
            document.querySelector("[data-test=look-hint]").textContent ===
            "POWER",
        );
        assert.deepEqual(page.errors, []);
      } finally {
        await page.context().close();
      }
    },
  );
