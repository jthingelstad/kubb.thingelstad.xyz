import assert from "node:assert/strict";
import { test } from "node:test";
import { createCanvas } from "@napi-rs/canvas";
import { Stage } from "../../src/render/scenes.js";
import { setSpriteMaker } from "../../src/render/glow.js";
import { lookAt } from "../../src/game/scenes.js";
import { campfire } from "../../src/render/campfire.js";
import { terrainView } from "../../src/render/terrain.js";

test("the fire lights nothing that moves: its light is fixed, and both ends see it mirrored", () => {
  const pitch = {
    flat: false,
    x0: -5,
    y0: -1,
    nx: 2,
    ny: 2,
    step: 10,
    h: [-80, 120, 60, -20],
    bottom: -80,
    hard: [0, 0, 0, 0],
    thick: [0, 0, 0, 0],
    slopeX: [0, 0, 0, 0],
    slopeY: [0, 0, 0, 0],
  };
  const a = terrainView(pitch, "A"),
    b = terrainView(pitch, "B");
  const mirror = ([x, y, z]) => [-x, 8 - y, z];
  // the same light at every moment (Jamie 2026-12-04: the fire is decoration)
  for (const t of [0, 0.3, 1.7, 12.25]) {
    assert.deepEqual(campfire("A", a, t).light, campfire("A", a, 0).light);
    assert.deepEqual(campfire("B", null, t).light, [3.8, 4, 0.85]);
  }
  const light = campfire("A", a, 0.3).light,
    turned = campfire("B", b, 0.3).light;
  assert.ok(turned.every((v, i) => Math.abs(v - mirror(light)[i]) < 1e-12));
  // only the flame's tip moves
  assert.notDeepEqual(campfire("A", null, 0).tip, campfire("A", null, 0.3).tip);
});

test("a kubb by the fire casts the night's shadow, the same at every moment", () => {
  setSpriteMaker(createCanvas);
  const stage = new Stage({ reduced: false });
  stage.use("night");
  const size = { width: 400, height: 240 };
  const cam = lookAt([-1, -3, 2.2], [-2.6, 4, 0.1], 300);
  const ctx = createCanvas(size.width, size.height).getContext("2d");
  const kubb = {
    kind: "kubb",
    x: -2.6,
    y: 4,
    z: 0.15,
    hx: 0.035,
    hy: 0.035,
    hz: 0.15,
    qw: 1,
    qx: 0,
    qy: 0,
    qz: 0,
  };
  function shadow(time) {
    stage.draw(
      ctx,
      size,
      cam,
      {
        surface: "grass",
        set: "classic",
        items: [kubb],
        pitch: { flat: true, obstacles: [] },
      },
      time,
    );
    // the lower half, away from the flame: the ground, the kubb and its shadow
    return ctx.getImageData(0, size.height / 2, size.width, size.height / 2)
      .data;
  }
  const first = shadow(0);
  for (const t of [0.4, 1.1])
    assert.ok(Buffer.from(shadow(t)).equals(Buffer.from(first)));
});

test("the flame stays steady with reduced motion and nearby wood occludes it", () => {
  setSpriteMaker(createCanvas);
  const stage = new Stage({ reduced: true });
  stage.use("night");
  const size = { width: 400, height: 240 };
  const cam = lookAt([-3.8, -2, 1.2], [-3.8, 4, 0.45], 300);
  const ctx = createCanvas(size.width, size.height).getContext("2d");
  function core(time, obstacles = []) {
    stage.draw(
      ctx,
      size,
      cam,
      {
        surface: "grass",
        set: "classic",
        items: [],
        pitch: { flat: true, obstacles },
      },
      time,
    );
    const pixels = ctx.getImageData(0, 0, size.width, size.height).data;
    const mask = [];
    for (let i = 0; i < pixels.length; i += 4)
      if (pixels[i] === 255 && pixels[i + 1] === 231 && pixels[i + 2] === 161)
        mask.push(i);
    return mask;
  }
  const visible = core(0);
  assert.ok(visible.length > 10);
  assert.deepEqual(core(0.6), visible);
  assert.deepEqual(
    core(0, [
      { kind: "board", x: -3.8, y: 2, z: 0.8, hx: 0.6, hy: 0.05, hz: 0.8 },
    ]),
    [],
  );
});
