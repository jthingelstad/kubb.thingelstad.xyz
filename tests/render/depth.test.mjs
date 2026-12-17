// The depth order of pieces (src/render/world.js frontOf and depthOrder):
// pieces in a line, a kubb lying against a standing one, a baton across a
// kubb, and every overlapping pair of a real crowded field turn.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createCanvas } from "@napi-rs/canvas";
import {
  solid,
  frontOf,
  depthOrder,
  drawLensWood,
} from "../../src/render/world.js";
import { lensCamera } from "../../src/render/aim-lens.js";
import { project } from "../../src/render/camera.js";

// A camera in the core's table shape looking from (px, py, pz) at (tx, ty, tz).
function lookAt(px, py, pz, tx, ty, tz, f = 400) {
  let fx = tx - px,
    fy = ty - py,
    fz = tz - pz;
  const l = Math.hypot(fx, fy, fz);
  fx /= l;
  fy /= l;
  fz /= l;
  // right = forward x up(z), up = right x forward
  let rx = fy,
    ry = -fx,
    rz = 0;
  const rl = Math.hypot(rx, ry);
  rx /= rl;
  ry /= rl;
  const ux = ry * fz - rz * fy,
    uy = rz * fx - rx * fz,
    uz = rx * fy - ry * fx;
  return {
    px,
    py,
    pz,
    fx,
    fy,
    fz,
    rx,
    ry,
    rz,
    ux,
    uy,
    uz,
    f,
    cx: 200,
    cy: 120,
    lx: 0,
    ly: 0,
    lz: 0,
  };
}

// Quaternions: standing (identity); lying with the long axis along y (a
// quarter turn about x); lying along x (a quarter turn about y).
const STAND = { qw: 1, qx: 0, qy: 0, qz: 0 };
const ALONG_Y = { qw: Math.SQRT1_2, qx: Math.SQRT1_2, qy: 0, qz: 0 };
const ALONG_X = { qw: Math.SQRT1_2, qx: 0, qy: Math.SQRT1_2, qz: 0 };

const behind = lookAt(0, -1, 1.6, 0, 4.5, 0); // the thrower's side
const beyond = lookAt(0.2, 10, 1.4, 0, 4.5, 0); // the far side, looking back
const above = lookAt(0.05, 4.4, 2.5, 0, 5, 0); // nearly straight down

const kubb = (x, y, pose = STAND, z = 0.075) => ({
  id: `k${x},${y}`,
  kind: "kubb",
  x,
  y,
  z,
  ...pose,
});

// +1: b in front of a (a is drawn first)
const order = (a, b, cam) => frontOf(solid(a, cam), solid(b, cam), cam);

test("two kubbs in a line: the nearer is in front, from either end", () => {
  const near = kubb(0, 4),
    far = kubb(0, 5);
  assert.equal(order(far, near, behind), 1);
  assert.equal(order(near, far, behind), -1);
  assert.equal(order(far, near, beyond), -1);
  assert.equal(order(near, far, beyond), 1);
});

test("a kubb lying against a standing one", () => {
  const standing = kubb(0, 5);
  // lying along y, touching the standing kubb's near face
  const front = kubb(0, 5 - 0.035 - 0.075, ALONG_Y, 0.035);
  // and one touching its far face
  const back = kubb(0, 5 + 0.035 + 0.075, ALONG_Y, 0.035);
  assert.equal(order(standing, front, behind), 1, "the near one lies in front");
  assert.equal(order(standing, back, behind), -1, "the far one lies behind");
  assert.equal(
    order(standing, back, beyond),
    1,
    "seen from the far side, it is in front",
  );
  // and seen nearly straight down
  assert.equal(order(standing, front, above), 1);
});

test("a baton lying across a kubb is drawn over it", () => {
  const k = kubb(0, 5, ALONG_X, 0.035);
  const baton = {
    id: "b",
    kind: "baton",
    x: 0,
    y: 5,
    z: 0.07 + 0.022,
    ...ALONG_Y,
  };
  for (const cam of [behind, beyond, above]) {
    assert.equal(order(k, baton, cam), 1);
    assert.equal(order(baton, k, cam), -1);
  }
});

