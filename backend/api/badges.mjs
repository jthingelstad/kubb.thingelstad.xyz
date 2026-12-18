// Badges (Throwing Wood 2.1, the social release; Jamie, 2026-12-08; the plan's "Badges"):
// what a signed-in player earns across their matches. The rules are the engine's
// (session/badges.lua and session/badgefacts.lua, the engine's docs/VERSIONS.md "/badges.json"); this keeps
// each signed-in seat's facts, works their badges out from them on the engine (the reel
// function, which carries the engines, as it verifies a result: backend/reels/badges.mjs)
// and keeps the levels, never taking one away. The contract is API.md "Badges" and
// "Claiming a match"; the rows are "The accounts table".
//
//   const b = createBadges({ store, pitches, runBadges, now, log })
//     store       the accounts table (accounts-store.mjs)
//     pitches     the pitches table's store (core.mjs's), for a kept match's item
//     runBadges(job) -> answer   the reel function's badges job (waited for); throws a
//                 ShareBusy when it could not be had in time
//
//   await b.matchKept({ code, item })   a pitch match verified (core.mjs verify): every
//                 signed-in seat's facts kept and their badges counted; the seats' facts
//                 kept a while on the pitch for a guest's claim
//   await b.deviceGame({ acct, g, beta }) a signed-in player's match on one device (the
//                 `game` call): Throws and Matches only (the engine's `where`), its
//                 facts from the match played again, then kept, paid and counted
//   await b.deviceFast({ acct, g, beta })  the same match paid at once from the facts of
//                 its final snapshot (`g.final`), kept unchecked; nothing counted
//   await b.deviceCheck({ acct, g, beta, t }) that match played again and checked: its
//                 record made the checked one and counted, or taken back with its pay
//                 when the engine refuses it (API.md "Badges", "Paid at once, checked
//                 after"); a check that cannot run throws CheckUnavailable
//   await b.mine(acct)                  GET account/badges's answer
//   await b.claim(acct, msg)            POST account/claim's answer
//   await b.cardBadges(acct)            { adorn, b } for the signed card, or null
//   await b.settle(acct)                the served badges (src/badges/badges-over.json:
//                 count, event, first and build) counted again from the account's rows,
//                 and the card's summary of every badge written; mine() and recount()
//                 run it, and the account's making and a pitch's making call it; then
//                 the badge levels' chips and any gift due are paid (b.chips, b.gifts:
//                 chips.mjs, gifts.mjs)
//   await b.noteChannel(acct, channel)  an app build said what it is (a TestFlight
//                 build: "testflight"), kept once for the Tester badge
//
// Nothing here logs an account id, a pitch code or a name. A Kid match earns nothing and
// is never sent here (the clients never record one); a match on an engine before 2.1 has
// no badges and is skipped.

import { gate, openGate, closed } from "./social-writes.mjs";
import { groups } from "./row-groups.mjs";
import { createHash, timingSafeEqual } from "node:crypto";
import { ApiError, PITCH_CODE, isObject } from "./checks.mjs";
import { gameLine } from "./push.mjs";
import { hasBadges, majorMinor } from "../reels/tag.mjs";
import { createChips, chipsFields } from "./chips.mjs";
import { createGifts } from "./gifts.mjs";
import OVER from "../../src/badges/badges-over.json" with { type: "json" };
import { CHANNELS, levelAt, stepsOf } from "../../src/badges/served.js";

export const BADGE_LIMITS = Object.freeze({
  claimWindow: 7 * 24 * 3600, // seconds after a match ends that a guest may claim it
  factsTtl: 8 * 24 * 3600, // seconds a match's seat facts wait on the pitch for a claim
  claimsPerAccountHour: 30, // claims one account makes an hour
});

const LEVELS = ["beginner", "club", "pro"];
// 0 none, 1 Beginner, 2 Club, 3 Pro; a one-level badge's level ("one", the served
// list's) is 1
const rank = (l) => (l === "one" ? 1 : LEVELS.indexOf(l) + 1);

// The served badges the api counts (src/badges/badges-over.json; docs/VERSIONS.md "/badges.json"): count,
// event, first and build. The engine counts its own ("play").
export const SERVED = Object.freeze(
  (OVER.badges ?? []).filter((b) =>
    ["count", "event", "first", "build"].includes(b.kind),
  ),
);

// The day a time (ms) falls on in Central time, "YYYY-MM-DD": an event's days are
// America/Chicago's, so a match at 10 PM on July 11 Central (03:00 UTC on July 12)
// is July 11's.
const CENTRAL = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Chicago",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
export const centralDay = (ms) => CENTRAL.format(new Date(ms));

