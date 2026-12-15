// The pitch's shared document (docs/MULTIPLAYER.md): the lobby and, once the
// host starts, the match. The reducers are the engine's (vendor/engine/pitch/lobby.lua,
// its docs/PITCH.md "The document"), the same the iPhone app calls; these are thin
// wrappers over `pitch.<name>` (src/net/room-engine.js). Each reducer returns the whole
// new document, or undefined to change nothing (the room client then writes nothing),
// as room.update(fn) expects.
//
//   {
//     v: 1,
//     teams:   { A: [memberId, ...], B: [...] },   in throwing order, 0 to 6 each
//     options: { surface, opening, raising, wind, set },
//     open:    false | true,     true lists the pitch under Open games (docs/MULTIPLAYER.md)
//     started: false | true,
//     n:       0,                                  matches started on this pitch
//     match:   null | { n, seq, snap, hash, players, cpu, host, engine, setup, h0,
//                       log, over }
//     ...      any other top-level key is kept as it is (a newer client's)
//   }
//
// The snapshot is opaque text: never JSON.parse it and write it back (that
// turns 3.0 into 3 and changes the hash). The calls carry it as a string.
import {
  addRoomEngine,
  roomCall,
  roomEngineMinor,
  setRoomEngine,
} from "./room-engine.js";

// Admission requires a named, matching major.minor. Patches can play together.
export const LENIENT_ENGINES = false;

// The newest engine's constants (pitch.constants), read once by useRoomEngine: the
// engine the page plays on. engineConstants(mm) is any carried engine's.
export let DOC_VERSION;
export let TEAM_MAX;
export let SEATS; // an open game's places, as the web game's open-games list shows them
export let SIDES;
export let NAME_MAX;
export let OPTION_DEFAULTS;
export let MATCH_OPTIONS; // [key, label, [[value, label], ...]], as on the solo card
export let LEVELS;
// The levels a computer seat may have (engine 0.17: Beginner, Club, Pro): Kid is the
// match's, the Computer setting, never a seat's.
export let SEAT_LEVELS = ["beginner", "club", "pro"];
export let LOG_BUDGET;
export let REPLAY_VERSION;
// The newest engine's major.minor ("1.0"): what a member sends as me.engine and what
// START stamps as match.engine.
export let ENGINE;

// Each engine's pitch.constants, by major.minor, read once apiece.
const constants = new Map();
export function engineConstants(mm = roomEngineMinor()) {
  let k = constants.get(mm);
  if (!k) {
    k = roomCall("constants", {}, mm);
    constants.set(mm, k);
  }
  return k;
}

// Once, with the page's newest engine, before anything here is called.
export function useRoomEngine(engine) {
  setRoomEngine(engine);
  constants.delete(roomEngineMinor());
  const k = engineConstants();
  ({
    DOC_VERSION,
    TEAM_MAX,
    SEATS,
    SIDES,
    NAME_MAX,
    OPTION_DEFAULTS,
    MATCH_OPTIONS,
    LEVELS,
    LOG_BUDGET,
    REPLAY_VERSION,
    ENGINE,
  } = k);
  if (Array.isArray(k.SEAT_LEVELS)) SEAT_LEVELS = k.SEAT_LEVELS;
  return k;
}

// Another carried engine (src/engine/registry.js), once loaded; returns its
// major.minor. A pitch whose room engine it is plays on it (docs/ENGINES.md).
export function useOlderEngine(engine) {
  return addRoomEngine(engine);
}

// A reducer's "nothing to write" comes back as null; room.update wants undefined.
const write = (name, args, mm) => roomCall(name, args, mm) ?? undefined;

export const cleanOptions = (options) => roomCall("cleanOptions", { options });
export const optionLabel = (key, value) =>
  roomCall("optionLabel", { key, value });

const names = new Map(); // cleanName is asked for every name on screen: kept
export function cleanName(name) {
  if (typeof name !== "string") return "";
  let c = names.get(name);
  if (c === undefined) {
    c = roomCall("cleanName", { name });
    if (names.size > 256) names.clear();
    names.set(name, c);
  }
  return c;
}

