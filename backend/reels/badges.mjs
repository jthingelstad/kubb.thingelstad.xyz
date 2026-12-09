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

async function facts(job, lookup, engines) {
  let r = job.replay ?? null;
  if (typeof r === "string") {
    try {
      r = JSON.parse(r);
    } catch {
      r = null;
    }
  }
  const g = job.game ?? null;
  const from = r ?? g;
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
    // earn what its maker liked (as verify.mjs and the share check hold it)
    if (typeof inputs.start === "string") {
      let ok = false;
      try {
        ok = e.call("checkStart", { start: inputs.start })?.ok === true;
      } catch {
        ok = false;
      }
      if (!ok) return no("does-not-replay");
    }
    let out;
    try {
      out = e.call("badges.facts", {
        ...inputs,
        names: "check",
        checkCpu: true,
        checkThrows: true,
        date: job.date,
        where: job.where,
        ...(job.series ? { series: job.series } : {}),
      });
    } catch {
      return no("does-not-replay");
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
}) {
  const lookup = carriedLookup({ carried, engine, sources });
  try {
    if (job?.facts && typeof job.facts === "object")
      return await facts(job.facts, lookup, engines);
    if (job?.count && typeof job.count === "object")
      return await count(job.count, lookup, engines);
  } catch {
    return no("engine-error");
  }
  return no("shape");
}
