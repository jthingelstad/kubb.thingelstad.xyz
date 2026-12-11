// The avatars and badge icons on the web (src/ui/art.js): a card's `king` (a scene's id
// from before the 28, or an avatar's id) shows an avatar that exists, the picker offers
// the nine kings or all 28, the names are the engine's scenes', and every file the web
// names is one public/art/ has.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import {
  ART_LIST,
  avatarChoices,
  avatarId,
  avatarName,
} from "../../src/ui/art.js";
import { stepsOf } from "../../src/badges/served.js";
import { badgesOver } from "../../tools/badges-list.mjs";

const manifest = JSON.parse(
  readFileSync(new URL("../../public/art/manifest.json", import.meta.url)),
);
const SCENES = [
  ["day", "Park"],
  ["beach", "Beach"],
  ["night", "Camping"],
  ["tournament", "Tournament"],
  ["court", "Court"],
  ["snow", "Snow"],
  ["bw", "Black & White"],
  ["neon", "Techno"],
  ["mars", "Mars"],
];

test("the web's list is the manifest's", () => {
  assert.deepEqual(
    ART_LIST.avatars.map((a) => a.id),
    manifest.avatars.map((a) => a.id),
  );
  assert.deepEqual(
    ART_LIST.badges,
    manifest.badges.map((b) => b.id),
  );
  assert.deepEqual(ART_LIST.sizes, manifest.sizes);
});

test("a card's king shows an avatar that exists", () => {
  assert.equal(avatarId("mars"), "mars-king");
  assert.equal(avatarId("neon-kubb-b"), "neon-kubb-b");
  assert.equal(avatarId("beach-baton"), "beach-baton");
  for (const bad of [null, undefined, "", "pluto", "mars-crown", 7])
    assert.equal(avatarId(bad), "day-king");
  for (const { id } of ART_LIST.avatars)
    for (const s of ART_LIST.sizes)
      assert.ok(
        existsSync(
          new URL(`../../public/art/avatars/${id}-${s}.png`, import.meta.url),
        ),
        `${id} at ${s}`,
      );
});

test("names are the engine's scenes'", () => {
  assert.equal(avatarName("mars", SCENES), "Mars king");
  assert.equal(avatarName("day-baton", SCENES), "Park baton");
  assert.equal(avatarName("neon-kubb", SCENES), "Techno kubb A");
  assert.equal(avatarName("neon-kubb-b", SCENES), "Techno kubb B");
  assert.equal(avatarName("pluto", SCENES), null);
});

test("the picker: nine kings kept as scene ids, or all 28 kept as avatar ids", () => {
  const kings = avatarChoices(SCENES, "kings");
  assert.deepEqual(kings, SCENES);
  const all = avatarChoices(SCENES, "all");
  assert.equal(all.length, 28);
  assert.deepEqual(all[0], ["day-king", "Park king"]);
  assert.equal(new Set(all.map(([id]) => id)).size, 28);
  // a scene's king, kubb and baton a row of three; Techno last, its two kubbs side
  // by side
  for (let i = 0; i < 24; i += 3)
    assert.deepEqual(
      all.slice(i, i + 3).map(([id]) => id.split("-")[1]),
      ["king", "kubb", "baton"],
    );
  assert.deepEqual(
    all.slice(24).map(([, name]) => name),
    ["Techno king", "Techno kubb A", "Techno kubb B", "Techno baton"],
  );
});

test("every badge at every level has its icon", () => {
  for (const id of ART_LIST.badges)
    assert.ok(
      existsSync(
        new URL(`../../public/art/badges/${id}-64.png`, import.meta.url),
      ),
      id,
    );
  // the engine's 21 at three levels each, and the served list's own
  // (src/badges/badges-over.json) at theirs
  const over = badgesOver().badges.reduce((n, b) => n + stepsOf(b).length, 0);
  assert.equal(ART_LIST.badges.length, 63 + over);
  for (const b of badgesOver().badges)
    for (const l of stepsOf(b))
      assert.ok(ART_LIST.badges.includes(`${b.id}-${l}`), `${b.id}-${l}`);
});
