// Badges (Throwing Wood 2.1, the social release; Jamie, 2026-12-08; the plan's "Badges"):
// what a signed-in player earns across their matches. The rules are the engine's
// (session/badges.lua and session/badgefacts.lua, the engine's docs/BADGES.md); this keeps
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
//   await b.deviceGame({ acct, g })     a signed-in player's match on one device (the
//                 `game` call): Throws and Matches only (the engine's `where`)
//   await b.mine(acct)                  GET account/badges's answer
//   await b.claim(acct, msg)            POST account/claim's answer
//   await b.cardBadges(acct)            { adorn, b } for the signed card, or null
//
// Nothing here logs an account id, a pitch code or a name. A Kid match earns nothing and
// is never sent here (the clients never record one); a match on an engine before 2.1 has
// no badges and is skipped.

import { createHash, timingSafeEqual } from "node:crypto";
import { ApiError, PITCH_CODE, isObject } from "./checks.mjs";
import { gameLine } from "./push.mjs";
import { hasBadges, majorMinor } from "../reels/tag.mjs";

export const BADGE_LIMITS = Object.freeze({
  claimWindow: 7 * 24 * 3600, // seconds after a match ends that a guest may claim it
  factsTtl: 8 * 24 * 3600, // seconds a match's seat facts wait on the pitch for a claim
  claimsPerAccountHour: 30, // claims one account makes an hour
});

const LEVELS = ["beginner", "club", "pro"];
const rank = (l) => LEVELS.indexOf(l) + 1; // 0 none, 1 Beginner, 2 Club, 3 Pro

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

