// The watch cameras (a trial, ?cam=; src/game/watch-cam.js): pure functions of the
// recording and the time shown, standing in only where there is a track to follow.
import { test } from "node:test";
import assert from "node:assert/strict";
import { MODES, watchCamera } from "../../src/game/watch-cam.js";

// A baton thrown from the thrower's baseline (their frame) to x = -1, y = 4.5 there,
// i.e. x = 1, y = 3.5 in the viewer's, hitting at 0.5 s.
function recording() {
  const K = 1e5,
    dt = 1 / 60,
    poses = [];
  for (let i = 0; i < 60; i++) {
    const t = i * dt;
    const k = Math.min(1, t / 0.5);
    poses.push(
      Math.round(-k * K),
      Math.round((0.3 + 4.2 * k) * K),
      Math.round((1 + 2 * k * (1 - k)) * K),
      K,
      0,
      0,
      0,
    );
  }
  return {
    frameDt: dt,
    duration: 1,
    poseScale: K,
    projectile: { id: "baton1", kind: "baton" },
    items: [{ id: "baton1", kind: "baton", x: 0, y: 0.3, z: 1 }],
    bodies: [{ id: "baton1", start: 0, frames: 60, poses, thrown: true }],
    launch: { x: 0, y: 0 },
    landing: { x: 1, y: 3.5, T: 0.5 },
    timeline: { firstHit: { t: 0.5, x: 1, y: 3.5, z: 0.1 } },
  };
}

test("each mode gives a level camera of the renderer's shape", () => {
  for (const m of MODES) {
    const c = watchCamera(m, recording(), 0.3, 1280, 768);
    assert.ok(c, m);
    assert.equal(c.kind, "watch");
    for (const k of ["px", "py", "pz", "fx", "fy", "fz", "f", "cx", "cy"])
      assert.ok(Number.isFinite(c[k]), `${m} ${k}`);
    assert.equal(c.rz, 0, "the horizon level");
    assert.ok(c.pz > 0.3, "above the grass");
  }
});

test("a pure function of the time shown", () => {
  for (const m of MODES) {
    const a = watchCamera(m, recording(), 0.42, 900, 600);
    watchCamera(m, recording(), 0.1, 900, 600);
    const b = watchCamera(m, recording(), 0.42, 900, 600);
    assert.deepEqual(a, b, m);
  }
});

test("the engine's camera stays where there is nothing to follow", () => {
  assert.equal(watchCamera("off", recording(), 0.2, 900, 600), null);
  assert.equal(
    watchCamera("side", { kind: "togo", bodies: [] }, 0.2, 900, 600),
    null,
  );
  assert.equal(watchCamera("near", { timeline: {} }, 0.2, 900, 600), null);
});

test("after the hit the look settles on where it struck", () => {
  const c = watchCamera("near", recording(), 1, 1280, 768);
  // the look point (lx, ly) near the hit in the viewer's frame
  assert.ok(
    Math.abs(c.lx - 1) < 0.6 && Math.abs(c.ly - 3.5) < 0.6,
    `${c.lx} ${c.ly}`,
  );
});