export const lobbyOf = (doc) => roomCall("lobbyOf", { doc });
// The options card for a scene (since 0.14, the engine's docs/PITCH.md `optionRows`):
// { scene, rows, defaults: { surface, set } }, rows in MATCH_OPTIONS' form, the
// Scene row first, a Surface row only where the scene leaves one, no Kubbs row
// while no scene allows two sets. An unknown scene reads as the day.
// `pitch` true (engine 1.13.1): a shared pitch's card, ending with the Games row (one
// game at a time, or best of 3, 5 or 7); an older engine ignores it.
export const optionRows = (scene, mm, pitch = false) =>
  roomCall(
    "optionRows",
    pitch ? { scene: scene ?? "day", pitch: true } : { scene: scene ?? "day" },
    mm,
  );

// Every match option the room holds, defaults filled in: the five in `options` and,
// since engine 0.9, the computer's level and the scene from the document's top-level
// `settings`. An engine before 0.9 has no optionsOf: its lobbyOf's options are all it
// knows. Asked once per engine, then remembered.
const noOptionsOf = new Set();
export function optionsOf(doc, mm = roomEngineMinor()) {
  if (!noOptionsOf.has(mm)) {
    try {
      return roomCall("optionsOf", { doc }, mm);
    } catch (e) {
      if (!/unknown call/.test(String(e?.message ?? e))) throw e;
      noOptionsOf.add(mm);
    }
  }
  return roomCall("lobbyOf", { doc }, mm).options;
}
export const sideOf = (doc, id) => roomCall("sideOf", { doc, id });
export const joinTeam = (doc, id, side) => write("joinTeam", { doc, id, side });
// On the newest engine's reducer unless `mm` names another (a test of what an older
// client's rewrite keeps).
export const setOptions = (doc, options, mm) =>
  write("setOptions", { doc, options }, mm);
// A 2.0 pitch's switch (engine 1.13 and 2.1). Since 3.0 who can join is the pitch's,
// written once by setPitch; a 3.0 client sends no setAccess.
export const setAccess = (doc, open) => write("setAccess", { doc, open });
// The pitch's own fields (engine 3.0, its docs/PITCH.md "The pitch and the game"):
// { scene, open, name }, written on the document's first write, never changed after.
// Each field is taken only when valid; null when nothing changes.
export const setPitch = (doc, pitch, mm) =>
  write("setPitch", { doc, pitch }, mm);
// The pitch's fields as the document holds them: { scene, open, name, house }.
export const pitchOf = (doc, mm) => roomCall("pitchOf", { doc }, mm);
// Does engine `mm` hold the pitch's fields apart from the game's (3.0, `pitchFixed`)? On
// such an engine setOptions takes no scene and a pitch is made with setPitch.
export const pitchFixed = (mm) => pitchFeatures(mm).pitchFixed === true;
// The game's options for setOptions on engine `mm`: an engine before 3.0 holds the
// surface and set to a scene each write names (0.14), so the pitch's scene goes with
// them there; a 3.0 engine is sent no scene.
export function gameOptions(options, scene, mm) {
  const { scene: _drop, ...game } = options ?? {};
  void _drop;
  return pitchFixed(mm) ? game : { ...game, scene };
}
export const pruneTeams = (doc, present) =>
  write("pruneTeams", { doc, present });

// ---------- computer seats (engine 0.17, its docs/PITCH.md "Computer seats") ----------
// A team's computer player sits in its list in its place in the throwing order, by a
// seat id no member can have ("cpu:1"), its record in the document's top-level
// `computers` ({ level, name }). The host's four reducers; each undefined when nothing
// changes (a full side, a bad level, a match running).

// Is `id` a computer seat's id? The engine's own test, kept (it is asked for every row).
const seatIds = new Map();
export function isSeat(id) {
  if (typeof id !== "string") return false;
  let v = seatIds.get(id);
  if (v === undefined) {
    v = !!roomCall("isSeat", { id });
    if (seatIds.size > 256) seatIds.clear();
    seatIds.set(id, v);
  }
  return v;
}

