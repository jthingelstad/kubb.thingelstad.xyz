// Emote sounds (src/game/emote-sound.js, the sound index in src/net/emotes.js,
// docs/EMOTES.md "Sound"): the index read and checked against the catalog, each WAV
// checked against the index, the players' emotes at full volume and the crowd's at half,
// one crowd sound at a time, a newer emote at a place taking its sound with a 12 ms fade,
// silence with the sound off or when the sound is not decoded by the first frame, and
// every list silent.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  createEmoteCatalog,
  readCatalog,
  readSoundIndex,
} from "../../src/net/emotes.js";
import {
  EmoteSounds,
  emoteSoundTune,
  emoteVolume,
} from "../../src/game/emote-sound.js";
import { fakeDom } from "../ui/fake-dom.mjs";
import { EmoteBar, EmotePlaces, mostUsedSection } from "../../src/ui/emotes.js";
import { openLockerTab } from "../../src/ui/look/locker.jsx";

fakeDom();
document.addEventListener ??= () => {};
document.removeEventListener ??= () => {};

const read = (path) =>
  JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const RAW = read("../../public/art/emotes/catalog.json");
const INDEX = read("../../public/art/emotes/sound-index.json");
const CAT = readCatalog(RAW);
const settle = () => new Promise((r) => setTimeout(r, 0));

// ---------- the index ----------

test("the served index fits the served catalog: every emote has its sound", () => {
  const map = readSoundIndex(INDEX, CAT);
  assert.equal(map.size, CAT.list.length);
  const s = map.get("timber");
  assert.match(s.url, /^\/art\/emotes\/sounds\/timber\.[0-9a-f]{12}\.wav$/);
  assert.equal(s.bytes, INDEX.emotes.timber.byteLength);
  assert.equal(s.revision, CAT.byId.get("timber").revision);
  assert.equal(CAT.soundIndex, "/art/emotes/sound-index.json");
});

test("an index for another catalog revision, schema or format is none: all silent", () => {
  assert.equal(
    readSoundIndex({ ...INDEX, catalogRevision: "000000000000" }, CAT),
    null,
  );
  assert.equal(readSoundIndex({ ...INDEX, schemaVersion: 2 }, CAT), null);
  assert.equal(readSoundIndex({ ...INDEX, format: "mp3" }, CAT), null);
  assert.equal(readSoundIndex(null, CAT), null);
  assert.equal(readSoundIndex(INDEX, null), null);
});

test("a sound made for another animation, or not content-addressed, is left out", () => {
  const e = (id, over) => ({ ...INDEX.emotes[id], ...over });
  const map = readSoundIndex(
    {
      ...INDEX,
      emotes: {
        timber: e("timber", { animationRevision: "0123456789ab" }),
        ready: e("ready", { asset: "../ready.wav" }),
        "crown-tip": e("crown-tip", { sha256: "f".repeat(64) }),
        "pitch-wave": e("pitch-wave", { byteLength: "big" }),
        "not-in-catalog": e("ready", {}),
        "crying-baton": e("crying-baton", {}),
      },
    },
    CAT,
  );
  assert.deepEqual([...map.keys()], ["crying-baton"]);
});

// A catalog whose fetch serves the catalog, the index and the WAVs (the bytes given)
function served({ index = INDEX, wav = {}, failIndex = false } = {}) {
  const asked = [];
  const fetch = async (url) => {
    asked.push(url);
    if (url.endsWith("catalog.json"))
      return { ok: true, json: async () => RAW };
    if (url.endsWith("sound-index.json")) {
      if (failIndex) throw new Error("offline");
      return { ok: true, json: async () => index };
    }
    const id = /sounds\/([a-z0-9-]+)\./.exec(url)?.[1];
    if (id && wav[id])
      return { ok: true, arrayBuffer: async () => wav[id].buffer.slice(0) };
    return { ok: false, status: 404 };
  };
  return { catalog: createEmoteCatalog({ fetch }), asked };
}

// An index entry for these bytes
const entryFor = (id, bytes) => {
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  return {
    asset: `sounds/${id}.${sha256.slice(0, 12)}.wav`,
    sha256,
    byteLength: bytes.length,
    durationMs: 2500,
    animationRevision: CAT.byId.get(id).revision,
  };
};

test("a sound's bytes are fetched once, checked against the index and kept", async () => {
  const good = new Uint8Array(100).fill(7);
  const index = {
    ...INDEX,
    emotes: {
      timber: entryFor("timber", good),
      ready: entryFor("ready", good),
    },
  };
  const bad = new Uint8Array(100).fill(9); // same length, another hash
  const { catalog, asked } = served({
    index,
    wav: { timber: good, ready: bad },
  });
  const cat = await catalog.load();
  const bytes = await catalog.soundOf(cat.byId.get("timber"));
  assert.equal(bytes.byteLength, 100);
  await catalog.soundOf(cat.byId.get("timber"));
  assert.equal(asked.filter((u) => u.includes("/sounds/timber.")).length, 1);
  assert.equal(asked.filter((u) => u.endsWith("sound-index.json")).length, 1);
  assert.equal(await catalog.soundOf(cat.byId.get("ready")), null, "sha256");
  assert.equal(await catalog.soundOf(cat.byId.get("crown-tip")), null, "none");
});

