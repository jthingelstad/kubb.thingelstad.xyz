// The timed release trial (src/game/timed.js): the pull, the let-go that starts the
// sweep, the tap that sets the release, and the touch samples the engine takes
// unchanged (session/touch.lua) on the newest engine.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Engine } from "../../src/engine/index.js";
import { bundleLua } from "../../tools/lua-bundle.mjs";
import {
  beginTimed,
  startTimed,
  timedArm,
  timedOff,
  timedRelease,
  timedSamples,
  timedTune,
  trackTimed,
} from "../../src/game/timed.js";

// Pinned copies of these cases also drive the Apple and Playdate tests.
// Times are measured from the start of the swing to the judged press.
const vectors = readFileSync(
  new URL("../fixtures/timed-throw.csv", import.meta.url),
  "utf8",
)
  .trimEnd()
  .split("\n");
for (const row of vectors.slice(1)) {
  const [name, back, elapsed, outcome, stop] = row.split(",");
  test("shared timed throw: " + name, () => {
    const s = beginTimed(0, 0, timedTune.pullPerUnit, "standard");
    trackTimed(s, Number(back));
    assert.equal(startTimed(s, 0), outcome !== "pull");
    const result = timedRelease(s, Number(elapsed));
    if (outcome === "release") {
      assert.equal(result.back, Number(back));
      assert.equal(result.stop, Number(stop));
    } else {
      assert.equal(result.why, outcome);
    }
  });
}

const unit = 390;
const pull = (back) => (back / timedTune.pullPerUnit) * unit;

// press at y 500, pull to `back` in ten steps, then let go at 0.8 s
function stroke(back, level) {
  const s = beginTimed(500, 0, unit, level);
  for (let i = 1; i <= 10; i++) trackTimed(s, 500 + (pull(back) * i) / 10);
  startTimed(s, 0.8);
  return s;
}

test("the pull is the power and letting go starts the sweep at the level's tempo", () => {
  const s = stroke(120, "standard");
  assert.equal(s.phase, "swing");
  assert.ok(Math.abs(s.back - 120) < 1e-9);
  assert.equal(s.swingAt, 0.8);
  assert.ok(Math.abs(timedArm(s, 1.2) - (-120 + 400 * 0.4)) < 1e-9);
  // Easy swings slower; Hard keeps Standard's tempo (its targets are the engine's)
  assert.equal(stroke(120, "easy").sweep, timedTune.sweep.easy);
  assert.ok(timedTune.sweep.easy < 400);
  assert.equal(stroke(120, "hard").sweep, 400);
  assert.equal(stroke(120, undefined).sweep, 400);
});

test("easing the pull back lowers the power; a short pull starts nothing", () => {
  const s = beginTimed(500, 0, unit);
  trackTimed(s, 500 + pull(130));
  trackTimed(s, 500 + pull(110));
  assert.ok(Math.abs(s.back - 110) < 1e-9);
  const short = beginTimed(500, 0, unit);
  trackTimed(short, 500 + pull(10));
  assert.equal(startTimed(short, 1), false);
  assert.deepEqual(timedRelease(short, 2), { why: "pull" });
});

test("the tap's moment is the release; too late lets the throw down", () => {
  const s = stroke(120, "standard");
  const r = timedRelease(s, 1.2);
  assert.ok(Math.abs(r.stop - 40) < 1e-9);
  assert.equal(r.back, s.back);
  const off = timedOff(s, r.stop, { releaseLo: 30, releaseHi: 40 });
  assert.ok(Math.abs(off - 12.5) < 1e-9, "5 degrees late at 400 a second");
  assert.deepEqual(timedRelease(s, 2.8), { why: "late" });
  assert.deepEqual(timedRelease(s, 0.9), { why: "early" });
});

test("only the opening sample identifies a generated sweep", () => {
  const samples = timedSamples({ back: 120, stop: 60 });
  assert.equal(samples[0].timed, true);
  assert.equal(samples.filter((s) => s.timed).length, 1);
});

test("3.2 takes the samples unchanged: EARLY pulls right, LATE pulls left, ON TIME straight", async () => {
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
  assert.equal(on.release, "ON TIME");
  assert.equal(on.side, "STRAIGHT");
  assert.equal(on.steady, "STEADY");
  const early = verdict(-20);
  assert.equal(early.release, "EARLY");
  assert.equal(early.side, "PULLED RIGHT");
  const late = verdict(20);
  assert.equal(late.release, "LATE");
  assert.equal(late.side, "PULLED LEFT");
});

// A shared pitch checks every throw move by move (engine 1.5's applyFrom, check):
// the timed throw's samples are an honest touch swing, so another member's engine
// takes the release it makes, on time, early or late, short or full.
test("another member's live check takes a timed throw", async () => {
  const { engine: thrower } = await import("../net/room-engine.mjs");
  const { ENGINE, lineup, matchOptions, announce } =
    await import("../../src/net/lobby.js");
  const checker = await Engine.create({ sources: bundleLua() });
  const me = announce([ENGINE]);
  const members = [
    { id: "anna", connected: true, me },
    { id: "bo", connected: true, me },
  ];
  const doc = { v: 1, teams: { A: ["anna"], B: ["bo"] } };
  const opts = matchOptions(
    doc,
    lineup(doc, members),
    { seed: 11, start: { year: 2026, month: 12, day: 4, hour: 12, min: 0 } },
    ENGINE,
  );
  for (const off of [-40, 0, 40]) {
    for (const share of [0, 1]) {
      thrower.newMatch(opts);
      const snap = thrower.snapshot();
      thrower.setControl({ sides: ["A"], cpu: false });
      const plan = thrower.frame({ dt: 1 / 60 }).aim.plan;
      const back = plan.powerLo + (plan.powerHi - plan.powerLo) * share;
      let out = thrower.frame({
        dt: 1 / 60,
        touch: timedSamples({ back, stop: plan.release + off }),
      });
      for (let i = 0; i < 200 && !out.action; i++)
        out = thrower.frame({ dt: 1 / 60 });
      assert.ok(out.action, `a throw at ${off}, ${share}`);
      checker.restore(snap);
      const r = checker.applyFrom({
        a: out.action,
        from: "anna",
        ctx: { host: "anna" },
        check: true,
      });
      assert.equal(
        r.ok,
        true,
        `checked at ${off}, ${share}: ${JSON.stringify(r)}`,
      );
    }
  }
});
