import { test } from "node:test";
import assert from "node:assert/strict";
import { aimScale, aimAxes, lensPlace } from "../../src/game/precision.js";

test("fine aim slows continuously near standing wood, with full travel away from it", () => {
  const items = [{ kind: "kubb", x: 0, y: 4.25 }];
  const m = { x: 0.035, y: 4.25 };
  assert.equal(aimScale(items, m, 80), 0.002);
  assert.equal(aimScale(items, m, 340), 0.01);
  assert.equal(aimScale(items, { ...m, x: 0.27 }, 0), 0.01);
  const speeds = [80, 120, 160, 200, 240, 280, 320, 340].map((v) =>
    aimScale(items, m, v),
  );
  assert.ok(speeds.slice(1).every((v, i) => v > speeds[i]));
  items[0].toppled = true;
  assert.equal(aimScale(items, m, 0), 0.01);
  assert.deepEqual(aimAxes({ rx: 0, ry: -0.9 }), { x: 0, y: -1 });
});
test("lens clears the marker, finger and upper controls on phones and tablets", () => {
  for (const [w, h] of [
    [390, 844],
    [375, 667],
    [1024, 1366],
    [1194, 834],
  ]) {
    const at = { x: w / 2, y: 0.41 * h },
      finger = { x: at.x + 23, y: at.y };
    const { x, y, r } = lensPlace(w, h, at, finger);
    assert.ok(y - r >= Math.min(230, h * 0.3) - 1);
    assert.ok(y + r <= h - 130);
    for (const p of [at, finger])
      assert.ok(Math.hypot(x - p.x, y - p.y) > r + 45);
  }
});

test("lens stays off the controls on either side in landscape", () => {
  for (const x0 of [0, 280]) {
    const pitch = { x0, x1: x0 + 744, y1: 768 };
    const at = { x: x0 === 0 ? 730 : 285, y: 396 };
    const { x, r } = lensPlace(1024, 768, at, at, pitch);
    assert.ok(x - r > pitch.x0 && x + r < pitch.x1);
  }
});