// A seat on `side` at `level`, last in its order. Since engine 3.0.3 a host passes no
// `seed` or `name`: the seat keeps none and the lineup names it ("Club Bot"). `name`, a
// generated player name, is still kept when given; `seed` is ignored.
export const addComputer = (doc, side, level, { seed, name } = {}) =>
  write("addComputer", {
    doc,
    side,
    level,
    ...(seed == null ? {} : { seed }),
    ...(name == null ? {} : { name }),
  });
export const setComputerLevel = (doc, id, level) =>
  write("setComputerLevel", { doc, id, level });
// To `side` at place `index` in its throwing order (0 first; null: last).
export const moveComputer = (doc, id, side, index = null) =>
  write("moveComputer", { doc, id, side, ...(index == null ? {} : { index }) });
export const removeComputer = (doc, id) => write("removeComputer", { doc, id });

// A side's team name, picked by the host (docs/MULTIPLAYER.md "Names"): kept in the
// document's own top-level `teamNames` ({ A, B }), which the engine's reducers keep as
// they keep any key they do not know. The engine has no reducer for it yet, so this
// is the web's one write of its own; the name is checked (a generated team name)
// before it is written and again wherever it is read. undefined when nothing changes.
export function setTeamName(doc, side, name) {
  if (!doc || (side !== "A" && side !== "B") || typeof name !== "string")
    return undefined;
  if (doc.teamNames?.[side] === name) return undefined;
  return { ...doc, teamNames: { ...(doc.teamNames ?? {}), [side]: name } };
}

// The host's Sides (web 3.1.3, the LOptions board): how many seats each side shows in
// the lobby, 1, 2, 3 or 6, kept in the document's own top-level `sides`, which the
// engine's reducers keep as they keep teamNames. Only the lobby reads it: a match
// plays whoever sits, as before. undefined when nothing changes.
export function setSides(doc, n) {
  if (!doc || ![1, 2, 3, 6].includes(n)) return undefined;
  if ((doc.sides ?? 1) === n) return undefined;
  return { ...doc, sides: n };
}

// What the host tells the room server about an open pitch, or null while it is invite
// only. The host asks on every tick: kept while the document and members are the same.
let listed = null;
export function openListing(doc, members, { over = false } = {}) {
  if (
    listed &&
    listed.doc === doc &&
    listed.members === members &&
    listed.over === over
  )
    return listed.value;
  const value = roomCall("openListing", { doc, members, over });
  listed = { doc, members, over, value };
  return value;
}

// Who plays: { players, cpu } or null when nobody is on a team. `members`: every member
// on the pitch, watchers too, each with its `me`; `engine`: the next match's (engineFor).
// Since 3.0.3 a seat with no kept name is "Club Bot" when every member announces
// "botNames", else a generated name from its seat ("Computer" on an engine before 3.0).
export const lineup = (doc, members, engine = null) =>
  roomCall("lineup", { doc, members, ...(engine ? { engine } : {}) });

// The engine's newMatch options for a lineup, on engine `mm` (the room's).
export const matchOptions = (doc, lineup, { seed, start }, mm) =>
  roomCall("matchOptions", { doc, lineup, seed, start }, mm);

// ---------- several engines in one room (the engine's docs/ROOM.md, since 0.8.1) ----------
// These four are the newest engine's: older ones do not have them.

// The engine the pitch's next match runs on: { engine, missing: [ids], unknown: [ids] },
// engine null when none is carried by the host and every player. `me` (this browser's
// member id) counts this browser too, with `carries` (what it carries) while its own
// presence is still on its way. A computer seat carries the pitch's engine: since engine
// 1.0.0 `engineFor` leaves seats out of the players it asks (its docs/PITCH.md
// "Computer seats"), so the document goes to it as it is.
export const roomEngineFor = (doc, members, host, me, carries) =>
  roomCall("engineFor", {
    doc,
    members,
    host: host ?? null,
    ...(me == null ? {} : { me }),
    ...(carries ? { carries } : {}),
  });

