// The list of pitches (Throwing Wood 3.0 polish; Jamie, 2026-12-11 "One list of pitches"):
// `GET pitches/list`, one server-ranked list behind Pick a pitch. The contract is
// backend/api/API.md "The list of pitches". This file is its pure parts and the live
// read; social.mjs answers the call.
//
//   liveReader    the pitch server's signed GET /live (who is on every pitch now), kept
//                 about 5 seconds; null, never a failure, when it cannot be read
//   foldName      a name as `q` matches it: lower case, accents taken off
//   indexRow      a lasting Open pitch's row in the list index (`list#open`)
//   rankRows      the ranking, a session's or a guest's

import { ApiError } from "./checks.mjs";
import { createHash, createHmac, randomUUID } from "node:crypto";

export const LIST_LIMITS = Object.freeze({
  page: 20, // rows a page
  perNetworkHour: 600, // list calls from one network an hour
  indexMs: 30_000, // the index partition is read again after this
  liveMs: 5_000, // the live read is kept this long
  liveTimeoutMs: 2_500, // a live read that takes longer is none
  newMs: 7 * 24 * 3600 * 1000, // a pitch made this recently is `new`
  qMax: 40, // characters `q` may have
  ownRead: 200, // the viewer's made, followed and played pitches read, newest first
  friendsShown: 3, // friends a row names
});

export const LIVE_URL =
  "https://throwingwood-pitches.throwingwood.workers.dev/live";

export const FILTERS = Object.freeze([
  "all",
  "playing",
  "need",
  "yours",
  "following",
  "played",
  "house",
  "near",
  "new",
]);
export const SIGNED_FILTERS = Object.freeze(["yours", "following", "played"]);

// A name as `q` matches it: NFD, the combining marks taken off, lower case.
export const foldName = (text) =>
  typeof text === "string"
    ? text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
    : "";

// The signature GET /live takes (pitch server 34): sha256=<hex HMAC-SHA256 of
// "throwing-wood live <at>">, keyed by the card key.
export const liveSignature = (key, at) =>
  `sha256=${createHmac("sha256", key).update(`throwing-wood live ${at}`).digest("hex")}`;

// The pitch server's live read, kept `liveMs`: a Map of code to its /live row, or null
// when there is no key, the read fails, answers other than 200 or takes too long (logged
// as a warning; the list is ranked without it).
export function liveReader({
  key, // async () => the production push secret, or null
  fetch = globalThis.fetch,
  url = LIVE_URL,
  now = Date.now,
  log = () => {},
  limits = LIST_LIMITS,
}) {
  let kept = null;
  let until = -Infinity;
  let pending = null;
  async function read() {
    const secret = await key();
    if (!secret) return null;
    const at = String(now());
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), limits.liveTimeoutMs);
    try {
      const res = await fetch(url, {
        headers: {
          "x-live-at": at,
          "x-live-signature": liveSignature(secret, at),
        },
        signal: ctl.signal,
      });
      if (res.status !== 200) {
        log({ event: "warn", warn: "live", status: res.status });
        return null;
      }
      const body = await res.json();
      if (!Array.isArray(body?.pitches)) {
        log({ event: "warn", warn: "live", status: "shape" });
        return null;
      }
      const map = new Map();
      for (const p of body.pitches)
        if (p && typeof p.pitch === "string") map.set(p.pitch, p);
      return map;
    } catch (error) {
      log({ event: "warn", warn: "live", name: error?.name });
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
  return async function live() {
    if (now() < until) return kept;
    if (pending) return pending;
    pending = read()
      .then((map) => {
        kept = map;
        until = now() + limits.liveMs;
        return map;
      })
      .finally(() => {
        pending = null;
      });
    return pending;
  };
}

// A lasting Open (or Open nearby) pitch's row in the list index: pk `list#open`, sk
// `pitch#<code>`. What the list ranks and filters without reading each record; whether
// it has faded is worked out at read from `last`, `made`, `changed` (a place from before
// 3.0 with no game: fadeFrom in social.mjs) and `reopened`.
export function indexRow(code, row, { shownName, tag = null, mode }) {
  const name = shownName(row.name);
  return {
    pk: "list#open",
    sk: `pitch#${code}`,
    name,
    fold: foldName(name),
    scene: row.scene ?? null,
    mode,
    made: row.made ?? null,
    last: row.last ?? null,
    ...(row.made == null &&
    row.last == null &&
    Number.isSafeInteger(row.changed)
      ? { changed: row.changed }
      : {}),
    games: row.games ?? 0,
    tag: tag ?? row.tag ?? null,
    pin: typeof row.pinHash === "string" || typeof row.pin === "string",
    ...(Number.isSafeInteger(row.reopened) ? { reopened: row.reopened } : {}),
  };
}