test("an index that could not be fetched is asked again; one that does not fit is not", async () => {
  const s = served({ failIndex: true });
  const cat = await s.catalog.load();
  assert.equal(await s.catalog.soundOf(cat.byId.get("timber")), null);
  assert.equal(await s.catalog.soundOf(cat.byId.get("timber")), null);
  assert.equal(s.asked.filter((u) => u.endsWith("sound-index.json")).length, 2);
  const t = served({ index: { ...INDEX, catalogRevision: "000000000000" } });
  const cat2 = await t.catalog.load();
  assert.equal(await t.catalog.soundOf(cat2.byId.get("timber")), null);
  assert.equal(await t.catalog.soundOf(cat2.byId.get("ready")), null);
  assert.equal(t.asked.filter((u) => u.endsWith("sound-index.json")).length, 1);
  assert.equal(t.asked.filter((u) => u.endsWith(".wav")).length, 0);
});

// ---------- playing ----------

// A stand-in for Web Audio: what was started, at what volume, and what was faded
function fakeAudio() {
  const ctx = {
    state: "running",
    currentTime: 10,
    destination: { dest: true },
    started: [],
    decoded: 0,
    async decodeAudioData() {
      ctx.decoded++;
      return { duration: 2.5 };
    },
    createGain() {
      const ramps = [];
      const gain = {
        value: 1,
        ramps,
        cancelScheduledValues() {},
        setValueAtTime(v, t) {
          ramps.push(["set", v, t]);
        },
        linearRampToValueAtTime(v, t) {
          ramps.push(["ramp", v, t]);
        },
      };
      return { gain, connect: (n) => n };
    },
    createBufferSource() {
      const src = {
        buffer: null,
        stoppedAt: null,
        connect: (g) => {
          src.gainNode = g;
          return g;
        },
        start: (t) => ctx.started.push({ src, at: t }),
        stop: (t) => (src.stoppedAt = t),
      };
      return src;
    },
  };
  return ctx;
}

// The game's Sound as EmoteSounds uses it
function fakeSound({ muted = false, ctx = fakeAudio() } = {}) {
  const heard = new Set();
  return {
    ctx,
    muted,
    setMuted(on) {
      this.muted = on;
      for (const fn of heard) fn(on);
    },
    onMute(fn) {
      heard.add(fn);
      return () => heard.delete(fn);
    },
  };
}

// A catalog whose every sound is in hand
const catalogWithSounds = () => ({
  current: () => CAT,
  load: async () => CAT,
  asked: [],
  soundOf(e) {
    this.asked.push(e.id);
    return Promise.resolve(new ArrayBuffer(48));
  },
  art: () => ({ still: "", anim: new Promise(() => {}) }),
});

const E = (id) => CAT.byId.get(id);

test("the players' emotes at full volume, the crowd's at half", async () => {
  const sound = fakeSound();
  const s = new EmoteSounds({ sound, catalog: catalogWithSounds() });
  for (const id of ["timber", "ready", "crown-tip"]) await s.prepare(E(id));
  assert.equal(s.start("near", E("timber")), "played");
  assert.equal(s.start("far", E("ready")), "played");
  assert.equal(s.start("crowd", E("crown-tip")), "played");
  const volumes = sound.ctx.started.map((x) => x.src.gainNode.gain.value);
  assert.deepEqual(volumes, [1, 1, 0.5]);
  assert.equal(emoteVolume("near"), emoteSoundTune.full);
  assert.equal(emoteVolume("crowd"), emoteSoundTune.crowd);
  // started at once, from the start of the WAV (frame zero)
  assert.ok(sound.ctx.started.every((x) => x.at === sound.ctx.currentTime));
});

test("one crowd sound at a time: a newer one is skipped while it plays", async () => {
  const sound = fakeSound();
  const s = new EmoteSounds({ sound, catalog: catalogWithSounds() });
  await s.prepare(E("timber"));
  await s.prepare(E("ready"));
  assert.equal(s.start("crowd", E("timber")), "played");
  sound.ctx.currentTime += 1;
  assert.equal(s.start("crowd", E("ready")), "skipped");
  assert.equal(sound.ctx.started.length, 1);
  assert.equal(sound.ctx.started[0].src.stoppedAt, null, "the first plays on");
  // once it has ended, the next is heard
  sound.ctx.currentTime += 2;
  assert.equal(s.start("crowd", E("ready")), "played");
});

test("a newer emote at a player's place replaces its sound with a 12 ms fade", async () => {
  const sound = fakeSound();
  const s = new EmoteSounds({ sound, catalog: catalogWithSounds() });
  await s.prepare(E("timber"));
  await s.prepare(E("ready"));
  s.start("near", E("timber"));
  s.start("far", E("timber"));
  sound.ctx.currentTime = 11;
  s.start("near", E("ready"));
  const [first, far, second] = sound.ctx.started.map((x) => x.src);
  assert.equal(first.stoppedAt, 11 + 0.012);
  assert.deepEqual(first.gainNode.gain.ramps.at(-1), ["ramp", 0, 11 + 0.012]);
  assert.equal(far.stoppedAt, null, "another place's sound plays on");
  assert.equal(second.stoppedAt, null);
});

