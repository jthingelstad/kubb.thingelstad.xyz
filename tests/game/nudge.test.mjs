// The throw's nudge (src/game/nudge.js): when the ghost of the one throw starts and
// stops (the ghost itself: render/throw-hud.js, tests/game/nudge-client.test.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { NudgeTrigger, tune } from "../../src/game/nudge.js";

// Run the trigger for s seconds in 1/60 s steps; true if it showed at the end.
function run(n, s, eligible = true) {
  let r;
  for (let i = 0; i < Math.round(s * 60); i++) r = n.step(1 / 60, eligible);
  return r.show && n.showing;
}

test("a new device is nudged after 8 s in the aim without touching the meter", () => {
  const n = new NudgeTrigger();
  n.aimBegan();
  assert.equal(run(n, tune.wait - 0.1), false);
  assert.equal(run(n, 0.2), true);
});

test("taps on the pitch do not hold off a new device's nudge", () => {
  const n = new NudgeTrigger();
  n.aimBegan();
  for (let i = 0; i < 7; i++) {
    run(n, 1);
    n.input(); // a tap that moves the target
  }
  assert.equal(run(n, 1.1), true);
});

test("the wait runs only while it may show (a card, someone else's turn)", () => {
  const n = new NudgeTrigger();
  n.aimBegan();
  run(n, 5);
  assert.equal(run(n, 20, false), false);
  assert.equal(run(n, 2.9), false);
  assert.equal(run(n, 0.2), true);
});

test("a press on the meter stops it at once and starts the wait again", () => {
  const n = new NudgeTrigger();
  n.aimBegan();
  assert.equal(run(n, tune.wait + 0.1), true);
  n.meterPressed();
  assert.equal(n.showing, false);
  // held: not eligible; the ghost fades out quickly
  const r = n.step(tune.fadeOut / 2, false);
  assert.ok(r.alpha > 0 && r.alpha < 1, "fading");
  assert.equal(n.step(tune.fadeOut, false).show, false, "gone");
  n.pressEnded(false);
  assert.equal(run(n, 1), false);
});

test("two fumbles in a row bring it on a new device without the 8 s", () => {
  const n = new NudgeTrigger();
  n.aimBegan();
  run(n, 1);
  n.meterPressed();
  n.pressEnded(false);
  run(n, 1);
  assert.equal(n.showing, false);
  n.meterPressed();
  n.pressEnded(false);
  assert.equal(run(n, tune.fumbleDelay - 0.05), false);
  assert.equal(run(n, 0.1), true);
});

test("after 3 throws a device is learned: no nudge on the 8 s wait", () => {
  const n = new NudgeTrigger();
  for (let i = 0; i < tune.learnedAt; i++) {
    n.aimBegan();
    n.meterPressed();
    n.pressEnded(true);
  }
  assert.equal(n.learned, true);
  n.aimBegan();
  assert.equal(run(n, tune.wait + 1), false);
});

test("a learned device: two fumbles, then 0.8 s", () => {
  const n = new NudgeTrigger({ throws: 3 });
  n.aimBegan();
  n.meterPressed();
  n.pressEnded(false);
  assert.equal(run(n, 2), false, "one is no nudge");
  n.meterPressed();
  n.pressEnded(false);
  assert.equal(run(n, tune.fumbleDelay - 0.05), false);
  assert.equal(run(n, 0.1), true);
  // a third fumble in a row brings it back as well
  n.meterPressed();
  n.pressEnded(false);
  assert.equal(n.showing, false);
  assert.equal(run(n, tune.fumbleDelay + 0.05), true);
});

test("a learned device: 30 s with no input of any kind", () => {
  const n = new NudgeTrigger({ throws: 5 });
  n.aimBegan();
  run(n, 20);
  n.input();
  assert.equal(run(n, tune.idle - 0.1), false);
  assert.equal(run(n, 0.2), true);
});

test("a throw clears the fumbles", () => {
  const n = new NudgeTrigger({ throws: 3 });
  n.aimBegan();
  n.meterPressed();
  n.pressEnded(false);
  n.meterPressed();
  n.pressEnded(true);
  assert.equal(n.fumbles, 0);
  n.aimBegan();
  n.meterPressed();
  n.pressEnded(false);
  assert.equal(run(n, 2), false);
});

test("the throw count is capped", () => {
  const n = new NudgeTrigger({ throws: tune.learnCap });
  n.meterPressed();
  n.pressEnded(true);
  assert.equal(n.throws, tune.learnCap);
});
