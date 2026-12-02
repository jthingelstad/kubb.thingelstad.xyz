// tests/fixtures/replay-north-south.json: a kept replay (src/net/lobby.js replayOf) of a
// whole computer-against-computer match, Mighty Maple (Team A) against Lucky Larch (Team
// B), generated names as every kept match now has (the engine's docs/NAMES.md; the file
// keeps its old name, from when the sides were North and South). With seed 2 Lucky
// Larch topples the king under 1.4 (seed 22 under 0.13 to 1.0; seed 15 under 1.5; seed 24
// under 1.7; seed 8 under 1.8 to 1.11; seed 12 under 1.12) (the tests read "Lucky Larch 1, Mighty Maple 0"),
// played through this checkout's engine. The embed and
// pitch pages tests serve it; tests/engine/fixtures fails when the engine no longer plays
// it to the hashes it carries. After an engine change that moves hashes (a new minor
// version), write it again, and if South no longer wins choose another seed for that
// engine in seedFor (an older engine's fixture keeps its own seed):
//
//   node tools/replay-fixture.mjs           write the fixture
//   node tools/replay-fixture.mjs --check   fail unless the file is what it would write
//
// Each older engine the site carries (docs/ENGINES.md) keeps its own,
// tests/fixtures/replay-north-south-<major.minor>.json, played on that engine:
// `--engine <major.minor>` writes or checks it. When a new minor is vendored with
// --keep, the fixture the old newest played moves to its major.minor's name.
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { Engine } from "../src/engine/index.js";
import { replayOf, useRoomEngine } from "../src/net/lobby.js";
import { bundleLua, carriedEngines } from "./lua-bundle.mjs";

export const FIXTURE = "tests/fixtures/replay-north-south.json";

// The fixture a carried engine plays: the newest's is FIXTURE.
export function fixtureFor(mm, newest = carriedEngines()[0].mm) {
  return mm === newest
    ? FIXTURE
    : `tests/fixtures/replay-north-south-${mm}.json`;
}

// The seed an engine's fixture is played with: 6 up to 0.9, where South wins; 22 from
// 0.13, where seed 6 has North win; 2 from 1.4, where seed 22 has Mighty Maple win; 15
// from 1.5, where seed 2 has Mighty Maple win (Lucky Larch in 10 turns, as on 1.4); 24 from
// 1.7, where seed 15 has Mighty Maple win. On 1.8 seed 8 gives Lucky Larch the king in eight turns.
// 12 from 1.12, where seed 8 ends with Mighty Maple resigning: Lucky Larch takes the king.
export function seedFor(version) {
  const [major, minor] = String(version).split(".").map(Number);
  if (major === 0) return minor < 13 ? 6 : 22;
  if (major === 1 && minor < 4) return 22;
  if (major === 1 && minor < 5) return 2;
  if (major === 1 && minor < 7) return 15;
  if (major === 1 && minor < 8) return 24;
  return major === 1 && minor < 12 ? 8 : 12;
}

export const SETUP = {
  seed: 6,
  cpu: "both",
  start: { year: 2026, month: 11, day: 15, hour: 10, min: 0 },
  maxTurns: 40,
  teams: {
    A: { name: "Mighty Maple", players: [{ name: "Mighty Maple" }] },
    B: { name: "Lucky Larch", players: [{ name: "Lucky Larch" }] },
  },
};

// The match played to its end: the replay as the rooms table keeps it, as text.
export async function playFixture(sources = bundleLua()) {
  const engine = await Engine.create({ sources });
  useRoomEngine(engine);
  const setup = { ...SETUP, seed: seedFor(engine.version) };
  engine.newMatch(setup);
  const h0 = engine.hash().hash;
  const log = [];
  for (let frames = 0; engine.need().kind !== "over"; frames++) {
    if (frames > 1e6) throw new Error("the fixture match never ended");
    const out = engine.frame({ dt: 1 / 60 });
    if (out.action) log.push({ a: out.action, h: engine.hash().hash });
  }
  const replay = replayOf({
    over: true,
    n: 1,
    seq: log.length,
    setup,
    h0,
    log,
    snap: engine.snapshot(),
    hash: engine.hash().hash,
    players: { A: [], B: [] },
    cpu: "both",
    // the engine that played it, as START stamps a match (docs/ENGINES.md)
    engine: engine.version.split(".").slice(0, 2).join("."),
  });
  return JSON.stringify(replay) + "\n";
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const i = args.indexOf("--engine");
  const mm = i < 0 ? carriedEngines()[0].mm : args[i + 1];
  const file = fixtureFor(mm);
  const text = await playFixture(bundleLua(mm));
  const again = `node tools/replay-fixture.mjs${i < 0 ? "" : ` --engine ${mm}`}`;
  if (args.includes("--check")) {
    if (!fs.existsSync(file) || fs.readFileSync(file, "utf8") !== text) {
      console.error(`${file} is stale: ${again}`);
      process.exit(1);
    }
    console.log(`${file} is current`);
  } else {
    fs.writeFileSync(file, text);
    const n = JSON.parse(text).log.length;
    console.log(`wrote ${file}: ${n} actions`);
  }
}
