// A scene's sounds (src/game/sound.js; the owner, 2026-12-01: "Unique sounds, like
// sets, is part of the plan"): the Court's knock is a duller thud on its foam mat,
// Techno's knock, floor and king are made in Web Audio with no file, every other scene
// keeps the wood, and a muted Sound makes nothing.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  SCENE_SOUNDS,
  Sound,
  cuesOf,
  soundsOf,
  tune,
} from "../../src/game/sound.js";

// A Web Audio stand-in that records the nodes made and what they were set to.
function fakeContext() {
  const made = [];
  const param = (value = 0) => ({
    value,
    setValueAtTime(v) {
      this.value = v;
    },
    linearRampToValueAtTime(v) {
      this.value = v;
    },
    exponentialRampToValueAtTime(v) {
      if (!(v > 0)) throw new RangeError("an exponential ramp needs v > 0");
      this.value = v;
    },
    setTargetAtTime() {},
  });
  const node = (kind, extra = {}) => {
    const n = {
      kind,
      connect: (to) => to,
      start() {
        n.started = true;
      },
      stop() {},
      ...extra,
    };
    made.push(n);
    return n;
  };
  return {
    made,
    currentTime: 1,
    state: "running",
    destination: { kind: "destination" },
    createOscillator: () =>
      node("oscillator", { type: "sine", frequency: param(440) }),
    createGain: () => node("gain", { gain: param(1) }),
    createBiquadFilter: () =>
      node("filter", { type: "lowpass", frequency: param(), Q: param() }),
    createBufferSource: () => node("source", { playbackRate: param(1) }),
    createDelay: () => node("delay", { delayTime: param() }),
  };
}

function soundWith(ctx) {
  const s = new Sound();
  s.ctx = ctx;
  s.muted = false;
  s.buffers = Array.from({ length: tune.takes }, (_, i) => ({ take: i }));
  s.reduced = () => false;
  return s;
}

const kinds = (ctx) => ctx.made.map((n) => n.kind);

test("each scene names its own voices; the rest keep the wood", () => {
  assert.deepEqual(soundsOf("court"), { knock: "foam" });
  assert.deepEqual(soundsOf("neon"), {
    knock: "synth",
    floor: "synth",
    king: "synth",
  });
  for (const id of [
    "day",
    "beach",
    "night",
    "tournament",
    "snow",
    "bw",
    "mars",
  ])
    assert.deepEqual(soundsOf(id), {}, id);
  assert.ok(Object.isFrozen(SCENE_SOUNDS));
});

test("a throw's cues: knocks for every piece but the thrown one, floor strikes only where the scene has them", () => {
  const tl = {
    touches: [
      { id: "k2", kind: "kubb", t: 0.9 },
      { id: "b1", kind: "baton", t: 0.8 },
      { id: "K", kind: "king", t: 1.2 },
    ],
    impacts: [
      { t: 1.0, id: "k2", with: "kubb", strength: 0.4 },
      { t: 0.85, id: "b1", with: "baton", strength: 0.9, thrown: true },
      { t: 1.02, id: "k3", with: "kubb", strength: 0.2 },
    ],
  };
  const wood = cuesOf(tl, "b1", "day");
  assert.deepEqual(
    wood.map((c) => [c.what, c.kind, c.t]),
    [
      ["knock", "kubb", 0.9],
      ["knock", "king", 1.2],
    ],
  );
  assert.deepEqual(cuesOf(tl, "b1", "court"), wood);
  const neon = cuesOf(tl, "b1", "neon");
  assert.deepEqual(
    neon.map((c) => [c.what, c.kind, c.t]),
    [
      ["floor", "baton", 0.85],
      ["knock", "kubb", 0.9],
      ["floor", "kubb", 1.0],
      // 1.02 is within the gap of 1.0: one strike heard
      ["knock", "king", 1.2],
    ],
  );
  // at most synth.max floor strikes a throw
  const many = {
    impacts: Array.from({ length: 40 }, (_, i) => ({
      t: i * 0.1,
      with: "kubb",
      strength: 1,
    })),
  };
  assert.equal(cuesOf(many, null, "neon").length, tune.synth.max);
  assert.deepEqual(cuesOf({}, null, "neon"), []);
});

