// The emotes the pitch server knows (docs/EMOTES.md "On the pitch", PROTOCOL.md section
// 5 "emote"): backend/pitch-server/emotes.json is what the Worker needs of the one
// catalog, public/art/emotes/catalog.json, written here and held to it by `npm run
// check`, so the pitch can never refuse an emote the catalog has or take one it does not.
//
//   { "emotes": { "<id>": <n> }, "free": ["<id>"] }
//
// `emotes` maps each emote's stable id to its stable number `n` (the bit `n - 1` of a
// card's `e`), in catalog order; `free` lists the catalog's `defaultAvailable` emotes,
// which every account owns. Nothing else of the catalog (art, tiers, prices) is the
// pitch's. A new emote is a catalog change, then `write`, then a pitch server deploy.
//
//   node tools/pitch-emotes.mjs write    writes it from the catalog
//   node tools/pitch-emotes.mjs check    fails when it is not the catalog's
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const CATALOG_FILE = path.join(
  here,
  "public",
  "art",
  "emotes",
  "catalog.json",
);
export const PITCH_EMOTES_FILE = path.join(
  here,
  "backend",
  "pitch-server",
  "emotes.json",
);

// What the pitch server carries of a catalog, checked as it is made: every id once,
// every n a positive integer once.
export function pitchEmotes(catalog) {
  if (!Array.isArray(catalog?.emotes))
    throw new Error("the catalog has no emotes list");
  const emotes = {};
  const free = [];
  const seen = new Set();
  for (const e of catalog.emotes) {
    if (typeof e.id !== "string" || !/^[a-z0-9-]{1,40}$/.test(e.id))
      throw new Error(`not an emote id: ${JSON.stringify(e.id)}`);
    if (!Number.isInteger(e.n) || e.n < 1 || e.n > 512)
      throw new Error(`${e.id}: n must be 1 to 512`);
    if (e.id in emotes) throw new Error(`${e.id} is in the catalog twice`);
    if (seen.has(e.n)) throw new Error(`${e.id}: n ${e.n} is taken`);
    seen.add(e.n);
    emotes[e.id] = e.n;
    if (e.defaultAvailable === true) free.push(e.id);
  }
  return { emotes, free };
}

export const pitchEmotesText = (p) => `${JSON.stringify(p, null, 2)}\n`;

function main(mode) {
  const catalog = JSON.parse(fs.readFileSync(CATALOG_FILE, "utf8"));
  const text = pitchEmotesText(pitchEmotes(catalog));
  const rel = path.relative(here, PITCH_EMOTES_FILE);
  if (mode === "write") {
    fs.writeFileSync(PITCH_EMOTES_FILE, text);
    console.log(`wrote ${rel}`);
    return;
  }
  if (mode !== "check") {
    console.error("usage: node tools/pitch-emotes.mjs write | check");
    process.exit(2);
  }
  const kept = fs.existsSync(PITCH_EMOTES_FILE)
    ? fs.readFileSync(PITCH_EMOTES_FILE, "utf8")
    : "";
  if (kept !== text) {
    console.error(
      `${rel} is not the emote catalog's: run node tools/pitch-emotes.mjs write`,
    );
    process.exit(1);
  }
  const { emotes, free } = JSON.parse(text);
  console.log(
    `${rel} is the catalog's (${Object.keys(emotes).length} emotes, ${free.length} free)`,
  );
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  main(process.argv[2]);
