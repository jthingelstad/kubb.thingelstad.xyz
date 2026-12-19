// The knocks and the king's chord (throwingwood-playdate AGENTS.md "Knocks"): nine
// recorded takes of a baton on a kubb, played through Web Audio at each
// piece's first touch. A random take, never the last one and, when it can,
// not one still sounding, at a rate of 1 +- rateSpread, so knocks that come
// together overlap as different takes. The king gets a short C-G chord.
//
// A scene's sounds are part of it, as its set is (the owner, 2026-12-01: "Unique
// sounds, like sets, is part of the plan"; SCENE_SOUNDS): the Court's knock is the
// duller thud of wood on its foam mat, and Techno's are made here in Web Audio, no
// files: a short pitched zap for wood on wood, a low electronic thump for wood on
// its floor (from the engine's ground impacts, which the game asks for in every
// scene) and a falling arpeggio for the king. Every other scene keeps the wood.
//
// Browsers start audio only after a gesture: unlock() on the first pointer
// down. Muted is remembered (prefs "muted"), and a muted Sound makes nothing. With
// prefers-reduced-motion the synthesized sounds keep their pitch: no glide, no
// falling dive (`reduced`).
//
// The emotes' sounds play through the same context and the same mute
// (src/game/emote-sound.js; onMute hears the sound turned off). A page that plays
// nothing but emotes (the embed) makes one with { knocks: false }: no takes fetched.
import { prefs } from "./prefs.js";
import { capVoices } from "./neighbour-sound.js";

export const tune = {
  takes: 9,
  volume: 0.8,
  rateSpread: 0.06,
  takeLength: 0.36, // s, a take's length (for "still sounding")
  kingVolume: 0.18,
  courtDelay: 0.042, // s, an early indoor reflection with about 14 m of extra travel
  courtGain: 0.17, // reflected pressure relative to the direct knock
  // the Court's foam mat (engine 1.10.0's `foam`): the take low-passed, slower and cut
  // short, with a soft body under it; the hall's reflection quieter, the mat taking
  // the floor's ring
  foam: {
    cutoff: 650, // Hz, the low-pass the take goes through
    rate: 0.84, // of the take's own rate
    gain: 0.85, // of the wood's knock
    decay: 0.11, // s, from the strike to silence
    thud: 96, // Hz, the mat's soft body
    thudGain: 0.3,
    thudDecay: 0.09, // s
    reflection: 0.08, // the hall's reflection, in place of courtGain
  },
  // Techno (`neon`): made in Web Audio, short, electronic and pitched
  synth: {
    volume: 0.2, // a synthesized voice's peak, before the hit's own gain
    // wood on wood: a note of A minor pentatonic, never the last one again, that
    // falls an octave in `glide` s through a resonant low-pass closing from
    // `open` to `close` Hz
    notes: [440, 523.25, 587.33, 659.25, 783.99, 880],
    kingNote: 1046.5, // the king's own touch
    glide: 0.09,
    zapLength: 0.16,
    open: 5200,
    close: 700,
    q: 9,
    // wood on the floor: a low thump falling from `from` to `to` Hz and a short
    // high tick of the grid, at most `max` a throw, `gap` s apart at least
    floorFrom: 150,
    floorTo: 46,
    floorLength: 0.18,
    floorGain: 0.9,
    tick: 1760,
    tickGain: 0.12,
    tickLength: 0.035,
    max: 12,
    gap: 0.05,
    // the king falling: a square arpeggio stepping down, `step` s apart, over a
    // sine that dives from `diveFrom` to `diveTo` Hz in `dive` s
    derez: [1318.5, 987.77, 783.99, 659.25, 493.88, 329.63],
    step: 0.05,
    noteLength: 0.11,
    diveFrom: 420,
    diveTo: 40,
    dive: 0.7,
    diveGain: 0.55,
  },
};

