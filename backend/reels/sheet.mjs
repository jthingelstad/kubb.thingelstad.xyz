// A game's score sheet for the api (backend/api/API.md "A game's score sheet"): the
// game played again on the engine it was played on, and the Planet Kubb Notation file
// its `sheet()` writes, what the web's engine.sheet() gives at a match's end
// (src/net/record.js). The api function asks with { sheet: <replay or recording> } and
// waits; this reads and writes nothing, and logs nothing itself.
//
//   sheetOf({ sheet, carried | sources+engine, engines }) ->
//     sheet: a kept pitch replay (its JSON text, or the object: `log`, and its `setup` or
//            `start`), as verify.mjs takes it; or a match played on one device as `game`
//            keeps it: { engine, start, actions, hashes? }
//     -> { ok: true, engine, name, text }
//     -> { ok: false, why }   why: "shape", "engine" (not one this function carries),
//        "kid" (Kid rules keep no sheet), "does-not-replay" (refused, or a hash the
//        engine does not reach), "no-sheet" (the engine wrote none), "engine-error"
//
// It holds the game to nothing else: the sheet goes only to a player whose own game it
// is, and is what that player's own engine would have written.
import { Engine } from "../../src/engine/index.js";
import { useRoomEngine } from "../../src/net/lobby.js";
import { carriedLookup } from "./carried.mjs";
import { majorMinor } from "./tag.mjs";

const no = (why) => ({ ok: false, why });
const isObj = (x) => !!x && typeof x === "object" && !Array.isArray(x);

// The replay's inputs (replayLoad's) and its options, or null when it is no game.
function inputsOf(sheet) {
  let r = sheet;
  if (typeof r === "string") {
    try {
      r = JSON.parse(r);
    } catch {
      return null;
    }
  }
  if (!isObj(r)) return null;
  if (Array.isArray(r.actions)) {
    // a recording from one device
    if (typeof r.start !== "string") return null;
    const hashes = Array.isArray(r.hashes) ? r.hashes : [];
    return {
      engine: r.engine,
      input: {
        start: r.start,
        log: r.actions.map((a, i) => ({ a, h: hashes[i] ?? undefined })),
        names: "check",
      },
    };
  }
  if (!Array.isArray(r.log) || (typeof r.start !== "string" && !isObj(r.setup)))
    return null;
  return {
    engine: r.engine,
    input: {
      ...(typeof r.start === "string"
        ? { start: r.start }
        : { setup: r.setup }),
      h0: r.h0 ?? undefined,
      log: r.log.map((x) => ({ a: x?.a, h: x?.h ?? undefined })),
      players: r.players ?? undefined,
      names: "check",
    },
  };
}

// The rules a game was played under, from its setup or its start's options.
function rulesOf(input) {
  if (isObj(input.setup)) return input.setup.rules ?? null;
  try {
    return JSON.parse(input.start)?.opts?.rules ?? null;
  } catch {
    return null;
  }
}

export async function sheetOf({
  sheet,
  carried,
  sources,
  engine,
  engines = [],
}) {
  const got = inputsOf(sheet);
  if (!got) return no("shape");
  const played = majorMinor(got.engine);
  const own = played
    ? carriedLookup({ carried, engine, sources })(played)
    : null;
  if (!own || majorMinor(own.engine) !== played || !engines.includes(played))
    return no("engine");
  if (rulesOf(got.input) === "kid") return no("kid");
  let e = null;
  try {
    e = await Engine.create({ sources: own.sources });
    useRoomEngine(e);
    try {
      e.call("replayLoad", got.input);
    } catch {
      return no("does-not-replay");
    }
    const info = e.call("replayFinish");
    if (info.refusedAt != null || info.differs) return no("does-not-replay");
    const s = e.sheet();
    if (
      !isObj(s) ||
      typeof s.text !== "string" ||
      !s.text ||
      typeof s.name !== "string"
    )
      return no("no-sheet");
    return {
      ok: true,
      engine: e.version ?? own.engine,
      name: s.name,
      text: s.text,
    };
  } catch {
    return no("engine-error");
  } finally {
    try {
      e?.lua.global.close();
    } catch {
      // closed already
    }
  }
}
