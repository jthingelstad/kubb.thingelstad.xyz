// The emote sounds (art/emotes/README.md "Emote sound standard"): one WAV a catalog
// emote into public/art/emotes/sounds/ (ignored by git; tools/emotes.mjs publishes them
// to the site bucket) and public/art/emotes/sound-index.json (in git). Never rewrites
// the catalog or the APNG exports.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { score } from "../source/sounds.mjs";
import { desk, wave, rate } from "./sound-studio.mjs";

const root = new URL("../../../public/art/emotes/", import.meta.url);
const catalog = JSON.parse(readFileSync(new URL("catalog.json", root)));
// Fixed per-cue trims in dB match the previous mix at the same integrated
// loudness. New cues default to unity and keep their own dynamics.
const trims = JSON.parse(
  readFileSync(new URL("../source/sound-trims.json", import.meta.url)),
);
const output = new URL("sounds/", root);
mkdirSync(output, { recursive: true });
const hashes = new Set();
const index = {
  schemaVersion: 1,
  catalogRevision: catalog.catalogRevision,
  format: "wav",
  encoding: "pcm_s16le",
  sampleRate: rate,
  channels: 1,
  plays: 1,
  offsetMs: 0,
  emotes: {},
};
let maxPeak = 0,
  count = 0;
for (const {
  id,
  revision,
  still,
  poseTimeMs,
  durationMs,
  plays,
} of catalog.emotes) {
  assert.equal(plays, 1);
  const gain = 10 ** ((trims[id] ?? 0) / 20);
  const signal = score(id, desk(id, durationMs)).map((sample) => sample * gain);
  assert.equal(signal.length, (rate * durationMs) / 1000);
  const peak = signal.reduce((n, x) => Math.max(n, Math.abs(x)), 0);
  const audible = signal.filter((x) => Math.abs(x) > 0.005).length;
  assert(peak < 0.8 && peak > 0.09 && audible > 0.04 * rate, id);
  assert(signal[0] === 0 && signal.at(-1) === 0, id);
  maxPeak = Math.max(peak, maxPeak);
  const bytes = wave(signal);
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  assert(!hashes.has(sha256), id);
  hashes.add(sha256);
  const asset = "sounds/" + id + "." + sha256.slice(0, 12) + ".wav";
  const entry = {
    asset,
    sha256,
    byteLength: bytes.length,
    durationMs,
    animationRevision: revision,
    still,
    poseTimeMs,
  };
  index.emotes[id] = entry;
  writeFileSync(new URL(asset, root), bytes);
  count += bytes.length;
}
const json = JSON.stringify(index, null, 2);
writeFileSync(new URL("sound-index.json", root), json + "\n");
console.log(
  `${hashes.size} unique cues, ${count} bytes, maximum peak ${(20 * Math.log10(maxPeak)).toFixed(2)} dBFS`,
);