// Each scene's own sounds: knock, floor and king, by voice. A scene not named keeps
// the wood (the recorded takes, no floor sound, the king's chord).
export const SCENE_SOUNDS = Object.freeze({
  court: Object.freeze({ knock: "foam" }),
  neon: Object.freeze({ knock: "synth", floor: "synth", king: "synth" }),
});
export const soundsOf = (scene) => SCENE_SOUNDS[scene] ?? {};

// A throw's sounds in time order, from its recording's timeline: a knock at each
// piece's first touch but the thrown one's (`pid`), and, in a scene with a floor
// sound, the strikes on the ground (`impacts`: every piece, the thrown one
// included), each at least synth.gap after the last and synth.max a throw.
// [{ t, what: "knock" | "floor", kind, strength? }]
export function cuesOf(timeline = {}, pid = null, scene = null) {
  const cues = (timeline.touches || [])
    .filter((x) => x.id !== pid)
    .map((x) => ({ t: x.t, what: "knock", kind: x.kind }));
  if (soundsOf(scene).floor) {
    let last = null;
    let n = 0;
    for (const im of [...(timeline.impacts || [])].sort((a, b) => a.t - b.t)) {
      if (n >= tune.synth.max) break;
      if (last !== null && im.t - last < tune.synth.gap) continue;
      cues.push({
        t: im.t,
        what: "floor",
        kind: im.with,
        strength: Number.isFinite(im.strength) ? im.strength : 0.5,
      });
      last = im.t;
      n += 1;
    }
  }
  return cues.sort((a, b) => a.t - b.t);
}

// Which take to play: random, not `last`, not one of `busy` when there is a
// free one. rnd() in [0, 1).
export function pickTake(n, last, busy = new Set(), rnd = Math.random) {
  const all = [];
  for (let i = 0; i < n; i++) if (i !== last) all.push(i);
  const free = all.filter((i) => !busy.has(i));
  const pool = free.length ? free : all.length ? all : [0];
  return pool[Math.floor(rnd() * pool.length) % pool.length];
}

const reducedMotion = () => {
  try {
    return !!globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")
      ?.matches;
  } catch {
    return false;
  }
};

export class Sound {
  constructor(base = "/sounds/", { knocks = true } = {}) {
    this.base = base;
    this.knocks = knocks;
    this.muteHeard = new Set();
    this.ctx = null;
    this.buffers = [];
    this.last = -1;
    this.busy = new Map(); // take -> time it ends
    this.muted = !!prefs.get("muted", false);
    this.loading = null;
    this.far = []; // the neighbours' knocks sounding: { gain, end, g }
    this.lastNote = -1; // Techno's last zap note
    this.reduced = reducedMotion;
  }

