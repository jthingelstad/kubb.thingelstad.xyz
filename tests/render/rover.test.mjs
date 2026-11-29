import { test } from "node:test";
import assert from "node:assert/strict";
import { createCanvas } from "@napi-rs/canvas";
import { lookAt } from "../../src/game/scenes.js";
import { makeMars, roverSubject } from "../../src/render/mars.js";
import { playbackProjectileIds } from "../../src/render/scenes.js";

const items = [
  { id: "first", kind: "baton", x: -1, y: 6, z: 0.025 },
  { id: "king", kind: "king", x: 0, y: 4, z: 0.2 },
  { id: "drill", kind: "kubb", x: 2, y: 3, z: 3 },
  { id: "fresh", kind: "baton", x: 1, y: 1, z: 2 },
];

test("the shown frame identifies partial flights and takes precedence over a recording", () => {
  const rec = { projectile: { id: "drill" } };
  assert.deepEqual(playbackProjectileIds({ projectileIds: ["fresh"] }, rec), [
    "fresh",
  ]);
  assert.deepEqual(playbackProjectileIds({ projectileIds: [] }, rec), []);
  const ids = playbackProjectileIds({}, rec);
  assert.deepEqual(roverSubject(items, ids, 0.13, false), [2, 3, 3]);
  assert.deepEqual(roverSubject(items, ids, 0.13, true), [0, 4, 0.13]);
  assert.deepEqual(roverSubject(items, [], 0.13, false), [0, 4, 0.13]);
});

test("an opening follows the midpoint of the recorded pair, in the frame shown", () => {
  const ids = playbackProjectileIds(
    {},
    {
      projectile: { id: "togo" },
      projectiles: { A: { id: "first" }, B: { id: "fresh" } },
    },
  );
  assert.deepEqual(roverSubject(items, ids, 0, false), [0, 3.5, 1.0125]);
  assert.deepEqual(
    roverSubject(
      items.map((p) => ({ ...p, x: -p.x, y: 8 - p.y })),
      ids,
      0,
      false,
    ),
    [0, 4.5, 1.0125],
  );
});

function drawRover(camera, frame, subjects, ids, reduced = false) {
  const c = createCanvas(400, 240);
  makeMars({ reduced }).scenery(
    c.getContext("2d"),
    camera,
    1,
    { left: 0, right: 400, top: 0, bottom: 240 },
    null,
    { pitchFrame: frame, items: subjects, projectileIds: ids },
  );
  return Buffer.from(c.data());
}

test("a sideline camera sees the same rover from either frame; the housing elevates and parks under Reduce Motion", () => {
  const eye = [-1, 3.4, 2],
    target = [-4.35, 7.4, 0.8],
    turn = ([x, y, z]) => [-x, 8 - y, z];
  const a = lookAt(eye, target, 325),
    b = lookAt(turn(eye), turn(target), 325);
  const high = drawRover(a, "A", items, ["drill"]);
  const lowered = items.map((p) => ({ ...p, z: 0 }));
  assert.ok(high.some(Boolean));
  assert.notDeepEqual(high, drawRover(a, "A", lowered, ["drill"]));
  assert.deepEqual(
    drawRover(a, "A", items, [], false),
    drawRover(a, "A", items, ["drill"], true),
  );
  assert.deepEqual(
    high,
    drawRover(
      b,
      "B",
      items.map((p) => ({ ...p, x: -p.x, y: 8 - p.y })),
      ["drill"],
    ),
  );
});
