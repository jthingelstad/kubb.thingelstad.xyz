// The timed power (src/game/timed.js beginDescent, powerTap; Jamie, 2026-12-14): THROW
// starts the ring down on its own, a tap sets the power at the ring's depth, and the
// forward swing to the release tap is today's. The tap becomes exactly the touch
// samples a pull of that depth makes, so the engine plays it unchanged.
import assert from "node:assert/strict";
import { test } from "node:test";
import { Engine } from "../../src/engine/index.js";
import { bundleLua } from "../../tools/lua-bundle.mjs";
import {
  beginDescent,
  beginTimed,
  descentAt,
  descentBack,
  descentTime,
  powerTap,
  startTimed,
  timedArm,
  timedLate,
  timedLateWhy,
  timedPrompt,
  timedRelease,
  timedSamples,
  timedTune,
  timedWords,
  trackTimed,
} from "../../src/game/timed.js";

const { rush, slowFrom, descent, maxBack, minBack } = timedTune;
const near = (a, b, what) =>
  assert.ok(Math.abs(a - b) < 1e-9, `${what}: ${a} vs ${b}`);

test("the ring drops quickly to slowFrom, then steadily through the stripes", () => {
  const s = beginDescent(2, "standard");
  assert.equal(s.phase, "descent");
  near(timedArm(s, 2), 0, "at THROW");
  near(descentBack(s, 2 + 0.1), rush * 0.1, "the quick start");
  const q = slowFrom / rush;
  near(descentBack(s, 2 + q), slowFrom, "the knee");
  near(descentBack(s, 2 + q + 0.5), slowFrom + descent * 0.5, "steady after");
  near(timedArm(s, 2 + q + 0.5), -(slowFrom + descent * 0.5), "arm");
  for (const b of [10, 60, 99.4, 129, 170])
    near(descentBack(s, 2 + descentAt(b)), b, `at ${b}`);
  near(descentBack(s, 2 + descentTime()), maxBack, "bottom");
  // every distance's stripes are in the steady part (the web's power bars start near 90)
  assert.ok(slowFrom <= 80);
  assert.equal(timedPrompt(s), "TAP IN THE STRIPES!");
  // one speed at every throw level: Easy and Hard are the engine's bars
  near(
    timedArm(beginDescent(0, "easy"), 1),
    timedArm(beginDescent(0, "hard"), 1),
    "levels",
  );
});

test("the power tap is the depth; the forward swing starts from it at the release's tempo", () => {
  const s = beginDescent(0, "standard");
  const at = descentAt(120);
  const r = powerTap(s, at);
  near(r.back, 120, "back");
  assert.equal(s.phase, "swing");
  assert.equal(timedPrompt(s), "TAP ON THE SOLID MARK!");
  near(timedArm(s, at), -120, "turns at the tap");
  near(timedArm(s, at + 0.4), -120 + 400 * 0.4, "sweeps at 400");
  const rel = timedRelease(s, at + 0.4);
  near(rel.back, 120, "release back");
  near(rel.stop, 40, "release stop");
});

test("too soon lets the throw down; untapped, the bottom lets it down", () => {
  const soon = beginDescent(0);
  assert.deepEqual(powerTap(soon, descentAt(minBack - 1)), { why: "early" });
  assert.equal(timedWords({ why: "early" }), "TOO EARLY");
  const s = beginDescent(0);
  const bottom = descentTime();
  assert.equal(timedLate(s, bottom - 0.01), false);
  assert.equal(timedLate(s, bottom), true);
  assert.equal(timedLateWhy(s), "deep");
  assert.equal(timedWords({ why: "deep" }), "TAP IN THE STRIPES");
  // a tap at the very bottom is the deepest backswing a pull reaches
  assert.ok(maxBack - powerTap(beginDescent(0), bottom - 1e-9).back < 1e-6);
  // the release's own late is unchanged
  const swing = beginDescent(0);
  powerTap(swing, 1);
  assert.equal(timedLateWhy(swing), "late");
});

test("the tap makes the same touch samples as a pull of that depth", () => {
  for (const back of [minBack, 64, 99.4, 126.9, 150, maxBack - 1e-6]) {
    const tapped = beginDescent(0);
    powerTap(tapped, descentAt(back));
    const pulled = beginTimed(0, 0, timedTune.pullPerUnit);
    trackTimed(pulled, back);
    startTimed(pulled, descentAt(back));
    for (const dt of [0.05, 0.2, 0.4]) {
      const t = descentAt(back) + dt;
      const a = timedRelease(tapped, t);
      const b = timedRelease(pulled, t);
      assert.deepEqual(a, b, `${back} at +${dt}`);
      if (!a.why) assert.deepEqual(timedSamples(a), timedSamples(b));
    }
  }
});

// Through the engine (session/touch.lua) on the newest carried engine: a tap in the
// stripes' middle is power ON, and a tap deeper at one metre (engine 3.1's close
// drive) still goes out low and hard, so the drive stays reachable.
test("the engine reads the tap's power, and a deeper tap at a close group drives harder", async () => {
  const engine = await Engine.create({ sources: bundleLua() });
  const thrown = (dist, deeper) => {
    engine.newPractice({ surface: "grass" });
    const p = engine.setTarget(0, dist, false).aim.plan;
    const s = beginDescent(0);
    const want = deeper ? p.powerHi + deeper : (p.powerLo + p.powerHi) / 2;
    powerTap(s, descentAt(want));
    const mid = (p.releaseLo + p.releaseHi) / 2;
    const r = timedRelease(s, s.swingAt + (want + mid) / s.sweep);
    assert.ok(!r.why, JSON.stringify(r));
    const out = engine.frame({ dt: 1 / 60, touch: timedSamples(r) });
    assert.equal(out.event, "release");
    return out.aim.verdicts;
  };
  const on = thrown(6, 0);
  assert.equal(on.power, "ON");
  assert.equal(on.release, "ON");
  assert.equal(on.steady, "STEADY");
  assert.notEqual(thrown(6, 20).power, "ON");
});