test("the wood: a recorded take, straight to the speakers", () => {
  const ctx = fakeContext();
  soundWith(ctx).knock(0.9, "day", "kubb");
  assert.deepEqual(kinds(ctx), ["source", "gain"]);
  assert.equal(ctx.made[1].gain.value, tune.volume * 0.9);
});

test("the Court's foam mat: the take low-passed, slower and cut short, with a soft body", () => {
  const ctx = fakeContext();
  soundWith(ctx).knock(1, "court", "kubb");
  const k = kinds(ctx);
  assert.equal(k[0], "source");
  const filter = ctx.made.find((n) => n.kind === "filter");
  assert.equal(filter.frequency.value, tune.foam.cutoff);
  const src = ctx.made[0];
  assert.ok(src.playbackRate.value < 1, "slower than the wood");
  // the mat's body is a low sine
  const body = ctx.made.find((n) => n.kind === "oscillator");
  assert.equal(body.type, "sine");
  assert.ok(body.frequency.value < 120);
  // the hall's reflection is quieter than on the hard floor it replaced
  const delay = ctx.made.find((n) => n.kind === "delay");
  assert.ok(delay);
  assert.ok(tune.foam.reflection < tune.courtGain);
});

test("Techno: a pitched zap, a floor thump and a falling king, made with no file", () => {
  const ctx = fakeContext();
  const s = soundWith(ctx);
  s.buffers = []; // no take loaded: Techno needs none
  s.cue({ what: "knock", kind: "kubb", t: 0 }, "neon");
  const zap = ctx.made.filter((n) => n.kind === "oscillator");
  assert.deepEqual(
    zap.map((o) => o.type),
    ["square", "sawtooth"],
  );
  // it falls an octave from a note of the scale
  const start = tune.synth.notes;
  assert.ok(
    start.some((f) => Math.abs(zap[0].frequency.value * 2 - f) < 1e-6),
    `${zap[0].frequency.value} is half a note of the scale`,
  );
  assert.ok(!ctx.made.some((n) => n.kind === "source"), "no recorded take");

  ctx.made.length = 0;
  s.cue({ what: "floor", kind: "baton", strength: 1, t: 0 }, "neon");
  const floor = ctx.made.filter((n) => n.kind === "oscillator");
  assert.deepEqual(
    floor.map((o) => o.type),
    ["sine", "triangle"],
  );
  assert.equal(floor[0].frequency.value, tune.synth.floorTo);

  ctx.made.length = 0;
  s.king("neon");
  const king = ctx.made.filter((n) => n.kind === "oscillator");
  assert.equal(
    king.length,
    tune.synth.derez.length + 1,
    "the arpeggio and the dive",
  );

  // the wood's floor is silent; the wood's king is the chord
  ctx.made.length = 0;
  s.floor(1, "day");
  assert.deepEqual(ctx.made, []);
  s.king("day");
  assert.deepEqual(
    ctx.made.filter((n) => n.kind === "oscillator").map((o) => o.type),
    ["triangle", "triangle", "triangle"],
  );
});

test("reduced motion: Techno keeps its pitch, no glide and no dive", () => {
  const ctx = fakeContext();
  const s = soundWith(ctx);
  s.reduced = () => true;
  s.zap(1, "king");
  const [square] = ctx.made.filter((n) => n.kind === "oscillator");
  assert.equal(square.frequency.value, tune.synth.kingNote);
  ctx.made.length = 0;
  s.king("neon");
  assert.equal(ctx.made.filter((n) => n.kind === "oscillator").length, 3);
});

test("muted, or before the first press, nothing sounds in any scene", () => {
  const ctx = fakeContext();
  const s = soundWith(ctx);
  s.muted = true;
  for (const scene of ["day", "court", "neon"]) {
    s.cue({ what: "knock", kind: "kubb" }, scene);
    s.cue({ what: "floor", kind: "kubb", strength: 1 }, scene);
    s.king(scene);
  }
  assert.deepEqual(ctx.made, []);
  const locked = new Sound();
  locked.muted = false;
  locked.cue({ what: "knock", kind: "kubb" }, "neon");
  locked.king("neon");
  assert.equal(locked.ctx, null);
});
