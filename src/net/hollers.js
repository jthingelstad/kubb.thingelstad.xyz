// HOLLER on a shared pitch (docs/MULTIPLAYER.md "Being there"; 2.1.2, the Hollers board):
// the fixed things a player can holler, read by the sheet, the moment row, the lobby, the
// receiver and the tests from one list, `hollers.json` beside this file. The site serves
// the same file at /hollers.json, which the apps read (docs/VERSIONS.md "/hollers.json"),
// so a new word reaches them without an update.
//
// Wire: a phrase is the cast `{ t: "shout", w: "<phrase>" }`, an emoji
// `{ t: "shout", e: "<emoji>" }` with no `w`. A receiver shows only a `w` that is
// exactly one of the list's phrases (the sheet's, the lobby's, or a retired one an older
// app still sends) or an `e` that is exactly one of the emoji, and drops anything else
// without a word: nothing a player could write ever reaches the screen.
import list from "./hollers.json" with { type: "json" };

export const HOLLER_GROUPS = Object.freeze(
  list.groups.map((g) =>
    Object.freeze({ ...g, phrases: Object.freeze([...g.phrases]) }),
  ),
);
export const HOLLER_PHRASES = Object.freeze(
  HOLLER_GROUPS.flatMap((g) => g.phrases),
);
export const HOLLER_EMOJI = Object.freeze([...list.emoji]);
// between games, in the lobby only
export const HOLLER_LOBBY = Object.freeze([...list.lobby]);
// no longer offered (SHORT PORCH!, KNOCKERHEAD!, CHERRY PICKED!), still shown when an
// older app sends one
export const HOLLER_RETIRED = Object.freeze([...list.retired]);
// the moment row's three for what a throw did
export const HOLLER_MOMENTS = Object.freeze(
  Object.fromEntries(
    Object.entries(list.moments).map(([k, v]) => [k, Object.freeze([...v])]),
  ),
);

const SHOWN = new Set([...HOLLER_PHRASES, ...HOLLER_LOBBY, ...HOLLER_RETIRED]);

// The cast for one holler: { w } or { e }.
export function hollerCast(item) {
  return item.emoji
    ? { t: "shout", e: item.emoji }
    : { t: "shout", w: item.phrase };
}

// What a cast's payload hollers, or null to drop it: { phrase } or { emoji }.
export function hollerOf(d) {
  if (!d || typeof d !== "object" || d.t !== "shout") return null;
  if (typeof d.w === "string" && SHOWN.has(d.w)) return { phrase: d.w };
  if (HOLLER_EMOJI.includes(d.e)) return { emoji: d.e };
  return null;
}

// An entry of the list ("NICE STICK!" or "🔥") as a holler item
export const itemOf = (x) =>
  HOLLER_EMOJI.includes(x) ? { emoji: x } : { phrase: x };

// What a landed throw did, from the engine's result flag (session/throw.lua: "N DOWN",
// "MISS", "HELICOPTER", none for a kubb thrown in) and whether the king fell: the moment
// row's kind, or null for none (a helicopter, a ruling, the match's end).
export function momentKind({ flag = null, king = false, inkast = false } = {}) {
  if (king) return "king";
  if (inkast) return "tight";
  const down = /^(\d+) DOWN$/.exec(flag ?? "");
  if (down) return Number(down[1]) >= 2 ? "double" : "kubb";
  if (flag === "MISS") return "miss";
  return null;
}

// The moment row's kicker: "BRAVE BIRCH KNOCKED ONE DOWN"
export const MOMENT_WORDS = {
  kubb: "KNOCKED ONE DOWN",
  double: "KNOCKED DOWN MORE THAN ONE",
  miss: "MISSED",
  king: "HIT THE KING",
  tight: "THREW ONE IN",
};