  // On the first pointer down: make the context and fetch the takes.
  unlock() {
    if (this.ctx) {
      if (this.ctx.state === "suspended") this.ctx.resume().catch(() => {});
      return;
    }
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AC) return;
    try {
      this.ctx = new AC();
    } catch {
      return;
    }
    if (!this.knocks) return;
    this.loading = Promise.all(
      Array.from({ length: tune.takes }, (_, i) =>
        fetch(`${this.base}knock-${i + 1}.wav`)
          .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(r.status)))
          .then((b) => this.ctx.decodeAudioData(b))
          .then((buf) => (this.buffers[i] = buf))
          .catch(() => null),
      ),
    );
  }

  setMuted(on) {
    this.muted = !!on;
    prefs.set("muted", this.muted);
    for (const fn of this.muteHeard) {
      try {
        fn(this.muted);
      } catch (err) {
        console.error(err);
      }
    }
  }

  // fn(muted) on each change of the sound on or off; returns the unsubscribe
  onMute(fn) {
    this.muteHeard.add(fn);
    return () => this.muteHeard.delete(fn);
  }

  // One of a throw's sounds (cuesOf) in the match's scene.
  cue(c, scene) {
    if (c.what === "floor") return this.floor(c.strength, scene);
    return this.knock(c.kind === "king" ? 1 : 0.9, scene, c.kind);
  }

  knock(gain = 1, scene, kind = null) {
    const ctx = this.ctx;
    if (!ctx || this.muted) return;
    const voice = soundsOf(scene).knock;
    if (voice === "synth") return this.zap(gain, kind);
    const now = ctx.currentTime;
    const busy = new Set();
    for (const [i, end] of this.busy) if (end > now) busy.add(i);
    const take = pickTake(tune.takes, this.last, busy);
    const buf = this.buffers[take];
    if (!buf) return;
    this.last = take;
    const foam = voice === "foam" ? tune.foam : null;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value =
      (1 + (Math.random() * 2 - 1) * tune.rateSpread) * (foam ? foam.rate : 1);
    const g = ctx.createGain();
    let out = src;
    if (foam) {
      // wood on a foam mat: no ring, the highs gone, cut short
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = foam.cutoff;
      lp.Q.value = 0.5;
      out = out.connect(lp);
      const peak = tune.volume * gain * foam.gain;
      g.gain.setValueAtTime(peak, now);
      g.gain.exponentialRampToValueAtTime(0.0005, now + foam.decay);
      this.tone(now, {
        type: "sine",
        from: foam.thud,
        to: foam.thud * 0.8,
        peak: foam.thudGain * gain,
        attack: 0.004,
        length: foam.thudDecay,
      });
    } else g.gain.value = tune.volume * gain;
    out.connect(g).connect(ctx.destination);
    if (scene === "court") {
      const delay = ctx.createDelay(tune.courtDelay);
      delay.delayTime.value = tune.courtDelay;
      const reflection = ctx.createGain();
      reflection.gain.value = foam ? foam.reflection : tune.courtGain;
      g.connect(delay).connect(reflection).connect(ctx.destination);
    }
    src.start(now);
    if (foam) src.stop(now + foam.decay + 0.02);
    this.busy.set(take, now + tune.takeLength / src.playbackRate.value);
  }

  // One synthesized note: an oscillator from `from` to `to` Hz (exponentially) with
  // a quick attack and an exponential fall to silence over `length` s, through an
  // optional resonant low-pass closing from `open` to `close` Hz. At `t0`.
  tone(
    t0,
    {
      type = "sine",
      from,
      to = from,
      glide = null,
      peak,
      attack = 0.003,
      length,
      filter = null,
    },
  ) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(from, t0);
    if (to !== from)
      o.frequency.exponentialRampToValueAtTime(to, t0 + (glide ?? length));
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + length);
    let out = o;
    if (filter) {
      const f = ctx.createBiquadFilter();
      f.type = "lowpass";
      f.Q.value = filter.q;
      f.frequency.setValueAtTime(filter.open, t0);
      f.frequency.exponentialRampToValueAtTime(filter.close, t0 + length);
      out = out.connect(f);
    }
    out.connect(g).connect(ctx.destination);
    o.start(t0);
    o.stop(t0 + length + 0.02);
  }

  // Techno's wood on wood: a square and a detuned saw on one pentatonic note, falling
  // an octave through a closing resonant filter (held on its note with reduced
  // motion). The king's touch is its own high note.
  zap(gain = 1, kind = null) {
    const ctx = this.ctx;
    if (!ctx || this.muted) return;
    const S = tune.synth;
    let note;
    if (kind === "king") note = S.kingNote;
    else {
      let i = Math.floor(Math.random() * S.notes.length);
      if (i === this.lastNote) i = (i + 1) % S.notes.length;
      this.lastNote = i;
      note = S.notes[i];
    }
    const now = ctx.currentTime;
    const still = this.reduced();
    const filter = { open: S.open, close: S.close, q: S.q };
    for (const [type, detune, share] of [
      ["square", 1, 0.6],
      ["sawtooth", 1.004, 0.4],
    ])
      this.tone(now, {
        type,
        from: note * detune,
        to: still ? note * detune : (note * detune) / 2,
        glide: S.glide,
        peak: S.volume * gain * share,
        length: S.zapLength,
        filter,
      });
  }

  // A piece striking the floor, `strength` 0 to 1 (the engine's ground impact). Only
  // a scene with a floor sound has one (Techno's: a low falling thump and the
  // grid's tick).
  floor(strength = 0.5, scene) {
    const ctx = this.ctx;
    if (!ctx || this.muted || soundsOf(scene).floor !== "synth") return;
    const S = tune.synth;
    const share = 0.35 + 0.65 * Math.max(0, Math.min(1, strength));
    const now = ctx.currentTime;
    const still = this.reduced();
    this.tone(now, {
      type: "sine",
      from: still ? S.floorTo * 1.6 : S.floorFrom,
      to: S.floorTo * (still ? 1.6 : 1),
      peak: S.volume * S.floorGain * share,
      length: S.floorLength,
    });
    this.tone(now, {
      type: "triangle",
      from: S.tick,
      peak: S.volume * S.tickGain * share,
      attack: 0.002,
      length: S.tickLength,
    });
  }

  // A knock from another pitch (src/game/neighbour-sound.js): a random take at `gain`,
  // `rate` and a left-right `pan` (-1 to 1), at most its tune.voices at once, the
  // faintest dropped (faded out in 20 ms). Returns whether it plays.
  distant(gain, pan = 0, rate = 1) {
    const ctx = this.ctx;
    if (!ctx || this.muted || !(gain > 0)) return false;
    const now = ctx.currentTime;
    this.far = this.far.filter((v) => v.end > now);
    const cap = capVoices(this.far, gain);
    if (!cap.play) return false;
    if (cap.stop) {
      cap.stop.g.gain.setTargetAtTime(0, now, 0.02);
      this.far = this.far.filter((v) => v !== cap.stop);
    }
    const take = pickTake(tune.takes, -1);
    const buf = this.buffers[take];
    if (!buf) return false;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value =
      rate * (1 + (Math.random() * 2 - 1) * tune.rateSpread);
    const g = ctx.createGain();
    g.gain.value = gain;
    let out = src.connect(g);
    if (typeof ctx.createStereoPanner === "function" && pan) {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      out = out.connect(p);
    }
    out.connect(ctx.destination);
    src.start(now);
    this.far.push({
      gain,
      g,
      end: now + tune.takeLength / src.playbackRate.value,
    });
    return true;
  }

  // The king falling: the scene's own (Techno's derez), else the chord.
  king(scene = null) {
    const ctx = this.ctx;
    if (!ctx || this.muted) return;
    if (soundsOf(scene).king === "synth") return this.derez();
    this.chord();
  }

  // Techno's king: a square arpeggio stepping down over a sine that dives to
  // nothing. With reduced motion, the first three steps and no dive.
  derez() {
    const ctx = this.ctx;
    if (!ctx || this.muted) return;
    const S = tune.synth;
    const now = ctx.currentTime;
    const still = this.reduced();
    const notes = still ? S.derez.slice(0, 3) : S.derez;
    notes.forEach((f, i) =>
      this.tone(now + i * S.step, {
        type: "square",
        from: f,
        peak: S.volume * 0.7,
        length: S.noteLength,
        filter: { open: 6000, close: 1400, q: 4 },
      }),
    );
    if (!still)
      this.tone(now, {
        type: "sine",
        from: S.diveFrom,
        to: S.diveTo,
        peak: S.volume * S.diveGain,
        attack: 0.01,
        length: S.dive,
      });
  }

  // The king's chord: C and G, a quick strike and a short ring.
  chord() {
    const ctx = this.ctx;
    if (!ctx || this.muted) return;
    const now = ctx.currentTime;
    for (const [freq, delay] of [
      [523.25, 0],
      [783.99, 0.07],
      [1046.5, 0.14],
    ]) {
      const o = ctx.createOscillator();
      o.type = "triangle";
      o.frequency.value = freq;
      const g = ctx.createGain();
      const t0 = now + delay;
      g.gain.setValueAtTime(0, t0);
      g.gain.linearRampToValueAtTime(tune.kingVolume, t0 + 0.012);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.7);
      o.connect(g).connect(ctx.destination);
      o.start(t0);
      o.stop(t0 + 0.75);
    }
  }
}
