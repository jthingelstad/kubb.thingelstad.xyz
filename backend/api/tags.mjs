// Tags (Throwing Wood 3.0, the plan's "Tags"; Jamie, 2026-12-10): the IDs people see.
// Names change and two players can share one, so every account, every lasting pitch and
// every game the api keeps gets a tag that never changes and names nothing else. Inside
// the api, account ids, pitch codes and game numbers stay the keys they are; a tag is
// what a player reads, copies or shares (API.md "Tags").
//
// A tag is "#" and 8 characters of TAG_ALPHABET, which has no 0, O, 1, I, L or U to mix
// up: #K7QM3RXT, the one form (the engine's core/tags, 3.0.2: "store and sign the one
// form"). The api keeps and answers it so; a link carries the 8 characters alone.
// Players, pitches and games draw from one pool, so a tag names exactly one thing.
//
// The rows, in the accounts table (API.md "The accounts table"):
//
//   tag#<TAG>   tag          { kind, acct?, code?, made?, n?, mk?, at }   what the tag
//                            names. Never deleted, so a tag is never used again: a pitch
//                            faded or a game past the replay window keeps its row. A
//                            deleted account's tags (its own and its device games') are
//                            retired to { kind, gone }, naming nobody, and answer 404.
//   acct#<id>   tag          { tag, at }   the account's tag (goes with the account)
//   pitch#<code> tag         { tag, at }   a lasting pitch's tag
//   pitch#<code> gtag#<made>#<n>   { tag, at }   a game kept on a pitch (a shared match
//                            against the bot is a sealed pitch's game 1)
//   acct#<id>   gtag#<mk>    { tag, at }   a signed-in player's match on one device,
//                            `mk` the match's own key (badges.mjs deviceMatchKey)
//
// A tag row is written first, on a conditional put that fails when the tag is taken
// (then another is drawn); then the thing's own row, on a conditional put too, so of two
// assignments at once one wins and the other's tag row is taken back (never shown). A
// lookup believes a tag row only when the thing's own row names the same tag.

import { randomInt as cryptoRandomInt } from "node:crypto";

export const TAG_ALPHABET = "23456789ABCDEFGHJKMNPQRSTVWXYZ";
export const TAG_LENGTH = 8;
const TAG = /^[2-9A-HJKMNP-TV-Z]{8}$/;
export const KINDS = Object.freeze(["player", "pitch", "game"]);

// A tag as typed or linked ("#k7qm3rxt", "K7QM3RXT", " #K7QM3RXT "), in its one form
// ("#K7QM3RXT"), or null.
export function tagOf(text) {
  if (typeof text !== "string") return null;
  const t = text.trim().replace(/^#/, "").toUpperCase();
  return TAG.test(t) ? `#${t}` : null;
}

// The tag's row key: `tag#` and its 8 characters.
const keyOf = (tag) => `tag#${tag.slice(1)}`;

export const newTag = (randomInt = cryptoRandomInt) =>
  "#" +
  Array.from(
    { length: TAG_LENGTH },
    () => TAG_ALPHABET[randomInt(TAG_ALPHABET.length)],
  ).join("");

const pad = (x, n) => String(x).padStart(n, "0");

// The row that holds a thing's tag, by what the tag row says it names.
export function ownRow(target) {
  if (target.kind === "player") return { pk: `acct#${target.acct}`, sk: "tag" };
  if (target.kind === "pitch") return { pk: `pitch#${target.code}`, sk: "tag" };
  if (target.kind === "game" && typeof target.mk === "string")
    return { pk: `acct#${target.acct}`, sk: `gtag#${target.mk}` };
  if (target.kind === "game")
    return {
      pk: `pitch#${target.code}`,
      sk: `gtag#${pad(target.made, 13)}#${pad(target.n, 4)}`,
    };
  throw new Error("not a tag target");
}

// Targets, as the tag row keeps them.
export const playerTarget = (acct) => ({ kind: "player", acct });
export const pitchTarget = (code) => ({ kind: "pitch", code });
export const pitchGameTarget = (code, made, n) => ({
  kind: "game",
  code,
  made,
  n,
});
// `mk`: the device match's key without its "match#device#" (badges.mjs deviceMatchKey)
export const deviceGameTarget = (acct, mk) => ({ kind: "game", acct, mk });

export const TAG_TRIES = 8;

// The tags of one store (the accounts table, accounts-store.mjs).
export function createTags({
  store,
  now = Date.now,
  randomInt = cryptoRandomInt,
  tries = TAG_TRIES,
}) {
  // The thing's tag, or null.
  async function tagFor(target) {
    const own = ownRow(target);
    return (await store.get(own.pk, own.sk))?.tag ?? null;
  }

  // The thing's tag, given one the first time. Never answers a different tag for the
  // same thing: of two at once, one wins and the other's row is taken back.
  async function assign(target) {
    const own = ownRow(target);
    const had = await store.get(own.pk, own.sk);
    if (had?.tag) return had.tag;
    const at = now();
    for (let i = 0; i < tries; i++) {
      const tag = newTag(randomInt);
      if (
        !(await store.put(
          { pk: keyOf(tag), sk: "tag", ...target, at },
          { ifAbsent: true },
        ))
      )
        continue; // taken: draw another
      if (await store.put({ ...own, tag, at }, { ifAbsent: true })) return tag;
      // another assignment won: this tag was never shown
      await store.del(keyOf(tag), "tag");
      const won = await store.get(own.pk, own.sk);
      if (won?.tag) return won.tag;
    }
    throw new Error("no tag was free");
  }

  // What a tag names, { kind, ...target } with the tag, or null: unknown, or a tag row
  // whose thing does not hold it (taken back, or its thing deleted).
  async function resolve(tag) {
    const t = tagOf(tag);
    if (!t) return null;
    const row = await store.get(keyOf(t), "tag");
    if (!row || !KINDS.includes(row.kind) || row.gone) return null;
    const { pk: _pk, sk: _sk, at: _at, ...target } = row;
    let own;
    try {
      own = ownRow(target);
    } catch {
      return null;
    }
    const held = await store.get(own.pk, own.sk);
    if (held?.tag !== t) return null;
    return { ...target, tag: t };
  }

  // The tags of a pitch's games, by n, for one `made` (the pitch's list of games).
  async function gameTags(code, made) {
    const prefix = `gtag#${pad(made, 13)}#`;
    const out = new Map();
    for (const r of await store.query(`pitch#${code}`))
      if (r.sk.startsWith(prefix) && r.tag)
        out.set(Number(r.sk.slice(prefix.length)), r.tag);
    return out;
  }

  // A deleted account's tag, kept so it is never drawn again, naming nobody.
  async function retire(tag, kind) {
    const t = tagOf(tag);
    if (t) await store.put({ pk: keyOf(t), sk: "tag", kind, gone: now() });
  }

  return { tagFor, assign, resolve, gameTags, retire };
}
