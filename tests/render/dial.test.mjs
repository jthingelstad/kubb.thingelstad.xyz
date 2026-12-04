// The clock's box (src/render/dial.js): its geometry, the press on it and beside it,
// and where the red zone starts.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  dialGeometry,
  hitTest,
  trackHit,
  overFrom,
  tune,
} from "../../src/render/dial.js";

const close = (a, b, eps = 1e-9) =>
  assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);

test("the dial fits its rect with room for the prompt above", () => {
  for (const rect of [
    { x: 0, y: 0, width: 300, height: 300 },
    { x: 900, y: 420, width: 330, height: 330 },
    { x: 10, y: 600, width: 200, height: 120 },
    { x: 0, y: 0, width: 120, height: 400 },
  ]) {
    const g = dialGeometry(rect);
    assert.ok(
      g.cx - g.r >= rect.x - 1e-9 && g.cx + g.r <= rect.x + rect.width + 1e-9,
      "inside across",
    );
    assert.ok(g.cy + g.r <= rect.y + rect.height + 1e-9, "inside below");
    assert.ok(g.cy - g.r * 1.4 >= rect.y - 1e-9, "room above for the prompt");
    close(g.cx, rect.x + rect.width / 2);
  }
});

test("a press grabs the dial within its slop", () => {
  const g = { cx: 100, cy: 100, r: 40 };
  assert.ok(hitTest(g, 100, 100));
  assert.ok(hitTest(g, 140, 100));
  assert.ok(hitTest(g, 100, 149));
  assert.ok(!hitTest(g, 100, 151));
  assert.ok(!hitTest(g, 0, 0));
});

test("a touch beside the ring is the finger track, out to touchReach", () => {
  const g = { cx: 100, cy: 100, r: 50 };
  // on the ring (and just past it, the grab slop) is the dial as before
  assert.equal(hitTest(g, 100, 100 + 50 * 1.2), true);
  assert.equal(trackHit(g, 100, 100 + 50 * 1.2), false);
  // outside it, beside the ring and beyond it to the reach
  const mid = ((tune.grabSlop + tune.trackOut) / 2) * 50;
  assert.equal(hitTest(g, 100 - mid, 100), false);
  assert.equal(trackHit(g, 100 - mid, 100), true);
  assert.equal(trackHit(g, 100, 100 - 50 * (tune.touchReach - 0.01)), true);
  assert.equal(trackHit(g, 100, 100 + 50 * (tune.touchReach + 0.01)), false);
  assert.ok(tune.trackOut > tune.grabSlop && tune.touchReach > tune.trackOut);
});

test("the red zone starts past the power target: red never covers the band", () => {
  // a usual throw: the band ends short of 11 o'clock, the red starts there
  assert.equal(overFrom({ overDeg: 150, powerLo: 112, powerHi: 128 }), 150);
  // a long throw (the far baseline from 8 m): the band reaches past 150,
  // so the red starts where the engine's overpower cost does, at powerHi
  assert.equal(overFrom({ overDeg: 150, powerLo: 148, powerHi: 164 }), 164);
  // no target yet: the fixed zone
  assert.equal(overFrom({ overDeg: 150 }), 150);
  // no red zone at all
  assert.equal(overFrom({ powerHi: 164 }), null);
});
