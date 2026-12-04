// The other side's throw seen from the player's end (engine 1.4.1: a person's eyes on the
// baseline that turn with the throw, `camera.endFollow`), in a real browser: with motion
// the camera drawn moves frame by frame, toward the baton; with prefers-reduced-motion it
// is the recording's first frame's (`showAt { t = 0 }`, fitted to the whole throw) for the
// whole of it (src/game/held-end.js; the iPhone app's Playback.heldEnd). The pieces still
// move either way.
// Skipped with a notice when Playwright's Chromium is not installed.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
import { serve, open, waitPhase, state, sweep, swing } from "./browser.mjs";

let available = false;
try {
  available = fs.existsSync(chromium.executablePath());
} catch {
  available = false;
}
if (!available)
  console.log(
    "# tests/game/held-end-client.test.mjs SKIPPED: no Playwright Chromium (npx playwright install chromium)",
  );
const browserTest = available ? test : test.skip;

let env;
before(async () => {
  if (!available) return;
  env = await serve({ build: true });
});
after(async () => {
  if (env) await env.close();
});

async function throwOnce(page) {
  const p = (await state(page)).plan;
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

// Our two batons thrown, then the computer's first throw as it plays: the camera and a
// piece drawn each animation frame, and the recording's first frame's camera.
async function watchComputersThrow(page) {
  await page.click("[data-test=start]");
  for (let i = 0; i < 2; i++) {
    await waitPhase(page, "aim", 10000);
    await throwOnce(page);
    await waitPhase(page, "play", 5000);
    await page.evaluate(() => window.__kubb.game.skip());
  }
  await page.waitForFunction(
    () => {
      const g = window.__kubb.game;
      return g.phase === "play" && !!g.play?.cpu;
    },
    null,
    { timeout: 30000, polling: 10 },
  );
  return page.evaluate(
    () =>
      new Promise((done) => {
        const g = window.__kubb.game;
        const p = g.play;
        // the first frame's camera: showAt t = 0 as the playback first drew it (while the
        // throw is computed in slices, engine 1.7.0, the end camera fitted to its launch
        // and planned landing)
        let first = null;
        const frames = [];
        const step = () => {
          if (g.play !== p || p.done) return done({ first, frames });
          // the projectile is named once the throw is computed (engine 1.7.0's sliced
          // throws: its recording comes after the first frames are drawn)
          const pid = p.rec.projectile?.id;
          const s = p.last;
          if (s && first == null) first = JSON.stringify(s.camera);
          if (s)
            frames.push({
              t: s.t,
              cam: JSON.stringify(s.camera),
              kind: s.camera?.kind,
              at: pid
                ? JSON.stringify(s.items.find((it) => it.id === pid) ?? null)
                : null,
            });
          requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }),
  );
}

// With motion this is the end camera the player keeps with ?cam=off (the `cam` pref
// "off"); by default the engine's TV camera watches instead (below).
for (const reduced of [false, true])
  browserTest(
    `the computer's throw from our end, ${reduced ? "reduced motion: one camera held" : "with motion: the camera turns with it"}`,
    async () => {
      const page = await open(env, "/p/abcdefgh?solo=1&nohowto=1", "desktop", {
        context: { reducedMotion: reduced ? "reduce" : "no-preference" },
        prefs: reduced ? {} : { cam: "off" },
      });
      try {
        const { first, frames } = await watchComputersThrow(page);
        assert.ok(frames.length > 10, `${frames.length} frames drawn`);
        assert.ok(
          frames.every((f) => f.kind === "end"),
          "seen from our end (engine 1.4 setView)",
        );
        const cams = new Set(frames.map((f) => f.cam));
        assert.ok(
          new Set(frames.map((f) => f.at)).size > 5,
          "the baton flies either way",
        );
        if (reduced) {
          assert.equal(cams.size, 1, "one camera for the whole throw");
          assert.equal([...cams][0], first, "the first frame's");
        } else assert.ok(cams.size > 5, `${cams.size} cameras: it turns`);
        assert.deepEqual(page.errors, []);
      } finally {
        await page.context().close();
      }
    },
  );

// The default since web 1.31.0 (engine 1.13.2's watch cameras, setView's `watch`): the
// computer's throw is watched through the TV camera, which moves with the throw; reduced
// motion (above, with no pref) keeps the end camera held.
browserTest("the computer's throw by default: the TV camera", async () => {
  const page = await open(env, "/p/abcdefgh?solo=1&nohowto=1", "desktop", {
    context: { reducedMotion: "no-preference" },
  });
  try {
    const { frames: all } = await watchComputersThrow(page);
    // a throw still being computed (engine 1.7.0's slices) keeps the end camera until
    // its recording is there; from then on the watch camera
    const first = all.findIndex((f) => f.kind === "watch");
    assert.ok(first >= 0, "the watch camera is drawn");
    const frames = all.slice(first);
    console.log();
    assert.ok(frames.length > 10, `${frames.length} frames drawn`);
    assert.ok(
      all.slice(0, first).every((f) => f.kind === "end"),
      "before it, the end camera",
    );
    assert.ok(
      frames.every((f) => f.kind === "watch"),
      `the watch camera: ${[...new Set(frames.map((f) => f.kind))]}`,
    );
    const shots = new Set(frames.map((f) => JSON.parse(f.cam).shot));
    assert.ok(
      [...shots].every((s) => ["near", "side", "target"].includes(s)),
      [...shots].join(" "),
    );
    assert.ok(shots.size <= 2, "at most one cut");
    assert.ok(new Set(frames.map((f) => f.cam)).size > 5, "it moves");
    assert.deepEqual(page.errors, []);
  } finally {
    await page.context().close();
  }
});
