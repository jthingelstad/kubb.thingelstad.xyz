// Emote sounds (docs/EMOTES.md "Sound"; art/emotes/README.md "Emote sound standard"):
// each emote's WAV, played once from its animation's first frame at its place on the
// pitch, through the game's own Web Audio context (src/game/sound.js: the context made
// on the first gesture, and the device's sound on or off). Only the places on the pitch
// (src/ui/emotes.js EmotePlaces) and the Shop's card for one emote (emotePreview) play
// them: the picker, the Collection, the Shop's grid and Most used stay silent.
//
//   const s = new EmoteSounds({ sound, catalog })
//   s.prepare(emote)       fetched (once, kept) and decoded, as its animation is fetched
//   s.start(place, emote)  at the animation's first frame: "played" when it is decoded by
//                          now, else "silent" (never waited for). The players' places
//                          (near, far) at full volume; a new one at a place replaces
//                          that place's sound with a 12 ms fade. The crowd's at half
//                          volume, one at a time: "skipped" while a crowd sound plays
//   s.stop(place)          that place's sound fades out in 12 ms
//   s.stopAll(), s.destroy()
//
// Nothing here waits: a sound not yet decoded, a failed fetch, an index that does not fit
// the catalog or the sound off all leave the emote silent and its animation as it is.
import { emoteCatalog } from "../net/emotes.js";

export const emoteSoundTune = {
  full: 1, // the players' emotes, yours and the other side's
  crowd: 0.5, // a watcher's
  fadeMs: 12, // a sound replaced or stopped fades out this fast (no click)
};

// The volume an emote at a place plays at
export const emoteVolume = (place) =>
  place === "crowd" ? emoteSoundTune.crowd : emoteSoundTune.full;

export class EmoteSounds {
  // sound: the game's Sound (src/game/sound.js), or null for none at all
  constructor({ sound = null, catalog = emoteCatalog() } = {}) {
    this.sound = sound;
    this.catalog = catalog;
    this.decoded = new Map(); // "<id>.<revision>" -> AudioBuffer
    this.decoding = new Map(); // "<id>.<revision>" -> Promise
    this.voices = {}; // place -> { src, gain, end }
    // the sound turned off: whatever plays stops
    this.unhear = sound?.onMute?.((muted) => muted && this.stopAll()) ?? null;
  }

  get ctx() {
    const ctx = this.sound?.ctx ?? null;
    return ctx && ctx.state !== "closed" ? ctx : null;
  }

  // the device's sound is off (or there is none)
  quiet() {
    return !this.sound || !!this.sound.muted;
  }

  // Fetch and decode an emote's sound, once (the bytes are kept by the catalog, the
  // decoded sound here). With no context yet (no gesture so far) only the bytes are
  // fetched; they are decoded on a later play. Resolves the AudioBuffer or null.
  prepare(emote) {
    if (!emote || this.quiet()) return Promise.resolve(null);
    const key = `${emote.id}.${emote.revision}`;
    if (this.decoded.has(key)) return Promise.resolve(this.decoded.get(key));
    let p = this.decoding.get(key);
    if (p) return p;
    p = (async () => {
      const bytes = await this.catalog.soundOf?.(emote);
      const ctx = this.ctx;
      if (!bytes || !ctx) return null;
      // decodeAudioData takes the buffer it is given: a copy, so the kept bytes stay
      const buf = await ctx.decodeAudioData(bytes.slice(0));
      this.decoded.set(key, buf);
      return buf;
    })()
      .catch(() => null)
      .finally(() => this.decoding.delete(key));
    this.decoding.set(key, p);
    return p;
  }

  // At the animation's first frame. Never waits for the sound.
  start(place, emote) {
    const ctx = this.ctx;
    if (!emote || this.quiet() || !ctx) return "silent";
    const now = ctx.currentTime;
    // one crowd sound at a time: a newer one is not heard (its animation still shows)
    if (place === "crowd" && this.voices.crowd?.end > now) return "skipped";
    const buf = this.decoded.get(`${emote.id}.${emote.revision}`);
    if (!buf) return "silent";
    this.stop(place);
    let voice;
    try {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const gain = ctx.createGain();
      gain.gain.value = emoteVolume(place);
      src.connect(gain).connect(ctx.destination);
      src.start(now);
      voice = { src, gain, end: now + buf.duration };
      src.onended = () => {
        if (this.voices[place] === voice) delete this.voices[place];
      };
    } catch {
      return "silent";
    }
    this.voices[place] = voice;
    return "played";
  }

  // That place's sound fades out over 12 ms and stops
  stop(place) {
    const v = this.voices[place];
    if (!v) return;
    delete this.voices[place];
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    const end = now + emoteSoundTune.fadeMs / 1000;
    try {
      const g = v.gain.gain;
      g.cancelScheduledValues(now);
      g.setValueAtTime(g.value, now);
      g.linearRampToValueAtTime(0, end);
      v.src.stop(end);
    } catch {
      // already stopped
    }
  }

  stopAll() {
    for (const place of Object.keys(this.voices)) this.stop(place);
  }

  destroy() {
    this.stopAll();
    this.unhear?.();
    this.unhear = null;
  }
}
