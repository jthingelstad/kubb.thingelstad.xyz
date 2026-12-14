// The reel function's check of a finished pitch match before its result is shown (backend/api
// API.md "Verified results"). The api function asks with the match's kept replay, its
// final snapshot as `snap` (the replay item as `replay?pitch=` serves it), and waits;
// this plays the match again on the engine it was played on and answers. It reads and
// writes nothing: the api function keeps the verdict.
//
//   verifyMatch({ replay, carried, engines })    replay: the kept replay's JSON text
//   verifyMatch({ replay, sources, engine, engines })    (one engine: a set of one) ->
//     { ok: true, engine }
//     { ok: false, why, step }   why: "engine" (not one this function carries) or
//                "does-not-replay"; step names the check that failed, for the log
//
// What it holds the match to, on its own engine (the engine's docs/SESSION.md "What a
// server can prove", the same checks a share gets, and the hashes a live client holds
// each action to):
//
//   start    the replay's setup (newMatch's own options), or a start snapshot that is
//            exactly what newMatch makes of its options (checkStart)
//   replay   every action in the log taken in order (none refused), the hash after each
//            the one the log carries (and the start's, `h0`), each of the computer's
//            throws the one the engine makes again from the snapshot before it
//            (checkCpu), each person's throw one the dial could make (checkThrows),
//            every name one the engine allows (names: "check"), and the match over at
//            its last action
//   snap     the final snapshot the pitch kept (what a link shows: the winner, the
//            turn, how, where the pieces lie) exactly the engine's own after the last
//            action (a long match's wire form is expanded first)
//   computer the side the replay says the computer played, and its level, the setup's
//            own (what a link's "against the computer (club)" reads)
//
// What it cannot prove is in the engine's docs: that a person made the throws, among
// others. It logs nothing itself: the caller logs the step and the engine, never a name.
import { Engine } from "../../src/engine/index.js";
import { useRoomEngine } from "../../src/net/lobby.js";
import { matchInfo } from "../api/push.mjs";
import { carriedLookup } from "./carried.mjs";
import { majorMinor } from "./tag.mjs";

const no = (why, step) => ({ ok: false, why, step });

export async function verifyMatch({
  replay,
  facts = null,
  carried,
  sources,
  engine,
  engines = [],
}) {
  let r = null;
  try {
    r = typeof replay === "string" ? JSON.parse(replay) : replay;
  } catch {
    r = null;
  }
  if (
    !r ||
    typeof r !== "object" ||
    !Array.isArray(r.log) ||
    typeof r.snap !== "string" ||
    (typeof r.start !== "string" && (!r.setup || typeof r.setup !== "object"))
  )
    return no("does-not-replay", "shape");
  const played = majorMinor(r.engine);
  const own = played
    ? carriedLookup({ carried, engine, sources })(played)
    : null;
  if (!own || majorMinor(own.engine) !== played || !engines.includes(played))
    return no("engine", "engine");
  let e = null;
  try {
    e = await Engine.create({ sources: own.sources });
    useRoomEngine(e);
    // a replay from a snapshot (not its setup) starts only from a match's first one,
    // exactly what newMatch makes of its own options: the snapshot comes from the
    // device, and a made-up position would end where its maker liked (Codex on web
    // PR #298)
    let setup = r.setup ?? null;
    if (typeof r.start === "string") {
      let start = null;
      try {
        start = e.call("checkStart", { start: r.start });
        setup = JSON.parse(r.start)?.opts ?? null;
      } catch {
        start = null;
      }
      if (start?.ok !== true || !setup || typeof setup !== "object")
        return no("does-not-replay", "start");
    }
    // the computer as the link reads it (the replay's `cpu` and the level in its
    // `setup`, from the start's meta) is the one the match plays: its setup, or the
    // options of the start it plays from (Codex on web PR #298); what the replay does
    // not say, the link does not show
    const said = matchInfo(r);
    const plays = matchInfo({ setup, cpu: setup.cpu ?? null });
    if (
      (said.cpu !== null && said.cpu !== plays.cpu) ||
      (said.level !== null && said.level !== plays.level)
    )
      return no("does-not-replay", "computer-side");
    try {
      const input = {
        ...(typeof r.start === "string"
          ? { start: r.start }
          : { setup: r.setup }),
        h0: r.h0 ?? undefined,
        log: r.log.map((x) => ({ a: x?.a, h: x?.h ?? undefined })),
        snap: r.snap,
        players: r.players ?? undefined,
        names: "check",
        checkCpu: true,
        checkThrows: true,
      };
      if (facts && e.has("verifiedFacts")) {
        const out = e.call("badges.verify", {
          ...input,
          date: facts.date,
          where: "pitch",
          series: facts.series,
        });
        return out?.ok === true
          ? { ok: true, engine: e.version ?? null, facts: out }
          : no("does-not-replay", out?.step ?? "load");
      }
      e.call("replayLoad", input);
    } catch {
      // a name the engine does not allow, or a log it cannot read
      return no("does-not-replay", "load");
    }
    const info = e.call("replayFinish");
    if (info.refusedAt != null) return no("does-not-replay", "refused");
    if (info.forged) return no("does-not-replay", "computer");
    if (info.outOfBounds) return no("does-not-replay", "bounds");
    if (info.differs) return no("does-not-replay", "hash");
    if (!info.over) return no("does-not-replay", "not-over");
    const mine = e.snapshot();
    let theirs = r.snap;
    if (theirs !== mine && e.has("snapshotTransfer"))
      theirs = e.call("snapshotExpand", { snap: theirs })?.snap;
    if (theirs !== mine) return no("does-not-replay", "snap");
    return { ok: true, engine: e.version ?? null };
  } catch {
    // anything the engine refuses outright (an assert)
    return no("does-not-replay", "engine-error");
  } finally {
    try {
      e?.lua.global.close();
    } catch {
      // closed already
    }
  }
}
