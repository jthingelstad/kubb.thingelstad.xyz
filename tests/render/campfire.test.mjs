import assert from "node:assert/strict";
import { test } from "node:test";
import { createCanvas } from "@napi-rs/canvas";
import { Stage } from "../../src/render/scenes.js";
import { setSpriteMaker } from "../../src/render/glow.js";
import { lookAt } from "../../src/game/scenes.js";
import { campfire, fireShadow } from "../../src/render/campfire.js";
import { terrainView } from "../../src/render/terrain.js";

test("both players see the same flame and intercept the same sloping floor", () => {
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
  const light = campfire("A", a, 0.3).light,
    turned = campfire("B", b, 0.3).light;
  const mirror = ([x, y, z]) => [-x, 8 - y, z];
  assert.ok(turned.every((v, i) => Math.abs(v - mirror(light)[i]) < 1e-12));
  const goal = [1.25, 7, a.height(1.25, 7)];
  const corner = goal.map((p, i) => light[i] + 0.84 * (p - light[i]));
  const hit = fireShadow(...corner, light, a),
    reverse = fireShadow(...mirror(corner), turned, b);
  assert.ok(Math.hypot(hit[0] - goal[0], hit[1] - goal[1]) < 0.002);
  assert.ok(Math.hypot(hit[0] + reverse[0], hit[1] + reverse[1] - 8) < 1e-9);
  const flat = campfire("B", null, 0);
  assert.deepEqual(flat.light, [3.8, 4, 0.85]);
  assert.deepEqual(fireShadow(0, 4, 0, flat.light, null), [0, 4]);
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