test("depthOrder agrees with frontOf for every overlapping pair of a real turn", () => {
  for (const name of ["field-impact", "king-impact", "field-turn"]) {
    const f = JSON.parse(
      fs.readFileSync(
        new URL(`../../dev/fixtures/${name}.json`, import.meta.url),
      ),
    );
    const cam = f.camera;
    const solids = f.scene.items
      .map((it) => solid(it, cam))
      .filter((s) =>
        [...Array(8).keys()].every((k) =>
          project(cam, s.W[3 * k], s.W[3 * k + 1], s.W[3 * k + 2]),
        ),
      );
    const boxes = solids.map((s) => {
      let x0 = Infinity,
        y0 = Infinity,
        x1 = -Infinity,
        y1 = -Infinity;
      for (let k = 0; k < 8; k++) {
        const [x, y] = project(cam, s.W[3 * k], s.W[3 * k + 1], s.W[3 * k + 2]);
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y);
      }
      return [x0, y0, x1, y1];
    });
    const out = depthOrder(solids, cam, boxes);
    assert.deepEqual(
      [...out].sort((a, b) => a - b),
      [...solids.keys()],
      `${name}: a permutation`,
    );
    const at = new Array(out.length);
    out.forEach((i, r) => (at[i] = r));
    let pairs = 0;
    for (let i = 0; i < solids.length; i++)
      for (let j = i + 1; j < solids.length; j++) {
        const A = boxes[i],
          B = boxes[j];
        if (A[2] < B[0] || B[2] < A[0] || A[3] < B[1] || B[3] < A[1]) continue;
        pairs++;
        const f = frontOf(solids[i], solids[j], cam);
        assert.equal(
          f > 0 ? at[i] < at[j] : at[j] < at[i],
          true,
          `${name}: ${solids[i].item.id} and ${solids[j].item.id}`,
        );
      }
    assert.ok(pairs > 0, `${name}: some pieces overlap on screen`);
  }
});

test("piece geometry follows the instance and the pose without altering older replays", () => {
  const p = { kind: "kubb", x: 1, y: 2, z: 3, qw: 0, qx: 1, qy: 0, qz: 0 };
  const outline = [
    [0.02, 0.01, 0.08],
    [-0.02, 0.01, -0.08],
  ];
  const s = solid(p, null, 1, { w: 0.08, h: 0.16, outline });
  assert.deepEqual(s.h, [0.04, 0.04, 0.08]);
  assert.deepEqual([...s.outline], [1.02, 1.99, 2.92, 0.98, 1.99, 3.08]);
  assert.deepEqual(solid(p).h, [0.035, 0.035, 0.075]);
  assert.equal(solid(p).outline, undefined);
});

test("the King's recessed crown is opaque across all four corners", () => {
  const r = 100;
  const king = { id: "king", kind: "king", x: 0, y: 4, z: 0.15, ...STAND };
  const cam = lensCamera({ r, axes: { x: 1, y: 0 } }, king);
  const outline = [-0.15, 0.15].flatMap((z) =>
    [-0.045, 0.045].flatMap((x) => [-0.045, 0.045].map((y) => [x, y, z])),
  );
  const profile = {
    w: 0.09,
    h: 0.3,
    crownDepth: 0.022,
    crownProfile: [
      [0, 0],
      [0.25, 1],
      [0.5, 0],
      [0.75, 1],
      [1, 0],
    ],
    outline,
  };
  for (const geometry of [undefined, { king: profile }]) {
    const ctx = createCanvas(2 * r, 2 * r).getContext("2d");
    ctx.translate(r, r);
    drawLensWood(ctx, cam, r, [king], "classic", geometry);
    // Look inside the walls where the grass would show through a missing floor.
    for (const dx of [-0.02, 0.02]) {
      for (const dy of [-0.02, 0.02]) {
        const [x, y] = project(
          cam,
          dx,
          king.y + dy,
          profile.h - profile.crownDepth,
        );
        assert.equal(ctx.getImageData(r + x, r + y, 1, 1).data[3], 255);
      }
    }
  }
});

test("ink stays inside the loaded profile and leaves a 6 mm gap visible", () => {
  const r = 75,
    scale = 3;
  const cam = lensCamera({ r, axes: { x: 1, y: 0 } }, { x: 0, y: 4 });
  const outline = [-0.075, 0.075].flatMap((z) => [
    [-0.035, -0.035, z],
    [0.035, -0.035, z],
    [0.035, 0.035, z],
    [-0.035, 0.035, z],
  ]);
  const geometry = { kubb: { w: 0.07, h: 0.15, outline } };
  // Sample across the top faces, clear of both ground shadows.
  for (const [pose, z, y] of [
    [STAND, 0.075, -22],
    [ALONG_Y, 0.035, -28],
  ]) {
    const canvas = createCanvas(2 * r * scale, 2 * r * scale);
    const ctx = canvas.getContext("2d");
    ctx.scale(scale, scale);
    ctx.translate(r, r);
    const pair = [-0.038, 0.038].map((x) => kubb(x, 4, pose, z));
    drawLensWood(ctx, cam, r, pair, "classic", geometry);
    const alpha = (x) =>
      ctx.getImageData((r + x) * scale, (r + y) * scale, 1, 1).data[3];
    assert.equal(alpha(-5), 255);
    assert.equal(alpha(0), 0);
    assert.equal(alpha(5), 255);
  }
});
