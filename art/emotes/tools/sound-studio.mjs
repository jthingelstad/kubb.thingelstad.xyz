// Small offline foley desk for the emote scores. Time is milliseconds from APNG frame zero.
// A fresh seed per character keeps exports independent of build order.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
export const rate = 48000;
// Render at twice the file rate, then band-limit before decimating.
const renderRate = 2 * rate;
const samples = (ms) => Math.round((ms * renderRate) / 1000);
const tau = 2 * Math.PI,
  sin = Math.sin;
const knocks = Array.from({ length: 9 }, (_, i) => {
  const wav = readFileSync(
    new URL(`../../../public/sounds/knock-${i + 1}.wav`, import.meta.url),
  );
  assert.equal(wav.readUInt16LE(22), 1);
  assert.equal(wav.readUInt32LE(24), 22050);
  assert.equal(wav.readUInt16LE(34), 16);
  const offset = wav.indexOf("data") + 8;
  return Float32Array.from(
    { length: wav.readUInt32LE(offset - 4) / 2 },
    (_, j) => wav.readInt16LE(offset + j * 2) / 32768,
  );
});

export function wave(signal) {
  const size = signal.length * 2,
    bytes = Buffer.alloc(size + 44);
  bytes.write("RIFF");
  bytes.writeUInt32LE(size + 36, 4);
  bytes.write("WAVEfmt ", 8);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(rate, 24);
  bytes.writeUInt32LE(rate * 2, 28);
  bytes.writeUInt16LE(2, 32);
  bytes.writeUInt16LE(16, 34);
  bytes.write("data", 36);
  bytes.writeUInt32LE(size, 40);
  signal.forEach((x, i) =>
    bytes.writeInt16LE(Math.round(x * 32767), 44 + i * 2),
  );
  return bytes;
}

