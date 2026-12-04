// The watch cameras (a trial, ?cam=; src/game/watch-cam.js): pure functions of the
// recording and the time shown, standing in only where there is a track to follow.
import { test } from "node:test";
import assert from "node:assert/strict";
import { MODES, watchCamera } from "../../src/game/watch-cam.js";

// A baton thrown toward x = 1, y = 3.5 in the viewer's frame, hitting at 0.5 s; the
// engine's showAt stands in as `sample` (the projectile in the viewer's frame).
function recording() {
  return {
    duration: 1,
    projectile: { id: "baton1", kind: "baton" },
    landing: { x: 1, y: 3.5, T: 0.5 },
    timeline: { firstHit: { t: 0.5, x: 1, y: 3.5, z: 0.1 } },
  };
}
const sample = (t) => {
  const k = Math.min(1, t / 0.5);
  return [k, 7.7 - 4.2 * k, 1 + 2 * k * (1 - k)];
};

test("each mode gives a level camera of the renderer's shape", () => {
  for (const m of MODES) {
    const c = watchCamera(m, recording(), 0.3, 1280, 768, {}, sample);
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
    const a = watchCamera(m, recording(), 0.42, 900, 600, {}, sample);
    watchCamera(m, recording(), 0.1, 900, 600, {}, sample);
    const b = watchCamera(m, recording(), 0.42, 900, 600, {}, sample);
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
  const c = watchCamera("near", recording(), 1, 1280, 768, {}, sample);
  // the look point (lx, ly) near the hit in the viewer's frame
  assert.ok(
    Math.abs(c.lx - 1) < 0.6 && Math.abs(c.ly - 3.5) < 0.6,
    `${c.lx} ${c.ly}`,
  );
});

test("the director cuts at most once, a moment before the strike, the same way every time", () => {
  const modesAt = (rec) =>
    [0.05, 0.2, 0.27, 0.3, 0.6, 0.9].map((t) =>
      JSON.stringify(watchCamera("tv", rec, t, 900, 600, {}, sample)),
    );
  for (let i = 0; i < 12; i++) {
    const rec = { ...recording(), launch: { speed: 8 + i * 0.37, loft: 9 } };
    const a = modesAt(rec);
    assert.deepEqual(a, modesAt({ ...rec }), "the same cut on a replay");
    for (let j = 0; j < a.length; j++) {
      const t = [0.05, 0.2, 0.27, 0.3, 0.6, 0.9][j];
      const shown = JSON.parse(a[j]);
      const one = MODES.filter((m) => m !== "tv").some(
        (m) =>
          JSON.stringify(watchCamera(m, rec, t, 900, 600, {}, sample)) ===
          JSON.stringify(shown),
      );
      assert.ok(one, `throw ${i} at ${t}: one of the three cameras`);
    }
  }
});