// The major.minors a member's presence says it carries, newest first.
export const carriedBy = (me) => roomCall("carried", { me: me ?? null });

// What this browser announces while the room's engine is `engine`:
// { engine: "<engine>+engines", engines: [...] }; its newest without one.
export const announce = (carries, engine) =>
  roomCall("announce", { carries, ...(engine ? { engine } : {}) });

// The members as the host passes them to `engine`'s own startMatch.
export const speakAs = (members, engine) =>
  roomCall("speakAs", { members, engine });

// -1, 0 or 1 as major.minor a is older, the same or newer than b; null when either is
// not one.
export const compareEngines = (a, b) => roomCall("compareEngines", { a, b });

// May START go ahead on engine `mm`? { ok, engine, differ: [ids], unknown: [ids] }, and
// since 0.17 `why` ("size", "level", "person") and `text`, a sentence to show, when the
// lineup itself is refused.
export const startCheck = (players, members, host, mm, doc) =>
  roomCall(
    "startCheck",
    {
      players,
      members,
      host,
      ...(doc ? { doc } : {}),
      lenient: LENIENT_ENGINES,
    },
    mm,
  );

// START: the match from the host's first snapshot, stamped with engine `mm`'s
// major.minor (the newest without one). Refused (undefined) while a match runs or
// startCheck refuses.
export const startMatch = (
  doc,
  { snap, hash, players, cpu, host, setup, members = [] },
  mm,
) =>
  write(
    "startMatch",
    {
      doc,
      snap,
      hash,
      players,
      cpu,
      host,
      setup,
      members,
      lenient: LENIENT_ENGINES,
    },
    mm,
  );

// An action committed: the snapshot after it, as action `seq` of match `n`. Refused
// unless it follows the document's own last action (the loser adopts).
export const commitAction = (doc, { n, seq, snap, hash, action, over }, mm) =>
  write("commitAction", { doc, n, seq, snap, hash, action, over }, mm);

// A match's replay when it has ended with a whole log, else null.
export const replayOf = (match) => roomCall("replayOf", { match });
export const isReplay = (replay) => roomCall("isReplay", { replay });

// Back to the lobby with the same teams. Since engine 1.13.1 `win` (the side this
// browser's engine saw win match `n`) counts the game in a series, and `again` (PLAY
// AGAIN, NEXT GAME) asks the host's browser to start the next match at once. An older
// engine ignores both.
export const backToLobby = (doc, n, win = null, again = false) =>
  write(
    "backToLobby",
    again ? { doc, n, win, again: true } : win ? { doc, n, win } : { doc, n },
  );

// A best-of series' standing (engine 1.13.1, the engine's docs/PITCH.md "Best of and
// play again"): { of, need, played, wins: { A, B }, winner, game, first }, or null on a
// pitch of one game at a time or an engine without series. `win` counts the result of the
// match the document holds (the winner card's).
export function seriesOf(doc, win = null, mm = roomEngineMinor()) {
  try {
    return roomCall("seriesOf", win ? { doc, win } : { doc }, mm) ?? null;
  } catch (e) {
    if (!/unknown call/.test(String(e?.message ?? e))) throw e;
    return null;
  }
}

// May a member whose engine is `engine` (major.minor) play `match`? On engine `mm`, the
// match's own. { ok, why: null | "unknown" | "differs", engine, match }.
export const mayPlay = (engine, match, mm) =>
  roomCall("mayPlay", { engine, match, lenient: LENIENT_ENGINES }, mm);

// What the engine `mm` offers a shared match (pitch.features, engine 1.5.0): { applyFrom,
// rebuild, togoBlind, reasons, snapshotEngine, decideVerify, engine }; {} for an older
// engine, which has no such call. Every player of a match runs its major.minor
// (mayPlay), so a feature the match's engine lists is one every player has.
export function pitchFeatures(mm) {
  try {
    return roomCall("features", {}, mm) ?? {};
  } catch {
    return {};
  }
}