function curve(points, u) {
  const p = Math.max(0, Math.min(0.999999, u)) * (points.length - 1);
  const k = Math.floor(p),
    mix = p - k;
  return points[k] * (1 - mix) + points[k + 1] * mix;
}
const vowels = {
  a: [840, 1370, 2680],
  o: [540, 930, 2530],
  u: [405, 820, 2290],
  e: [650, 1920, 2740],
  i: [360, 2260, 2960],
  m: [290, 1060, 1950],
  w: [420, 790, 1880],
};
// Suppress ultrasonic products before the 96 -> 48 kHz conversion. Keep the
// upper formants, string harmonics and wood transients in the audible band.
function smooth(input, cutoff) {
  const angle = (tau * cutoff) / renderRate;
  const c = Math.cos(angle);
  for (let k = 0; k < 3; k++) {
    const alpha = sin(angle) * Math.sin((Math.PI * (2 * k + 1)) / 12);
    const b = (1 - c) / (2 * (1 + alpha)),
      a1 = (-2 * c) / (1 + alpha),
      a2 = (1 - alpha) / (1 + alpha);
    let s1 = 0,
      s2 = 0;
    for (let i = 0; i < input.length; i++) {
      const x = input[i],
        y = b * x + s1;
      s1 = 2 * b * x - a1 * y + s2;
      s2 = b * x - a2 * y;
      input[i] = y;
    }
  }
  return input;
}
// Band-limited interpolation keeps a pitched knock from acquiring spurious
// overtones. These samples come from the game's 22.05 kHz mono recordings.
function readKnock(take, pos) {
  const center = Math.floor(pos);
  let total = 0,
    weight = 0;
  for (let k = center - 9; k <= center + 10; k++) {
    const x = Math.PI * (pos - k);
    const sinc = Math.abs(x) < 1e-9 ? 1 : Math.sin(x) / x;
    const w = sinc * (0.42 + 0.5 * Math.cos(x / 10) + 0.08 * Math.cos(x / 5));
    total += (take[k] ?? 0) * w;
    weight += w;
  }
  return total / weight;
}
export function desk(id, durationMs) {
  let seed = 137;
  for (const ch of id) seed = Math.imul(seed ^ ch.charCodeAt(0), 16777619);
  const rand = () =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const bend = () => 2 * rand() - 1;
  const mix = new Float64Array(samples(durationMs));
  // Layers use peak gains. A quieter sound stays quiet when a louder one enters.
  function layer(start, ms, gain, attack, release, fn) {
    const n = samples(ms),
      at = samples(start),
      buf = new Float32Array(n);
    assert(
      at >= 0 && at + n <= mix.length && n > 0,
      id + " at " + start + " + " + ms,
    );
    let max = 1e-8;
    for (let i = 0; i < n; i++) {
      const t = i / renderRate,
        u = i / n;
      const envelope = Math.min(
        1,
        i / samples(attack),
        (n - i - 1) / samples(release),
      );
      const x = fn(t, u, i) * (0.5 - 0.5 * Math.cos(Math.PI * envelope));
      buf[i] = x;
      max = Math.max(max, Math.abs(x));
    }
    for (let i = 0; i < n; i++) mix[at + i] += (buf[i] * gain) / max;
  }
  function hit(t, n = 1, speed = 1, g = 0.78) {
    const take = knocks[n - 1],
      step = (22050 * speed) / renderRate;
    // High bending modes speak at contact and decay before the body of the knock.
    const f = (1970 + n * 69) * Math.sqrt(speed);
    layer(
      t,
      (1000 * (take.length - 2)) / (step * renderRate),
      g,
      0.56,
      11,
      (s, u, i) => {
        const p = tau * f * s;
        const tip =
          0.135 *
          Math.exp(-s * 126) *
          (sin(p) +
            0.73 * sin(1.619 * p) +
            0.39 * sin(2.36 * p) +
            0.34 * sin(3.18 * p));
        return readKnock(take, i * step) + tip;
      },
    );
  }
  function tone(t, d, pitches, g = 0.35, kind = "round", wobble = 0) {
    let p = 0;
    layer(
      t,
      d,
      g,
      Math.min(d / 5, kind === "bow" ? 50 : 7),
      Math.min(d / 3, kind === "bow" ? 75 : 28),
      (s, u) => {
        p +=
          (tau / renderRate) *
          curve(pitches, u) *
          (1 + wobble * sin(tau * (5.3 * s + 0.5 * s * s)));
        if (kind === "bow") {
          let v = 0;
          const bow = 0.86 + 0.14 * sin(tau * 4.9 * s);
          for (let h = 1; h <= 24; h++) {
            const f = h * curve(pitches, u);
            // Violin bridge resonance and a brief, brighter change of bow.
            const bridge = 1 + 0.96 / (1 + ((f - 2940) / 770) ** 2);
            const pressure = 1 + (0.51 * Math.exp(-s * 24) * h) / 10;
            v +=
              (sin(h * p + 0.13 * h + 0.031 * sin(tau * (6.3 + 0.21 * h) * s)) *
                bridge *
                pressure *
                (h === 2 ? 0.69 : 1)) /
              h ** 1.03;
          }
          return bow * v;
        }
        if (kind === "brass")
          return (
            (sin(p) +
              0.6 * sin(2 * p) +
              0.29 * sin(3 * p) +
              0.12 * sin(4 * p)) *
            (0.72 + 0.28 * sin(8 * s))
          );
        if (kind === "whistle")
          return (
            (sin(p) + 0.35 * sin(p * 1.032) + 0.13 * sin(p * 2)) *
            (0.92 + 0.08 * sin(s * 189))
          );
        if (kind === "reed")
          return (
            Math.tanh(1.4 * sin(p) + 0.4 * sin(3 * p)) *
            (0.82 + 0.18 * sin(tau * 12 * s))
          );
        return (
          sin(p) +
          0.32 * sin(2 * p) +
          0.15 * sin(3 * p) +
          0.067 * sin(4 * p) +
          (0.063 * sin(5 * p) + 0.045 * sin(7 * p) + 0.026 * sin(9 * p)) *
            (0.6 + 0.4 * Math.exp(-s * 17))
        );
      },
    );
  }
  // Vary the formant bands continuously so pitch changes never switch a partial on or off.
  function voice(t, d, phones, pitches, g = 0.62, shake = 0.018) {
    const bands = Array.from(phones, (c) => vowels[c]);
    let phase = 0;
    const formants = [0, 1, 2].map((k) => bands.map((b) => b[k]));
    const bends = Array.from({ length: 7 }, bend);
    // The pitch and vowel shape carry the voice. Keep the original onset
    // envelope without adding inharmonic breath underneath the note.
    layer(t, d, g, Math.min(20, d * 0.2), Math.min(75, d * 0.3), (s, u) => {
      const f =
        curve(pitches, u) *
        (1 +
          0.012 * curve(bends, u) +
          shake * sin(tau * (s * 6.8 + s * s * 0.8)));
      phase += (tau * f) / renderRate;
      const b0 = curve(formants[0], u),
        b1 = curve(formants[1], u),
        b2 = curve(formants[2], u);
      const bell = (x) => 1 / (1 + x * x);
      // Moving upper resonances give the voice definition in the opening
      // syllable. Roll off individual harmonics smoothly as pitch changes.
      const opening = Math.exp(-s * 14);
      let y = 0.158 * sin(phase);
      for (let h = 1; h <= 46; h++) {
        const freq = h * f;
        if (freq >= 14200) break;
        const upper =
          0.53 * bell((freq - b2) / 300) +
          0.42 * bell((freq - 3570 - 0.14 * (b1 - 1220)) / 390) +
          0.29 * bell((freq - 4780) / 510) +
          0.19 * bell((freq - 6470) / 640);
        const weight =
          (0.037 +
            0.94 * bell((freq - b0) / 159) +
            0.7 * bell((freq - b1) / 215) +
            (1 + 0.57 * opening) * upper) /
          h ** 0.72;
        const taper = Math.max(0, Math.min(1, (14200 - freq) / 4300));
        const jitter =
          0.023 * h * sin(8.17 * s + 0.04 * h) + 0.004 * h * sin(92.6 * s);
        y += sin(h * phase - 0.3 * h + 0.013 * h * h + jitter) * weight * taper;
      }
      y *= 1 - 0.7 * Math.exp(-s * 23);
      return (
        y *
        (0.92 + 0.08 * sin(tau * 6.7 * s)) *
        Math.pow(sin(Math.PI * u), 0.38)
      );
    });
  }
  function plink(t, f, g = 0.4, d = 275, metal = false) {
    const ratio = metal ? 2.72 : 3.82;
    layer(t, d, g, 1.2, 22, (s, u) => {
      const p = tau * f * s;
      return (
        Math.exp(-4.5 * u) *
        (sin(p) +
          0.36 * sin(2.003 * p) * Math.exp(-4 * u) +
          0.34 * sin(ratio * p) * Math.exp(-6 * u) +
          0.18 * sin(5.22 * p) * Math.exp(-11 * u) +
          0.13 * sin(6.82 * p) * Math.exp(-19 * u) +
          0.08 * sin(8.41 * p) * Math.exp(-32 * u))
      );
    });
  }
  function pop(t, f = 540, g = 0.5, d = 108) {
    let p = 0;
    layer(t, d, g, 1.1, 12, (s, u) => {
      p += (tau / renderRate) * f * (0.58 + 1.42 * (1 - Math.exp(-u * 5)));
      const rim =
        (0.25 * sin(3 * p) +
          0.14 * sin(4 * p) +
          0.095 * sin(5 * p) +
          0.058 * sin(7 * p)) *
        Math.exp(-u * 7);
      return (sin(p) + 0.33 * sin(2 * p) + rim) * Math.exp(-u * 5.5);
    });
  }
  function crunch(t, g = 0.38, n = 9, span = 105) {
    // Separate the bites. Short, pitched wood taps read clearly on a phone.
    const count = Math.max(2, Math.min(Math.ceil(n / 4), Math.ceil(span / 38)));
    for (let i = 0; i < count; i++) {
      const j = t + Math.round((span * (i + 0.19 * rand())) / count);
      const f = 490 + rand() * 380;
      hit(
        j,
        1 + (i % 9),
        1.13 + rand() * 0.44,
        g * (0.64 - (0.29 * i) / count),
      );
      plink(j + 4, f, g * 0.28, 79);
    }
  }
  function glint(t, f = 1050, g = 0.24) {
    plink(t, f, g, 360, true);
    plink(t + 72, f * 1.5, g * 0.85, 420, true);
  }
  function laugh(t, p = 245, g = 0.63, len = 180) {
    voice(
      t + 22,
      len,
      "aaou",
      [p * 0.65, p * 1.26, p * 1.3, p * 1.05, p * 0.86, p * 0.62],
      g,
      0.036,
    );
  }
  function kiss(t) {
    voice(t - 195, 188, "mmu", [260, 360, 440], 0.37);
    pop(t, 585, 0.67, 93);
    glint(t + 105, 1150, 0.24);
  }
  function thump(t, g = 0.7) {
    tone(t, 161, [196, 105, 85, 76], g * 0.72);
    hit(t, 6, 0.73, g * 0.67);
  }
  function finish(volume = 1) {
    // Keep the cue dry so rests stay silent between actions.
    const out = new Float64Array(mix.length);
    let hp = 0,
      prev = 0,
      peak = 0,
      sum = 0,
      highest = 0;
    const window = samples(160);
    for (let i = 0; i < out.length; i++) {
      const value = mix[i];
      hp = 0.992 * hp + value - prev;
      prev = value;
      out[i] = hp * Math.min(1, (out.length - i - 1) / samples(38));
      sum += out[i] ** 2 - (i >= window ? out[i - window] ** 2 : 0);
      highest = Math.max(highest, sum / window);
      peak = Math.max(peak, Math.abs(out[i]));
    }
    assert(peak > 0.01 && Number.isFinite(peak), id);
    // Preserve dynamics. Leave headroom for the brief attacks.
    const gain = volume * Math.min(0.84 / peak, 0.094 / Math.sqrt(highest));
    const filtered = smooth(out, 14500);
    const pcm = new Float64Array(out.length / 2);
    for (let i = 0; i < pcm.length; i++) {
      const x = filtered[2 * i] * gain,
        level = Math.abs(x);
      const v =
        level < 0.6
          ? x
          : Math.sign(x) * (0.6 + 0.16 * Math.tanh((level - 0.6) / 0.16));
      pcm[i] = v * Math.min(1, i / 96, (pcm.length - 1 - i) / 288);
    }
    return pcm;
  }
  return {
    hit,
    tone,
    voice,
    plink,
    pop,
    crunch,
    glint,
    laugh,
    kiss,
    thump,
    finish,
    rand,
  };
}
