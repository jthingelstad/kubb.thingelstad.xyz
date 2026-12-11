// Names on a shared pitch in the social release (Throwing Wood 2.1; the engine's
// docs/NAMES.md section 12, docs/PITCH.md "Pitch names").
//
// 1. Themed words never reach an engine without them. Engine 2.1.0's lists hold themed
//    words (Foggy, Puffins, ...) that the App Store's 2.0 iPhone (engine 1.13.10) does not
//    have: a match whose snapshot holds one is refused there, and a member's name with
//    one is shown as "Player n". So this browser sends a player or team name onto a pitch
//    in classic words (names.fallback, from the newest engine: the same name on every
//    client) unless the pitch is known to be all 2.1: the next match's engine has the
//    themes and every other member carries an engine that has them. Before that is known
//    (joining) it sends the classic name. A classic name is sent as it is, so with the
//    reels switched off nothing changes.
//
//      themedEngine(mm)                    whether engine major.minor mm has the themes
//      themesSafe({ engine, members, you, carriedOf })
//                                          may a themed name go on this pitch now
//      typedSafe({ engine, members, you, carriedOf })
//                                          may a typed name go on this pitch now
//      pitchSafeName(names, kind, text, safe, typed)
//                                          the name to send
//
//    (3.0) A signed-in player's typed name (backend/pitch-server/PROTOCOL.md "Typed
//    names") goes the same way, one engine on: only when the next match's engine is 3.0
//    or later and every other member carries one (typedSafe). Else the engine's
//    names.fallback, a classic generated name, the same on every client, so a 2.1 or
//    1.13 document never holds a typed name.
//
// 2. A pitch's own name (3.0; Jamie, 2026-12-10: "the pitches should either be known by
//    their tag, or a name given to them. Never the name generator."): the name its maker
//    typed, which the api judged and the pitch server wrote from the record, kept in the
//    pitch's document as the top-level key `pitchName` (every engine's lobbyOf keeps an
//    unknown top-level key). Shown only when the engine's pitch.checkName says it is
//    typed: a name the game spun (2.1 to 3.0's makers) is never shown, and the pitch
//    goes by its tag (`pitchTag`). A house pitch shows its fixed name (pitch.houseNames).
//    Only while socialOn("accounts") and socialOn("names").
//
//      spinPitchName(scene, seed, current?)   { name, scene, parts } or null (only a
//                                             listing from before 3.0 needs one, unseen)
//      pitchNameShown(name)                   is it a name to show (typed)
//      pitchNameOf(doc)                       the name to show, or null
//      withPitchName(doc, name)               the document with it (lobbyOf), or null
import { compareMinor } from "../engine/registry.js";
import { roomCall } from "./room-engine.js";
import { lobbyOf } from "./lobby.js";

// The first engine with the themed words and the reels.
export const THEMES_FROM = "2.1";
// The first engine that takes typed names (3.0, its core/typednames).
export const TYPED_FROM = "3.0";

export function themedEngine(mm) {
  if (typeof mm !== "string" || !/^\d+\.\d+$/.test(mm)) return false;
  return compareMinor(mm, THEMES_FROM) >= 0;
}

// engine: the next match's major.minor (null when no engine is shared); members: the
// pitch's members; carriedOf(member): the major.minors it carries, newest first.
export function themesSafe({ engine, members = [], you = null, carriedOf }) {
  if (!themedEngine(engine)) return false;
  return members.every(
    (m) => m.id === you || themedEngine((carriedOf(m) ?? [])[0]),
  );
}

const typedEngine = (mm) =>
  typeof mm === "string" &&
  /^\d+\.\d+$/.test(mm) &&
  compareMinor(mm, TYPED_FROM) >= 0;

export function typedSafe({ engine, members = [], you = null, carriedOf }) {
  if (!typedEngine(engine)) return false;
  return members.every(
    (m) => m.id === you || typedEngine((carriedOf(m) ?? [])[0]),
  );
}

// `safe` themesSafe, `typed` typedSafe. A name the engine does not make (a typed one)
// goes as it is only when `typed`; names.classic gives its fallback otherwise.
export function pitchSafeName(names, kind, text, safe, typed = false) {
  if (typeof text !== "string") return text;
  if (!names.passes(kind, text))
    return typed ? text : names.classic(kind, text);
  if (safe) return text;
  return names.classic(kind, text);
}

