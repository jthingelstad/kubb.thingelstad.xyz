// The timed release trial (src/game/timed.js): the pull, the push that starts the
// sweep, the lift that sets the release, and the touch samples the engine takes
// unchanged (session/touch.lua) on the newest engine.
import assert from "node:assert/strict";
import { test } from "node:test";
import { Engine } from "../../src/engine/index.js";
import { bundleLua } from "../../tools/lua-bundle.mjs";
import {
  beginTimed,
  timedArm,
  timedOff,
  timedRelease,
  timedSamples,
  timedTune,
  trackTimed,
} from "../../src/game/timed.js";

const unit = 390;
const pull = (back) => (back / timedTune.pullPerUnit) * unit;

// press at y 500, pull to `back` in ten steps, hold, then push 8 px a frame
function stroke(back, level) {
  const s = beginTimed(500, 0, unit, level);
  for (let i = 1; i <= 10; i++)
    trackTimed(s, 500 + (pull(back) * i) / 10, i / 60);
  trackTimed(s, 500 + pull(back), 0.5); // held (no move) until 0.5 s, then the push
  for (let i = 1; i <= 4; i++)
    trackTimed(s, 500 + pull(back) - 8 * i, 0.8 + i / 120);
  return s;
}

test("the pull is the power, a quick push starts the sweep at the level's tempo", () => {
  const s = stroke(120, "standard");
  assert.equal(s.phase, "swing");
  assert.ok(Math.abs(s.back - 120) < 1e-9, "the pull before the push");
  assert.ok(
    s.swingAt > 0.75 && s.swingAt < 0.81,
    "the sweep starts at the push",
  );
  const t = s.swingAt + 0.4;
  assert.ok(Math.abs(timedArm(s, t) - (-120 + 400 * 0.4)) < 1e-9);
  assert.equal(stroke(120, "easy").sweep, 300);
  assert.equal(stroke(120, "hard").sweep, 500);
});

test("a slow drift forward eases the pull and starts nothing", () => {
  const s = beginTimed(500, 0, unit);
  trackTimed(s, 500 + pull(130), 0.1);
  for (let i = 1; i <= 20; i++)
    trackTimed(s, 500 + pull(130) - i, 0.1 + i / 10);
  assert.equal(s.phase, "pull");
  assert.ok(s.back < 130 && s.back > 100);
  assert.deepEqual(timedRelease(s, 3), { why: "pull" });
});

test("the lift's moment is the release; too late lets the throw down", () => {
  const s = stroke(120, "standard");
  const r = timedRelease(s, s.swingAt + 0.4);
  assert.ok(Math.abs(r.stop - 40) < 1e-9);
  assert.equal(r.back, s.back);
  const off = timedOff(s, r.stop, { releaseLo: 30, releaseHi: 40 });
  assert.ok(Math.abs(off - 12.5) < 1e-9, "5 degrees late at 400 a second");
  assert.deepEqual(timedRelease(s, s.swingAt + 2), { why: "late" });
  assert.deepEqual(timedRelease(s, s.swingAt + 0.1), { why: "early" });
});

test("the engine takes the samples unchanged: early goes low and right, late high and left", async () => {
  const engine = await Engine.create({ sources: bundleLua() });
  const verdict = (off) => {
    engine.newPractice({ surface: "grass" });
    const p = engine.setTarget(0, 6, false).aim.plan;
    const mid = (p.releaseLo + p.releaseHi) / 2;
    const out = engine.frame({
      dt: 1 / 60,
      touch: timedSamples({ back: p.back, stop: mid + off }),
    });
    assert.equal(out.event, "release");
    return out.aim.verdicts;
  };
  const on = verdict(0);
  assert.equal(on.power, "ON");
  assert.equal(on.release, "ON");
  assert.equal(on.steady, "STEADY");
  const early = verdict(-20);
  assert.equal(early.release, "LOW");
  assert.equal(early.side, "PULLED RIGHT");
  const late = verdict(20);
  assert.equal(late.release, "HIGH");
  assert.equal(late.side, "PULLED LEFT");
});
