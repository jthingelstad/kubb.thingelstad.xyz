import { test } from "node:test";
import assert from "node:assert/strict";
import { aimScale, aimAxes, lensPlace } from "../../src/game/precision.js";
import { blockerPoint, lensCamera } from "../../src/render/aim-lens.js";
import { project, projectView } from "../../src/render/camera.js";
import { visibleWoodAt } from "../../src/render/world.js";
import { Game } from "../../src/game/game.js";
import { pitchCamera } from "../../src/game/pitch-view.js";
import { lookAt } from "../../src/game/scenes.js";

test("a baton tap picks the visible face in a tight row, without moving a drag on lift", () => {
  const row = Array.from({ length: 5 }, (_, i) => ({
    id: "k" + (i + 1),
    kind: "kubb",
    x: 1.32,
    y: 4.15 + i * 0.08,
    z: 0.075,
  }));
  const phone = lookAt([1.32, 0.15, 3.4], [1.32, 6.15, 0], 712, 200, 40);
  for (const camera of [phone, pitchCamera(800, 600)]) {
    const game = Object.create(Game.prototype);
    const calls = [];
    Object.assign(game, {
      W: 800,
      H: 600,
      fit: { k: 1.7, ox: 52, oy: 40 },
      phone: true,
      items: row.slice().reverse(),
      freeCam: { up: () => false },
      out: { aim: { projectile: "baton", forwardY: 3.15 }, camera },
      engine: {
        setTarget: (...args) => {
          calls.push(args);
        },
      },
    });
    const [x, y] = projectView(game.view, camera, 1.32, 4.115, 0.075);
    const ground = game.ground(x, y);
    assert.ok(ground.y > 4.19, "the ground ray would select a rear Kubb");
    function lift(kind, moved = false) {
      game.ptr = { id: 1, x, y, kind, moved, axes: { x: 1, y: 0 } };
      game.up({ pointerId: 1 }, false);
    }
    lift("tap");
    lift("target");
    assert.deepEqual(calls, [
      [1.32, 4.15, true],
      [1.32, 4.15, true],
    ]);
    lift("target", true);
    assert.equal(calls.length, 2);
    for (const k of row) {
      const top = projectView(game.view, camera, k.x, k.y, 0.15);
      assert.equal(
        visibleWoodAt(game.view, camera, game.items, null, ...top),
        k,
      );
    }
    game.items = [];
    lift("tap");
    assert.deepEqual(calls.at(-1), [ground.x, ground.y, true]);
    game.items = row;
    game.out.aim.forwardY = row[0].y;
    assert.deepEqual(game.tapPoint(x, y), ground);
    game.out.aim.forwardY = 3.15;
    row[0].toppled = true;
    assert.deepEqual(game.tapPoint(x, y), ground);
    row[0].toppled = false;
    game.out.aim.projectile = "kubb";
    lift("tap");
    assert.deepEqual(calls.at(-1), [ground.x, ground.y, true]);
  }
});

test("tapping a cut corner uses the loaded profile instead of the legacy box", () => {
  const camera = lookAt([0, 3, 0.075], [0, 4, 0.075]);
  const view = { width: 400, height: 240 };
  const p = { kind: "kubb", x: 0, y: 4, z: 0.075 };
  const outline = [-0.035, 0.035].flatMap((y) => [
    [-0.035, y, 0],
    [0, y, 0.075],
    [0.035, y, 0],
    [0, y, -0.075],
  ]);
  const geometry = { kubb: { w: 0.07, h: 0.15, outline } };
  const at = (profile, x, z) =>
    visibleWoodAt(
      view,
      camera,
      [p],
      profile,
      ...projectView(view, camera, x, 4, z),
    );
  assert.equal(at(null, 0.03, 0.14), p);
  assert.equal(at(geometry, 0.03, 0.14), undefined);
  assert.equal(at(geometry, 0, 0.075), p);
});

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
  // A Kubb standing on its other end still gets the slow drag.
  Object.assign(items[0], { toppled: false, qx: 1, qy: 0, qz: 0, qw: 0 });
  assert.equal(aimScale(items, m, 0), 0.002);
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

test("angled lens centres the ground point and leaves the back row visible", () => {
  const marker = { x: 1.24, y: 4.26 };
  for (const axes of [
    { x: 1, y: 0 },
    { x: -1, y: 0 },
    { x: 0.6, y: 0.8 },
  ]) {
    const r = 75,
      cam = lensCamera({ r, axes }, marker);
    const at = (x, y, z) =>
      project(
        cam,
        marker.x + x * axes.x - y * axes.y,
        marker.y + x * axes.y + y * axes.x,
        z,
      );
    const [x, y] = at(0, 0, 0);
    assert.ok(Math.hypot(x, y) < 1e-9);
    assert.ok(at(0, 0, 0.15)[1] < -20, "visible upright face");
    assert.ok(
      at(0, 0.085, 0.15)[1] < at(0, 0, 0.15)[1],
      "rear tops are higher",
    );
    for (const offset of [-0.075, 0.115]) {
      const [u, v] = at(offset, 0.12, 0.15);
      assert.ok(Math.hypot(u, v) < r, "far corner inside the rim");
    }
    assert.ok(at(0, -0.1, 0)[1] > 0, "near edge below the crosshair");
  }
});

test("fallen wood is marked in the lane, clear of the reticle and inside the lens", () => {
  const marker = { x: 1, y: 4.6 };
  const cam = lensCamera({ axes: { x: 1, y: 0 }, r: 75 }, marker);
  assert.equal(blockerPoint(cam, marker, 75), null);
  for (const delta of [0.01, 0.14, 0.55]) {
    marker.blocker = { id: "b2", x: 1, y: marker.y - delta, z: 0.035 };
    const [x, y] = blockerPoint(cam, marker, 75);
    assert.ok(Math.abs(x) < 1e-8 && y >= 27 - 1e-8 && y <= 61 + 1e-8);
    if (delta === 0.14) assert.ok(y > 27 && y < 61);
  }
});
