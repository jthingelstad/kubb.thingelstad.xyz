// Emotes (Throwing Wood 3.0; the owner, 2026-12-14): short animated reactions a signed-in
// player sends from the pitch, bought with chips. The design is docs/EMOTES.md; the
// contract is API.md "Emotes"; the rows are "The accounts table". The catalog is the
// api's generated copy of public/art/emotes/catalog.json (emotes.json, written by
// tools/emotes-catalog.mjs); the prices are src/chips/chips.json's `emotes`.
//
//   const e = createEmotes({ store, now, rules, chipsOn, log, did })
//     store     the accounts table (accounts-store.mjs)
//     chipsOn   () -> bool: the site's social.chips switch (src/site/versions.mjs)
//
//   await e.mine(id)                 GET account/emotes's answer
//   await e.buy(id, emote)           POST account/emotes/buy: one write that takes the
//                                    price off the chips row, adds the emote and writes
//                                    the ledger row
//   await e.setFav(id, fav)          PUT account/emotes/fav
//   await e.cardBits(id)             the card token's `e`
//   await e.top(pk)                  the three most used: an account's or a pitch's
//   await e.count({ pitch, made, k, emotes, tally })
//                                    a push's emotes counted, once a push key
//   await e.exportOf(id)             account/export's `emotes`
//
// Nothing here logs an account id, a pitch code or a name.

import { createHmac } from "node:crypto";
import { ApiError, isObject } from "./checks.mjs";
import { LEDGER, chipsWrite, pad13 } from "./chips.mjs";
import { closed, once, openGate } from "./social-writes.mjs";
import CATALOG from "./emotes.json" with { type: "json" };
import RULES from "../../src/chips/chips.json" with { type: "json" };
import { SOCIAL } from "../../src/site/versions.mjs";

export const EMOTE_CATALOG = CATALOG;
export const EMOTE_LIMITS = Object.freeze({
  favMax: 8, // the quick eight
  keptMax: 300, // emotes kept with one game (the pitch server keeps no more)
  tallyCells: 256, // (account, emote) counts one tally carries (the pitch's tallyCells)
  tallyCount: 100_000, // one count in a tally: a match not kept folds in up to 300
  topMax: 3, // most used, on a profile and a pitch
  markerDays: 30, // how long a push's counting receipts are kept
});

const BY_ID = new Map(CATALOG.emotes.map((e) => [e.id, e]));
const BY_N = [...CATALOG.emotes].sort((a, b) => a.n - b.n);
const byN = (a, b) => BY_ID.get(a).n - BY_ID.get(b).n;
// an account's id (accounts.mjs): 12 random bytes, base64url
const ACCOUNT = /^[A-Za-z0-9_-]{16}$/;

// The catalog's emote with this id, or null.
export const emoteOf = (id) =>
  typeof id === "string" ? (BY_ID.get(id) ?? null) : null;
// The eight every account owns from the start (the catalog's `defaultAvailable`).
export const FREE_EMOTES = Object.freeze(
  BY_N.filter((e) => e.defaultAvailable).map((e) => e.id),
);
// An emote's price in chips: by its tier, a flag (no tier) at `flags`.
export const priceOf = (emote, prices = RULES.emotes) =>
  emote.tier ? prices[emote.tier] : prices.flags;

// The emotes a row owns: the free eight and the ones bought, in the catalog's order,
// ids the catalog no longer has left out.
export function ownedOf(row) {
  const set = new Set(FREE_EMOTES);
  for (const id of Array.isArray(row?.owned) ? row.owned : [])
    if (BY_ID.has(id)) set.add(id);
  return [...set].sort(byN);
}

