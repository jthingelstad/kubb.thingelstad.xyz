// The lobby's words and the plain rules behind its seats (web 3.1.4, the redesign's
// "A pitch with friends" boards LWait to LGuest and LTablet; docs/MULTIPLAYER.md "The
// lobby"). The screen is src/ui/lobby.jsx; the Lobby class Pitch drives is
// src/ui/lobby.js. Everything here is plain data and functions, so the node tests and
// the Apple apps' mirror read one list.
import { bot } from "./bot-words.js";
import { optionLabel } from "../net/lobby.js";
import { THROW_WORD } from "../game/throw-level.js";

// Us and Them (Jamie, 2026-12-14): your own side is Us; someone with no seat reads the
// teams' names.
export const SIDE_WORD = { us: "Us", them: "Them" };

export const LOBBY_TEXT = {
  back: "Back",
  menu: "Pitch menu",
  play: "PLAY",
  ready: "READY",
  notReady: "NOT READY",
  // the note over PLAY (the LWait board)
  openSeats: (n) =>
    n === 1 ? "1 seat open: tap it to fill" : `${n} seats open: tap to fill`,
  tapSeat: "Tap a seat to play",
  emptySide: (side, botName) => `${side}: ${botName} plays`,
  starts: (host) => `${host} starts the game`,
  hostStarts: "The host starts the game",
  readyCount: (n) => (n === 1 ? "1 friend ready" : `${n} friends ready`),
  quick: "Quick Pitch",
  quickLine: "today only",
  quickNote: "Sign in to make a pitch that lasts.",
  house: "House",
  pin: "PIN",
  modes: { invite: "Invite only", open: "Open pitch", nearby: "Nearby" },
  // the seat (the GSeat part)
  fill: "Tap to fill",
  sit: "Tap to sit",
  you: "you",
  owner: "owner",
  host: "host",
  guest: "guest",
  bot: "bot",
  away: "away",
  isReady: "ready",
  throwLine: (t) => `${THROW_WORD[t] ?? THROW_WORD.standard} throw`,
  // the box's foot
  game: "This game",
  watching: "Watching",
  watchNone: "Nobody",
  // you with no seat and nobody else watching (the line shows only while someone
  // watches, web 3.1.21, and you are someone: your row opens your card)
  watchYou: "You",
  more: (n) => `and ${n} more`,
  // the seat cards (LSeatOpen, LSeatPerson, LSeatBot)
  fillTitle: "Fill this seat",
  invite: "INVITE BY LINK",
  tellTag: "Or tell them the tag",
  orBot: "Or add a bot",
  sitHere: "SIT HERE",
  profile: "VIEW PROFILE",
  moveTo: (side) => `MOVE TO ${side.toUpperCase()}`,
  remove: "REMOVE FROM PITCH",
  removeBot: "REMOVE BOT",
  level: "Level",
  done: "DONE",
  withSide: (side) => `with ${side === SIDE_WORD.us ? "us" : side}`,
  yourThrow: "Your throw",
  shuffleName: "NEW NAME",
  sitOut: "SIT OUT",
  mute: "MUTE HOLLERS",
  unmute: "UNMUTE HOLLERS",
  muted: "Muted: their hollers stop on your screen only.",
  noProfile: "No profile yet.",
  // the pitch menu (LMenu)
  madeBy: (name) => `made by ${name}`,
  share: "Share",
  shareLine: (tag) => (tag ? `Link and tag ${tag}` : "The link"),
  shareGo: "SHARE",
  options: "Options",
  optionsLine: (line) => `For this game: ${line}`,
  edit: "EDIT",
  view: "VIEW",
  changeScene: "Change scene",
  change: "CHANGE",
  pinLine: "Set when the pitch was made",
  pinOn: "ON",
  shuffle: "Shuffle teams",
  shuffled: "Teams shuffled.",
  noShuffle: "Could not shuffle. Try again.",
  shuffleGo: "SHUFFLE",
  lastGame: "Last game",
  replayLine: "Watch the replay",
  replay: "REPLAY",
  card: "This pitch",
  cardLine: "Follow, players, games",
  open: "OPEN",
  games: "Games",
  // the options card (LOptions)
  optionsTitle: "This game",
  optionsSub: "For the next game only",
  sides: "Sides",
  sidesChoice: (n) => `${n} v ${n}`,
  setBy: (host) => `${host} sets these.`,
  teamName: (side) => `${side} plays as`,
  // who is watching
  watchingTitle: (n) => `Watching · ${n}`,
  rows: {
    opening: "First turns",
    raising: "Raising",
    wind: "Wind",
    togo: "Throw for first",
  },
  values: {
    opening: { "2-4-6": "2-4-6", six: "6 batons" },
    raising: { hand: "By hand", auto: "Auto" },
  },
  notes: {
    opening: {
      "2-4-6": "The first team throws 2 batons, the next 4, then 6 each.",
      six: "Every turn is 6 batons, the first one too.",
    },
    togo: {
      on: "A throw at the king picks who goes first.",
      off: "Team A throws first.",
    },
  },
  // the "This game" line: "2 v 2 · 2-4-6 · wind off"
  line: {
    opening: { "2-4-6": "2-4-6", six: "6 batons" },
    raising: { hand: null, auto: "raise auto" },
    wind: (v) => `wind ${optionLabel("wind", v).toLowerCase()}`,
    togo: { on: "throw for first" },
  },
};
const L = LOBBY_TEXT;