// What a served badge's count is for one account, from its rows (the accounts table's
// acct#<id> rows, `keptOrder`'s and the rest), or null for a first badge (lined up, not
// counted). A kept match row's time is `t`, when the match ended (rows kept before 3.0
// have none: when it was kept, `at`).
export function servedCount(def, rows) {
  const matches = rows.filter(
    (r) => typeof r.sk === "string" && r.sk.startsWith("match#"),
  );
  const when = (r) => (Number.isFinite(r.t) ? r.t : r.at);
  if (def.kind === "count") {
    if (def.count === "pitchesMade")
      return rows.filter((r) => r.sk?.startsWith("made#")).length;
    if (def.count === "pitchesPlayed") {
      const codes = new Set();
      for (const r of rows)
        if (r.sk?.startsWith("played#"))
          codes.add(r.sk.slice("played#".length));
      for (const r of matches)
        if (
          !r.sk.startsWith("match#device#") &&
          typeof r.rec?.pitch === "string"
        )
          codes.add(r.rec.pitch);
      return codes.size;
    }
    return 0;
  }
  if (def.kind === "event") {
    const e = def.event;
    return matches.filter((r) => {
      if (r.rec?.scene !== e.scene || !Number.isFinite(when(r))) return false;
      const day = centralDay(when(r));
      return day >= e.from && day <= e.to;
    }).length;
  }
  if (def.kind === "build") {
    const seen = rows.find((r) => r.sk === `channel#${def.build.channel}`);
    if (!seen) return 0;
    return matches.filter((r) => Number.isFinite(r.at) && r.at >= seen.at)
      .length;
  }
  return null;
}

// ---------- claiming a match ----------
//
// A guest who signs in at the badge moment keeps the match just played (the plan's
// "Guests and past games"): the device proves the seat it played with the member key it
// holds for the pitch, without sending it. The pitch server's `keep` push carries each
// person seat's commitment (`seats`, PROTOCOL.md "Pushes"), made the way the place's maker
// commitment is (social.mjs), with the match's number in it so a proof is one match's:
//
//   proof       sha256 hex of "throwing-wood seat <code> <n> <member key>"
//   commitment  sha256 hex of the proof (its 64 hex characters, as ASCII)

const sha256 = (text) => createHash("sha256").update(text).digest("hex");
export const seatProof = (code, n, key) =>
  sha256(`throwing-wood seat ${code} ${n} ${key}`);
export const seatCommitment = (proof) => sha256(proof);
const HEX64 = /^[0-9a-f]{64}$/;
const ACCOUNT = /^[A-Za-z0-9_-]{16}$/;

function sameHex(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length)
    return false;
  return timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

const pad = (x, n) => String(x).padStart(n, "0");
const matchKey = (code, made, n) =>
  `match#${code}#${pad(made, 13)}#${pad(n, 4)}`;
// A match on one device: the engine, its start and its actions name it.
export const deviceMatchKey = (g) =>
  `match#device#${sha256(
    JSON.stringify([String(g.engine), g.start, g.actions]),
  ).slice(0, 32)}`;
const factsKey = (made, n) => `facts#${pad(made, 13)}#${pad(n, 4)}`;
const claimKey = (made, n, side, seat) =>
  `claim#${pad(made, 13)}#${pad(n, 4)}#${side}${seat}`;
// the UTC day a time (ms) falls on, "YYYY-MM-DD": the day the facts are dated
const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);

const fail = (code, message) => {
  throw new ApiError(code, message);
};

// The api's own fields beside a seat's facts (the engine's docs/VERSIONS.md "/badges.json" "The facts"):
// the pitch, whether this player started the match, the countries and number of the
// signed-in players seated, and the signed-in players on the other team.
export function withApiFields(rec, { code, acct, host, seated, countries }) {
  const other = rec.side === "A" ? "B" : "A";
  const all = [...new Set([...seated.A, ...seated.B].filter(Boolean))];
  return {
    ...rec,
    pitch: code,
    host: !!host && host === acct,
    countries,
    accounts: all.length,
    opponents: [...new Set(seated[other].filter(Boolean))],
  };
}

// What a season's row adds up for one match (API.md "The accounts table"): kept from 2.1
// so seasons can start later with history in place (the plan's "Seasons").
function seasonAdd(rec) {
  const n = (x) => (Number.isSafeInteger(x) && x >= 0 ? x : 0);
  return {
    matches: 1,
    won: rec.result === "won" ? 1 : 0,
    throws: n(rec.throws),
    field: n(rec.field),
    base: n(rec.base),
    doubles: n(rec.doubles),
    triples: n(rec.triples),
    kings: rec.king ? 1 : 0,
  };
}

const negated = (add) =>
  Object.fromEntries(Object.entries(add).map(([k, v]) => [k, -v]));

// What a match's pay is read from (chips.mjs matchChips): two records that agree on these
// pay the same.
const PAY_FIELDS = [
  "result",
  "resigned",
  "opponent",
  "standing",
  "beta",
  "earlyResign",
];
export const samePay = (a, b) =>
  PAY_FIELDS.every((f) => (a?.[f] ?? null) === (b?.[f] ?? null));

