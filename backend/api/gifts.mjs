// Gifts (Jamie, 2026-12-18): chips, and at most one emote, that we give a player rather
// than play earning them: a gift to every account for a day (Christmas: "a gift chip
// allocation to each registered player of 1,000 chips so that they can get a free
// emote"), or one account's own (support). The contract is API.md "Gifts"; the rows are
// "The accounts table".
//
// Two kinds, paid the same way, lazily: an account receives each gift due to it the next
// time its chips are settled (badges.mjs settle, account/chips, account/news), never by a
// job that walks every account.
//
//   - A config gift: `gifts` in src/chips/chips.json, each
//     { id, chips, emote?, title, message, from, until, who }, live from `from` up to
//     `until`; `who` "existing" (accounts made before `from`) or "all".
//   - An account's gift: the row acct#<id> / gift#<giftId>, the same fields (`from`,
//     `until` optional, no `who`), written by tools/chips-gift.mjs and marked `paid`.
//
// A gift paid is one transaction: the chips row's balance (its version as read, as every
// chips write is), the receipt acct#<id> / gifted#<giftId> written where absent (so a gift
// pays once however many calls race), the ledger row chips#<at>#g#<giftId> and, for an
// emote the account does not own yet, the emotes row (its version as read). Gifts sit
// outside the five a day and the beta bonus. The receipt keeps the gift's words, so its
// news reads the same after the gift leaves the config, until the player has seen it
// (`seen`, on any device).
//
//   const g = createGifts({ store, now, rules, list, log })
//     list    () -> the config gifts (default: rules.gifts); the local stand-in reads a
//             file here (API.md "Gifts", "On this machine")
//
//   await g.pay(id)          every gift due, paid; never throws (a failure is logged and
//                            tried again at the next settle) -> { paid: [giftId], chips }
//   await g.news(id)         the gifts received and not yet seen, oldest first
//   await g.seen(id, ids)    marked seen on the account
//   await g.exportOf(id)     account/export's `gifts`
//
// Nothing here logs an account id, a pitch code or a name: the product line `chips-gift`
// carries the gift's id, what came of it and its chips (product.mjs).

import { ApiError, isObject } from "./checks.mjs";
import { LEDGER, chipsWrite, pad13 } from "./chips.mjs";
import { emoteOf, ownedOf } from "./emotes.mjs";
import { productLine } from "./product.mjs";
import { closed, openGate } from "./social-writes.mjs";
import RULES from "../../src/chips/chips.json" with { type: "json" };

export const GIFT_LIMITS = Object.freeze({
  chipsMax: 100_000, // one gift's chips
  titleMax: 60, // characters
  messageMax: 280,
  windowDaysMax: 31, // a config gift's window, `from` to `until`
  newsMax: 20, // news items one answer carries
  seenMax: 50, // ids one `seen` takes
});

// A gift's id: a short lower-case slug, so it is a product line's `word` too.
export const GIFT_ID = /^[a-z0-9][a-z0-9-]{0,23}$/;
export const GIFT_WHO = Object.freeze(["existing", "all"]);
// the account's rows: an account's own gift, and a gift received (either kind)
export const OWN = "gift#";
export const GOT = "gifted#";

const CONFIG_FIELDS = [
  "id",
  "chips",
  "emote",
  "title",
  "message",
  "from",
  "until",
  "who",
];
const OWN_FIELDS = [
  "id",
  "chips",
  "emote",
  "title",
  "message",
  "from",
  "until",
];
const ISO =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;
const timeOf = (x) =>
  typeof x === "string" && ISO.test(x) ? Date.parse(x) : NaN;
const words = (x, max) =>
  typeof x === "string" && x.trim() === x && x.length >= 1 && x.length <= max;

// What is wrong with one gift, as short sentences ([] when nothing is). `own`: an
// account's gift (no `who`; `from` and `until` optional).
export function giftProblems(g, { own = false, limits = GIFT_LIMITS } = {}) {
  if (!isObject(g)) return ["a gift is an object"];
  const out = [];
  const name = typeof g.id === "string" ? g.id : "?";
  const say = (s) => out.push(`${name}: ${s}`);
  for (const k of Object.keys(g))
    if (!(own ? OWN_FIELDS : CONFIG_FIELDS).includes(k))
      say(`\`${k}\` is not a gift's field`);
  if (typeof g.id !== "string" || !GIFT_ID.test(g.id))
    say("`id` is a slug: a-z, 0-9 and -, at most 24");
  if (
    !Number.isSafeInteger(g.chips) ||
    g.chips < 0 ||
    g.chips > limits.chipsMax
  )
    say(`\`chips\` is a whole number from 0 to ${limits.chipsMax}`);
  if (g.emote !== undefined && !emoteOf(g.emote))
    say("`emote` is not one of the catalog's emotes");
  if (g.chips === 0 && g.emote === undefined)
    say("a gift gives chips, an emote or both");
  if (!words(g.title, limits.titleMax))
    say(`\`title\` is 1 to ${limits.titleMax} characters, no spaces around`);
  if (!words(g.message, limits.messageMax))
    say(
      `\`message\` is 1 to ${limits.messageMax} characters, no spaces around`,
    );
  const from = timeOf(g.from);
  const until = timeOf(g.until);
  if (!own || g.from !== undefined)
    if (!Number.isFinite(from)) say("`from` is an ISO time with its zone");
  if (!own || g.until !== undefined)
    if (!Number.isFinite(until)) say("`until` is an ISO time with its zone");
  if (Number.isFinite(from) && Number.isFinite(until)) {
    if (until <= from) say("`until` comes after `from`");
    else if (!own && until - from > limits.windowDaysMax * 86400e3)
      say(`a gift's window is at most ${limits.windowDaysMax} days`);
  }
  if (!own && !GIFT_WHO.includes(g.who)) say("`who` is existing or all");
  return out;
}