// ---------- bots (engine 0.17; docs/SYSTEM.md "Computer seats") ----------

export const LEVEL_WORD = {
  kid: "Kid",
  beginner: "Beginner",
  club: "Club",
  pro: "Pro",
};
export const BOT_LEVELS = [
  ["beginner", "Beginner"],
  ["club", "Club"],
  ["pro", "Pro"],
];
export const botLevelName = (level) =>
  `${BOT_LEVELS.find(([v]) => v === level)?.[1] ?? "Club"} Bot`;
// How each bot level plays: the line in a bot's card.
export const BOT_PLAYS = {
  beginner: { line: "Tosses its kubbs and misses plenty." },
  club: { line: "Hits its share and drops its kubbs in loose groups." },
  pro: { line: "Rarely misses. Drops tight groups." },
};
// The Computer row: the level of the bot on a side nobody sits on, while one is empty;
// with no empty side and a seat on the pitch, a Kid match switch only to turn off one a
// document already holds (docs/MULTIPLAYER.md "Kid matches").
export const COMPUTER_ROW = {
  empty: "An empty side plays as",
  kid: "Kid match",
};
export const KID_SWITCH = [
  ["off", "Off"],
  ["on", "On"],
];

const TEAM_LABEL = { A: "Team A", B: "Team B" };
const teamWord = (side) => TEAM_LABEL[side] ?? side;

// What the host's changes say, once, to a screen reader.
export const SEAT_SAYS = {
  add: (name, side, level) =>
    `${name} joins ${teamWord(side)} at ${LEVEL_WORD[level] ?? level}.`,
  level: (name, level) => `${name} now plays at ${LEVEL_WORD[level] ?? level}.`,
  up: (name) => `${name} moves up.`,
  down: (name) => `${name} moves down.`,
  across: (name, side) => `${name} moves to ${teamWord(side)}.`,
  remove: (name) => `${name} is off the team.`,
};

// A seat read as one thing: "Bold Birch, computer, Pro, 2 of 3 in Team A".
export function seatSpoken(name, level, place, of, side) {
  return `${name}, ${bot("computer")}, ${LEVEL_WORD[level] ?? level}, ${place} of ${of} in ${teamWord(side)}`;
}
// A generated seat name's words: "Bold Birch · computer · Pro".
export function seatLine(name, level) {
  return `${name} · ${bot("computer")} · ${LEVEL_WORD[level] ?? level}`;
}

// ---------- the head ----------