// The card token's `e`: the owned emotes as a bit set over the catalog's numbers, emote
// n at bit (n - 1) & 7, least significant first, of byte (n - 1) >> 3 (emote 1 is byte
// 0's 0x01, emote 9 byte 1's 0x01), as many bytes as the highest number needs, base64url
// without padding; "" for none. The pitch server's card.mjs emoteBits and ownsEmote, the
// same bytes (tests/api/emotes.test.mjs pins them); at most CARD_EMOTE_BYTES bytes.
export const CARD_EMOTE_BYTES = 64;
export function ownedBits(ids) {
  const ns = ids
    .map((id) => BY_ID.get(id)?.n)
    .filter((n) => n > 0 && n <= CARD_EMOTE_BYTES * 8);
  if (!ns.length) return "";
  const bytes = Buffer.alloc(Math.ceil(Math.max(...ns) / 8));
  for (const n of ns) bytes[(n - 1) >> 3] |= 1 << ((n - 1) & 7);
  return bytes.toString("base64url");
}
// The numbers a bit set holds (the reading side, for the tests and the docs).
export function bitsOwned(text) {
  const bytes = Buffer.from(typeof text === "string" ? text : "", "base64url");
  const out = [];
  for (let i = 0; i < bytes.length * 8; i++)
    if (bytes[i >> 3] & (1 << (i & 7))) out.push(i + 1);
  return out;
}

// A card token (pitch-server/card.mjs signCard: `tw1.<payload>.<HMAC-SHA256>`, each part
// base64url) with `e` added and signed again with the same key. signCard keeps only the
// fields it knows; until it knows `e` the api adds it here. A token that already carries
// `e`, or one that is not a card, comes back as it was.
export function withCardBits(token, e, key) {
  const parts = typeof token === "string" ? token.split(".") : [];
  if (parts.length !== 3 || typeof e !== "string" || !e) return token;
  let body;
  try {
    body = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
  } catch {
    return token;
  }
  if (!isObject(body) || body.e !== undefined) return token;
  const { iat, exp, ...rest } = body;
  const payload = Buffer.from(
    JSON.stringify({ ...rest, e, iat, exp }),
    "utf8",
  ).toString("base64url");
  const head = `${parts[0]}.${payload}`;
  const mac = createHmac("sha256", key).update(head).digest("base64url");
  return `${head}.${mac}`;
}

// The counts a use row holds: { <id>: count }, catalog ids with a count only.
export function usedOf(row) {
  const out = {};
  for (const e of BY_N) {
    const c = row?.[e.id];
    if (Number.isSafeInteger(c) && c > 0) out[e.id] = c;
  }
  return out;
}
// The most used: [{ id, count }], most first, ties by the catalog's order. `count`, not
// `n`: `n` is an emote's number in the catalog.
export function topUsed(row, max = EMOTE_LIMITS.topMax) {
  return Object.entries(usedOf(row))
    .sort(([a, x], [b, y]) => y - x || byN(a, b))
    .slice(0, max)
    .map(([id, count]) => ({ id, count }));
}

const int = (x, lo, hi) => Number.isSafeInteger(x) && x >= lo && x <= hi;

// A `keep` push's `emotes` (PROTOCOL.md "Pushes", docs/EMOTES.md "Kept with the game"):
// each { s, d, by, seat?, id, acct? } checked, an id the catalog does not have or an
// entry of another shape left out, at most `keptMax`. Anything but a list is none (the
// push is still taken).
export function keptEmotesOf(list, max = EMOTE_LIMITS.keptMax) {
  if (!Array.isArray(list) || list.length > 4 * max) return [];
  const out = [];
  for (const e of list) {
    if (out.length >= max) break;
    if (!isObject(e) || !BY_ID.has(e.id)) continue;
    if (!int(e.s, 0, 1e6) || !int(e.d, 0, 864e5)) continue;
    if (e.by !== "A" && e.by !== "B" && e.by !== "w") continue;
    const seated = e.by !== "w" && e.seat !== undefined;
    if (seated && !int(e.seat, 0, 12)) continue;
    const acct =
      typeof e.acct === "string" && ACCOUNT.test(e.acct) ? e.acct : null;
    out.push({
      s: e.s,
      d: e.d,
      by: e.by,
      ...(seated ? { seat: e.seat } : {}),
      id: e.id,
      ...(acct ? { acct } : {}),
    });
  }
  return out;
}
// The kept emotes as served beside a replay: who sent each (`acct`) taken out.
export const servedEmotes = (list) => list.map(({ acct, ...e }) => e);