// The match rows badges are counted from: a device match paid before its check
// (`unchecked`, API.md "Paid at once, checked after") counts once it is checked.
export const checkedOnly = (rows) =>
  rows.filter((r) => !(r.unchecked === true && r.sk?.startsWith("match#")));

// A facts job that could not run, as against one the engine refused: the reel function's
// own error, an engine it does not carry, a job it could not read. A device match's check
// that ends here is asked again and never takes anything back.
const COULD_NOT_RUN = new Set(["engine-error", "engine", "shape"]);
export class CheckUnavailable extends Error {
  constructor(why) {
    super(`the check could not run: ${why}`);
    this.name = "CheckUnavailable";
    this.why = why;
  }
}

// An account's match rows in the order they were kept (`at`, ms), oldest first: the
// order the engine counts them in (a streak, engine 2.1.2's winStreak, runs in it).
// store.query gives them by sort key (match#<code>#..., match#device#...), which is
// not time; rows kept in the same millisecond keep their sort key's order.
export function keptOrder(rows) {
  const at = (r) => (Number.isFinite(r.at) ? r.at : 0);
  return rows
    .filter((r) => typeof r.sk === "string" && r.sk.startsWith("match#"))
    .map((r, i) => [r, i])
    .sort((a, b) => at(a[0]) - at(b[0]) || a[1] - b[1])
    .map(([r]) => r);
}

