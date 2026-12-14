import { createCanvas, loadImage } from "@napi-rs/canvas";
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import {
  animations,
  ART,
  deliveries,
  refuseUnpublished,
  sounds,
} from "../../tools/emotes.mjs";
import {
  cacheControl,
  contentType,
  prepareObject,
} from "../../tools/delivery-plan.mjs";

const catalog = JSON.parse(fs.readFileSync(`${ART}/catalog.json`, "utf8"));
const index = JSON.parse(fs.readFileSync(`${ART}/sound-index.json`, "utf8"));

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

test("the stills, bubbles, button and sound index are in git; the animations and sounds are not", () => {
  const tracked = new Set(
    execFileSync("git", ["ls-files", ART], { encoding: "utf8" })
      .split("\n")
      .filter(Boolean),
  );
  for (const e of catalog.emotes)
    assert.ok(tracked.has(`${ART}/${e.still}`), `${e.still} is in git`);
  for (const shell of Object.values(catalog.bubbleShellsByTier).flatMap(
    (roles) => Object.values(roles),
  ))
    assert.ok(tracked.has(`${ART}/${shell}`), `${shell} is in git`);
  assert.ok(tracked.has(`${ART}/${catalog.button.asset}`));
  assert.equal(
    [...tracked].filter((f) => f.startsWith(`${ART}/animations/`)).length,
    0,
  );
  // the sound index is in git beside the catalog; its WAVs are not
  assert.ok(tracked.has(`${ART}/sound-index.json`));
  assert.equal(
    [...tracked].filter((f) => f.startsWith(`${ART}/sounds/`)).length,
    0,
  );
});

test("the sound index fits the catalog: every emote, its animation's revision, content-addressed", () => {
  const list = sounds(index, catalog);
  assert.deepEqual(
    list.map((s) => s.id).sort(),
    catalog.emotes.map((e) => e.id).sort(),
  );
  for (const s of list) {
    assert.match(s.key, /^art\/emotes\/sounds\/[a-z0-9-]+\.[0-9a-f]{12}\.wav$/);
    assert.equal(index.emotes[s.id].durationMs, 2500);
  }
  assert.equal(index.sampleRate, 48000);
  assert.equal(index.channels, 1);
  assert.equal(index.plays, 1);
  assert.equal(index.offsetMs, 0);
});

test("a sound index that does not fit the catalog is refused", () => {
  const first = catalog.emotes[0].id;
  const entry = index.emotes[first];
  assert.throws(
    () => sounds({ ...index, catalogRevision: "000000000000" }, catalog),
    /catalogRevision/,
  );
  assert.throws(
    () =>
      sounds(
        { ...index, emotes: { [first]: { ...entry, animationRevision: "0" } } },
        catalog,
      ),
    /made for animation/,
  );
  assert.throws(
    () =>
      sounds(
        { ...index, emotes: { [first]: { ...entry, sha256: "a".repeat(64) } } },
        catalog,
      ),
    /sha256/,
  );
  assert.throws(
    () => sounds({ ...index, emotes: { nobody: entry } }, catalog),
    /not in the catalog/,
  );
});

test("the deploy refuses a catalog or sound index whose files are not published", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "emotes-"));
  try {
    fs.copyFileSync(`${ART}/catalog.json`, path.join(dir, "catalog.json"));
    // the animations alone while there is no index
    assert.equal((await deliveries(dir)).length, catalog.emotes.length);
    fs.copyFileSync(
      `${ART}/sound-index.json`,
      path.join(dir, "sound-index.json"),
    );
    const items = await deliveries(dir);
    assert.equal(items.length, 2 * catalog.emotes.length);
    // every animation published, one sound not: refused, naming it
    const missing = items.find((i) => i.key.endsWith(".wav"));
    await assert.rejects(
      refuseUnpublished(items, async (i) => i !== missing),
      new RegExp(`${missing.key.replaceAll(".", "\\.")} is not published`),
    );
    await refuseUnpublished(items, async () => true);
    assert.deepEqual(await deliveries(path.join(dir, "none")), []);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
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

test("tiers recolor the same four bubble outlines, including the tail", async () => {
  const { width, height } = catalog.artboard.raster;
  const ctx = createCanvas(width, height).getContext("2d");
  async function pixels(path) {
    const img = await loadImage(`${ART}/${path}`);
    assert.equal(img.width, width);
    assert.equal(img.height, height);
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0);
    return ctx.getImageData(0, 0, width, height).data;
  }
  const byTier = catalog.bubbleShellsByTier;
  assert.deepEqual(byTier.beginner, catalog.bubbleShells);
  for (const e of catalog.emotes) {
    if (e.country) assert.equal(e.tier, undefined);
    else assert.ok(Object.hasOwn(byTier, e.tier), e.id);
  }
  const tips = {
    collection: [168, 83],
    opponent: [117, 63],
    you: [114, 308],
    spectator: [308, 219],
  };
  for (const [role, tip] of Object.entries(tips)) {
    const original = await pixels(catalog.bubbleShells[role]);
    for (const [tier, rgb] of Object.entries({
      club: [242, 183, 5],
      pro: [142, 68, 173],
    })) {
      const shell = await pixels(byTier[tier][role]);
      const pixel = (x, y) =>
        Array.from(shell.slice(4 * (y * width + x), 4 * (y * width + x) + 4));
      assert.deepEqual(pixel(...tip), [...rgb, 255]);
      assert.deepEqual(pixel(48, 180), [...rgb, 255]);
      assert.deepEqual(pixel(168, 186), [255, 246, 224, 255]);
      assert.deepEqual(pixel(168, 294), [33, 26, 18, 255]);
      assert.ok(
        shell.every((v, i) => i % 4 !== 3 || v === original[i]),
        `${tier} ${role} alpha`,
      );
      for (let i = 0; i < original.length; i += 4) {
        if (
          original[i] === 255 &&
          original[i + 3] === 255 &&
          (shell[i] !== original[i] ||
            shell[i + 1] !== original[i + 1] ||
            shell[i + 2] !== original[i + 2])
        ) {
          assert.fail(`${tier} ${role} changed the fill at pixel ${i / 4}`);
        }
      }
    }
  }
});

test("animations, stills and sounds are cached as immutable, the catalog and index briefly", () => {
  const [first] = catalog.emotes;
  assert.match(cacheControl(`art/emotes/${first.asset}`), /immutable/);
  assert.match(cacheControl(`art/emotes/${first.still}`), /immutable/);
  assert.match(cacheControl("art/emotes/catalog.json"), /max-age=300/);
  assert.match(cacheControl("art/emotes/sound-index.json"), /max-age=300/);
  const wav = `art/emotes/${index.emotes[first.id].asset}`;
  assert.equal(cacheControl(wav), "public, max-age=31536000, immutable");
  assert.equal(contentType(wav), "audio/wav");
  const object = prepareObject(wav, Buffer.from("RIFF"));
  assert.equal(object.ContentType, "audio/wav");
  assert.equal(object.CacheControl, "public, max-age=31536000, immutable");
  // a name without its hash is not immutable
  assert.doesNotMatch(
    cacheControl("art/emotes/sounds/timber.wav"),
    /immutable/,
  );
});
