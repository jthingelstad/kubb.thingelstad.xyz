// The scenery list (src/render/scenery-list.js) is the file the iPhone app holds its
// Swift scenery to: tests/fixtures/scenery.json. A change to where something stands
// is made in the scene's file, then `UPDATE_SCENERY=1 node --test
// tests/render/scenery-list.test.mjs` writes the file again, and the app copies it.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { sceneryList } from "../../src/render/scenery-list.js";

const file = new URL("../fixtures/scenery.json", import.meta.url);

test("the scenery list matches tests/fixtures/scenery.json", () => {
  const now = JSON.stringify(sceneryList(), null, 2) + "\n";
  if (process.env.UPDATE_SCENERY) fs.writeFileSync(file, now);
  assert.equal(fs.readFileSync(file, "utf8"), now);
});

test("every thing in the list stands outside the field", () => {
  const L = sceneryList();
  const outside = ({ x, y }) => Math.abs(x) > 3.5 || y < -3.5 || y > 10.5;
  for (const t of [
    ...L.beach.umbrellas,
    L.beach.lifeguard,
    L.beach.castle,
    L.snow.hut,
    L.snow.fishHouse,
    L.snow.sled,
    L.mars.lander,
    L.mars.dome,
    ...L.tournament.tents,
    ...L.court.benches,
  ])
    assert.ok(outside(t), JSON.stringify(t));
  // the Court's neighbours stand clear of the player's boards
  for (const p of L.court.neighbours) assert.ok(Math.abs(p.x) - 3.55 >= 3.5);
});