// What is wrong with the config's list ([] when nothing is): each gift, and no id twice.
export function giftsProblems(list) {
  if (list === undefined) return [];
  if (!Array.isArray(list)) return ["`gifts` is a list"];
  const out = list.flatMap((g) => giftProblems(g));
  const ids = list.map((g) => g?.id);
  for (const id of new Set(ids))
    if (ids.filter((x) => x === id).length > 1) out.push(`${id}: id twice`);
  return out;
}

// Live at `at`: from <= at < until (an account's gift without them is always live).
export function giftLive(g, at) {
  const from = g.from === undefined ? -Infinity : timeOf(g.from);
  const until = g.until === undefined ? Infinity : timeOf(g.until);
  return from <= at && at < until;
}

// A config gift's `who`: "all", or "existing", accounts made before its `from` (`created`
// the email row's, ms; an account without one is not existing).
export const giftFor = (g, created) =>
  g.who === "all" ||
  (g.who === "existing" &&
    Number.isFinite(created) &&
    created < timeOf(g.from));

const fail = (code, message, status) => {
  throw new ApiError(code, message, status);
};

export function createGifts({
  store,
  now = Date.now,
  rules = RULES,
  list = null,
  log = () => {},
  limits = GIFT_LIMITS,
}) {
  const pk = (id) => `acct#${id}`;
  const did = (fields) => {
    const line = productLine("chips-gift", fields);
    if (line) log(line);
  };
  // the config's gifts that pass, read on each call (the stand-in's file can change)
  function config() {
    let gifts;
    try {
      gifts = (list ? list() : rules.gifts) ?? [];
    } catch (error) {
      log({ event: "error", error: "gifts list", message: error?.message });
      return [];
    }
    if (!Array.isArray(gifts)) return [];
    return gifts.filter((g) => giftProblems(g).length === 0);
  }
  // an account ineligible for a live gift is logged once an instance, not every settle
  const told = new Set();

  // One gift paid to one account: "paid", or "already" when another call paid it first.
  async function payOne(id, g, own) {
    for (let attempt = 0; attempt < 6; attempt++) {
      const [had, emotes] = await Promise.all([
        store.get(pk(id), "chips"),
        g.emote ? store.get(pk(id), "emotes") : null,
      ]);
      const at = now();
      const emote =
        g.emote && emoteOf(g.emote) && !ownedOf(emotes).includes(g.emote)
          ? g.emote
          : null;
      const ops = [
        openGate(id),
        {
          put: {
            pk: pk(id),
            sk: `${GOT}${g.id}`,
            gift: g.id,
            at,
            chips: g.chips,
            emote,
            title: g.title,
            message: g.message,
            ...(own ? { own: true } : {}),
            // nothing given (an emote alone, owned already): no news to show
            ...(g.chips === 0 && !emote ? { seen: at } : {}),
          },
          absent: true,
        },
      ];
      if (g.chips > 0) {
        const { pk: _p, sk: _s, rev: _r, ...kept } = had ?? {};
        const next = had
          ? { ...kept, balance: (had.balance ?? 0) + g.chips }
          : { balance: g.chips, streak: 0, n: 0, badges: [] };
        ops.push(chipsWrite(id, had, next));
      }
      if (g.chips > 0 || emote)
        ops.push({
          put: {
            pk: pk(id),
            sk: `${LEDGER}${pad13(at)}#g#${g.id}`,
            at,
            kind: "gift",
            amount: g.chips,
            gift: g.id,
            ...(emote ? { emote } : {}),
          },
          absent: true,
        });
      if (emote) {
        const { pk: _p, sk: _s, rev: _r, ...kept } = emotes ?? {};
        ops.push({
          put: {
            ...kept,
            owned: [
              ...(Array.isArray(emotes?.owned) ? emotes.owned : []),
              emote,
            ],
            fav: Array.isArray(emotes?.fav) ? emotes.fav : [],
            pk: pk(id),
            sk: "emotes",
            rev: (emotes?.rev ?? 0) + 1,
          },
          ...(emotes ? { equals: { rev: emotes.rev ?? 0 } } : { absent: true }),
        });
      }
      if (own)
        ops.push({
          pk: pk(id),
          sk: `${OWN}${g.id}`,
          set: { paid: at },
          present: true,
          missing: ["paid"],
        });
      if (await store.atomic(ops)) {
        log({ event: "chips", chips: "gift" });
        did({ gift: g.id, outcome: "paid", chips: g.chips });
        return "paid";
      }
      // received already (another call won), or the account going: nothing to pay
      if (await store.get(pk(id), `${GOT}${g.id}`)) {
        did({ gift: g.id, outcome: "already", chips: 0 });
        return "already";
      }
      if (await closed(store, id)) return "closed";
    }
    throw new Error("chips changed while paying a gift");
  }

  async function pay(id) {
    const out = { paid: [], chips: 0 };
    let due;
    try {
      if (await closed(store, id)) return out;
      const at = now();
      const live = config().filter((g) => giftLive(g, at));
      // one read for both: the account's own gifts and the gifts it received
      const rows = await store.query(pk(id), "gift");
      const got = new Set(
        rows
          .filter((r) => r.sk.startsWith(GOT))
          .map((r) => r.sk.slice(GOT.length)),
      );
      const own = rows.filter(
        (r) =>
          r.sk.startsWith(OWN) &&
          r.paid === undefined &&
          !got.has(r.id) &&
          giftProblems(stripRow(r), { own: true }).length === 0 &&
          giftLive(r, at),
      );
      due = [];
      let created;
      for (const g of live) {
        if (got.has(g.id)) continue;
        if (g.who === "existing") {
          created ??= (await store.get(pk(id), "email"))?.created ?? null;
          if (!giftFor(g, created)) {
            const key = `${g.id}#${id}`;
            if (!told.has(key)) {
              if (told.size > 5000) told.clear();
              told.add(key);
              did({ gift: g.id, outcome: "ineligible", chips: 0 });
            }
            continue;
          }
        }
        due.push([g, null]);
      }
      for (const r of own) due.push([stripRow(r), r]);
    } catch (error) {
      log({ event: "error", error: "chips gifts", message: error?.message });
      return out;
    }
    for (const [g, row] of due) {
      try {
        if ((await payOne(id, g, row)) === "paid") {
          out.paid.push(g.id);
          out.chips += g.chips;
        }
      } catch (error) {
        log({
          event: "error",
          error: "chips gift",
          name: error?.name,
          message: error?.message,
        });
        did({ gift: g.id, outcome: "failed", chips: 0 });
      }
    }
    return out;
  }

  const received = async (id) =>
    (await store.query(pk(id), GOT)).sort(
      (a, b) => a.at - b.at || (a.sk < b.sk ? -1 : 1),
    );
  const item = (r) => ({
    id: r.gift,
    kind: "gift",
    chips: r.chips ?? 0,
    emote: r.emote ?? null,
    title: r.title,
    message: r.message,
    at: r.at,
  });

  // The gifts received and not yet seen, oldest first: [{ id, kind: "gift", chips,
  // emote, title, message, at }]. `emote` is the emote given, null when the gift gave
  // none (or the account owned it already).
  async function news(id) {
    return (await received(id))
      .filter((r) => r.seen === undefined)
      .slice(0, limits.newsMax)
      .map(item);
  }

  // `ids` marked seen on the account (each a gift it received; others are ignored).
  async function seen(id, ids) {
    if (
      !Array.isArray(ids) ||
      ids.length > limits.seenMax ||
      !ids.every((x) => typeof x === "string" && GIFT_ID.test(x))
    )
      fail(
        "bad-message",
        `\`ids\` is a list of at most ${limits.seenMax} gift ids.`,
        400,
      );
    const at = now();
    for (const x of new Set(ids))
      await store.edit(
        pk(id),
        `${GOT}${x}`,
        { set: { seen: at } },
        { ifPresent: true, missing: ["seen"] },
      );
  }

  // account/export's `gifts`: each received ({ id, at, chips, emote, title, message,
  // seen }) and the account's own gifts not yet paid (`waiting`).
  async function exportOf(id) {
    const rows = await store.query(pk(id), "gift");
    return {
      received: rows
        .filter((r) => r.sk.startsWith(GOT))
        .sort((a, b) => a.at - b.at)
        .map((r) => ({ ...item(r), seen: r.seen ?? null })),
      waiting: rows
        .filter((r) => r.sk.startsWith(OWN) && r.paid === undefined)
        .map((r) => stripRow(r)),
    };
  }

  return { pay, news, seen, exportOf, config };
}

// An account's gift row as the gift it holds: its fields only.
function stripRow(r) {
  const out = {};
  for (const k of OWN_FIELDS) if (r[k] !== undefined) out[k] = r[k];
  return out;
}
