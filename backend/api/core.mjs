// The api function: what the pitch server pushes (each start, each action, the kept
// replay at the end) and the plain HTTPS calls that are not live play (report, game,
// replay, reel, share). The contract is backend/api/API.md; the design is
// docs/PITCH-SERVER.md. It knows no Kubb: the reel function checks shared matches, the
// clients check hashes.
//
// Everything runs over injected adapters, so the same code is the Lambda (handler.mjs:
// DynamoDB, S3, Lambda, Secrets Manager) and the tests (memory-store.mjs):
//
//   store       getState(code) -> state | null          the pitch's latest match
//               putState(code, state, prevRev) -> bool   false when the stored rev is not
//                                                        prevRev (0: none, or expired)
//               putFinal(code, { made, n, snap, exp }) -> bool    the final snapshot
//                           of match (made, n), one half of its replay; false when the
//                           replay holds this match or a later one, or this half is in
//               putKept(code, { made, n, v, data, hash, cpu, level, exp }) -> bool   the kept
//                           replay of match (made, n), `v` the time it ended, the other
//                           half; false the same way. Whichever half
//                           comes second makes the replay whole; until then the last
//                           match's replay is still the one served
//               getGames(code) -> [{ n, v, winner, turn, names }]   the pitch's
//                           finished matches, by n (push.mjs gameLine)
//               getGame(code, n) -> the same, for match n (its own item, or the
//                           pitch's replay when that is match n)
//               getReplay(code) -> { v, made, n, data, sealed, cpu, level, exp } | null   only a
//                           replay with both halves (kept and its final snapshot)
//               getShare, keepShare, countShare              shared matches
//               countRecord(kind, day, { cap, bytesCap, bytes }, exp) -> bool   one more
//                           stored "game" or "report" on the UTC day's counter (count and
//                           bytes), false when a cap is reached
//               countErrors(day, { cap, bytesCap, bytes }, exp) -> bool   the same for
//                           the web game's error reports, on reports#<day> | errors
//   recordPush({ key, raw }) -> "kept" | "had"   the signed push as it came, gzipped, to
//                           the games bucket under `key`, only when nothing is there
//   keepReport({ t, report }), recordGame({ t, game })   as the rooms function kept them
//   keepError({ t, error }) -> key   an error report, as checked, as ASCII JSON,
//                           kept for good under errors/ (records.mjs); null: logged only
//   backupReplay({ code, made, n, v, hash, data }) -> "kept" | "had"   a kept replay's
//                           backup in the games bucket, a year (records.mjs)
//   checkShare(g, { vouched }) -> { ok, why?, document, replay }  the reel function's check
//                           (waited for; `vouched`: the signed-in sharer's card name);
//                           throws a ShareBusy when it could not be had in time
//   startVerify({ pitch, made, n })   asks this function (the push one) to verify a
//                           finished match's result, asynchronously (API.md "Verified
//                           results"); null: no verdicts are made
//   verifyMatch(data) -> { ok, why?, step? }   the reel function's check of a kept replay with
//                           its final snapshot (waited for); a ShareBusy when it could
//                           not be had in time
//               putChecked(code, { made, n, v, ok }) -> "listed" | "unlisted" | "gone"
//                           the verdict on the match's game item, the pitch's replay and
//                           its line in the list of games (store, above)
//   startDeviceCheck({ acct, record, beta, t, tries })   asks the push function to check
//                           a device match paid at once (API.md "Badges", "Paid at once,
//                           checked after"), asynchronously; null: matches are paid
//                           only once played again, in the request
//   readGame(key) -> text | null   a one-device match's recording, as recordGame kept
//                           it (recordGame answers its key), for its score sheet
//   renderSheet(input) -> { ok, name, text } | { ok: false, why }   the reel function's score
//                           sheet of a kept replay or a recording (waited for; API.md
//                           "A game's score sheet")
//   secret({ scope }) -> string | null   the signing key for this Worker (cached)
//   accounts (null: closed)   createAccounts's options (accounts.mjs: its store, mail,
//                           Turnstile, newsletter and city search); the account routes
//                           answer 503 accounts-off without them (API.md "Accounts")
//   badges (null: off)   { store (the accounts table), runBadges(job) } (badges.mjs, API.md
//                           "Badges"): a verified pitch match's signed-in seats keep their
//                           facts and badges, and so does a signed-in player's `game`;
//                           the account routes answer account/badges and account/claim
//   watch (null: off)    the push function's Watch a pitch: { store (the accounts
//                           table, accounts-store.mjs), apns (accounts-services.mjs
//                           apnsSender, or null) } (API.md "Watch a pitch")
//   originKey (null: no gate)    { key(), key({ fresh: true }) }, the key
//                           CloudFront sends in ORIGIN_HEADER on what it forwards; given,
//                           every route but `push` refuses a request without it (API.md
//                           "The origin gate"). Off unless the function is configured so.
//
// handle({ method, path, query, headers, body }) -> { status, headers, body }
// `body` is the raw request body as a Buffer; headers are lower case.
//
// What it logs is API.md "Logs": a `request` line for every request (its route, status,
// time and, refused, the refusal's code), a `push` line for every push taken, an `error`
// line where something failed, and the `product` lines of product.mjs, which never say
// who.

