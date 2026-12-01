import assert from "node:assert/strict";
import { test } from "node:test";
import {
  beginDirect,
  directRelease,
  directSamples,
  NORMAL_FINISH,
  trackDirect,
} from "../../src/game/direct.js";

test("Direct keeps ordered coalesced positions and a distinct endpoint on a tied timestamp", () => {
  const aim = {
    plan: { back: 129 },
    controls: { arc: { min: 15, max: 165, value: 60 } },
  };
  const span = 390;
  const stroke = beginDirect(100, 400, 0.1, span, 844, aim, false);
  trackDirect(stroke, 100, 526, 0.35);

  const finish = 400 - span * NORMAL_FINISH;
  for (let i = 1; i <= 14; i++)
    trackDirect(stroke, 100, 526 + ((finish - 526) * i) / 15, 0.5);
  trackDirect(stroke, 102, finish, 0.5);
  assert.ok(Math.abs(stroke.path.at(-1).y + NORMAL_FINISH) < 1e-10);
  assert.equal(stroke.path.at(-1).x, 2 / span);
  assert.equal(stroke.path.length, 16);
  trackDirect(stroke, 102, finish, 0.5); // repeated on pointerup
  assert.equal(stroke.path.length, 16);

  const plan = directRelease(stroke, 0.5);
  assert.equal(plan.stop, 60);
  assert.ok(plan.back > 129 && plan.back < 130);
  const samples = directSamples(stroke, plan);
  assert.equal(samples.at(-1).phase, "up");
  assert.equal(samples.at(-1).y, -0.1);
  assert.ok(samples.every((p, i) => i === 0 || p.t > samples[i - 1].t));
});
