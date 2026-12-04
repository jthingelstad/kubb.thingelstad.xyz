// The whole pitch in the thrower's view (src/game/pitch-view.js): for every shape of
// canvas the page is played on, the whole pitch and the far kubbs' tops are on the
// canvas, the far baseline is under the header's band, the horizon is in view, and the
// camera depends on the canvas alone.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  isPhone,
  phoneScreen,
  pitchCamera,
  standsInFor,
  tune,
} from "../../src/game/pitch-view.js";
import { projectView, unprojectView } from "../../src/render/camera.js";

const CANVASES = {
  laptop: [1440, 900],
  desktop: [1280, 768],
  phone: [390, 844],
  phoneSide: [844, 390],
  ipad: [1024, 1366],
  ipadSide: [1366, 1024],
  ultrawide: [2560, 1080],
};

for (const [name, [W, H]] of Object.entries(CANVASES)) {
  test(`${name}: the whole pitch and the horizon are on the canvas`, () => {
    const c = pitchCamera(W, H);
    const view = { width: W, height: H };
    const at = (x, y, z = 0) => projectView(view, c, x, y, z);
    for (const x of [-2.5, 2.5])
      for (const y of [0, 8])
        for (const z of [0, tune.kubbTop]) {
          const p = at(x, y, z);
          assert.ok(p, `corner ${x},${y} in front of the camera`);
          assert.ok(
            p[0] >= 0 && p[0] <= W,
            `${name} corner ${x},${y} x ${p[0]}`,
          );
          assert.ok(
            p[1] >= 0 && p[1] <= H,
            `${name} corner ${x},${y} y ${p[1]}`,
          );
        }
    // the far kubbs stand under the header's band
    const far = at(0, 8, tune.kubbTop);
    assert.ok(far[1] >= Math.min(tune.top, H * 0.3) - 1, `far top ${far[1]}`);
    // a level camera: the horizon is the principal row, on the canvas
    assert.equal(c.fz, 0);
    const horizon = at(0, 1e5, 0);
    assert.ok(horizon[1] > 0 && horizon[1] < far[1], `horizon ${horizon[1]}`);
    // the pitch is not a strip: its padded near line to far line takes `depth` of the
    // height between the header's band and the foot
    const deep = at(0, -tune.pad)[1] - at(0, 8 + tune.pad)[1];
    const box = H - Math.min(tune.top, H * 0.3) - tune.bottom;
    assert.ok(deep >= tune.depth * box - 1, `${name} depth ${deep} of ${box}`);
  });
}

test("a tap on the pitch comes back as the ground under it", () => {
  const [W, H] = CANVASES.laptop;
  const c = pitchCamera(W, H);
  const view = { width: W, height: H };
  for (const [x, y] of [
    [-2.4, 7.9],
    [2, 1],
    [0, 4],
  ]) {
    const p = projectView(view, c, x, y, 0);
    const g = unprojectView(view, c, p[0], p[1]);
    assert.ok(Math.abs(g.x - x) < 1e-6 && Math.abs(g.y - y) < 1e-6);
  }
});

test("the camera is the canvas's alone, and kept until the canvas changes", () => {
  const into = {};
  const a = pitchCamera(1280, 768, into);
  const f = a.f;
  assert.equal(pitchCamera(1280, 768, into), a);
  assert.equal(a.f, f);
  pitchCamera(390, 844, into);
  assert.notEqual(into.f, f);
});

test("it stands in for the thrower's own cameras only", () => {
  assert.equal(standsInFor({ f: 900 }), true);
  assert.equal(standsInFor({ f: 900, kind: "end" }), false);
  assert.equal(standsInFor({ f: 900, kind: "raise" }), false);
  assert.equal(standsInFor({ f: 900, kind: "pitch" }), false);
  assert.equal(standsInFor(null), false);
});

// A phone's default is the engine's aim camera (the owner's pick, 2026-12-04): a
// touchscreen whose screen's short side is under 500 CSS px, whichever way it is held.
test("a phone is a touchscreen with a short side under 500 px", () => {
  for (const [w, h] of [
    [320, 568],
    [390, 844],
    [393, 852],
    [430, 932],
    [852, 393],
  ])
    assert.equal(
      isPhone({ coarse: true, width: w, height: h }),
      true,
      `${w}x${h}`,
    );
  // an iPad, a laptop with a touchscreen, a small mouse window
  assert.equal(isPhone({ coarse: true, width: 768, height: 1024 }), false);
  assert.equal(isPhone({ coarse: true, width: 1366, height: 1024 }), false);
  assert.equal(isPhone({ coarse: false, width: 390, height: 844 }), false);
  assert.equal(isPhone({ coarse: true, width: 0, height: 0 }), false);
  // no window (Node): never a phone
  assert.equal(phoneScreen({}), false);
  assert.equal(
    phoneScreen({
      screen: { width: 393, height: 852 },
      matchMedia: () => ({ matches: true }),
    }),
    true,
  );
});
