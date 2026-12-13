// The reel function's check of a shared match on this machine, for `npm run dev`'s api
// stand-in (tools/pitch-dev.mjs): the reel function's own check
// (backend/reels/check.mjs), on each match's own engine among this checkout's
// (docs/ENGINES.md), with the same wait as on AWS; and its verification of a finished
// pitch match (backend/reels/verify.mjs, API.md "Verified results"). `npm run dev`
// renders no reels. Badges' jobs (backend/reels/badges.mjs) and a game's score sheet
// (backend/reels/sheet.mjs) run here too.
import { LIMITS } from "../backend/api/checks.mjs";
import { ShareBusy } from "../backend/api/core.mjs";
import { checkShare } from "../backend/reels/check.mjs";
import { verifyMatch } from "../backend/reels/verify.mjs";
import { runBadges } from "../backend/reels/badges.mjs";
import { sheetOf } from "../backend/reels/sheet.mjs";
import { bundleLua, carriedEngines } from "./lua-bundle.mjs";

// The engines this checkout carries, newest first: REEL_ENGINES as tools/infra.mjs sets it.
export const devReelEngines = (vendorDir) =>
  carriedEngines(vendorDir).map((e) => e.mm);

// The checkout's engines as the package carries them: mm -> { engine, sources }, each
// bundle read the first time a match of it comes.
export function devCarried(vendorDir) {
  const byMinor = new Map(carriedEngines(vendorDir).map((e) => [e.mm, e]));
  const read = new Map();
  return (mm) => {
    const e = byMinor.get(mm);
    if (!e) return null;
    if (!read.has(mm))
      read.set(mm, { engine: e.version, sources: bundleLua(e.dir) });
    return read.get(mm);
  };
}

// The check of a shared match, in this process. It blocks the process while it plays
// (a long match takes seconds); over `waitMs` it is answered busy, as on AWS.
export function devShareChecker({
  waitMs = LIMITS.shareWaitMs,
  vendorDir,
  log = (...a) => console.log(new Date().toISOString(), ...a),
} = {}) {
  const carried = devCarried(vendorDir);
  // `vouched`: the typed names the api took from the sharer's session, as
  // lambdaShareChecker forwards them (backend/api/handler.mjs)
  return async function check(g, { vouched = [] } = {}) {
    const t0 = Date.now();
    const out = await checkShare({
      g,
      vouched,
      carried,
      engines: devReelEngines(vendorDir),
    });
    const ms = Date.now() - t0;
    log("share check", out.ok ? "ok" : `${out.why} (${out.step})`, `${ms} ms`);
    if (ms > waitMs) throw new ShareBusy("the check took too long");
    return out;
  };
}

// The verification of a finished pitch match, in this process (it blocks the process
// while it plays, as the share check does).
export function devVerifier({
  vendorDir,
  log = (...a) => console.log(new Date().toISOString(), ...a),
} = {}) {
  const carried = devCarried(vendorDir);
  return async function verify(data) {
    const t0 = Date.now();
    const out = await verifyMatch({
      replay: data,
      carried,
      engines: devReelEngines(vendorDir),
    });
    log(
      "verify",
      out.ok ? "ok" : `${out.why} (${out.step})`,
      `${Date.now() - t0} ms`,
    );
    return out;
  };
}

// The reel function's badges job (API.md "Badges"), in this process, on this checkout's
// engines: what the api's runBadges waits for (backend/api/handler.mjs badgesFromEnv).
export function devBadgesRunner({
  vendorDir,
  log = (...a) => console.log(new Date().toISOString(), ...a),
} = {}) {
  const carried = devCarried(vendorDir);
  return async function run(job) {
    const t0 = Date.now();
    const out = await runBadges({
      job,
      carried,
      engines: devReelEngines(vendorDir),
    });
    log("badges", out.ok ? "ok" : out.why, `${Date.now() - t0} ms`);
    return out;
  };
}

// The reel function's score sheet of a kept replay or a recording (API.md "A game's
// score sheet"), in this process, on this checkout's engines.
export function devSheetRenderer({
  vendorDir,
  log = (...a) => console.log(new Date().toISOString(), ...a),
} = {}) {
  const carried = devCarried(vendorDir);
  return async function render(input) {
    const t0 = Date.now();
    const out = await sheetOf({
      sheet: input,
      carried,
      engines: devReelEngines(vendorDir),
    });
    log("sheet", out.ok ? "ok" : out.why, `${Date.now() - t0} ms`);
    return out;
  };
}
