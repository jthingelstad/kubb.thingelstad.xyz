// One highlight reel render, start to end, over injected adapters, so the same code is
// the reel function on AWS (handler.mjs: DynamoDB + S3) and the tests (a memory store
// + files). docs/REEL.md, backend/api/API.md.
//
//   store   getReplay(code, n) -> { v, data, exp } | null     the kept replay (JSON text)
//           attemptReel(code, job, n) -> { tries } | null   one more try of this very render,
//                       only while the reel item carries `job` and says "rendering"
//           finishReel(code, job, fields, n) -> bool     sets the reel item's outcome,
//                       only while it still carries `job`
//   `n` (input.n): one earlier game of the pitch, its own replay and reel item
//   (`game#<n>`, `reel#<n>`); absent, the pitch's newest (`replay`, `reel`).
//   upload(key, file, contentType)                       one file to the site bucket
//   render({ replay, code, out, engine, sources }) -> { files: { tall, wide, edit }, edit }
//                       engine and sources: the carried engine the match was played on
//
// A match with nothing to show (no throw, or no moment picked) is failed with why
// "empty" at once and never retried. Each attempt adds one to the item's `tries`, which
// a stale takeover keeps, and an attempt past REEL_TRIES fails without rendering: a job
// renders at most twice, Lambda's own retry included.
//
// It renders a match only on the engine it was played on (docs/ENGINES.md): the tag
// names the engine's major.minor, the replay says what it was played on, and the two
// must agree, be among `engines` (REEL_ENGINES) and be one the package carries
// (`carried`, backend/reels/carried.mjs; `engine` alone is a set of one). A match of
// any other engine fails with why "engine". It logs the step, the engine and the
// outcome, never a name: the replay's team and player names stay in the reel and the
// edit list.
import { NamesRefused } from "../../src/engine/index.js";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  REEL_TAG,
  REEL_TRIES,
  majorMinor,
  reelJob,
  reelKeys,
  reelPaths,
  tagEngine,
} from "./tag.mjs";
import { logLine } from "../log.mjs";
import { carriedLookup } from "./carried.mjs";
import { REEL_EMPTY } from "./highlights.mjs";

const ROOM_CODE = /^[2-9a-hjkmnp-z]{8,24}$/; // as PITCH_CODE in backend/api/checks.mjs

// Whether a kept replay has a throw at all: one resigned before the first has none.
export const anyThrow = (replay) =>
  Array.isArray(replay?.log) && replay.log.some((e) => e?.a?.type === "throw");

export const REEL_CACHE = "public, max-age=31536000, immutable";

export const REEL_TYPES = {
  tall: "video/mp4",
  wide: "video/mp4",
  edit: "application/json",
};

export async function runReel({
  input,
  store,
  upload,
  render,
  carried, // the engines this renderer carries: { "0.7": { engine, sources } } or mm -> that
  engine, // or one engine version, "0.7.1" (a set of one, sources from `render`)
  sources,
  engines, // REEL_ENGINES, parsed: ["0.7"]
  tmp = os.tmpdir(),
  now = Date.now,
  log = logLine,
}) {
  const { room, v, tag } = input ?? {};
  const n = input?.n ?? null;
  const lookup = carriedLookup({ carried, engine, sources });
  // the engine the tag names, when this renderer carries it
  const own = REEL_TAG.test(tag ?? "") ? lookup(tagEngine(tag)) : null;
  const say = (step, extra = {}) =>
    log({
      event: "reel",
      reel: room,
      ...(n ? { n } : {}),
      v,
      tag,
      engine: own?.engine ?? null,
      step,
      ...extra,
    });
  if (
    typeof room !== "string" ||
    !ROOM_CODE.test(room) ||
    !Number.isInteger(v) ||
    v < 1 ||
    typeof tag !== "string" ||
    !REEL_TAG.test(tag) ||
    (n !== null && (!Number.isInteger(n) || n < 1 || n > 9999))
  ) {
    say("refused", { why: "input" });
    return { state: "refused", why: "input" };
  }
  const job = reelJob(v, tag);
  const tried = await store.attemptReel(room, job, n);
  if (!tried) {
    // done already, failed, or a newer request took the item over
    say("skipped");
    return { state: "skipped" };
  }
  const fail = async (why) => {
    await store.finishReel(room, job, { state: "failed", why, done: now() }, n);
    say("failed", { why, tries: tried.tries });
    return { state: "failed", why };
  };
  // Every attempt counts on the item, and a stale takeover keeps the count, so this is
  // the bound: a job renders at most REEL_TRIES times, whatever invokes it.
  if (tried.tries > REEL_TRIES) return await fail("render");

  let out = null;
  try {
    const kept = await store.getReplay(room, n);
    if (!kept || kept.v !== v) return await fail("replay");
    const replay = JSON.parse(kept.data);
    const played = majorMinor(replay?.engine);
    if (
      !own ||
      majorMinor(own.engine) !== played ||
      tagEngine(tag) !== played ||
      !engines.includes(played)
    )
      return await fail("engine");
    // a match with no throw (resigned before the first) has nothing to show
    if (!anyThrow(replay)) return await fail("empty");

    say("render", { tries: tried.tries });
    out = fs.mkdtempSync(path.join(tmp, "reel-"));
    const result = await render({
      replay,
      code: room,
      // the end card links this game (/p/<code>#<n>) when the pitch has had more than one
      game:
        n ?? (Number.isInteger(replay?.n) && replay.n > 1 ? replay.n : null),
      out,
      engine: own.engine,
      sources: own.sources,
    });
    const keys = reelKeys(room, v, tag);
    for (const f of ["tall", "wide", "edit"])
      await upload(keys[f], result.files[f], REEL_TYPES[f]);
    const paths = reelPaths(room, v, tag);
    const seconds = Math.round((result.edit?.seconds ?? 0) * 10) / 10;
    const mine = await store.finishReel(
      room,
      job,
      { state: "done", ...paths, seconds, done: now() },
      n,
    );
    say("done", { seconds, kept: mine });
    return { state: "done", ...paths, seconds };
  } catch (error) {
    // the renderer found no moment to show: final, and no retry
    if (error?.code === REEL_EMPTY) return await fail("empty");
    // a kept replay holding a name or line the game did not make (the engine's strict
    // replayLoad, names.check): final, never rendered, nothing of it logged
    if (error instanceof NamesRefused) return await fail("names");
    say("error", {
      tries: tried.tries,
      error: error?.name,
      message: String(error?.message ?? "").slice(0, 200),
    });
    // Lambda tries an asynchronous invoke once more when it fails; after the last try
    // the reel is marked failed for good (a new look tag renders it again).
    if (tried.tries >= REEL_TRIES) return await fail("render");
    throw error;
  } finally {
    if (out) fs.rmSync(out, { recursive: true, force: true });
  }
}