// The api's own fields beside a seat's facts (the engine's docs/BADGES.md "The facts"):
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
}) {
  const seconds = () => Math.floor(now() / 1000);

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
    for (const id of list) {
      const rows = await store.query(`acct#${id}`);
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
      const summary = {};
      let levels = 0;
      for (const b of counted) {
        if (typeof b?.id !== "string") continue;
        const had = await store.get(`acct#${id}`, `badge#${b.id}`);
        const level = Math.max(rank(had?.level), rank(b.level));
        const count = Number.isSafeInteger(b.count) ? b.count : 0;
        levels += level;
        if (count > 0 || level > 0) summary[b.id] = [count, level];
        if (!had && count === 0 && level === 0) continue;
        if (had && had.count === count && rank(had.level) === level) continue;
        const earned = { ...(had?.earned ?? {}) };
        for (let l = 1; l <= level; l++) earned[LEVELS[l - 1]] ??= t;
        await store.put({
          pk: `acct#${id}`,
          sk: `badge#${b.id}`,
          id: b.id,
          count,
          ...(level ? { level: LEVELS[level - 1] } : {}),
          earned,
          changed: t,
        });
      }
      let adornment = 0;
      steps.forEach((at, k) => {
        if (levels >= at) adornment = k + 1;
      });
      await store.put({
        pk: `acct#${id}`,
        sk: "badges",
        levels,
        adornment,
        b: summary,
        at: t,
      });
    }
  }

  // One seat's record kept for an account, once (a verdict asked again keeps nothing
  // twice), with its season's counts added the first time.
  async function keep(id, sk, full) {
    // the seat's member id (the setup's `key`) is the pitch's, never kept here
    const { key: _key, ...rec } = full;
    const fresh = await store.put(
      { pk: `acct#${id}`, sk, rec, at: now() },
      { ifAbsent: true },
    );
    if (fresh && typeof rec.season === "string")
      await store.tally(`acct#${id}`, `season#${rec.season}`, {
        add: seasonAdd(rec),
        set: { season: rec.season },
      });
    return fresh;
  }

  const countryOf = async (id) =>
    (await store.get(`acct#${id}`, "card"))?.country ?? null;

  // ---------- a pitch's match, verified ----------

  async function matchKept({ code, item }) {
    const accounts = isObject(item.accounts) ? item.accounts : null;
    const badge = isObject(item.badge) ? item.badge : {};
    const seats = isObject(badge.seats) ? badge.seats : null;
    if (!accounts && !seats) return "none";
    let r = null;
    try {
      r = JSON.parse(item.data);
    } catch {
      r = null;
    }
    const mm = majorMinor(r?.engine);
    if (!mm || !hasBadges(mm)) return "engine";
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
    const out = await ask({
      facts: {
        replay: item.data,
        date: dayOf(item.v),
        where: "pitch",
        ...(series ? { series } : {}),
      },
    });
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
    for (const rec of out.seats ?? []) {
      if (!isObject(rec) || rec.bot === true || rec.kid === true) continue;
      const i = rec.seat - 1;
      const id = seated[rec.side]?.[i] ?? null;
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
      );
      kept.push(id);
    }
    // the guests' seats wait on the pitch a while, for a claim (API.md "Claiming a
    // match"); claims made before the facts were in are kept now
    const waiting = people.filter((p) => !p.acct && p.commit);
    if (waiting.length) {
      await store.put({
        pk: `pitch#${code}`,
        sk: factsKey(item.made, item.n),
        seats: waiting.map(({ acct: _a, key: _k, ...rec }) => rec),
        seated,
        host: badge.host ?? null,
        countries: countryList,
        exp: seconds() + limits.factsTtl,
      });
      for (const p of waiting) {
        const c = await store.get(
          `pitch#${code}`,
          claimKey(item.made, item.n, p.side, p.seat),
        );
        if (c?.acct && (await keepClaimed(c.acct, code, item, p)))
          kept.push(c.acct);
      }
    }
    await recount(kept);
    return kept.length ? "kept" : "none";
  }

  // A claimed guest seat kept for the account that claimed it: as a signed-in seat's,
  // with the claimer counted among the players seated.
  async function keepClaimed(id, code, item, rec, facts = null) {
    const { commit: _c, acct: _a, ...plain } = rec;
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
    );
  }

  // ---------- a match on one device ----------

  async function deviceGame({ acct, g }) {
    if (!ACCOUNT.test(acct ?? "")) return "none";
    if (g?.mode !== "solo") return "none";
    if (g?.options?.rules === "kid") return "kid";
    const mm = majorMinor(g?.engine);
    if (!mm || !hasBadges(mm)) return "engine";
    if (typeof g.start !== "string" || !Array.isArray(g.actions)) return "none";
    const t = now();
    const out = await ask({
      facts: {
        game: {
          engine: g.engine,
          start: g.start,
          actions: g.actions,
          hashes: g.hashes ?? null,
        },
        date: dayOf(t),
        where: "device",
      },
    });
    if (out.ok !== true) return `facts-${out.why ?? "refused"}`;
    // the person's seat: a match on one device is one person against the bot
    const rec = (out.seats ?? []).find(
      (s) => isObject(s) && s.bot !== true && s.kid !== true,
    );
    if (!rec) return "none";
    // keyed by the match itself, not the time it came in, so the same match sent again
    // (a retry, a replayed request) is kept once and earns once (keep is ifAbsent)
    await keep(acct, deviceMatchKey(g), rec);
    await recount([acct]);
    return "kept";
  }

  // ---------- the account's calls ----------

  async function mine(id) {
    const rows = await store.query(`acct#${id}`);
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

  async function claim(id, msg) {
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
    if (await store.get(`acct#${id}`, matchKey(code, item.made, n)))
      fail("claimed", "That match is kept already.");
    const mark = await store.put(
      {
        pk: `pitch#${code}`,
        sk: claimKey(item.made, n, side, seat),
        acct: id,
        at: t,
        exp: t + limits.factsTtl,
      },
      { ifAbsent: true },
    );
    if (!mark) fail("claimed", "That seat is kept already.");
    const facts = await store.get(`pitch#${code}`, factsKey(item.made, n));
    const rec = facts?.seats?.find((s) => s.side === side && s.seat === seat);
    if (!rec) {
      // the match is not verified yet: kept when it is (matchKept)
      log({ event: "badges", badges: "claim-pending" });
      return { status: 202, body: { claimed: true, pending: true } };
    }
    await keepClaimed(id, code, item, rec, facts);
    await recount([id]);
    log({ event: "badges", badges: "claimed" });
    return {
      status: 200,
      body: { claimed: true, pending: false, ...(await mine(id)) },
    };
  }

  return { matchKept, deviceGame, mine, claim, cardBadges, recount };
}