const onOf = (r) => (r.players ?? 0) + (r.watchers ?? 0);

// The tier of a row for a session (1 first) and why it is there.
function sessionTier(r, level) {
  if (r.friends.length) return [1, "friends"];
  if ((r.mine || r.followed) && onOf(r) > 0)
    return [2, r.mine ? "yours" : "following"];
  if (
    !r.house &&
    r.open &&
    r.free > 0 &&
    r.players > 0 &&
    r.state === "waiting"
  )
    return [3, "need"];
  if (r.house && r.level === level) return [4, "house"];
  if (onOf(r) > 0 && r.state === "playing") return [5, "busy"];
  if (r.mine || r.played || r.followed)
    return [6, r.mine ? "yours" : r.followed ? "following" : "played"];
  if (r.house) return [7, "house"];
  return [8, r.isNew ? "new" : onOf(r) > 0 ? "busy" : "open"];
}

// The tier of a row for a guest, or the signed-out TV.
function guestTier(r, level) {
  if (!r.house && onOf(r) > 0 && r.free > 0) return [1, "need"];
  if (r.house && r.level === level) return [2, "house"];
  if (onOf(r) > 0) return [3, "busy"];
  if (r.house) return [4, "house"];
  return [5, r.isNew ? "new" : "open"];
}

// The houses among themselves: Beginner, Club, Pro.
const HOUSE_ORDER = { beginner: 1, club: 2, pro: 3 };
const houseRank = (r) => (r.house ? (HOUSE_ORDER[r.level] ?? 4) : 0);

// Rows ranked: each gets `why`; the order is the tier, then within it (the last tier: the
// busiest first) the most recent game, then the houses by level, then the code.
export function rankRows(rows, { signedIn, level }) {
  const tiered = rows.map((r) => {
    const [tier, why] = signedIn ? sessionTier(r, level) : guestTier(r, level);
    return { r, tier, why };
  });
  tiered.sort(
    (a, b) =>
      a.tier - b.tier ||
      (a.tier === (signedIn ? 8 : 5) ? onOf(b.r) - onOf(a.r) : 0) ||
      (b.r.last ?? 0) - (a.r.last ?? 0) ||
      houseRank(a.r) - houseRank(b.r) ||
      (a.r.code < b.r.code ? -1 : 1),
  );
  return tiered.map(({ r, why }) => ({ ...r, why }));
}

// Live occupancy changes the order between requests. Keep only fingerprints
// of rows already shown. Reapply visibility and ranking to every new page.
// Long continuations spill to short-lived storage to bound request URLs.
export async function rankedPage({ ranked, cursor, store, now, size }) {
  const bad = () => {
    throw new ApiError("bad-cursor", "That is not a cursor this call gave.");
  };
  const fingerprint = (r) =>
    createHash("sha256")
      .update(r.house ? "house#" + r.level : r.code)
      .digest("base64url")
      .slice(0, 14);
  let seen = [];
  if (cursor) {
    if (
      typeof cursor.page === "string" &&
      /^[0-9a-f-]{36}$/.test(cursor.page)
    ) {
      seen = (await store.get("list#pages", cursor.page))?.seen;
      if (!seen) return bad();
    } else if (
      Array.isArray(cursor.seen) &&
      cursor.seen.length <= 80 &&
      cursor.seen.every(
        (x) => typeof x === "string" && /^[a-zA-Z0-9_-]{14}$/.test(x),
      )
    )
      seen = cursor.seen;
    else if (
      Number.isSafeInteger(cursor.o) &&
      cursor.o >= 0 &&
      cursor.o <= 100000
    )
      seen = ranked.slice(0, cursor.o).map((r) => fingerprint(r));
    else return bad();
  }
  const skip = new Set(seen);
  const candidates = ranked.filter((r) => !skip.has(fingerprint(r)));
  const rows = candidates.slice(0, size);
  if (candidates.length <= size) return { rows, next: null };
  const ids = [...skip, ...rows.map((r) => fingerprint(r))];
  if (ids.length <= 80) return { rows, next: { seen: ids } };
  const page = randomUUID();
  await store.put({
    pk: "list#pages",
    sk: page,
    seen: ids,
    exp: Math.floor(now / 1000) + 1800,
  });
  return { rows, next: { page } };
}