// The line under the pitch's name (the LWait board): "Park · Open pitch · #K2M8QXRT",
// with the lock and "PIN" when it has one; a house pitch's "Park · House · Club", a
// Quick Pitch's "Park · today only". The tag goes on only when the title is the name.
export function headFacts({
  scene,
  mode = null,
  pin = false,
  quick = false,
  house = null,
  tag = null,
}) {
  if (quick) return { words: [scene, L.quickLine], pin: false, tag: null };
  if (house)
    return {
      words: [scene, L.house, LEVEL_WORD[house] ?? house],
      pin: false,
      tag: null,
    };
  return {
    words: [scene, mode ? L.modes[mode] : null].filter(Boolean),
    pin: !!pin,
    tag: tag ?? null,
  };
}

// "2 v 2 · 2-4-6 · wind off" (the foot of the seats and the menu's Options row)
export function gameLine(options, { sides = null } = {}) {
  const W = L.line;
  return [
    sides ? L.sidesChoice(sides) : null,
    W.opening[options.opening] ?? null,
    W.raising[options.raising] ?? null,
    options.wind ? W.wind(options.wind) : null,
    W.togo[options.togo] ?? null,
  ]
    .filter(Boolean)
    .join(" · ");
}

// "Lea Moss, Tom Reyes and 4 more"
export function watchingLine(names) {
  if (!names.length) return L.watchNone;
  if (names.length <= 2) return names.join(", ");
  return `${names.slice(0, 2).join(", ")} ${L.more(names.length - 2)}`;
}

// ---------- the seats ----------

// The Sides choices (the LOptions board), the Backyard's own.
export const SIDES = [1, 2, 3, 6];
export const TEAM_MAX = 6;

// How many seats a side shows: the host's Sides, kept as the document's own top-level
// `sides` (src/net/lobby.js setSides), else one. A side never shows fewer seats than it
// has players.
export function sidesOf(doc) {
  const n = doc?.sides;
  return SIDES.includes(n) ? n : 1;
}

// The seats as the screen lays them out: each side's players in throwing order, then
// its open seats. ids: { A: [...], B: [...] } who sits; sides: the host's Sides;
// unseated: this viewer has no seat (a player who just arrived), who is given a seat to
// tap on any side with room, so they can always sit.
//
// open: the seats that keep PLAY off: those on a side someone already sits on, up to
// Sides (LWait: "1 seat open: tap it to fill"). A side with nobody is played by a bot,
// as before, so its open seats wait for nobody.
export function seatPlan(ids, sides, { unseated = false } = {}) {
  const plan = { A: [], B: [], open: 0, empty: [] };
  for (const side of ["A", "B"]) {
    const list = ids[side] ?? [];
    for (const id of list) plan[side].push({ id });
    let free = Math.max(0, Math.min(TEAM_MAX, sides) - list.length);
    if (list.length && free) plan.open += free;
    if (!list.length) plan.empty.push(side);
    if (unseated && !free && list.length < TEAM_MAX) free = 1;
    for (let i = 0; i < free; i++) plan[side].push({ open: true });
  }
  return plan;
}

// Sides the host may pick: none smaller than a side already is.
export function sidesChoices(ids) {
  const most = Math.max(ids.A?.length ?? 0, ids.B?.length ?? 0);
  return SIDES.map((n) => [n, L.sidesChoice(n), n < most]);
}

// Shuffle teams (the LMenu board): the same people and bots, each side keeping its
// size, dealt at random. rand() is Math.random's shape. Returns { A, B }.
export function shuffled(ids, rand = Math.random) {
  const all = [...(ids.A ?? []), ...(ids.B ?? [])];
  for (let i = all.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [all[i], all[j]] = [all[j], all[i]];
  }
  const n = ids.A?.length ?? 0;
  return { A: all.slice(0, n), B: all.slice(n) };
}

// A side's word for this viewer: Us and Them while you sit; the teams' names while you
// do not.
export function sideWords(mySide, teamName) {
  if (mySide === "A") return { A: SIDE_WORD.us, B: SIDE_WORD.them };
  if (mySide === "B") return { A: SIDE_WORD.them, B: SIDE_WORD.us };
  return { A: teamName("A"), B: teamName("B") };
}
