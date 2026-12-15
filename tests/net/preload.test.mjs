// The game's preload (src/net/preload.js, docs/EMOTES.md "Kept on the device"): what
// the opening's line waits for, the rest left to the Wi-Fi fill, progress by bytes with
// every failure counted as done, the fill's rule, and the kept art pruned to the catalog.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readCatalog, readSoundIndex } from "../../src/net/emotes.js";
import {
  ART_CACHE,
  GUESS_BYTES,
  KEPT_ART,
  fetchAll,
  mayFill,
  preloadGame,
  pruneArt,
  readySet,
  restSet,
} from "../../src/net/preload.js";

const read = (path) =>
  JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const CAT = readCatalog(read("../../public/art/emotes/catalog.json"));
const SOUNDS = readSoundIndex(
  read("../../public/art/emotes/sound-index.json"),
  CAT,
);

test("the line waits for every still and bubble and the free eight, about 15 MB", () => {
  const ready = readySet(CAT, { sounds: SOUNDS });
  const stills = ready.filter((i) => /\/stills\//.test(i.url));
  assert.equal(stills.length, CAT.list.length);
  assert.ok(ready.some((i) => /\/bubbles\//.test(i.url)));
  assert.ok(ready.some((i) => i.url.endsWith("chips/inline.png")));
  const anims = ready.filter((i) => i.kind === "anim").map((i) => i.id);
  assert.deepEqual(anims, CAT.free);
  assert.equal(ready.filter((i) => i.kind === "sound").length, 8);
  // no address twice
  assert.equal(new Set(ready.map((i) => i.url)).size, ready.length);
  const mb = ready.reduce((n, i) => n + i.bytes, 0) / 1e6;
  assert.ok(mb > 8 && mb < 20, `${mb} MB`);
  // sound off: no sounds
  assert.equal(readySet(CAT).filter((i) => i.kind === "sound").length, 0);
  assert.deepEqual(readySet(null), []);
});

test("the Wi-Fi fill is every other animation and sound, none twice", () => {
  const rest = restSet(CAT, { sounds: SOUNDS });
  const ids = new Set(rest.filter((i) => i.kind === "anim").map((i) => i.id));
  assert.equal(ids.size, CAT.list.length - 8);
  for (const id of CAT.free) assert.ok(!ids.has(id));
  assert.equal(rest.filter((i) => i.kind === "sound").length, ids.size);
  for (const i of rest) assert.ok(KEPT_ART.test(i.url), i.url);
});

test("progress goes by bytes, a failure counts as done, never more than four at once", async () => {
  const items = [1, 2, 3, 4, 5, 6].map((n) => ({
    url: `/${n}`,
    bytes: n * 10,
  }));
  let running = 0;
  let most = 0;
  const seen = [];
  const out = await fetchAll(
    items,
    async (i) => {
      running++;
      most = Math.max(most, running);
      await new Promise((r) => setTimeout(r, 1));
      running--;
      if (i.url === "/3") throw new Error("404");
    },
    (done, total) => seen.push([done, total]),
  );
  assert.deepEqual(out, { done: 210, total: 210 });
  assert.equal(most, 4);
  assert.deepEqual(seen[0], [0, 210]);
  assert.deepEqual(seen.at(-1), [210, 210]);
  for (let k = 1; k < seen.length; k++) assert.ok(seen[k][0] >= seen[k - 1][0]);
  assert.deepEqual(await fetchAll([], async () => {}), { done: 0, total: 0 });
});

test("the fill runs on Wi-Fi or a cable, never with Save-Data or nothing to keep it", () => {
  const kept = true;
  assert.equal(mayFill({ kept, connection: { type: "wifi" } }), true);
  assert.equal(mayFill({ kept, connection: { type: "ethernet" } }), true);
  assert.equal(mayFill({ kept, connection: { type: "cellular" } }), false);
  assert.equal(
    mayFill({ kept, connection: { type: "wifi", saveData: true } }),
    false,
  );
  assert.equal(mayFill({ kept: false, connection: { type: "wifi" } }), false);
  // the browser does not say (Safari): a computer yes, a phone or tablet no
  assert.equal(mayFill({ kept, connection: undefined, coarse: false }), true);
  assert.equal(mayFill({ kept, connection: undefined, coarse: true }), false);
});

function fakeCaches(paths) {
  const keys = new Set(paths);
  return {
    keys,
    async open(name) {
      assert.equal(name, ART_CACHE);
      return {
        keys: async () =>
          [...keys].map((p) => ({ url: `https://play.test${p}` })),
        delete: async (req) => keys.delete(new URL(req.url).pathname),
      };
    },
  };
}

test("a newer catalog prunes the kept art it no longer names; sounds only with the index", async () => {
  const still = new URL(CAT.list[0].still, "https://x").pathname;
  const old = "/art/emotes/animations/gone-one.aaaaaaaaaaaa.png";
  const oldSound = "/art/emotes/sounds/gone-one.aaaaaaaaaaaa.wav";
  const other = "/art/emotes/bubbles/bubble-you.png";
  const caches = fakeCaches([still, old, oldSound, other]);
  assert.equal(await pruneArt(CAT, null, caches), 1);
  assert.deepEqual([...caches.keys].sort(), [oldSound, other, still].sort());
  assert.equal(await pruneArt(CAT, SOUNDS, caches), 1);
  assert.deepEqual([...caches.keys].sort(), [other, still].sort());
  assert.equal(await pruneArt(null, SOUNDS, caches), 0);
  assert.equal(await pruneArt(CAT, SOUNDS, undefined), 0);
});

test("the preload reports a moving line to finished, then fills only when allowed", async () => {
  const states = [];
  const asked = [];
  const catalog = {
    load: async () => CAT,
    sounds: async () => SOUNDS,
    blob: async (e) => asked.push(e.anim),
    soundOf: async (e) => asked.push(`sound:${e.id}`),
  };
  const got = await preloadGame({
    catalog,
    fill: () => false,
    emit: (s) => states.push(s),
    get: async (url) => asked.push(url),
    cacheStorage: undefined,
  });
  assert.equal(got, CAT);
  assert.equal(states[0].done, 0);
  assert.ok(states.at(-1).finished);
  assert.equal(states.at(-1).done, states.at(-1).total);
  assert.equal(states.filter((s) => s.finished).length, 1);
  assert.equal(asked.filter((a) => a.startsWith("sound:")).length, 8);
  const before = asked.length;
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(asked.length, before, "no fill");

  // sound off, offline: still finishes, nothing to fill
  const off = [];
  await preloadGame({
    catalog: { load: async () => null, sounds: async () => null },
    sound: false,
    emit: (s) => off.push(s),
    fill: () => true,
  });
  assert.ok(off.at(-1).finished && off.at(-1).total > 0);

  // the fill, one at a time, through the plain fetch the worker keeps
  const filled = [];
  await preloadGame({
    catalog: { ...catalog, sounds: async () => null },
    sound: false,
    fill: () => true,
    emit: () => {},
    get: async (url) => filled.push(url),
  });
  await new Promise((r) => setTimeout(r, 20));
  const anims = filled.filter((u) => /\/animations\//.test(u));
  assert.equal(anims.length, CAT.list.length - 8);
  assert.ok(GUESS_BYTES > 0);
});
