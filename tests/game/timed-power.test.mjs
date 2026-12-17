// The timed power (src/game/timed.js beginDescent, powerTap; Jamie, 2026-12-14): THROW
// starts the ring down on its own, a tap sets the power at the ring's depth, and the
// forward swing to the release tap is today's. The tap becomes exactly the touch
// samples a pull of that depth makes, so the engine plays it unchanged.
import assert from "node:assert/strict";
import { test } from "node:test";
import { Engine } from "../../src/engine/index.js";
import { Game } from "../../src/game/game.js";
import { bundleLua, carriedEngines } from "../../tools/lua-bundle.mjs";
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
  timedRearmed,
  timedRelease,
  timedSamples,
  timedTune,
  timedWords,
  trackTimed,
} from "../../src/game/timed.js";

const { maxBack, minBack } = timedTune;
const descent = timedTune.descent.standard;
const near = (a, b, what) =>
  assert.ok(Math.abs(a - b) < 1e-9, `${what}: ${a} vs ${b}`);

test("the ring drops at one even speed from THROW to the bottom", () => {
  const s = beginDescent(2, "standard");
  assert.equal(s.phase, "descent");
  near(timedArm(s, 2), 0, "at THROW");
  for (const dt of [0.05, 0.1, 0.2, 0.4])
    near(descentBack(s, 2 + dt), descent * dt, `after ${dt} s`);
  near(timedArm(s, 2.25), -descent * 0.25, "arm");
  for (const b of [10, 60, 99.4, 129, 170])
    near(descentBack(s, 2 + descentAt(b)), b, `at ${b}`);
  near(descentBack(s, 2 + descentTime()), maxBack, "bottom");
  near(descentBack(s, 2 + descentTime() + 1), maxBack, "held at the bottom");
  assert.equal(timedPrompt(s), "POWER");
  // Hard drops at Standard's speed (its targets are the engine's smaller ones)
  near(
    timedArm(beginDescent(0, "standard"), 1),
    timedArm(beginDescent(0, "hard"), 1),
    "hard",
  );
});

test("Easy's ring drops and swings slower, and its bottom comes later", () => {
  const e = beginDescent(0, "easy");
  const slow = timedTune.descent.easy;
  assert.ok(slow < descent, "slower than Standard");
  near(descentBack(e, 0.5), slow * 0.5, "its own speed");
  near(descentBack(e, descentAt(120, e)), 120, "descentAt by the stroke");
  near(descentTime(e), maxBack / slow, "its bottom");
  assert.ok(descentTime(e) > descentTime());
  // not too late at Standard's bottom, too late at its own
  assert.equal(timedLate(e, descentTime() + 0.01), false);
  assert.equal(timedLate(e, descentTime(e) + 0.01), true);
  // the power tap turns it into Easy's slower forward sweep
  const r = powerTap(e, descentAt(120, e));
  near(r.back, 120, "back");
  near(
    timedArm(e, descentAt(120, e) + 0.4),
    -120 + timedTune.sweep.easy * 0.4,
    "sweeps at Easy's tempo",
  );
});

test("the power tap is the depth; the forward swing starts from it at the release's tempo", () => {
  const s = beginDescent(0, "standard");
  const at = descentAt(120);
  const r = powerTap(s, at);
  near(r.back, 120, "back");
  assert.equal(s.phase, "swing");
  assert.equal(timedPrompt(s), "RELEASE");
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
  assert.equal(timedWords({ why: "deep" }), "TOO LATE");
  // a tap at the very bottom is the deepest backswing a pull reaches
  assert.ok(maxBack - powerTap(beginDescent(0), bottom - 1e-9).back < 1e-6);
  // the release's own late is unchanged
  const swing = beginDescent(0);
  powerTap(swing, 1);
  assert.equal(timedLateWhy(swing), "late");
});

test("POWER offers RELEASE only when the selected engine can arm the throw", async () => {
  for (const { mm } of carriedEngines()) {
    const engine = await Engine.create({ sources: bundleLua(mm) });
    for (const level of ["easy", "standard", "hard", "kid"]) {
      const game = Object.create(Game.prototype);
      game.out = engine.newPractice({ surface: "grass", throw: level });
      const plan = engine.setArc(165).aim.plan;
      const minimum = game.out.dial.deadDeg;
      const stroke = beginDescent(10000, level);
      const at = stroke.t0 + descentAt(minimum, stroke);
      game.timedPowerTap(stroke, at - 0.001);
      assert.equal(game.throwWord(), "TOO EARLY");
      assert.equal(game.throwStep(), "throw");
      assert.equal(stroke.phase, "descent");
      game.timedPowerTap(stroke, at);
      assert.equal(game.throwStep(), "release");
      near(stroke.back, minimum, "minimum power");
      const r = timedRelease(
        stroke,
        at + (stroke.back + plan.release) / stroke.sweep,
      );
      const out = engine.frame({ touch: timedSamples(r) });
      assert.equal(out.event, "release", `${mm} ${level}`);
      near(out.action.swing.back, minimum, "engine power");
      near(out.action.swing.stop, 165, "high ARC release");
    }
  }
});

test("a valid tap uses the dial's last safe tick only for emitted samples", () => {
  const stroke = beginDescent(0);
  powerTap(stroke, 1);
  const game = Object.create(Game.prototype);
  const limit = 179.98;
  for (const dial of [{}, { timedStopMax: limit }]) {
    game.out = { dial };
    for (const stop of [165, 179.9996, 180, 180.001]) {
      game.touchSamples = [];
      const t = stroke.swingAt + (stroke.back + stop) / stroke.sweep;
      const release = timedRelease(stroke, t);
      game.timedTap(stroke, t);
      if (stop > timedTune.cap) {
        assert.equal(game.timedLast.words, "TOO LATE");
        assert.deepEqual(game.touchSamples, []);
        continue;
      }
      near(game.timedLast.stop, stop, "tap for feedback");
      assert.deepEqual(
        game.touchSamples,
        timedSamples({
          back: stroke.back,
          stop: Math.min(release.stop, dial.timedStopMax ?? Infinity),
        }),
      );
    }
  }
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
  assert.equal(on.release, "ON TIME");
  assert.equal(on.steady, "STEADY");
  assert.notEqual(thrown(6, 20).power, "ON");
});

test("a let-down holds THROW half a second; a thrown stroke does not", () => {
  assert.equal(timedTune.rearm, 0.5);
  assert.equal(timedRearmed(null, 0), true);
  const down = { words: "TOO LATE", letDown: true, at: 1000 };
  assert.equal(timedRearmed(down, 1000), false);
  assert.equal(timedRearmed(down, 1499), false);
  assert.equal(timedRearmed(down, 1500), true);
  const thrown = { words: "RIGHT ON TIME", stop: 40, letDown: false, at: 1000 };
  assert.equal(timedRearmed(thrown, 1001), true);
});