export function createBadges({
  store,
  pitches,
  runBadges,
  limits = BADGE_LIMITS,
  now = Date.now,
  log = () => {},
  // chips (chips.mjs, API.md "Chips"): paid as matches are kept and badge levels
  // reached; null for none
  chipsRules = undefined,
  // gifts (gifts.mjs, API.md "Gifts"): () -> the config's gifts, in place of the
  // rules' `gifts` (the local stand-in's file); null for the rules'
  gifts: giftList = null,
}) {
  const seconds = () => Math.floor(now() / 1000);
  const chips = createChips({
    store,
    now,
    log,
    ...(chipsRules ? { rules: chipsRules } : {}),
  });
  const gifts = createGifts({
    store,
    now,
    log,
    ...(chipsRules ? { rules: chipsRules } : {}),
    ...(giftList ? { list: giftList } : {}),
  });

  // The engine's answer to a badges job, or a throw: busy (a ShareBusy), or an answer
  // that is not one (the engine refused a count: nothing to keep).
  async function ask(job) {
    const out = await runBadges(job);
    if (!isObject(out)) throw new Error("the badges job gave no answer");
    return out;
  }

  // ---------- counting ----------

  // Each account's badges counted again from all its kept facts, and kept: a level only
  // ever goes up (a badge someone has been shown is never taken away), each level's day
  // kept the first time it is reached; the summary the card and the list read.
  async function recount(ids) {
    const list = [...new Set(ids)];
    if (!list.length) return;
    const recs = [];
    const generations = new Map();
    const matches = [];
    for (const id of list) {
      const state = await store.get(gate(id).pk, "state");
      generations.set(id, state?.generation);
      // a device match paid before its check is counted once checked (deviceCheck)
      const rows = checkedOnly(await store.query(`acct#${id}`, "match#"));
      matches.push(rows);
      recs.push(keptOrder(rows).map((r) => r.rec));
    }
    const out = await ask({ count: { players: recs } });
    if (out.ok !== true || !Array.isArray(out.counts))
      throw new Error(`badges count: ${out.why ?? "no counts"}`);
    const steps = Array.isArray(out.adornments) ? out.adornments : [10, 30, 60];
    const t = now();
    for (let i = 0; i < list.length; i++) {
      const id = list[i];
      const counted = out.counts[i]?.badges ?? [];
      const prior = new Map(
        (await store.query(`acct#${id}`, "badge#")).map((row) => [row.id, row]),
      );
      for (const b of counted) {
        if (typeof b?.id !== "string") continue;
        const had = prior.get(b.id);
        const level = Math.max(rank(had?.level), rank(b.level));
        const count = Number.isSafeInteger(b.count) ? b.count : 0;
        await keepLevel(
          id,
          b.id,
          had,
          count,
          level ? LEVELS[level - 1] : null,
          t,
          generations.get(id),
        );
      }
      await settle(id, steps, matches[i]);
    }
  }

  // A badge's row written when its count or level moved: a level only ever goes up, and
  // each level's time is kept the first time it is reached.
  // `t` in ms; `earned` and `changed` are kept in seconds, as API.md says (rows kept
  // before 2026-12-10 hold ms, which the clients read too).
  async function saveRevision(id, had, row, guard = openGate(id)) {
    return store.atomic([
      guard,
      {
        put: { ...row, rev: (had?.rev ?? 0) + 1 },
        ...(!had
          ? { absent: true }
          : had.rev
            ? { equals: { rev: had.rev } }
            : { present: true, missing: ["rev"] }),
      },
    ]);
  }
  async function keepLevel(
    id,
    badge,
    had,
    count,
    level,
    ms = now(),
    generation = null,
  ) {
    for (let attempt = 0; attempt < 6; attempt++) {
      const t = Math.floor(ms / 1000);
      const r = Math.max(rank(had?.level), rank(level));
      const name = r === rank(level) ? level : had?.level;
      if (!had && count === 0 && r === 0) return;
      if (had && had.count === count && rank(had.level) === r) return;
      const earned = { ...(had?.earned ?? {}) };
      if (name === "one") earned.one ??= t;
      else for (let l = 1; l <= r; l++) earned[LEVELS[l - 1]] ??= t;
      const guard = openGate(id);
      if (generation !== null) guard.equals = { generation };
      if (
        await saveRevision(
          id,
          had,
          {
            pk: `acct#${id}`,
            sk: `badge#${badge}`,
            id: badge,
            count,
            ...(r ? { level: name } : {}),
            earned,
            changed: t,
          },
          guard,
        )
      )
        return;
      const state = await store.get(guard.pk, guard.sk);
      if (
        state?.closed ||
        (generation !== null && state?.generation !== generation)
      )
        return;
      had = await store.get(`acct#${id}`, `badge#${badge}`);
    }
    throw new Error("badge changed during recount");
  }

  // ---------- the served badges (count, event, first, build) ----------

  // A first badge's place in line, taken once and atomically: the account's mark, one
  // more on the badge's line unless `n` are in, and the badge itself, in one write
  // (store.takePlace): never past n however many ask at once, one place an account, and
  // a failed write leaves nothing behind, so the next settle tries again. A line found
  // full marks the account too late, for good. Accounts from before a badge take their
  // place the first time the api settles their badges (their making, a match, their
  // badges read). True when it wrote the badge.
  async function lineUp(id, def, rows) {
    if (
      rows.some((r) => r.sk === `badge#${def.id}` || r.sk === `first#${def.id}`)
    )
      return false; // in line, or too late
    const eligible =
      def.first.of === "accounts"
        ? rows.some((r) => r.sk === "email")
        : rows.some((r) => r.sk?.startsWith("made#"));
    if (!eligible) return false;
    const t = now();
    const s = Math.floor(t / 1000);
    const won = await store.takePlace({
      guard: openGate(id),
      mark: { pk: `acct#${id}`, sk: `first#${def.id}`, at: t },
      line: { pk: `first#${def.id}`, sk: "line" },
      cap: def.first.n,
      award: {
        pk: `acct#${id}`,
        sk: `badge#${def.id}`,
        id: def.id,
        count: 1,
        level: "one",
        earned: { one: s },
        changed: s,
      },
    });
    if (won) {
      log({ event: "badges", badges: "first-won" });
      return true;
    }
    // lost: the line is full (closed for good), or another call for this account won
    const line = await store.get(`first#${def.id}`, "line");
    if ((line?.n ?? 0) >= def.first.n) {
      const late = await store.put(
        { pk: `acct#${id}`, sk: `first#${def.id}`, at: t, late: true },
        { ifAbsent: true, guard: openGate(id) },
      );
      if (late) log({ event: "badges", badges: "first-closed" });
    }
    return false;
  }

  // The served badges counted again, then the summary the card and the list read: every
  // badge row's count and level, the levels summed, the adornment's step.
  async function settle(id, steps = [10, 30, 60], matches = null) {
    if (await closed(store, id)) return;
    let rows = await groups(
      store,
      `acct#${id}`,
      "email",
      "badge",
      "first#",
      "channel#",
      "played#",
      "made#",
      ...(matches ? [] : ["match#"]),
    );
    // During recount the engine already read the complete match history.
    if (matches) rows = rows.concat(matches);
    else rows = checkedOnly(rows);
    const t = now();

    for (const def of SERVED) {
      if (def.kind === "first") {
        await lineUp(id, def, rows);
        continue;
      }
      const count = servedCount(def, rows);
      if (count === null) continue;
      const had = rows.find((r) => r.sk === `badge#${def.id}`) ?? null;
      const r = levelAt(def, count);
      const level = r ? stepsOf(def)[r - 1] : null;
      if (!had && count === 0) continue;
      if (had && had.count === count && rank(had.level) >= r) continue;
      await keepLevel(id, def.id, had, count, level, t);
    }
    for (let attempt = 0; attempt < 6; attempt++) {
      const had = await store.get(`acct#${id}`, "badges");
      rows = await store.query(`acct#${id}`, "badge#");
      const summary = {};
      let levels = 0;
      for (const r of rows) {
        if (!r.sk?.startsWith("badge#")) continue;
        const l = rank(r.level);
        const count = Number.isSafeInteger(r.count) ? r.count : 0;
        levels += l;
        if (count > 0 || l > 0) summary[r.id] = [count, l];
      }
      let adornment = 0;
      steps.forEach((at, k) => {
        if (levels >= at) adornment = k + 1;
      });

      const same =
        had &&
        had.levels === levels &&
        had.adornment === adornment &&
        JSON.stringify(had.b ?? {}) === JSON.stringify(summary);
      if (
        same ||
        (await saveRevision(id, had, {
          pk: `acct#${id}`,
          sk: "badges",
          levels,
          adornment,
          b: summary,
          at: t,
        }))
      ) {
        // the levels reached since chips began, paid once (API.md "Chips"); a failure
        // is logged and tried again at the next settle
        try {
          await chips.payBadges(id);
        } catch (error) {
          log({
            event: "error",
            error: "chips badges",
            message: error?.message,
          });
        }
        // the gifts due (API.md "Gifts"); never throws, a failure is logged
        await gifts.pay(id);
        return;
      }
      if (await closed(store, id)) return;
    }
    throw new Error("badges changed during summary");
  }

  // An app build saying what it is (API.md "Badges": the Tester badge), kept once.
  // kept once per account; this function's warm instances skip the write after that
  const noted = new Set();
  async function noteChannel(id, channel) {
    // Both native test tracks earn the existing Tester badge. Keep the first date across platforms.
    if (channel === "play-beta") channel = "testflight";
    if (!ACCOUNT.test(id ?? "") || !CHANNELS.includes(channel)) return false;
    const key = `${id}#${channel}`;
    if (noted.has(key)) return false;
    const fresh = await store.put(
      { pk: `acct#${id}`, sk: `channel#${channel}`, at: now() },
      { ifAbsent: true, guard: openGate(id) },
    );
    if (noted.size > 5000) noted.clear();
    noted.add(key);
    return fresh;
  }

  // One seat's record kept for an account, once (a verdict asked again keeps nothing
  // twice), with its season's counts added the first time.
  // `t`: when the match ended (ms), for an event badge's days (servedCount).
  // `extra`: more fields on the match's row (a device match paid before its check:
  // `unchecked: true`).
  async function keep(id, sk, full, t = null, extra = {}) {
    // the seat's member id (the setup's `key`) is the pitch's, never kept here
    const { key: _key, ...rec } = full;
    const pk = `acct#${id}`;
    const ops = [
      { ...openGate(id), add: { generation: 1 } },
      {
        put: {
          pk,
          sk,
          rec,
          at: now(),
          ...(Number.isFinite(t) ? { t } : {}),
          ...extra,
        },
        absent: true,
      },
      ...(typeof rec.season === "string"
        ? [
            {
              pk,
              sk: `season#${rec.season}`,
              add: seasonAdd(rec),
              set: { season: rec.season },
            },
          ]
        : []),
    ];
    // its chips in the same write (API.md "Chips"): kept once, paid once
    return chips.keep(id, ops, rec, t, sk);
  }

  const countryOf = async (id) =>
    (await store.get(`acct#${id}`, "card"))?.country ?? null;

  // ---------- a pitch's match, verified ----------

  function factsFor(item) {
    const accounts = isObject(item.accounts) ? item.accounts : null;
    const badge = isObject(item.badge) ? item.badge : {};
    const seats = isObject(badge.seats) ? badge.seats : null;
    if (!accounts && !seats) return null;
    let r = null;
    try {
      r = JSON.parse(item.data);
    } catch {
      r = null;
    }
    const mm = majorMinor(r?.engine);
    if (!mm || !hasBadges(mm)) return null;
    // the series with this game in it: the games before it, as the match started, and
    // this one's winner, read from its own final snapshot
    let series = null;
    if (isObject(badge.series)) {
      const win = gameLine({ n: item.n, v: item.v, snap: r.snap }).winner;
      series = {
        of: badge.series.of,
        games: [...badge.series.games, ...(win ? [{ n: item.n, win }] : [])],
      };
    }
    return {
      date: dayOf(item.v),
      where: "pitch",
      ...(series ? { series } : {}),
    };
  }
  async function matchKept({ code, item, verifiedFacts = null }) {
    const accounts = isObject(item.accounts) ? item.accounts : null;
    const badge = isObject(item.badge) ? item.badge : {};
    const seats = isObject(badge.seats) ? badge.seats : null;
    if (!accounts && !seats) return "none";
    const metadata = factsFor(item);
    if (!metadata) return "engine";
    const out =
      verifiedFacts ??
      (await ask({ facts: { replay: item.data, ...metadata } }));
    if (out.ok !== true) return `facts-${out.why ?? "refused"}`;
    const seated = {
      A: [...(accounts?.A ?? [])],
      B: [...(accounts?.B ?? [])],
    };
    const ids = [
      ...new Set(
        [...seated.A, ...seated.B].filter((a) => ACCOUNT.test(a ?? "")),
      ),
    ];
    const countryList = [];
    for (const id of ids) {
      const c = await countryOf(id);
      if (c) countryList.push(c);
    }
    const kept = [];
    const people = [];
    for (const seat of out.seats ?? []) {
      if (!isObject(seat) || seat.bot === true || seat.kid === true) continue;
      // who it played and the baseline kubbs left standing (API.md "Chips"), kept with
      // the record and with a guest's seat waiting for a claim
      const rec = { ...seat, ...chipsFields(out.match, seat) };
      const i = rec.seat - 1;
      const id = seated[rec.side]?.[i] ?? null;
      // played from a TestFlight build, as the seat's card said at the start (pitch
      // server 37; API.md "Chips", the beta bonus). A push without it pays none.
      if (badge.beta?.[rec.side]?.[i] === true) rec.beta = true;
      people.push({
        ...rec,
        commit: seats?.[rec.side]?.[i] ?? null,
        acct: id,
      });
      if (!id || !ACCOUNT.test(id)) continue;
      await keep(
        id,
        matchKey(code, item.made, item.n),
        withApiFields(rec, {
          code,
          acct: id,
          host: badge.host,
          seated,
          countries: countryList,
        }),
        item.v,
      );
      kept.push(id);
    }
    // the guests' seats wait on the pitch a while, for a claim (API.md "Claiming a
    // match"); claims made before the facts were in are kept now
    const waiting = people.filter((p) => !p.acct && p.commit);
    if (waiting.length) {
      const facts = {
        pk: `pitch#${code}`,
        sk: factsKey(item.made, item.n),
        seats: waiting.map(({ acct: _a, key: _k, ...rec }) => rec),
        seated,
        host: badge.host ?? null,
        countries: countryList,
        exp: seconds() + limits.factsTtl,
      };
      await store.put(facts);
      for (const p of waiting) {
        const c = await store.get(
          `pitch#${code}`,
          claimKey(item.made, item.n, p.side, p.seat),
        );
        if (c?.acct) {
          await keepClaimed(c.acct, code, item, p, facts, c.beta === true);
          kept.push(c.acct);
        }
      }
    }
    await recount(kept);
    return kept.length ? "kept" : "none";
  }

  // A claimed guest seat kept for the account that claimed it: as a signed-in seat's,
  // with the claimer counted among the players seated. `claimerBeta`: the claim came
  // from a TestFlight build; the seat's own record of its build (`beta`) goes first, and
  // the claimer's build where it has none (API.md "Chips", the beta bonus).
  async function keepClaimed(
    id,
    code,
    item,
    rec,
    facts = null,
    claimerBeta = false,
  ) {
    const { commit: _c, acct: _a, ...plain } = rec;
    if (plain.beta !== true) delete plain.beta;
    if (plain.beta !== true && claimerBeta === true) plain.beta = true;
    const seated = {
      A: [...(facts?.seated?.A ?? item.accounts?.A ?? [])],
      B: [...(facts?.seated?.B ?? item.accounts?.B ?? [])],
    };
    seated[plain.side][plain.seat - 1] = id;
    const mine = await countryOf(id);
    const countries = [...(facts?.countries ?? []), ...(mine ? [mine] : [])];
    return keep(
      id,
      matchKey(code, item.made, item.n),
      withApiFields(plain, {
        code,
        acct: id,
        host: facts?.host ?? item.badge?.host ?? null,
        seated,
        countries,
      }),
      item.v,
    );
  }

  // ---------- a match on one device ----------

  // Why a device match earns nothing, or null when it may.
  function deviceSkip(acct, g) {
    if (!ACCOUNT.test(acct ?? "")) return "none";
    if (g?.mode !== "solo") return "none";
    if (g?.options?.rules === "kid") return "kid";
    const mm = majorMinor(g?.engine);
    if (!mm || !hasBadges(mm)) return "engine";
    if (typeof g.start !== "string" || !Array.isArray(g.actions)) return "none";
    return null;
  }
  const playedAgain = (g) => ({
    engine: g.engine,
    start: g.start,
    actions: g.actions,
    hashes: g.hashes ?? null,
  });
  // the person's seat's record from a facts answer: a match on one device is one person
  // against the bot
  function deviceRec(out, beta) {
    const seat = (out.seats ?? []).find(
      (s) => isObject(s) && s.bot !== true && s.kid !== true,
    );
    if (!seat) return null;
    return {
      ...seat,
      ...chipsFields(out.match, seat),
      ...(beta === true ? { beta: true } : {}),
    };
  }

  // `beta`: the match came from a TestFlight build (API.md "Chips", the beta bonus)
  async function deviceGame({ acct, g, beta = false }) {
    const skip = deviceSkip(acct, g);
    if (skip) return skip;
    const t = now();
    const out = await ask({
      facts: { game: playedAgain(g), date: dayOf(t), where: "device" },
    });
    if (out.ok !== true) return `facts-${out.why ?? "refused"}`;
    const rec = deviceRec(out, beta);
    if (!rec) return "none";
    // keyed by the match itself, not the time it came in, so the same match sent again
    // (a retry, a replayed request) is kept once and earns once (keep is ifAbsent)
    await keep(acct, deviceMatchKey(g), rec, t);
    await recount([acct]);
    return "kept";
  }

  // The same match paid at once (API.md "Badges", "Paid at once, checked after"): its
  // facts from its final snapshot, as the device says it ended (`g.final`; the reel
  // function in milliseconds, nothing played again), kept `unchecked` and paid in the
  // same write. Nothing is counted toward badges until deviceCheck has played it again.
  // "kept" (or kept before), else why not: the caller then keeps it the long way.
  async function deviceFast({ acct, g, beta = false }) {
    const skip = deviceSkip(acct, g);
    if (skip) return skip;
    if (typeof g.final !== "string" || !g.final) return "no-final";
    const t = now();
    const out = await ask({
      facts: {
        final: { engine: g.engine, snap: g.final },
        date: dayOf(t),
        where: "device",
      },
    });
    if (out.ok !== true) return `final-${out.why ?? "refused"}`;
    const rec = deviceRec(out, beta);
    if (!rec) return "none";
    await keep(acct, deviceMatchKey(g), rec, t, { unchecked: true });
    return "kept";
  }

  // That match played again from its start on its own engine, every check made (the
  // `facts` job deviceGame asks). `t`: when it came in (its day for the facts).
  //   the engine refuses it: its row and its pay taken back ("refused")
  //   it agrees on what the pay is read from (result, resigned, opponent, standing, the
  //     beta bonus): the checked record in place of the unchecked one, the pay as it was,
  //     and the account counted ("ok")
  //   it differs on any of them: taken back, then kept and paid from the checked record
  //     ("differs"; an honest device never sees this)
  //   no row (the fast keep never landed): kept and paid as deviceGame keeps ("kept")
  //   the row checked already (a check sent twice, a retry after a failed recount): the
  //     account counted again ("had")
  // A check that cannot run (the reel function busy, an engine it does not carry, its own
  // error) throws, a ShareBusy or a CheckUnavailable, and takes nothing back.
  async function deviceCheck({ acct, g, beta = false, t = now() }) {
    const skip = deviceSkip(acct, g);
    if (skip) return { check: "skip", why: skip };
    const sk = deviceMatchKey(g);
    const out = await ask({
      facts: { game: playedAgain(g), date: dayOf(t), where: "device" },
    });
    if (out.ok !== true && COULD_NOT_RUN.has(out.why))
      throw new CheckUnavailable(out.why);
    const pk = `acct#${acct}`;
    // the row and its pay, and the season's counts it added
    const takeBack = () =>
      chips.reverse(acct, sk, (row) =>
        typeof row.rec?.season === "string"
          ? [
              {
                pk,
                sk: `season#${row.rec.season}`,
                add: negated(seasonAdd(row.rec)),
              },
            ]
          : [],
      );
    const rec = out.ok === true ? deviceRec(out, beta) : null;
    if (!rec) {
      const back = await takeBack();
      return {
        check: "refused",
        why: out.ok === true ? "no-seat" : String(out.why ?? "refused"),
        reversed: back.reversed,
        amount: back.amount,
      };
    }
    const row = await store.get(pk, sk);
    if (!row) {
      await keep(acct, sk, rec, t);
      await recount([acct]);
      return { check: "kept" };
    }
    // checked already (a check sent twice, or Lambda's next try after a recount that
    // failed): counted again, so a recount that failed once is never left undone
    if (row.unchecked !== true) {
      await recount([acct]);
      return { check: "had" };
    }
    if (samePay(row.rec, rec)) {
      // the checked record in place of the unchecked one, only over the version read
      const { key: _key, ...checked } = rec;
      const { unchecked: _u, ...rest } = row;
      // a new generation, so a recount begun before this match counted cannot write over
      // one that counts it (as keep and chips.reverse do)
      const swapped = await store.atomic([
        { ...openGate(acct), add: { generation: 1 } },
        {
          put: { ...rest, rec: checked },
          equals: { at: row.at, unchecked: true },
        },
      ]);
      // changed meanwhile (taken back, or a check sent twice): Lambda's next try reads again
      if (!swapped) throw new Error("a device match changed during its check");
      await recount([acct]);
      return { check: "ok" };
    }
    const back = await takeBack();
    await keep(acct, sk, rec, t);
    await recount([acct]);
    return { check: "differs", reversed: back.reversed, amount: back.amount };
  }

  // ---------- the account's calls ----------

  async function mine(id) {
    // the served badges brought up to date first (a pitch made, a place in line);
    // the list is answered whatever happens to that
    try {
      await settle(id);
    } catch (error) {
      log({
        event: "error",
        error: "badges settle",
        name: error?.name,
        message: error?.message,
      });
    }
    const rows = await store.query(`acct#${id}`, "badge");
    const sum = rows.find((r) => r.sk === "badges") ?? null;
    const badges = rows
      .filter((r) => r.sk.startsWith("badge#"))
      .map((r) => ({
        id: r.id,
        count: r.count ?? 0,
        level: r.level ?? null,
        earned: r.earned ?? {},
      }));
    return {
      badges,
      levels: sum?.levels ?? 0,
      adornment: sum?.adornment ?? 0,
    };
  }

  async function cardBadges(id) {
    const sum = await store.get(`acct#${id}`, "badges");
    if (!sum) return null;
    return { adorn: sum.adornment ?? 0, b: sum.b ?? {} };
  }

  // `beta`: the claim came from a TestFlight build, for a seat with no build of its own
  // (keepClaimed), kept on the claim row for a match not verified yet
  async function claim(id, msg, { beta = false } = {}) {
    const code =
      typeof msg.pitch === "string" && PITCH_CODE.test(msg.pitch)
        ? msg.pitch
        : fail("bad-pitch", "That is not a pitch code.");
    const n =
      Number.isSafeInteger(msg.n) && msg.n >= 1 && msg.n <= 9999
        ? msg.n
        : fail("bad-message", "`n` must be a match number.");
    if (typeof msg.proof !== "string" || !HEX64.test(msg.proof))
      fail("bad-proof", "That is not a proof of a seat.");
    const t = seconds();
    const hour = Math.floor(t / 3600);
    let within = true;
    try {
      within = await store.count(
        `limit#claim#${sha256(`acct:${id}`)}`,
        String(hour),
        limits.claimsPerAccountHour,
        (hour + 2) * 3600,
      );
    } catch {
      within = true;
    }
    if (!within)
      fail("slow-down", "That is a lot of tries. Wait a while and try again.");
    const item = await pitches.getGame(code, n);
    // not whole yet: its last pushes are on their way (the client asks again)
    if (!item) fail("not-yet", "That match is not kept yet. Try again.");
    if (t - Math.floor(item.v / 1000) > limits.claimWindow)
      fail("expired", "That match is too old to keep.");
    const seats = item.badge?.seats;
    const want = seatCommitment(msg.proof);
    let side = null;
    let seat = null;
    for (const s of ["A", "B"])
      (seats?.[s] ?? []).forEach((c, i) => {
        if (c && sameHex(c, want)) {
          side = s;
          seat = i + 1;
        }
      });
    if (!side) fail("not-yours", "That seat is not yours to keep.");
    if (item.accounts?.[side]?.[seat - 1])
      fail("claimed", "That seat is kept already.");
    const pk = `pitch#${code}`,
      sk = claimKey(item.made, n, side, seat);
    const existing = await store.get(pk, sk);
    if (existing) {
      if (existing.acct !== id || !existing.pending)
        fail("claimed", "That seat is kept already.");
    } else {
      if (await store.get(`acct#${id}`, matchKey(code, item.made, n)))
        fail("claimed", "That match is kept already.");
      if (
        !(await store.put(
          {
            pk,
            sk,
            acct: id,
            at: t,
            exp: t + limits.factsTtl,
            pending: true,
            ...(beta === true ? { beta: true } : {}),
          },
          { ifAbsent: true, guard: openGate(id) },
        ))
      )
        fail("claimed", "That seat is kept already.");
    }
    const facts = await store.get(`pitch#${code}`, factsKey(item.made, n));
    const rec = facts?.seats?.find((s) => s.side === side && s.seat === seat);
    if (!rec) {
      // the match is not verified yet: kept when it is (matchKept)
      log({ event: "badges", badges: "claim-pending" });
      return {
        status: 202,
        body: { claimed: true, pending: true },
        seat: { code, item, side, seat },
      };
    }
    await keepClaimed(id, code, item, rec, facts, beta === true);
    await recount([id]);
    log({ event: "badges", badges: "claimed" });
    return {
      status: 200,
      body: { claimed: true, pending: false, ...(await mine(id)) },
      // the seat, for the account's games log (social.mjs claimed)
      seat: { code, item, side, seat },
    };
  }

  async function finishClaim(id, { code, item, side, seat }) {
    await store.edit(
      `pitch#${code}`,
      claimKey(item.made, item.n, side, seat),
      { unset: ["pending"] },
      { equals: { acct: id } },
    );
  }
  return {
    finishClaim,
    factsFor,
    matchKept,
    deviceGame,
    deviceFast,
    deviceCheck,
    mine,
    claim,
    cardBadges,
    recount,
    settle,
    noteChannel,
    chips,
    gifts,
  };
}
