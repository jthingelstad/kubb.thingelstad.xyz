// The avatars and badge icons (tools/render-art.mjs, public/art/): the manifest names
// every picture the engine's lists call for, each file is a PNG of its size, the ids
// keep their format, and the rings keep their contrast. `npm run art -- --check` (in
// `check`'s static part) holds the pictures to a fresh drawing.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  ART_DIR,
  DATA,
  SIZES,
  openEngine,
  poseItem,
} from "../../tools/render-art.mjs";
import { servedList, stepsOf } from "../../src/badges/served.js";
import { badgesOver } from "../../tools/badges-list.mjs";

const manifest = JSON.parse(
  fs.readFileSync(path.join(ART_DIR, "manifest.json"), "utf8"),
);
const data = JSON.parse(fs.readFileSync(DATA, "utf8"));

// A PNG's width and height from its IHDR.
function pngSize(file) {
  const b = fs.readFileSync(file);
  assert.equal(
    b.toString("hex", 0, 8),
    "89504e470d0a1a0a",
    `${file} is not a PNG`,
  );
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
}

test("the manifest names every avatar and every badge at every level, on the newest engine", async () => {
  const E = await openEngine();
  assert.equal(manifest.engine, E.version);
  assert.deepEqual(manifest.sizes, SIZES);
  // the served list's badges (the engine's, then src/badges/badges-over.json's), each
  // at its own levels: three, or one
  const served = servedList(E.badges, badgesOver());
  const want = served.badges.flatMap((b) =>
    stepsOf(b).map((l) => `${b.id}-${l}`),
  );
  assert.deepEqual(
    manifest.badges.map((b) => b.id),
    want,
  );
  for (const b of manifest.badges)
    assert.equal(
      b.scene,
      data.badges[b.badge]?.scene ?? data.levelScenes[b.level],
      b.id,
    );
  // every scene's king, kubb and baton, and Techno's kubb in Team B's colour
  const scenes = E.scenes.map((s) => s.id);
  for (const s of scenes)
    for (const piece of ["king", "kubb", "baton"])
      assert.ok(
        manifest.avatars.some((a) => a.scene === s && a.piece === piece),
        `no ${s} ${piece}`,
      );
  assert.equal(manifest.avatars.length, scenes.length * 3 + 1);
});

test("avatar ids are short lowercase words a server can hold to the list", () => {
  const ids = manifest.avatars.map((a) => a.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids) assert.match(id, /^[a-z]+(-[a-z]+){1,2}$/);
});

test("every file is a PNG of its size with its hash", () => {
  for (const e of [...manifest.avatars, ...manifest.badges])
    for (const S of SIZES) {
      const f = e.files[S];
      assert.equal(
        f.path,
        `${e.badge ? "badges" : "avatars"}/${e.id}-${S}.png`,
      );
      assert.deepEqual(pngSize(path.join(ART_DIR, f.path)), [S, S]);
      assert.match(f.sha256, /^[0-9a-f]{64}$/);
    }
});

// WCAG relative luminance and contrast
const lum = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  const c = [16, 8, 0].map((s) => {
    const v = ((n >> s) & 255) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const contrast = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

test("each ring is at least 7:1 against the site's ink or paper, with an ink edge", () => {
  const { ink, paper } = data.sheet;
  for (const [name, r] of Object.entries(data.rings)) {
    assert.equal(r.ink, ink, `${name}: the edge is the site's ink`);
    const best = Math.max(contrast(r.tone, ink), contrast(r.tone, paper));
    assert.ok(best >= 7, `${name}: ${r.tone} is ${best.toFixed(2)}:1`);
    // the ring reads at 32 px: about a tenth of the radius for a badge
    if (name !== "avatar") assert.ok(r.width >= 0.09 && r.width <= 0.12);
  }
  // the three levels' rings are three different tones
  const tones = ["beginner", "club", "pro"].map((l) => data.rings[l].tone);
  assert.equal(new Set(tones).size, 3);
});

test("a posed piece stands on the ground, lying or not", () => {
  for (const p of [
    { kind: "kubb", x: 0, y: 4 },
    { kind: "king", x: 0, y: 4, tilt: 30, dir: 90 },
    { kind: "baton", x: 0, y: 4, tilt: 90, dir: 45, yaw: 20 },
  ]) {
    const { corners } = poseItem(p, 0);
    assert.ok(Math.abs(Math.min(...corners.map((c) => c[2]))) < 1e-9);
  }
  const lifted = poseItem({ kind: "baton", x: 0, y: 4, lift: 0.1 }, 0);
  assert.ok(
    Math.abs(Math.min(...lifted.corners.map((c) => c[2])) - 0.1) < 1e-9,
  );
});