// A `keep` or `tally` push's `tally` ({ "<acct>": { "<id>": count } }: emotes sent while
// no match ran, and those of a match that kept no replay), checked: accounts and ids of
// the right shape, counts 1 up to `tallyCount`, at most `tallyCells` (account, emote)
// counts; ids the catalog does not have left out. Null when there is nothing.
export function tallyOf(x, limits = EMOTE_LIMITS) {
  if (!isObject(x)) return null;
  const out = {};
  let cells = 0;
  for (const acct of Object.keys(x)) {
    if (!ACCOUNT.test(acct) || !isObject(x[acct])) continue;
    const ids = {};
    for (const [id, c] of Object.entries(x[acct]))
      if (
        cells < limits.tallyCells &&
        BY_ID.has(id) &&
        int(c, 1, limits.tallyCount)
      ) {
        ids[id] = c;
        cells++;
      }
    if (Object.keys(ids).length) out[acct] = ids;
  }
  return Object.keys(out).length ? out : null;
}

const fail = (code, message, status) => {
  throw new ApiError(code, message, status);
};

export function createEmotes({
  store,
  now = Date.now,
  rules = RULES,
  chipsOn = () => SOCIAL.chips === true,
  limits = EMOTE_LIMITS,
  log = () => {},
  did = () => {},
}) {
  const pk = (id) => `acct#${id}`;
  const prices = rules.emotes;

  // the emotes row written over what was read, as the chips row is
  const rowOp = (id, had, next) => ({
    put: { ...next, pk: pk(id), sk: "emotes", rev: (had?.rev ?? 0) + 1 },
    ...(had ? { equals: { rev: had.rev ?? 0 } } : { absent: true }),
  });
  const bought = (emote, outcome) =>
    did("emote-buy", {
      tier: emote.tier ?? "flags",
      emote: emote.id,
      outcome,
    });
  const favOf = (row) =>
    (Array.isArray(row?.fav) ? row.fav : []).filter((id) => BY_ID.has(id));

  // Spending is open for an account while the site's chips switch is on, or its tag is
  // one of chips.json's `preview` tags (API.md "Chips").
  async function open(id) {
    if (chipsOn()) return true;
    const tag = (await store.get(pk(id), "tag"))?.tag;
    const bare = typeof tag === "string" ? tag.replace(/^#/, "") : null;
    return !!bare && (rules.preview ?? []).includes(bare);
  }

  async function mine(id) {
    const [row, chips, use] = await Promise.all([
      store.get(pk(id), "emotes"),
      store.get(pk(id), "chips"),
      store.get(pk(id), "emote-use"),
    ]);
    return {
      catalogRevision: CATALOG.catalogRevision,
      owned: ownedOf(row),
      fav: favOf(row),
      prices,
      balance: chips?.balance ?? 0,
      used: usedOf(use),
    };
  }

  // One emote bought: the chips row (its version, so its balance, as read), the emotes
  // row (likewise) and the ledger row, in one write. Already owned (the free eight
  // included) answers as a success and charges nothing.
  async function buy(id, emoteId) {
    const emote = emoteOf(emoteId);
    if (!emote) fail("bad-emote", "That is not one of the emotes.", 400);
    const price = priceOf(emote, prices);
    for (let attempt = 0; attempt < 6; attempt++) {
      const [row, chips] = await Promise.all([
        store.get(pk(id), "emotes"),
        store.get(pk(id), "chips"),
      ]);
      if (ownedOf(row).includes(emote.id)) {
        bought(emote, "owned");
        return { bought: false, ...(await mine(id)) };
      }
      if (!(await open(id))) {
        bought(emote, "off");
        fail("chips-off", "The emote shop is not open yet.", 403);
      }
      const balance = chips?.balance ?? 0;
      if (!Number.isSafeInteger(price) || balance < price) {
        bought(emote, "chips");
        fail("chips", "Not enough chips for that emote yet.", 409);
      }
      const at = now();
      const { pk: _p, sk: _s, rev: _r, ...kept } = chips;
      const ok = await store.atomic([
        openGate(id),
        chipsWrite(id, chips, { ...kept, balance: balance - price }),
        rowOp(id, row, {
          owned: [...(Array.isArray(row?.owned) ? row.owned : []), emote.id],
          fav: Array.isArray(row?.fav) ? row.fav : [],
        }),
        {
          put: {
            pk: pk(id),
            sk: `${LEDGER}${pad13(at)}#e#${emote.id}`,
            at,
            kind: "emote",
            amount: -price,
            emote: emote.id,
          },
          absent: true,
        },
      ]);
      if (ok) {
        log({ event: "chips", chips: "emote" });
        bought(emote, "bought");
        return { bought: true, ...(await mine(id)) };
      }
      if (await closed(store, id)) fail("signed-out", "Sign in first.", 401);
    }
    throw new Error("chips changed while buying an emote");
  }

  // The quick eight: at most `favMax` owned emotes, each once, in the player's order. An
  // empty list goes back to the free eight.
  async function setFav(id, fav) {
    if (
      !Array.isArray(fav) ||
      fav.length > limits.favMax ||
      new Set(fav).size !== fav.length ||
      !fav.every((x) => emoteOf(x))
    )
      fail(
        "bad-fav",
        `Favorites are at most ${limits.favMax} emotes, each once.`,
        400,
      );
    for (let attempt = 0; attempt < 6; attempt++) {
      const row = await store.get(pk(id), "emotes");
      const owned = ownedOf(row);
      if (!fav.every((x) => owned.includes(x)))
        fail("bad-fav", "A favorite must be an emote you own.", 400);
      if (
        await store.atomic([
          openGate(id),
          rowOp(id, row, {
            owned: Array.isArray(row?.owned) ? row.owned : [],
            fav: [...fav],
          }),
        ])
      )
        return mine(id);
      if (await closed(store, id)) fail("signed-out", "Sign in first.", 401);
    }
    throw new Error("emotes changed while saving favorites");
  }

  const cardBits = async (id) =>
    ownedBits(ownedOf(await store.get(pk(id), "emotes")));

  const top = async (key) => topUsed(await store.get(key, "emote-use"));

  // A push's emotes counted: the kept game's `emotes` (one each) and a `tally`, onto each
  // sender's account (`acct#<id>` / `emote-use`) and the pitch (`pitch#<code>` /
  // `emote-use`, only for a pitch with a record). Each part is one write with its
  // receipt (`pitch#<code>` / `emotes#<made>#<k>#<hash of the part>`), so a push sent
  // again counts nothing twice, and a part a failed try left undone is done by the next.
  // A deleted account's part is skipped (its gate is closed).
  async function count({ pitch, made, k, emotes = [], tally = null }) {
    const per = new Map();
    const total = {};
    const add = (acct, id, n) => {
      total[id] = (total[id] ?? 0) + n;
      if (!acct) return;
      const m = per.get(acct) ?? {};
      m[id] = (m[id] ?? 0) + n;
      per.set(acct, m);
    };
    for (const e of emotes) if (BY_ID.has(e.id)) add(e.acct ?? null, e.id, 1);
    for (const [acct, ids] of Object.entries(tally ?? {}))
      for (const [id, n] of Object.entries(ids))
        if (BY_ID.has(id)) add(acct, id, n);
    const out = { accounts: 0, pitch: false };
    if (!Object.keys(total).length) return out;
    const match = {
      pk: `pitch#${pitch}`,
      sk: `emotes#${made}#${k}`,
      exp: Math.floor(now() / 1000) + limits.markerDays * 86400,
    };
    for (const [acct, ids] of [...per].sort(([a], [b]) => (a < b ? -1 : 1)))
      if (
        await once(
          store,
          match,
          `acct#${acct}`,
          [{ pk: pk(acct), sk: "emote-use", add: ids }],
          [acct],
        )
      )
        out.accounts++;
    if (await store.get(`pitch#${pitch}`, "place"))
      out.pitch = await once(store, match, "pitch", [
        { pk: `pitch#${pitch}`, sk: "emote-use", add: total },
      ]);
    return out;
  }

  async function exportOf(id) {
    const [row, use] = await Promise.all([
      store.get(pk(id), "emotes"),
      store.get(pk(id), "emote-use"),
    ]);
    return { owned: ownedOf(row), fav: favOf(row), used: usedOf(use) };
  }

  return {
    mine,
    buy,
    setFav,
    cardBits,
    freeBits: ownedBits(FREE_EMOTES),
    top,
    count,
    exportOf,
    open,
  };
}