import {
  ApiError,
  LIMITS,
  ORIGIN_HEADER,
  PITCH_CODE,
  asciiJson,
  checkErrorReport,
  checkGame,
  checkReport,
  ERROR_KIND,
  checkShare as checkShareMessage,
  isObject,
  newPitchCode,
  originAllowed,
  originKeyMatches,
  shareHash,
  shareProblem,
} from "./checks.mjs";
import { accountRoute, createAccounts, isBetaBuild } from "./accounts.mjs";
import { createWatch } from "./social.mjs";
import { CheckUnavailable, createBadges, deviceMatchKey } from "./badges.mjs";
import { matchInfo } from "./push.mjs";
import { createPushReceiver } from "./push-receiver.mjs";
import { engineOf, frontOf, gameFacts, productLine } from "./product.mjs";
import { errorLine, logLine } from "../log.mjs";
import { majorMinor } from "../reels/tag.mjs";
import { resultOfKept } from "./kept.mjs";
import { deviceGameTarget, pitchGameTarget } from "./tags.mjs";
import { replayOpen } from "../../src/replay/window.js";

// The reel function could not take a share's check in time: answered `why: "busy"`.
export class ShareBusy extends Error {
  name = "ShareBusy";
}

const ROUTES = {
  "/push": "POST",
  "/report": "POST",
  "/game": "POST",
  "/replay": "GET",
  "/reel": "POST",
  "/share": "POST",
};

// How many times a verification is asked while the reel function is busy (each waits
// LIMITS.verifyWaitMs for it): about ten minutes in all (API.md "Verified results").
export const VERIFY_TRIES = 10;

// A line of a pitch's list of games as the replay answer gives it: the winner and the
// turn only once that game's result is verified (API.md "Verified results").
export const gameAnswer = ({ checked, ...line }) =>
  checked === true ? line : { ...line, winner: null, turn: null };