test("silent with the sound off, and stopped when it is turned off", async () => {
  const sound = fakeSound({ muted: true });
  const catalog = catalogWithSounds();
  const s = new EmoteSounds({ sound, catalog });
  assert.equal(await s.prepare(E("timber")), null);
  assert.deepEqual(catalog.asked, [], "nothing fetched with the sound off");
  assert.equal(s.start("near", E("timber")), "silent");
  sound.muted = false;
  await s.prepare(E("timber"));
  assert.equal(s.start("near", E("timber")), "played");
  sound.setMuted(true);
  assert.notEqual(sound.ctx.started[0].src.stoppedAt, null);
  // and none at all without a Sound (or before a gesture made its context)
  const none = new EmoteSounds({ sound: null, catalog });
  assert.equal(none.start("near", E("timber")), "silent");
  const locked = new EmoteSounds({ sound: fakeSound({ ctx: null }), catalog });
  assert.equal(await locked.prepare(E("timber")), null);
  assert.equal(locked.start("near", E("timber")), "silent");
});

test("silent when the sound is not decoded by the first frame: never waited for", async () => {
  const sound = fakeSound();
  let give;
  const catalog = {
    ...catalogWithSounds(),
    soundOf: () => new Promise((r) => (give = r)),
  };
  const s = new EmoteSounds({ sound, catalog });
  const ready = s.prepare(E("timber"));
  assert.equal(s.start("near", E("timber")), "silent");
  give(new ArrayBuffer(48));
  await ready;
  assert.equal(sound.ctx.started.length, 0, "not started late");
  assert.equal(s.start("near", E("timber")), "played", "the next play has it");
  // a failed fetch or decode is silence too
  const failing = new EmoteSounds({
    sound,
    catalog: { soundOf: async () => null },
  });
  await failing.prepare(E("ready"));
  assert.equal(failing.start("far", E("ready")), "silent");
});

test("the places: the sound starts with the animation's first frame, and goes with BACK", async () => {
  const images = [];
  const wasImage = globalThis.Image;
  globalThis.Image = function Image() {
    const img = document.createElement("img");
    images.push(img);
    return img;
  };
  const wasRevoke = URL.revokeObjectURL;
  URL.revokeObjectURL = () => {};
  const sound = fakeSound();
  const catalog = {
    ...catalogWithSounds(),
    art: (e) => ({ still: e.still, anim: Promise.resolve(`blob:${e.id}`) }),
  };
  try {
    const places = new EmotePlaces({
      catalog,
      sound,
      reducedMotion: () => false,
    });
    places.play("near", "timber");
    await settle();
    assert.equal(sound.ctx.started.length, 0, "the still: not yet");
    images[0].onload();
    assert.equal(
      sound.ctx.started.length,
      1,
      "with the animation's first frame",
    );
    // a newer one at the place: the first's sound fades at once
    places.play("near", "ready");
    assert.notEqual(sound.ctx.started[0].src.stoppedAt, null);
    await settle();
    images[1].onload();
    assert.equal(sound.ctx.started.length, 2);
    // cleared now (a replay's BACK): its sound goes too
    places.clearAll();
    assert.notEqual(sound.ctx.started[1].src.stoppedAt, null);
    places.destroy();
  } finally {
    globalThis.Image = wasImage;
    URL.revokeObjectURL = wasRevoke;
  }
});

test("every list is silent: the picker, the Collection, the Shop and Most used", async () => {
  const fetch = async (url) => {
    if (url.endsWith("catalog.json"))
      return { ok: true, json: async () => RAW };
    throw new Error(`a list asked for ${url}`);
  };
  const catalog = createEmoteCatalog({ fetch });
  let sounds = 0;
  const soundOf = catalog.soundOf;
  catalog.soundOf = (e) => {
    sounds++;
    return soundOf(e);
  };
  await catalog.load();
  const ui = document.createElement("div");
  const bar = new EmoteBar({ ui, catalog, send: () => {} });
  bar.show(true);
  await bar.openSheet();
  const mine = {
    owned: CAT.free,
    fav: [],
    prices: { beginner: 250, club: 1000, pro: 2500, flags: 250 },
    balance: 300,
    used: {},
  };
  const root = document.createElement("div");
  openLockerTab(root, {
    root,
    api: {
      mine: async () => mine,
      buy: async () => mine,
      setFav: async () => mine,
    },
    catalog,
  });
  for (let i = 0; i < 4; i++) await settle();
  root.querySelector("[data-test=locker-shop]")?.dispatch("click");
  for (let i = 0; i < 4; i++) await settle();
  assert.ok(root.querySelector("[data-test=emote-market]"), "the shop drew");
  mostUsedSection([{ id: "timber", count: 3 }], { catalog });
  assert.equal(sounds, 0);
});
