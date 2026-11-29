import assert from "node:assert/strict";
import { test } from "node:test";
import {
  detailContours,
  terrainDetails,
} from "../../src/render/terrain-detail.js";
import { terrainView } from "../../src/render/terrain.js";

test("a fine rectangle refines only cells where its exterior transition has positive weight", () => {
  const coarse = Array(12).fill(0),
    pitch = {
      x0: 0,
      y0: 0,
      nx: 4,
      ny: 3,
      step: 0.5,
      h: coarse,
      slopeX: coarse,
      slopeY: coarse,
      hard: coarse,
      thick: coarse,
      detail: [
        {
          x0: 0.25,
          y0: 0.25,
          nx: 2,
          ny: 2,
          step: 0.125,
          h: [-10, -10, -10, -10],
          slopeX: [0, 0, 0, 0],
          slopeY: [0, 0, 0, 0],
        },
      ],
    };
  const fine = terrainDetails(pitch),
    t = terrainView(pitch);
  assert.ok(fine.cell(0, 0));
  assert.equal(fine.cell(1, 0), undefined);
  assert.equal(fine.cell(0, 1), undefined);
  assert.equal(t.height(0.375, 0.375), -0.01);
  assert.equal(t.height(0.4375, 0.375), -0.005);
  assert.equal(t.height(0.5, 0.375), 0);
});

test("fine contour boundaries preserve winding around holes, touching corners and disjoint islands", () => {
  const first = 200000,
    width = 7,
    height = 5;
  const levelAt = (x, y) =>
    Number(
      (x < 3 && y < 3 && !(x === 1 && y === 1)) ||
        (x === 3 && y === 3) ||
        (x === 5 && y === 1),
    );
  const cells = [];
  for (let y = 0; y < height - 1; y++)
    for (let x = 0; x < width - 1; x++) {
      const a = first + y * width + x,
        level = levelAt(x, y);
      cells.push(
        { level, corners: [a, a + 1, a + width + 1] },
        { level, corners: [a, a + width + 1, a + width] },
      );
    }
  const contours = detailContours(cells, "pitch", first, width * height);
  function winding(level, x, y) {
    let n = 0;
    for (const c of contours.filter((c) => c.level === level)) {
      assert.equal(c.base, "pitch");
      for (let i = 0; i < c.corners.length; i++) {
        const a = c.corners[i] - first,
          b = c.corners[(i + 1) % c.corners.length] - first;
        const ax = a % width,
          ay = Math.floor(a / width),
          bx = b % width,
          by = Math.floor(b / width);
        if (ay > y !== by > y && x < ax + ((bx - ax) * (y - ay)) / (by - ay))
          n += by > ay ? 1 : -1;
      }
    }
    return n;
  }
  for (let y = 0; y < height - 1; y++)
    for (let x = 0; x < width - 1; x++)
      for (const level of [0, 1]) {
        assert.equal(
          winding(level, x + 0.3, y + 0.6),
          Number(level === levelAt(x, y)),
        );
      }
});