export function createApi({
  store,
  routes = "all",
  recordPush = null,
  keepReport = null,
  keepError = null,
  recordGame = null,
  backupReplay = null,
  checkShare = null,
  startVerify = null,
  startDeviceCheck = null,
  verifyMatch = null,
  readGame = null,
  renderSheet = null,
  reelEngines = [],
  secret = async () => null,
  origins = [],
  originKey = null,
  accounts = null,
  watch = null,
  badges = null,
  limits = LIMITS,
  now = Date.now,
  pick = undefined,
  log = logLine,
}) {
  if (!["all", "site", "push"].includes(routes))
    throw new Error("Unknown API routes");
  const allowed = Object.fromEntries(
    Object.entries(ROUTES).filter(
      ([path]) =>
        routes === "all" || (routes === "push") === (path === "/push"),
    ),
  );
  const expiry = (s) => Math.floor(now() / 1000) + s;
  // a product line: only what product.mjs lets through
  const did = (action, fields) => {
    const line = productLine(action, fields);
    if (line) log(line);
  };
  const failed = (where, error) => log(errorLine(where, error));
  // badges (badges.mjs): off unless the function is configured for them (BADGES=on)
  const badger = badges
    ? createBadges({
        store: badges.store,
        pitches: store,
        runBadges: badges.runBadges,
        now,
        log,
        ...(badges.gifts ? { gifts: badges.gifts } : {}),
      })
    : null;
  // accounts: createAccounts's options (accounts.mjs) less the log, or null: closed
  const account = accounts
    ? createAccounts({
        now,
        log,
        did,
        pitches: store,
        badges: badger,
        sheets: { readGame, renderSheet, engines: reelEngines },
        ...accounts,
      })
    : null;
  // Watch a pitch's pushes and the places' counts (social.mjs createWatch): the push
  // function's, from `watch` ({ store, apns }), or null: a `lobby` push is taken and
  // nothing is sent, a `keep` counts nothing
  const watcher = watch
    ? createWatch({ now, log, did, pitches: store, ...watch })
    : null;
  const receivePush = createPushReceiver({
    store,
    recordPush,
    backupReplay,
    startVerify,
    watch: watcher,
    secret,
    limits,
    now,
    expiry,
    log,
    did,
  });

  // ---------- reports and one-device matches ----------

  // One more stored `kind` ("game", "report") of `bytes` today, within the day's caps
  // (limits: gamesPerDay and gameBytesPerDay, reportsPerDay and reportBytesPerDay; none
  // set, nothing is counted). Over a cap: 429 too-many, which the clients already read
  // as "try again later". A counter that cannot be written lets the record in: a lost
  // record is worse than one over the count.
  async function withinDay(kind, bytes, t) {
    const cap = limits[`${kind}sPerDay`] ?? null;
    const bytesCap = limits[`${kind}BytesPerDay`] ?? null;
    if (cap == null && bytesCap == null) return;
    const day = new Date(t).toISOString().slice(0, 10);
    let counted = true;
    try {
      counted = await store.countRecord(
        kind,
        day,
        { cap, bytesCap, bytes },
        expiry(limits.countTtl),
      );
    } catch (error) {
      failed(`${kind} count`, error);
    }
    if (!counted)
      throw new ApiError(
        "too-many",
        "Enough of these have come in today. Try again tomorrow.",
      );
  }

  // An error report from the web game or an Apple app (kind "error"): checked, counted
  // on the day's caps (reports#<day> | errors), and written to the log as one
  // `client-error` line (API.md "Logs"), its `front` the client that sent it (web, ios,
  // tvos, visionos, android; unknown when it named none), then kept privately for good:
  // those fields, and version 2's context, crumbs and game, which the line only counts
  // (keepError; API.md "An error report"). A store that fails is
  // logged and the report still answers ok: its log line is written. Over a cap: 429
  // too-many, which the clients ignore.
  async function errorReport(req, msg) {
    const e = checkErrorReport(msg, req.body.length, limits);
    const t = now();
    const text = asciiJson(e);
    let counted = true;
    try {
      counted = await store.countErrors(
        new Date(t).toISOString().slice(0, 10),
        {
          cap: limits.errorsPerDay ?? null,
          bytesCap: limits.errorBytesPerDay ?? null,
          bytes: text.length,
        },
        expiry(limits.countTtl),
      );
    } catch (error) {
      failed("error count", error);
    }
    if (!counted)
      throw new ApiError(
        "too-many",
        "Enough of these have come in today. Try again tomorrow.",
      );
    const { kind, client, ...rest } = e;
    const fields = { ...rest, front: client ?? "unknown" };
    // the log line stays small (Grafana's): version 2's detail is kept, and the line
    // says only what of it came
    const { context, crumbs, game, ...line } = fields;
    if (context) line.screen = context.screen;
    if (crumbs) line.crumbs = crumbs.length;
    if (game) line.game = game.kind;
    log({ event: "client-error", ...line });
    if (keepError) {
      try {
        await keepError({ t, error: asciiJson(fields) });
      } catch (error) {
        failed("error keep", error);
      }
    }
    return json(200, { ok: true });
  }

  async function report(req, msg) {
    if (msg?.r?.kind === ERROR_KIND) return errorReport(req, msg);
    const r = checkReport(msg, req.body.length, limits);
    if (!keepReport)
      throw new ApiError("unavailable", "Reports are not kept here.");
    const t = now();
    const text = asciiJson(r);
    await withinDay("report", text.length, t);
    try {
      await keepReport({ t, report: text });
    } catch (error) {
      failed("report", error);
      throw new ApiError("failed", "The report could not be kept.");
    }
    did("report", {
      kind: r.kind,
      mode: r.mode,
      front: frontOf(r.client),
      engine: engineOf(r.engine),
    });
    return json(200, { ok: true });
  }

  async function game(req, msg) {
    const g = checkGame(msg, req.body.length, limits);
    // A guest transfer may cross a sign-out or a change of cookie in another tab.
    // Resolve the session once. The supplied id only narrows who may keep the game.
    const transfer = msg.forAccount !== undefined;
    const owner = transfer ? await account?.sessionAccount(req) : null;
    if (transfer && (!owner || owner !== msg.forAccount))
      throw new ApiError("account-changed", "The signed-in player changed.");
    if (!recordGame)
      throw new ApiError("unavailable", "Matches are not kept here.");
    const t = now();
    const text = asciiJson(g);
    await withinDay("game", text.length, t);
    let record = null;
    try {
      record = await recordGame({ t, game: text });
    } catch (error) {
      failed("game", error);
      throw new ApiError("failed", "The match could not be kept.");
    }
    did("game", gameFacts(g));
    // a signed-in player's match on one device earns badges (API.md "Badges"): only
    // with the session's cookie, never a Kid match; a failure is logged and the match
    // is kept all the same. A match the account keeps gets its tag (API.md "Tags").
    // A match that says how it ended (`final`) is paid at once and checked after, by
    // the push function; any other is played again here first ("Paid at once, checked
    // after").
    let tag = null;
    let logged = null;
    let reward = null;
    if (badger && account) {
      try {
        const acct = owner ?? (await account.sessionAccount(req));
        if (acct) {
          // a match from a TestFlight build earns the beta bonus (API.md "Chips")
          const beta = isBetaBuild(req);
          const job = {
            acct,
            record: typeof record === "string" ? record : null,
            beta,
            t,
          };
          let kept = null;
          if (typeof g.final === "string" && job.record) {
            const t0 = now();
            try {
              kept = await badger.deviceFast({ acct, g, beta });
            } catch (error) {
              // the reel function busy, or failing: the long way, below
              failed("badges fast", error);
              kept = "failed";
            }
            log({
              event: "badges",
              kind: "device-fast",
              badges: kept,
              ms: Math.max(0, now() - t0),
            });
            // paid unchecked: the check is asked for now, or made here when it cannot be
            if (kept === "kept") await askCheck(job, g);
            else kept = null;
          }
          if (kept === null) {
            kept = await badger.deviceGame({ acct, g, beta });
            log({ event: "badges", kind: "device", badges: kept });
          }
          if (kept === "kept") {
            const mk = deviceMatchKey(g).slice("match#device#".length);
            tag = await account.tags.assign(deviceGameTarget(acct, mk));
            // the Backyard's game in the account's log (API.md "Your games")
            try {
              logged = await account.deviceLogged?.(
                acct,
                mk,
                gameFacts(g).level,
                typeof record === "string" ? record : null,
              );
              if (transfer && logged)
                reward = await badger.chips.receipt(acct, logged.paid);
            } catch (error) {
              failed("games log", error);
            }
          }
        }
      } catch (error) {
        failed("badges", error);
      }
    }
    if (transfer && !logged)
      throw new ApiError(
        "unavailable",
        "The game could not be added to Your games yet.",
      );
    return json(200, {
      ok: true,
      ...(tag ? { tag } : {}),
      ...(reward ? { reward } : {}),
    });
  }

  // ---------- kept replays ----------

  const codeOf = (x) => {
    if (typeof x !== "string" || !PITCH_CODE.test(x))
      throw new ApiError("bad-pitch", "That is not a pitch code.");
    return x;
  };

  // `n`: one match's replay (a series' or a rematch's earlier game), else the last
  const gameOf = (x) => {
    if (x == null) return null;
    if (!/^[1-9][0-9]{0,3}$/.test(x))
      throw new ApiError("bad-message", "`n` must be a match number.");
    return Number(x);
  };

  async function replay(req) {
    const code = codeOf(req.query.get("pitch"));
    const n = gameOf(req.query.get("n"));
    let item = null;
    let games = [];
    try {
      item = n ? await store.getGame(code, n) : await store.getReplay(code);
      games = await store.getGames(code);
    } catch (error) {
      failed("replay", error);
      throw new ApiError("unavailable", "The replay could not be read.");
    }
    // Past the replay window (src/replay/window.js): the record answers with the
    // match's result and no replay (API.md "replay").
    const expired = !!item && !replayOpen(item.v, now());
    did("replay", { outcome: !item ? "none" : expired ? "expired" : "found" });
    // each game's tag (API.md "Tags"), for the games of the served match's pitch
    let tagged = new Map();
    if (item && account?.tags)
      try {
        tagged = await account.tags.gameTags(code, item.made);
      } catch (error) {
        failed("replay tags", error);
      }
    const head = asciiJson({
      pitch: code,
      v: item?.v ?? 0,
      at: item?.v ?? null,
      sealed: !!item?.sealed,
      // with tags open (the accounts table): the served match's and each game's
      ...(account?.tags ? { tag: (item && tagged.get(item.n)) ?? null } : {}),
      games: games.map((line) => ({
        ...gameAnswer(line),
        ...(account?.tags ? { tag: tagged.get(line.n) ?? null } : {}),
      })),
      ...(expired
        ? { expired: true, n: item.n ?? null, result: resultOfKept(item) }
        : {}),
    });
    // the emotes kept with the match (API.md "Emotes"), beside the replay and never in
    // it, when there are any: JSON the push receiver wrote, without who sent them
    const emotes =
      item && !expired && typeof item.emotes === "string"
        ? `,"emotes":${item.emotes}`
        : "";
    return raw(
      200,
      `${head.slice(0, -1)}${emotes},"replay":${item && !expired ? item.data : "null"}}`,
    );
  }

  // ---------- verified results (API.md "Verified results") ----------

  // One finished match's result checked once, on its own engine, by the reel function, and
  // the verdict kept on its records. Invoked asynchronously by the push that made the
  // match whole; a throw makes Lambda try again (twice), so only what may pass on a
  // second try throws: the reel function busy or failing, a store that cannot be written, a
  // list of games that has no line for the match yet.
  async function verify(job) {
    const t0 = now();
    const code =
      typeof job?.pitch === "string" && PITCH_CODE.test(job.pitch)
        ? job.pitch
        : null;
    const made = Number.isSafeInteger(job?.made) ? job.made : null;
    const n = Number.isSafeInteger(job?.n) && job.n >= 1 ? job.n : null;
    const say = (verdict, fields = {}) => {
      log({
        event: "verify",
        pitch: code,
        made,
        n,
        verify: verdict,
        ...fields,
        ms: Math.max(0, now() - t0),
      });
      return { verify: verdict };
    };
    if (!code || !made || !n) return say("bad-job");
    if (!verifyMatch) return say("unavailable");
    const item = await store.getGame(code, n);
    // not whole yet (its other half's push asks again), or a later pitch's match
    if (!item || item.made !== made) return say("not-whole");
    if (item.sealed) return say("sealed");
    let ok = null;
    let out = null;
    if (item.checked && item.checked.v === item.v)
      ok = item.checked.ok === true;
    let engine = null;
    try {
      engine = majorMinor(JSON.parse(item.data)?.engine);
    } catch {
      engine = null;
    }
    if (ok === null) {
      if (!engine || !reelEngines.includes(engine))
        out = { ok: false, why: "engine", step: "engine" };
      else {
        try {
          out = await verifyMatch(item.data, {
            facts: badger?.factsFor?.(item),
          });
        } catch (error) {
          // the reel function's two places taken: asked again
          // later, a fresh invocation each time, VERIFY_TRIES in all
          const tries = Number.isSafeInteger(job.tries) ? job.tries : 1;
          if (
            !(error instanceof ShareBusy) ||
            !startVerify ||
            tries >= VERIFY_TRIES
          )
            throw error;
          await startVerify({ pitch: code, made, n, tries: tries + 1 });
          return say("busy", { tries, engine });
        }
      }
      ok = out?.ok === true;
    }
    const listed = await store.putChecked(code, { made, n, v: item.v, ok });
    if (listed === "unlisted")
      throw new Error("the match is not on its pitch's list of games yet");
    // a verified match's badges (API.md "Badges"): the reel function busy or failing throws,
    // and Lambda asks again; the verdict is kept by then, so it is not checked twice,
    // and the seats' facts are kept once
    if (ok && badger) {
      const kept = await badger.matchKept({
        code,
        item,
        verifiedFacts: out?.facts,
      });
      log({ event: "badges", kind: "pitch", badges: kept });
    }
    // who won, on the players' rows in their games log (API.md "Your games")
    if (ok && watcher?.verified) await watcher.verified({ code, item });
    return say(out ? (ok ? "ok" : (out?.why ?? "does-not-replay")) : "had", {
      ...(out && !ok && out.step ? { step: out.step } : {}),
      engine,
    });
  }

  // ---------- a device match paid at once, checked after (API.md "Badges") ----------

  // The check of a match `game` paid at once, asked of the push function (an
  // asynchronous invoke). An ask that fails is no unchecked pay: the check is made here,
  // in the request, instead.
  async function askCheck(job, g) {
    try {
      if (!startDeviceCheck) throw new Error("no device checks here");
      await startDeviceCheck({ ...job, tries: 1 });
      return;
    } catch (error) {
      failed("device check ask", error);
    }
    await checkDevice(job, g, { tries: 1, inline: true });
  }

  // The push function's job { acct, record, beta, t, tries }: the recording read back from
  // the games bucket and checked (badges.deviceCheck). Every end is one `device-check`
  // line. A check that cannot run (the reel function busy, an engine it does not carry,
  // its error, the recording not there yet) is asked again in a fresh invocation, ten in
  // all, then given up with the pay as it was: only a refusal takes pay back. Anything
  // else throws, and Lambda tries the invocation twice more.
  async function deviceCheck(job) {
    const tries = Number.isSafeInteger(job?.tries) ? job.tries : 1;
    const record =
      typeof job?.record === "string" && job.record.startsWith("games/browser/")
        ? job.record
        : null;
    let g = null;
    if (record && readGame) {
      const text = await readGame(record);
      try {
        g = text ? JSON.parse(text)?.game : null;
      } catch {
        g = null;
      }
    }
    return checkDevice(job, g, { tries });
  }

  async function checkDevice(job, g, { tries = 1, inline = false } = {}) {
    const t0 = now();
    const say = (check, fields = {}) => {
      log({
        event: "device-check",
        check,
        ...fields,
        engine: engineOf(g?.engine),
        actions: Array.isArray(g?.actions) ? g.actions.length : null,
        tries,
        ...(inline ? { inline: true } : {}),
        ms: Math.max(0, now() - t0),
      });
      return { deviceCheck: check };
    };
    const acct = typeof job?.acct === "string" ? job.acct : null;
    if (!acct) return say("bad-job");
    // asked again later, a fresh invocation each time, VERIFY_TRIES in all; then given
    // up, the pay as it was
    const again = async (why) => {
      if (!inline && startDeviceCheck && tries < VERIFY_TRIES) {
        await startDeviceCheck({ ...job, tries: tries + 1 });
        return say("busy", { why });
      }
      return say("gave-up", { why });
    };
    if (!badger) return say("gave-up", { why: "badges-off" });
    if (!g) return again("no-record");
    let out;
    try {
      out = await badger.deviceCheck({
        acct,
        g,
        beta: job.beta === true,
        t: Number.isFinite(job.t) ? job.t : now(),
      });
    } catch (error) {
      if (error instanceof ShareBusy) return again("busy");
      if (error instanceof CheckUnavailable) return again(error.why);
      say("failed", { why: String(error?.message ?? error).slice(0, 120) });
      throw error;
    }
    return say(out.check, {
      ...(out.why ? { why: String(out.why).slice(0, 120) } : {}),
      ...(out.reversed !== undefined
        ? { reversed: out.reversed, amount: out.amount ?? 0 }
        : {}),
    });
  }

  // ---------- highlight reels, gone (API.md "reel") ----------

  // Highlight reels went in web 3.0.24 (the owner, 2026-12-14: "We are going to remove
  // reels entirely and just focus on replay on the web."). Apps in people's hands may
  // still ask: every well formed request is answered as a server with no renderer always
  // was, which each of them shows as a final "cannot be made right now", with no polling.
  // Nothing is read, written or started. The product line stays, so the dashboards show
  // how long older apps go on asking.
  async function reel(req, msg) {
    const code = codeOf(msg?.pitch);
    did("reel", { outcome: "none", why: "unavailable" });
    return json(200, { pitch: code, v: 0, reel: null, why: "unavailable" });
  }

  // ---------- sharing a match against the computer ----------

  // A shared match's pitch is all there: its sealed state and its replay.
  async function complete(code) {
    const [state, kept] = await Promise.all([
      store.getState(code),
      store.getReplay(code),
    ]);
    return !!state?.sealed && !!kept;
  }

  // A shared match's tag: the sealed pitch's one game's, given the first time it is
  // asked for. Null when tags are closed (no accounts table) or it could not be had.
  async function sharedTag(code) {
    if (!account?.tags) return null;
    try {
      const item = await store.getReplay(code);
      if (!item) return null;
      return await account.tags.assign(
        pitchGameTarget(code, item.made, item.n),
      );
    } catch (error) {
      failed("share tag", error);
      return null;
    }
  }

  async function share(req, msg) {
    const tags = {
      front: frontOf(msg?.g?.client),
      engine: engineOf(msg?.g?.engine),
    };
    // `again`: a match shared before, answered with the code it already has
    const answer = async (code, why, again = false) => {
      did("share", {
        ...tags,
        outcome: code ? (again ? "again" : "shared") : "refused",
        why,
      });
      // the shared game's tag (API.md "Tags"): its link is /t/<tag>, which never
      // carries the code
      const tag = code ? await sharedTag(code) : null;
      return json(200, {
        code,
        v: code ? 1 : 0,
        ...(tag ? { tag } : {}),
        ...(why ? { why } : {}),
      });
    };
    const checked = checkShareMessage(msg, req.body.length, limits);
    if (checked.why) return answer(null, checked.why);
    const { g } = checked;
    if (!checkShare || !reelEngines.length) return answer(null, "unavailable");
    const engine = majorMinor(g.engine);
    if (!engine || !reelEngines.includes(engine)) return answer(null, "engine");
    // what the reel function would refuse anyway, refused before the day's count is spent
    const junk = shareProblem(g);
    if (junk) return answer(null, junk);

    const hash = shareHash(g);
    let stale = null;
    try {
      const had = await store.getShare(hash);
      if (had && (await complete(had.code)))
        return answer(had.code, undefined, true);
      stale = had?.code ?? null;
    } catch (error) {
      failed("share read", error);
      throw new ApiError("failed", "The share could not be read.");
    }
    const t = now();
    const day = new Date(t).toISOString().slice(0, 10);
    let counted;
    try {
      counted = await store.countShare(
        day,
        limits.sharesPerDay,
        expiry(limits.countTtl),
      );
    } catch (error) {
      failed("share count", error);
      throw new ApiError("failed", "The share could not be counted.");
    }
    if (!counted) return answer(null, "busy");

    // the sharer's own card name when signed in (the session's cookie): the one typed
    // name the check may take (API.md "Sharing a match"; Jamie, 2026-12-10: only account
    // holders have typed names). A failure to read it is a guest's share.
    let vouched = [];
    if (account?.sessionCardName)
      try {
        const own = await account.sessionCardName(req);
        if (own) vouched = [own];
      } catch (error) {
        failed("share account", error);
      }
    let out;
    try {
      out = await checkShare(g, { vouched });
    } catch (error) {
      if (error instanceof ShareBusy || error?.name === "ShareBusy")
        return answer(null, "busy");
      failed("share check", error);
      throw new ApiError("failed", "The match could not be checked.");
    }
    if (!out?.ok) {
      const why = ["engine", "name", "does-not-replay", "too-long"].includes(
        out?.why,
      )
        ? out.why
        : "does-not-replay";
      return answer(null, why);
    }

    // Kept: the sealed state, its replay and the key, all three or none, a year on.
    let r;
    try {
      r = JSON.parse(out.replay);
    } catch {
      r = null;
    }
    if (!isObject(r) || typeof r.snap !== "string")
      throw new ApiError("failed", "The checked match has no replay.");
    const until = expiry(limits.keepTtl);
    const info = matchInfo(r);
    const n = Number.isSafeInteger(r.n) ? r.n : 1;
    const code = newPitchCode(pick);
    let kept;
    try {
      kept = await store.keepShare(
        hash,
        code,
        {
          state: {
            made: t,
            n,
            seq: Array.isArray(r.log) ? r.log.length : 0,
            over: true,
            snap: r.snap,
            hash: r.hash ?? null,
            ...info,
            sealed: true,
            rev: 1,
            exp: until,
          },
          replay: {
            made: t,
            n,
            v: t,
            data: out.replay,
            snap: r.snap,
            hash: r.hash ?? null,
            cpu: info.cpu,
            level: info.level,
            exp: until,
          },
        },
        { stale },
      );
    } catch (error) {
      failed("share write", error);
      throw new ApiError("failed", "The share could not be kept.");
    }
    if (!kept) {
      let won = null;
      try {
        won = await store.getShare(hash);
        if (won && !(await complete(won.code))) won = null;
      } catch {
        won = null;
      }
      if (!won) throw new ApiError("failed", "The share could not be kept.");
      return answer(won.code, undefined, true);
    }
    // the backup after the share is kept, under the code it was kept with; a backup that
    // fails is logged and the share still answers (it is kept, and a second try would
    // find it and back up nothing)
    if (backupReplay) {
      try {
        await backupReplay({
          code,
          made: t,
          n,
          v: t,
          hash: r.hash ?? null,
          data: out.replay,
        });
      } catch (error) {
        failed("share backup", error);
      }
    }
    return answer(code);
  }

  // ---------- HTTP ----------

  function cors(req) {
    const origin = req.headers.origin;
    if (!origin) return {}; // the iPhone app and the pitch server send none
    if (!originAllowed(origin, origins))
      throw new ApiError("forbidden", "That origin may not call this.");
    return { "access-control-allow-origin": origin, vary: "origin" };
  }

  // The origin gate (API.md "The origin gate"): with a key configured, a request that
  // did not come through CloudFront, which adds the key as ORIGIN_HEADER, is refused.
  // A key that cannot be read refuses too: the gate is on, so nothing passes unchecked.
  async function gate(req) {
    if (!originKey) return;
    const given = req.headers[ORIGIN_HEADER];
    const key = await originKey.key();
    if (originKeyMatches(given, key)) return;
    // the key may have been changed since it was read: once more, read afresh
    if (typeof given === "string" && given) {
      const again = await originKey.key({ fresh: true });
      if (again && again !== key && originKeyMatches(given, again)) return;
    }
    throw new ApiError("forbidden", "Call this through throwingwood.com.");
  }

  // Every request leaves one `request` line: which call, how it was answered, how long
  // it took and, refused, the refusal's code, and for an app's call whether it came with
  // the origin header (`edge`, its presence only, never its value). Never the path of a
  // call that is not one of ours, a query, a header or a body.
  async function handle(req) {
    const t0 = now();
    const seen = { route: "other", code: null, edge: null };
    const res = await respond(req, seen);
    log({
      event: "request",
      route: seen.route,
      method: ["GET", "POST", "PUT", "DELETE", "OPTIONS"].includes(req.method)
        ? req.method
        : "other",
      status: res.status,
      ms: Math.max(0, now() - t0),
      ...(seen.code ? { code: seen.code } : {}),
      ...(seen.edge !== null ? { edge: seen.edge } : {}),
    });
    return res;
  }

  async function respond(req, seen) {
    let extra = {};
    try {
      const path = String(req.path || "/")
        .replace(/^\/api(?=\/)/, "")
        .replace(/\/$/, "");
      // accounts (accounts.mjs): the site's calls, several methods a path; closed
      // (503 accounts-off) while the function has no accounts table
      const own = routes !== "push" ? accountRoute(path) : null;
      if (own) {
        seen.route = own.name;
        seen.edge = typeof req.headers[ORIGIN_HEADER] === "string";
        await gate(req);
        extra = cors(req);
        const methods = own.methods;
        if (req.method === "OPTIONS")
          return {
            status: 204,
            headers: {
              ...extra,
              "access-control-allow-methods": `${methods.join(", ")}, OPTIONS`,
              "access-control-allow-headers": "content-type",
              "access-control-max-age": "86400",
            },
            body: "",
          };
        if (!methods.includes(req.method))
          throw new ApiError("method", `Use ${methods.join(" or ")} here.`);
        if (!account)
          throw new ApiError("accounts-off", "Accounts are not open yet.");
        return withHeaders(await account.handle(req, path), extra);
      }
      const want = Object.hasOwn(allowed, path) && allowed[path];
      if (!want) throw new ApiError("not-found", "There is nothing here.");
      seen.route = path.slice(1);
      if (path !== "/push") {
        seen.edge = typeof req.headers[ORIGIN_HEADER] === "string";
        await gate(req);
        extra = cors(req);
      }
      if (req.method === "OPTIONS" && path !== "/push")
        return {
          status: 204,
          headers: {
            ...extra,
            "access-control-allow-methods": `${want}, OPTIONS`,
            "access-control-allow-headers": "content-type",
            "access-control-max-age": "86400",
          },
          body: "",
        };
      if (req.method !== want)
        throw new ApiError("method", `Use ${want} here.`);
      if (path === "/push") return json(200, await receivePush(req));
      if (path === "/replay") return withHeaders(await replay(req), extra);
      if (req.body.length > limits.bodyBytes)
        throw new ApiError("too-big", "That request is too big.");
      let msg;
      try {
        msg = JSON.parse(req.body.toString("utf8"));
      } catch {
        throw new ApiError("bad-message", "Send JSON.");
      }
      if (!isObject(msg)) throw new ApiError("bad-message", "Send an object.");
      const route = {
        "/report": report,
        "/game": game,
        "/reel": reel,
        "/share": share,
      };
      return withHeaders(await route[path](req, msg), extra);
    } catch (error) {
      seen.code = error instanceof ApiError ? error.code : "failed";
      if (error instanceof ApiError)
        return withHeaders(
          json(error.status, {
            ...error.body,
            error: error.code,
            message: error.message,
          }),
          {
            ...(error.code === "forbidden" ? {} : extra),
            ...error.headers,
          },
        );
      failed("unhandled", error);
      return withHeaders(
        json(500, { error: "failed", message: "Something went wrong." }),
        extra,
      );
    }
  }

  return { handle, verify, deviceCheck };
}

const HEADERS = {
  "content-type": "application/json",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
};
const raw = (status, body) => ({ status, headers: { ...HEADERS }, body });
const json = (status, value) => raw(status, asciiJson(value));
const withHeaders = (res, extra) => ({
  ...res,
  headers: { ...res.headers, ...extra },
});
