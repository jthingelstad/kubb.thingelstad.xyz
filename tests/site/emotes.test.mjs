import { createCanvas, loadImage } from "@napi-rs/canvas";
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { animations, ART } from "../../tools/emotes.mjs";
import { cacheControl } from "../../tools/delivery-plan.mjs";

const catalog = JSON.parse(fs.readFileSync(`${ART}/catalog.json`, "utf8"));

test("every emote has a unique id and a stable number, 1 up with no gaps", () => {
  const ids = new Set(catalog.emotes.map((e) => e.id));
  assert.equal(ids.size, catalog.emotes.length);
  const ns = catalog.emotes.map((e) => e.n).sort((a, b) => a - b);
  assert.deepEqual(
    ns,
    ns.map((_, i) => i + 1),
  );
});

test("every animation is content-addressed by its sha256", () => {
  assert.equal(animations(catalog).length, catalog.emotes.length);
});

test("the stills, bubbles and button are in git; the animations are not", () => {
  const tracked = new Set(
    execFileSync("git", ["ls-files", ART], { encoding: "utf8" })
      .split("\n")
      .filter(Boolean),
  );
  for (const e of catalog.emotes)
    assert.ok(tracked.has(`${ART}/${e.still}`), `${e.still} is in git`);
  for (const shell of Object.values(catalog.bubbleShells))
    assert.ok(tracked.has(`${ART}/${shell}`), `${shell} is in git`);
  assert.ok(tracked.has(`${ART}/${catalog.button.asset}`));
  assert.equal(
    [...tracked].filter((f) => f.startsWith(`${ART}/animations/`)).length,
    0,
  );
});

test("the collection bubble has the straight edges and framing of the match bubbles", async () => {
  const { width, height } = catalog.artboard.raster;
  async function pixels(role) {
    const img = await loadImage(`${ART}/${catalog.bubbleShells[role]}`);
    assert.equal(img.width, width);
    assert.equal(img.height, height);
    const ctx = createCanvas(width, height).getContext("2d");
    ctx.drawImage(img, 0, 0);
    return ctx.getImageData(0, 0, width, height).data;
  }
  const [collection, top, bottom] = await Promise.all(
    ["collection", "you", "opponent"].map(pixels),
  );
  const mid = Math.floor(height / 2) * width * 4;
  assert.ok(collection.every((v, i) => v === (i < mid ? top : bottom)[i]));
});

test("animations and stills are cached as immutable, the catalog briefly", () => {
  const [first] = catalog.emotes;
  assert.match(cacheControl(`art/emotes/${first.asset}`), /immutable/);
  assert.match(cacheControl(`art/emotes/${first.still}`), /immutable/);
  assert.match(cacheControl("art/emotes/catalog.json"), /max-age=300/);
});
