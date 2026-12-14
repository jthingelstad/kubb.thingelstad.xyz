// The api store in memory, for the tests and a local server: the same rules as
// dynamo-store.mjs (backend/api/core.mjs lists the methods), the same conditions, no AWS.
// `items` is the table, keyed "<pk>|<sk>", values as DynamoDB would hold them (snapshots
// and replays as text rather than gzipped).

import { REEL_TRIES } from "../reels/tag.mjs";
import { gameKey, gameLine, halfKey, reelKey, withSnap } from "./push.mjs";

function replayOf(r) {
  if (!r || !r.v || !r.s || !r.z) return null;
  return {
    v: r.v,
    made: r.made,
    n: r.n,
    sealed: !!r.sealed,
    data: withSnap(r.z, r.s),
    cpu: r.cpu ?? null,
    level: r.level ?? null,
    checked: r.checked ?? null,
    accounts: r.accounts ?? null,
    badge: r.badge ?? null,
    // the emotes kept with the match, as served (API.md "Emotes"), or null
    emotes: r.emotes ?? null,
    exp: r.exp,
  };
}

export function memoryStore({ now = Date.now } = {}) {
  const items = new Map();
  const seconds = () => Math.floor(now() / 1000);
  const live = (x) => (x && x.exp > seconds() ? x : null);
  const get = (pk, sk) => live(items.get(`${pk}|${sk}`)) ?? null;
  const put = (pk, sk, item) => items.set(`${pk}|${sk}`, { ...item });
  const del = (pk, sk) => items.delete(`${pk}|${sk}`);
  const writes = { state: 0, replay: 0 };

  // the half item of match (made, n), one a match (push.mjs halfKey): fields set
  // on it when `ok(item)`, or a fresh item when there is none; nothing when the replay
  // already holds this match or a later one. Then the replay made whole from it when
  // both halves are in (never over a later match, a sealed pitch or the same replay kept
  // later), and the half item dropped.
  function half(code, { made, n }, fields, ok) {
    const pk = `pitch#${code}`;
    const sk = halfKey({ made, n });
    // whole already: its own game item, the replay being this very match, or a
    // sealed pitch (a later match's replay does not cover it: dynamo-store.mjs covered)
    const own = get(pk, gameKey(n));
    const covering = get(pk, "replay");
    if (
      (own && own.made >= made) ||
      (covering &&
        (covering.sealed || (covering.made === made && covering.n === n)))
    )
      return false;
    const had = get(pk, sk);
    let wrote = false;
    if (had) {
      if (ok(had)) {
        put(pk, sk, { ...had, ...fields });
        wrote = true;
      }
    } else {
      put(pk, sk, { made, n, ...fields });
      wrote = true;
    }
    if (wrote) writes.replay++;
    const h = get(pk, sk);
    if (h && h.v && h.z && h.s) {
      const r = get(pk, "replay");
      if (
        !r ||
        (!r.sealed &&
          (r.made < made ||
            (r.made === made && (r.n < n || (r.n === n && r.v < h.v)))))
      )
        put(pk, "replay", { ...h });
      const g = get(pk, gameKey(n));
      if (!g || g.made <= made) put(pk, gameKey(n), { ...h });
      const had = get(pk, "games");
      if (!had || had.made <= made) {
        const keep = had && had.made === made ? had.list : [];
        const line = gameLine({ n, v: h.v, snap: h.s });
        const list = [...keep.filter((x) => x.n !== n), line].sort(
          (a, b) => a.n - b.n,
        );
        put(pk, "games", {
          made,
          list,
          c: (had?.c ?? 0) + 1,
          exp: Math.max(h.exp, had?.exp ?? 0),
        });
      }
      del(pk, sk);
    }
    return wrote;
  }

  return {
    items,
    writes,
    async putOpen(code, { made, host, maker = null, exp }) {
      const had = get(`pitch#${code}`, "open");
      if (had && had.made >= made) return false;
      put(`pitch#${code}`, "open", {
        made,
        host,
        ...(maker ? { maker } : {}),
        exp,
      });
      return true;
    },
    async getOpen(code) {
      const o = get(`pitch#${code}`, "open");
      return o ? { ...o } : null;
    },
    async getState(code) {
      const s = get(`pitch#${code}`, "state");
      return s ? { ...s } : null;
    },
    async putState(code, state, prevRev) {
      const had = get(`pitch#${code}`, "state");
      if ((had?.rev ?? 0) !== prevRev) return false;
      put(`pitch#${code}`, "state", state);
      writes.state++;
      return true;
    },
    async putFinal(code, { made, n, snap, exp }) {
      return half(code, { made, n }, { s: snap, exp }, (had) => !had.s);
    },
    async putKept(
      code,
      {
        made,
        n,
        v,
        data,
        hash = null,
        cpu,
        level,
        accounts = null,
        badge = null,
        emotes = null,
        social = false,
        exp,
      },
    ) {
      return half(
        code,
        { made, n },
        {
          v,
          z: data,
          hash,
          cpu,
          level,
          ...(accounts ? { accounts } : {}),
          ...(badge ? { badge } : {}),
          ...(emotes ? { emotes } : {}),
          ...(social ? { social: true } : {}),
          exp,
        },
        (had) => !(had.v >= v),
      );
    },
    // Only resume a duplicate that used transactional social writes. Older
    // keeps have no receipts and must never be counted again.
    async resumeSocial(code, { made, n, v, hash }) {
      const pk = `pitch#${code}`;
      const row =
        (await get(pk, halfKey({ made, n }))) ?? (await get(pk, gameKey(n)));
      return (
        row?.social === true &&
        row.made === made &&
        row.v === v &&
        row.hash === hash
      );
    },
    async getReplay(code) {
      return replayOf(get(`pitch#${code}`, "replay"));
    },
    async getGames(code) {
      return get(`pitch#${code}`, "games")?.list ?? [];
    },
    async getGame(code, n) {
      const game = replayOf(get(`pitch#${code}`, gameKey(n)));
      if (game) return game;
      const last = replayOf(get(`pitch#${code}`, "replay"));
      return last?.n === n ? last : null;
    },
    // a verified result's verdict (dynamo-store.mjs putChecked): on match (made, n)'s own
    // game item and the pitch's replay while they hold that very match (`v`), and on its
    // line in the pitch's list of games. "listed" when the line took it, "unlisted" when
    // the list of this `made` has no line for it yet, "gone" when the list is a later
    // pitch's or there is none
    async putChecked(code, { made, n, v, ok }) {
      const pk = `pitch#${code}`;
      const checked = { v, ok };
      for (const sk of [gameKey(n), "replay"]) {
        const it = get(pk, sk);
        if (it && it.made === made && it.n === n && it.v === v)
          put(pk, sk, { ...it, checked });
      }
      const games = get(pk, "games");
      if (!games || games.made !== made) return "gone";
      const line = games.list.find((x) => x.n === n && x.v === v);
      if (!line) return "unlisted";
      put(pk, "games", {
        ...games,
        list: games.list.map((x) => (x === line ? { ...x, checked: ok } : x)),
        c: (games.c ?? 0) + 1,
      });
      return "listed";
    },

    async getReel(code, { n = null } = {}) {
      const r = get(`pitch#${code}`, reelKey(n));
      return r ? { ...r } : null;
    },
    async putReel(
      code,
      { v, tag, job, at, exp, tries = 0 },
      { staleBefore, n = null },
    ) {
      const had = get(`pitch#${code}`, reelKey(n));
      const may =
        !had ||
        had.v < v ||
        (had.v === v && had.tag !== tag) ||
        (had.job === job &&
          had.state === "rendering" &&
          had.at < staleBefore &&
          had.tries === tries &&
          had.tries < REEL_TRIES);
      if (!may) return false;
      put(`pitch#${code}`, reelKey(n), {
        v,
        tag,
        job,
        state: "rendering",
        at,
        tries,
        exp,
      });
      return true;
    },
    async dropReel(code, job, { at = null, n = null } = {}) {
      const had = items.get(`pitch#${code}|${reelKey(n)}`);
      if (!had || had.job !== job) return;
      if (at != null) had.at = at;
      else del(`pitch#${code}`, reelKey(n));
    },
    async countReel(day, cap, exp) {
      return count(`reels#${day}`, cap, exp);
    },

    async getShare(hash) {
      const s = get(`share#${hash}`, "share");
      return s ? { code: s.code, exp: s.exp } : null;
    },
    async keepShare(hash, code, { state, replay }, { stale = null } = {}) {
      const pk = `pitch#${code}`;
      const key = get(`share#${hash}`, "share");
      if (get(pk, "state") || get(pk, "replay")) return false;
      if (key && key.code !== stale) return false;
      put(pk, "state", state);
      put(pk, "replay", {
        made: replay.made,
        n: replay.n,
        v: replay.v,
        z: replay.data,
        s: replay.snap,
        hash: replay.hash ?? null,
        cpu: replay.cpu,
        level: replay.level,
        sealed: true,
        exp: replay.exp,
      });
      put(`share#${hash}`, "share", { code, exp: state.exp });
      return true;
    },
    async countShare(day, cap, exp) {
      return count(`shares#${day}`, cap, exp);
    },
    async countPushes(day, caps, exp) {
      return countBytes(`games#${day}|pushes`, caps, exp);
    },
    async countErrors(day, caps, exp) {
      return countBytes(`reports#${day}|errors`, caps, exp);
    },
    async countRecord(kind, day, caps, exp) {
      return countBytes(`${kind}s#${day}|count`, caps, exp);
    },
  };

  function countBytes(k, { cap, bytesCap, bytes }, exp) {
    const had = items.get(k);
    const n = had?.n ?? 0;
    const b = had?.b ?? 0;
    if (bytesCap != null && bytes > bytesCap) return false;
    if (had && cap != null && n >= cap) return false;
    if (had && bytesCap != null && b > bytesCap - bytes) return false;
    items.set(k, { n: n + 1, b: b + bytes, exp });
    return true;
  }

  function count(pk, cap, exp) {
    const had = items.get(`${pk}|count`);
    if ((had?.n ?? 0) >= cap) return false;
    items.set(`${pk}|count`, { n: (had?.n ?? 0) + 1, exp });
    return true;
  }
}