// The lineup START takes, every player's name checked: a name the engine makes (or a
// default) stays; a member's typed name stays when the engine's names.check passed it
// on that member (`members[i].me.name` in `passing`: the pitch server let it through
// from a signed card, PROTOCOL.md 6b), and so does a member's card name (`cards`, id to
// name: Pitch.cardNameOf, the name the lobby shows them by); a computer seat's bot name
// ("Club Bot", engine 3.0.3: `bot(name)`) stays; anything else is "Player n"
// (`fallback(n)`).
export function checkedLineup(
  lu,
  {
    members = [],
    passing,
    passes,
    bot = () => false,
    fallback,
    cards = new Map(),
  },
) {
  if (!lu) return lu;
  const typed = new Map(cards);
  members.forEach((m, i) => {
    const n = m?.me?.name;
    if (
      !typed.has(m.id) &&
      typeof n === "string" &&
      n &&
      passing.has(`members[${i}].me.name`)
    )
      typed.set(m.id, n);
  });
  const players = {};
  for (const s of ["A", "B"])
    players[s] = (lu.players[s] ?? []).map((p, k) =>
      passes(p.name) ||
      (p.cpu && bot(p.name)) ||
      (!p.cpu && typed.get(p.id) === p.name)
        ? p
        : { ...p, name: fallback(k + 1) },
    );
  return { ...lu, players };
}

// The lineup's players named by their cards (`cards`, member id to card name): a
// signed-in player plays under their card's name (Jamie, 2026-12-10: "All account
// holders use their username"), whatever their me.name says (a classic stand-in sent
// before the pitch was known to take typed names).
export function withCardNames(lu, cards) {
  if (!lu || !cards?.size) return lu;
  const players = {};
  for (const s of ["A", "B"])
    players[s] = (lu.players[s] ?? []).map((p) =>
      !p.cpu && cards.has(p.id) && cards.get(p.id) !== p.name
        ? { ...p, name: cards.get(p.id) }
        : p,
    );
  return { ...lu, players };
}

// The lineup for a match on `mm`: an engine before 3.0 takes no typed name, so each
// becomes its stand-in in the engine's words (pitchSafeName, names.classic).
export function lineupFor(lu, mm, names) {
  if (!lu || typedEngine(mm)) return lu;
  const players = {};
  for (const s of ["A", "B"])
    players[s] = (lu.players[s] ?? []).map((p) =>
      names.passes("player", p.name)
        ? p
        : { ...p, name: names.classic("player", p.name) },
    );
  return { ...lu, players };
}

// ---------- the pitch's own name ----------

export const PITCH_NAME_KEY = "pitchName";

// A name for the scene, from the maker's seed; `current` ({ first, second } parts)
// with both open, so SPIN AGAIN changes both words where it can.
export function spinPitchName(scene, seed, current = null) {
  try {
    const args = { scene, seed };
    if (current?.first && current?.second) {
      args.parts = current;
      args.lock = [];
    }
    return roomCall("name", args) ?? null;
  } catch {
    return null; // an engine before 2.1.0
  }
}

export function pitchNameOk(name) {
  if (typeof name !== "string" || !name) return false;
  try {
    return roomCall("checkName", { name })?.ok === true;
  } catch {
    return false;
  }
}

// A pitch name to show: one the engine's pitch.checkName takes as typed (3.0.1), never
// one it makes from a scene's words (Jamie, 2026-12-10: "Never the name generator").
export function pitchNameShown(name) {
  if (typeof name !== "string" || !name) return false;
  try {
    const r = roomCall("checkName", { name });
    return r?.ok === true && r.typed === true;
  } catch {
    return false;
  }
}

// What the PIN gate may show from a `pin` refusal's `pitch` (PROTOCOL.md 4c): the pitch
// server sends only names the game makes, and the engine judges them again here, as every
// name from outside is (docs/MULTIPLAYER.md "Names"). The pitch's name by pitch.checkName,
// the host's by names.check (`check`, the page engine's call); either refused is null,
// and the gate's words fall back to "the host".
export function pinPitchShown(pitch, check) {
  const name = pitchNameShown(pitch?.name) ? pitch.name : null;
  let host = null;
  if (typeof pitch?.host === "string" && pitch.host) {
    try {
      const out = check({
        document: {},
        members: [{ id: "host", me: { name: pitch.host } }],
      });
      if (out?.allowed === true && out.names?.some((n) => n.ok))
        host = pitch.host;
    } catch {
      // not judged: not shown
    }
  }
  return { scene: pitch?.scene ?? null, name, host };
}

// The name to show for a pitch's document: a house pitch's fixed name, else the
// document's `pitchName` when it is a typed one (pitchNameShown), else null: the pitch
// goes by its tag.
export function pitchNameOf(doc) {
  const level = doc?.house?.level;
  if (typeof level === "string") {
    try {
      const fixed = roomCall("houseNames", {})?.[level];
      if (typeof fixed === "string") return fixed;
    } catch {
      // an engine before 2.1.0: no fixed names
    }
  }
  const name = doc?.[PITCH_NAME_KEY];
  return pitchNameShown(name) ? name : null;
}

// The document with the pitch's name; null when nothing changes, the name is not one,
// or a match runs (the host's other writes keep to the lobby, as setOptions does).
export function withPitchName(doc, name) {
  if (!pitchNameOk(name)) return null;
  const d = lobbyOf(doc);
  if (d.started || d.house || d[PITCH_NAME_KEY] === name) return null;
  return { ...d, [PITCH_NAME_KEY]: name };
}
