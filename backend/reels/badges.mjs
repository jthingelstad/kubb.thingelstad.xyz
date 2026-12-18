// The engine's badges for the api (backend/api/API.md "Badges"; the engine's
// docs/BADGES.md): a finished match's facts, played again on the engine it was played
// on, and a player's badges counted from their stored facts. The api function asks with
// { badges: job } and waits; this reads and writes nothing, and logs nothing itself.
//
//   runBadges({ job, carried | sources+engine, engines }) ->
//     job { facts: { replay | game, date, where, series? } }
//       replay: a kept pitch replay (its JSON text, or the object), with its setup or a
//               start snapshot that is exactly a new match's (as verify.mjs holds it)
//       game:   a match played on one device, as `game` keeps it: { engine, start, actions,
//               hashes? } (the start snapshot held to checkStart the same way)
//       final:  { engine, snap }, a match on one device read from its final snapshot, as
//               the device says it ended: the engine's own facts with nothing played again
//               (milliseconds, where a replay takes seconds) and nothing checked, for the
//               api's payment at once (API.md "Badges", "Paid at once, checked after");
//               the facts that need a replay (`behind`, `comeback`) read none
//       -> { ok: true, engine, match, seats } | { ok: false, why }
//     job { count: { players: [[record, ...], ...], season? } }
//       -> { ok: true, engine, counts: [badges.count's answer, ...], adornments }
//          on the newest engine this function carries that has badges
//
// why: "engine" (an engine this function does not carry, or one before badges: 2.1),
// "does-not-replay" (the start or the log the engine will not take), "shape", or the
// engine's own refusal (badges.facts says why).
import { Engine } from "../../src/engine/index.js";
import { useRoomEngine } from "../../src/net/lobby.js";
import { carriedLookup } from "./carried.mjs";
import { hasBadges, majorMinor } from "./tag.mjs";
import { errorLine, logLine } from "../log.mjs";

const no = (why) => ({ ok: false, why });

// The newest of `engines` (major.minors) with badges, or null.
function newestWithBadges(engines) {
  const list = engines.filter(hasBadges).map((mm) => mm.split(".").map(Number));
  list.sort((x, y) => y[0] - x[0] || y[1] - x[1]);
  return list.length ? list[0].join(".") : null;
}

async function withEngine(own, fn) {
  let e = null;
  try {
    e = await Engine.create({ sources: own.sources });
    useRoomEngine(e);
    return await fn(e);
  } finally {
    try {
      e?.lua.global.close();
    } catch {
      // closed already
    }
  }
}

async function facts(job, lookup, engines, log) {
  let r = job.replay ?? null;
  if (typeof r === "string") {
    try {
      r = JSON.parse(r);
    } catch {
      r = null;
    }
  }
  const g = job.game ?? null;
  const fin = job.final ?? null;
  const from = r ?? g ?? fin;
  if (!from || typeof from !== "object") return no("shape");
  const played = majorMinor(from.engine);
  if (!played || !hasBadges(played) || !engines.includes(played))
    return no("engine");
  const own = lookup(played);
  if (!own || majorMinor(own.engine) !== played) return no("engine");
  let inputs;
  if (r) {
    if (
      !Array.isArray(r.log) ||
      (typeof r.start !== "string" && (!r.setup || typeof r.setup !== "object"))
    )
      return no("shape");
    inputs = {
      ...(typeof r.start === "string"
        ? { start: r.start }
        : { setup: r.setup }),
      h0: r.h0 ?? undefined,
      log: r.log.map((x) => ({ a: x?.a, h: x?.h ?? undefined })),
      players: r.players ?? undefined,
    };
  } else if (fin && !g) {
    if (typeof fin.snap !== "string" || !fin.snap) return no("shape");
    inputs = { start: fin.snap, log: [] };
  } else {
    if (typeof g.start !== "string" || !Array.isArray(g.actions))
      return no("shape");
    const hashes = Array.isArray(g.hashes) ? g.hashes : [];
    inputs = {
      start: g.start,
      log: g.actions.map((a, i) => ({ a, h: hashes[i] ?? undefined })),
    };
  }
  return withEngine(own, (e) => {
    // a start snapshot only when it is exactly a new match's: a made-up position would
    // earn what its maker liked (as verify.mjs and the share check hold it). A final
    // snapshot is no new match: what it earns is paid at once and checked after, by the
    // match played again from its start (the api's device check)
    const finalOnly = !!fin && !r && !g;
    if (typeof inputs.start === "string" && !finalOnly) {
      // the engine's answer refuses; its own failure (a Lua error, out of memory) is no
      // verdict on the match: engine-error, which a device check asks again and which
      // never takes pay back (API.md "Paid at once, checked after")
      let ok = false;
      try {
        ok = e.call("checkStart", { start: inputs.start })?.ok === true;
      } catch (error) {
        log(errorLine("badges start", error));
        return no("engine-error");
      }
      if (!ok) return no("does-not-replay");
    }
    let out;
    try {
      out = e.call("badges.facts", {
        ...inputs,
        names: "check",
        checkCpu: !finalOnly,
        checkThrows: !finalOnly,
        date: job.date,
        where: job.where,
        ...(job.series ? { series: job.series } : {}),
      });
    } catch (error) {
      log(errorLine("badges facts", error));
      return no("engine-error");
    }
    if (out?.ok !== true) return no(String(out?.why ?? "does-not-replay"));
    return {
      ok: true,
      engine: e.version ?? own.engine,
      match: out.match,
      seats: out.seats,
    };
  });
}

async function count(job, lookup, engines) {
  const players = job.players;
  if (!Array.isArray(players) || !players.every(Array.isArray))
    return no("shape");
  const mm = newestWithBadges(engines);
  const own = mm ? lookup(mm) : null;
  if (!own) return no("engine");
  return withEngine(own, (e) => {
    const counts = players.map((matches) =>
      e.call("badges.count", {
        matches,
        ...(job.season ? { season: job.season } : {}),
      }),
    );
    const list = e.call("badges.list", {});
    return {
      ok: true,
      engine: e.version ?? own.engine,
      counts,
      adornments: list.adornments,
    };
  });
}

export async function runBadges({
  job,
  carried,
  sources,
  engine,
  engines = [],
  log = logLine,
}) {
  const lookup = carriedLookup({ carried, engine, sources });
  try {
    if (job?.facts && typeof job.facts === "object")
      return await facts(job.facts, lookup, engines, log);
    if (job?.count && typeof job.count === "object")
      return await count(job.count, lookup, engines);
  } catch (error) {
    log(errorLine("badges job", error));
    return no("engine-error");
  }
  return no("shape");
}
