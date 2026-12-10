// The generated names' word lists for the pitch server, which knows no Lua (the engine's
// docs/NAMES.md section 6, docs/SESSION.md "Names"): backend/pitch-server/names-words.json
// is the vendored engine's own `names.words` answer, written here at sync time and
// checked against the engine by `npm run check`, so the server's check and the engine's
// can never hold different words. Its `hash` is the engine's; a client can compare it.
// The site serves the same answer as /names-words.json (tools/build.mjs, docs/VERSIONS.md
// "names-words.json"), for the Apple apps to give their engines with names.extend.
//
// Beside it, backend/pitch-server/pitch-names.json: every name the engine's pitch-name
// generator makes (2.1, `tw.pitchnames.all()`, the scenes' themed names), which names.words
// does not carry, so the api can judge a pitch's place's name (backend/api/social.mjs
// pitchNameValid) as the engine's `pitch.checkName` does.
//
//   node tools/names-words.mjs write    writes both from vendor/engine
//   node tools/names-words.mjs check    fails when either is not the engine's answer
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Engine } from "../src/engine/index.js";
import { bundleLua } from "./lua-bundle.mjs";

const here = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const WORDS_FILE = path.join(
  here,
  "backend",
  "pitch-server",
  "names-words.json",
);

export const PITCH_NAMES_FILE = path.join(
  here,
  "backend",
  "pitch-server",
  "pitch-names.json",
);

export const TYPED_RULES_FILE = path.join(
  here,
  "backend",
  "api",
  "typed-rules.json",
);

// where the site serves the newest engine's words, on throwingwood.com and play.
export const NAMES_WORDS_PATH = "/names-words.json";

export async function engineWords() {
  const e = await Engine.create({ sources: bundleLua() });
  try {
    return e.call("names.words", {});
  } finally {
    try {
      e.lua.global.close();
    } catch {
      // closed already
    }
  }
}

export const wordsText = (w) => `${JSON.stringify(w, null, 2)}\n`;

// Every generated pitch name, sorted, with the engine's version; null for an engine
// without pitch names (before 2.1).
export async function enginePitchNames() {
  const e = await Engine.create({ sources: bundleLua() });
  try {
    const text = e.lua.doStringSync(
      'if not tw.pitchnames then return "" end return table.concat(tw.pitchnames.all(), "\\n")',
    );
    const names = String(text ?? "")
      .split("\n")
      .filter(Boolean);
    return names.length ? { engine: e.version, names } : null;
  } finally {
    try {
      e.lua.global.close();
    } catch {
      // closed already
    }
  }
}
// The engine's typed-name rules, or null for an engine before 3.0.1.
export async function engineTypedRules() {
  const e = await Engine.create({ sources: bundleLua() });
  try {
    try {
      return e.call("names.typedRules", {});
    } catch {
      return null;
    }
  } finally {
    try {
      e.lua.global.close();
    } catch {
      // closed already
    }
  }
}
export const typedRulesText = (r) => `${JSON.stringify(r ?? null, null, 2)}\n`;

export const pitchNamesText = (p) =>
  `${JSON.stringify(p ?? { engine: null, names: [] }, null, 2)}\n`;

async function main(mode) {
  const text = wordsText(await engineWords());
  const pitchText = pitchNamesText(await enginePitchNames());
  const typedText = typedRulesText(await engineTypedRules());
  if (mode === "write") {
    fs.writeFileSync(WORDS_FILE, text);
    fs.writeFileSync(PITCH_NAMES_FILE, pitchText);
    fs.writeFileSync(TYPED_RULES_FILE, typedText);
    console.log(
      `wrote ${path.relative(here, WORDS_FILE)}, pitch-names.json and ${path.relative(here, TYPED_RULES_FILE)}`,
    );
    return;
  }
  if (mode !== "check") {
    console.error("usage: node tools/names-words.mjs write | check");
    process.exit(2);
  }
  const keptPitch = fs.existsSync(PITCH_NAMES_FILE)
    ? fs.readFileSync(PITCH_NAMES_FILE, "utf8")
    : "";
  if (keptPitch !== pitchText) {
    console.error(
      `${path.relative(here, PITCH_NAMES_FILE)} is not the vendored engine's pitch names: run node tools/names-words.mjs write`,
    );
    process.exit(1);
  }
  const keptTyped = fs.existsSync(TYPED_RULES_FILE)
    ? fs.readFileSync(TYPED_RULES_FILE, "utf8")
    : "";
  if (keptTyped !== typedText) {
    console.error(
      `${path.relative(here, TYPED_RULES_FILE)} is not the vendored engine's names.typedRules: run node tools/names-words.mjs write`,
    );
    process.exit(1);
  }
  const kept = fs.existsSync(WORDS_FILE)
    ? fs.readFileSync(WORDS_FILE, "utf8")
    : "";
  if (kept !== text) {
    console.error(
      `${path.relative(here, WORDS_FILE)} is not the vendored engine's names.words: run node tools/names-words.mjs write`,
    );
    process.exit(1);
  }
  console.log(
    `${path.relative(here, WORDS_FILE)} is the engine's names.words (${JSON.parse(text).hash})`,
  );
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  await main(process.argv[2]);
