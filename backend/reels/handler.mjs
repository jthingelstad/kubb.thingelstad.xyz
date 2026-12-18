// The reel function on AWS (kubb-xyz-site-reels; its name is from the highlight reels it
// once rendered, which went in web 3.0.24: docs/CHECKS.md). It carries the engines and
// answers the api function, which waits for each answer: one check of a shared match
// against the computer, { check: g }; one check of a finished pitch match's result,
// { verify: <its kept replay with its final snapshot, JSON text> } (backend/api/API.md
// "Verified results"); one badges job, { badges: job } (API.md "Badges": a match's
// facts, or players' badges counted); or one game's score sheet, { sheet: <kept replay
// or one-device recording> } (API.md "A game's score sheet"). The work is check.mjs,
// verify.mjs, badges.mjs and sheet.mjs; this file is the adapters and the package's own
// engines. It reads and writes nothing: it answers. Anything else is refused.
//
//   REEL_ENGINES  the engine major.minors this function carries ("0.7", "0.8,0.7")
//
// tools/reels-bundle.mjs packages this with one Lua bundle per engine the site carries
// (engines/<major.minor>.json: { engine, sources }) and wasmoon beside it. A match is
// checked on its own engine (docs/ENGINES.md); an engine's bundle is read the first
// time a match of it comes, and kept.

import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { logLine } from "../log.mjs";
import { carriedLookup } from "./carried.mjs";
import { checkShare } from "./check.mjs";
import { verifyMatch } from "./verify.mjs";
import { runBadges } from "./badges.mjs";
import { sheetOf } from "./sheet.mjs";
import { majorMinor, parseEngines } from "./tag.mjs";

const here = (name) => fileURLToPath(new URL(`./${name}`, import.meta.url));

// The engines in a package's engines/ folder: mm -> { engine, sources } | null, each
// read the first time it is asked for.
export function packageEngines(dir = here("engines")) {
  const names = new Set(
    fs
      .readdirSync(dir)
      .map((f) => /^(\d{1,4}\.\d{1,4})\.json$/.exec(f)?.[1])
      .filter(Boolean),
  );
  const read = new Map();
  const carried = (mm) => {
    if (!names.has(mm)) return null;
    if (!read.has(mm)) {
      const lua = JSON.parse(fs.readFileSync(`${dir}/${mm}.json`, "utf8"));
      read.set(
        mm,
        majorMinor(lua.engine) === mm
          ? { engine: lua.engine, sources: lua.sources }
          : null,
      );
    }
    return read.get(mm);
  };
  carried.list = () => [...names];
  return carried;
}

// A check, answered to the api function that waits for it. Logged: the step that
// failed, the engine and the size, never a name.
export async function checkHandler(
  event,
  { carried, sources, engine, engines },
) {
  const t0 = Date.now();
  const out = await checkShare({
    g: event.check,
    // the signed-in sharer's card name, from the api (backend/api/core.mjs share)
    vouched: Array.isArray(event.vouched)
      ? event.vouched.filter((n) => typeof n === "string")
      : [],
    carried,
    sources,
    engine,
    engines,
  });
  logLine({
    event: "check",
    check: out.ok ? "ok" : out.why,
    step: out.ok ? null : out.step,
    // the engine it was checked on, or null when it was none this function carries
    engine:
      carriedLookup({ carried, engine, sources })(
        majorMinor(event.check?.engine),
      )?.engine ?? null,
    played:
      typeof event.check?.engine === "string"
        ? event.check.engine.slice(0, 64)
        : null,
    actions: Array.isArray(event.check?.log) ? event.check.log.length : null,
    ms: Date.now() - t0,
  });
  return out;
}

// A finished pitch match's result checked, answered to the api function that waits for
// it. Logged: the step that failed, the engine and the size, never a name.
export async function verifyHandler(
  event,
  { carried, sources, engine, engines },
) {
  const t0 = Date.now();
  const out = await verifyMatch({
    replay: event.verify,
    facts: event.facts,
    carried,
    sources,
    engine,
    engines,
  });
  let played = null;
  let actions = null;
  try {
    const r =
      typeof event.verify === "string" ? JSON.parse(event.verify) : null;
    played = typeof r?.engine === "string" ? r.engine.slice(0, 64) : null;
    actions = Array.isArray(r?.log) ? r.log.length : null;
  } catch {
    // unreadable: verifyMatch said so
  }
  logLine({
    event: "verify",
    verify: out.ok ? "ok" : out.why,
    step: out.ok ? null : out.step,
    engine: out.engine ?? null,
    played,
    actions,
    ms: Date.now() - t0,
  });
  return out;
}

// A match's badge facts, or players' badges counted, answered to the api function that
// waits for it (backend/api/API.md "Badges"). Logged: the kind, the answer's why and the
// time, never a name or an account.
export async function badgesHandler(
  event,
  { carried, sources, engine, engines },
) {
  const t0 = Date.now();
  const out = await runBadges({
    job: event.badges,
    carried,
    sources,
    engine,
    engines,
  });
  logLine({
    event: "badges",
    // "final": a device match's facts from its final snapshot, nothing played again
    kind: event.badges?.facts
      ? event.badges.facts.final && !event.badges.facts.game
        ? "final"
        : "facts"
      : event.badges?.count
        ? "count"
        : null,
    badges: out.ok ? "ok" : out.why,
    engine: out.engine ?? null,
    ms: Date.now() - t0,
  });
  return out;
}

// A game's score sheet, answered to the api function that waits for it (backend/api
// API.md "A game's score sheet"). Logged: the answer's why, the engine, the size and
// the time, never a name or the sheet.
export async function sheetHandler(
  event,
  { carried, sources, engine, engines },
) {
  const t0 = Date.now();
  const out = await sheetOf({
    sheet: event.sheet,
    carried,
    sources,
    engine,
    engines,
  });
  logLine({
    event: "sheet",
    sheet: out.ok ? "ok" : out.why,
    engine: out.engine ?? null,
    bytes: out.ok ? out.text.length : null,
    ms: Date.now() - t0,
  });
  return out;
}

// Each job reads the package's engines the first time one comes.
let carried = null;
const JOBS = [
  ["badges", badgesHandler],
  ["sheet", sheetHandler],
  ["verify", verifyHandler],
  ["check", checkHandler],
];
export async function handler(event) {
  const job =
    event && typeof event === "object"
      ? JOBS.find(([key]) => key in event)
      : null;
  // a render's { room, v, tag } from before web 3.0.24, or anything else: no job here
  if (!job) throw new Error("not a job this function does");
  carried ??= packageEngines();
  return job[1](event, {
    carried,
    engines: parseEngines(process.env.REEL_ENGINES),
  });
}
