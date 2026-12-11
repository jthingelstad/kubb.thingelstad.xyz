// "Bot" for "computer" in the words a player reads (Throwing Wood 2.1, the owner,
// 2026-12-08), built dark behind the social switch `bots` (src/net/social.js,
// docs/VERSIONS.md "The social release's switches"). With the switch off every phrase is
// today's, byte for byte; on, the phrase's row below. Only words change: the engine's
// names (`cpu:1`, `addComputer`, the `computer` option, prefs keys, counts) and the name
// a match gives the computer's side ("Computer", the engine's default, which names.check
// takes) stay as they are.
//
//   bot("Computer level")   "Computer level", or "Bot level" while `bots` is on
//
// A phrase with no row comes back as it is. Words drawn before the switches answer use
// what this device last saw (socialOn), as every social part does.
import { socialOn } from "../net/social.js";

export const botsOn = () => socialOn("bots");

// Today's words → the bot words. One row a phrase, keyed by exactly what a page says now.
export const BOT_WORDS = Object.freeze({
  // the solo card's title, the home and offline cards' buttons
  "Play the computer": "Play a bot",
  "PLAY THE COMPUTER": "PLAY A BOT",
  "Watch the computer": "Watch the bots",
  // the option row (the solo card, the lobby)
  "Computer level": "Bot level",
  // a seat's or thrower's mark: "Bold Birch · computer · Pro", the HUD's line
  computer: "bot",
  Computer: "Bot",
  COMPUTER: "BOT",
  "COMPUTER THROWS": "BOT THROWS",
  "The computer": "A bot",
  // the lobby
  "ADD COMPUTER": "ADD BOT",
  "Add a computer player to": "Add a bot to",
  "Kid match: every computer plays as Kid.":
    "Kid match: every bot plays as Kid.",
  "The computer plays this side.": "A bot plays this side.",
  "Join a team to start. An empty side is played by the computer.":
    "Join a team to start. An empty side is played by a bot.",
  // the kept match's cards
  "A match against the computer is kept on this device":
    "A match against a bot is kept on this device",
  "A newer match against the computer, in another tab, is the one kept on this device now. This match plays on, but a reload will not bring it back.":
    "A newer match against a bot, in another tab, is the one kept on this device now. This match plays on, but a reload will not bring it back.",
  // the HUD's turn controls
  "Computer's speed": "Bot's speed",
  "Skip the computer's turn": "Skip the bot's turn",
  // notices
  "A pitch with friends needs the internet. You can still play the computer or practice.":
    "A pitch with friends needs the internet. You can still play a bot or practice.",
  "This copy of the game has no pitch server, so friends cannot join this pitch. You can still play the computer.":
    "This copy of the game has no pitch server, so friends cannot join this pitch. You can still play a bot.",
  "This browser cannot play this match's version of Throwing Wood, so the computer cannot take its turns from here. Leave the pitch and another player becomes the host, or reload to get the newest version.":
    "This browser cannot play this match's version of Throwing Wood, so the bots cannot take their turns from here. Leave the pitch and another player becomes the host, or reload to get the newest version.",
});

// The words to show for today's `words`: the bot row while `bots` is on, else `words`.
export const bot = (words) =>
  botsOn() && Object.hasOwn(BOT_WORDS, words) ? BOT_WORDS[words] : words;

// The side the game plays, named by its level (Jamie, 2026-12-09, the canvas's Words
// board: "<Level> Bot", "Club Bot wins"). Only the words a page shows: a match still
// names that side "Computer" (the engine's default, which names.check takes, and what
// replays, records and the pitch server keep). With `bots` off, "Computer" as before.
const BOT_LEVEL = Object.freeze({
  beginner: "Beginner",
  club: "Club",
  pro: "Pro",
});
export function botName(level) {
  if (!botsOn()) return "Computer";
  return Object.hasOwn(BOT_LEVEL, level) ? `${BOT_LEVEL[level]} Bot` : "Bot";
}
// A name as a page shows it: the match's "Computer" is the level's bot, any other
// name (a person's, a seat's generated one) is itself.
export const shownSide = (name, level) =>
  name === "Computer" ? botName(level) : name;
// The level of the side a match's start names "Computer" (a match against the
// computer: its player's level), else the match's `computer` option, else null. The
// start is a snapshot as the trail keeps it (JSON text, the options under `opts`), or
// the options themselves.
export function botLevelOf(start) {
  let s = start;
  if (typeof s === "string")
    try {
      s = JSON.parse(s);
    } catch {
      return null;
    }
  const o = s?.opts && typeof s.opts === "object" ? s.opts : s;
  for (const side of ["A", "B"]) {
    const t = o?.teams?.[side];
    if (t?.name === "Computer") {
      const level = t.players?.[0]?.level;
      return typeof level === "string" ? level : null;
    }
  }
  return typeof o?.computer === "string" ? o.computer : null;
}

// A name that says Bot itself, as the engine names a computer player since 3.0.3 ("Club
// Bot", "Club Bot 2"; its core/botnames): shown as it is, with no bot mark and no level
// beside it (the level is in the name). A generated seat name keeps the mark.
export const saysBot = (name) =>
  typeof name === "string" &&
  /^(Beginner|Club|Pro) Bot( [1-9]\d?)?$/.test(name.trim());

// The Backyard's sides of several (3.0 polish): the engine names a side it was given no
// name for "Team A" or "Team B", and a team name must be a generated one
// (session/namecheck.lua), so the match keeps that name and a page shows the players'
// own names joined in its place: "Marta & Club Bot", "Marta, Pro Bot & Club Bot". Only
// the words a page shows; the match, its save, replay and score sheet keep the engine's.
// From the start the trail keeps (the saved seats): { "Team A": "...", ... } for each
// side with no name of its own (none, or the engine's "Team A") and more than one
// player, else null.
export function sideNamesOf(start) {
  let s = start;
  if (typeof s === "string")
    try {
      s = JSON.parse(s);
    } catch {
      return null;
    }
  const o = s?.opts && typeof s.opts === "object" ? s.opts : s;
  let out = null;
  for (const side of ["A", "B"]) {
    const t = o?.teams?.[side];
    const names = (t?.players ?? []).map((p) =>
      typeof p === "string" ? p : p?.name,
    );
    // the start keeps the engine's own default, "Team A", where no name was given
    const own = t?.name != null && t.name !== `Team ${side}`;
    if (own || names.length < 2) continue;
    if (!names.every((n) => typeof n === "string" && n)) continue;
    out ??= {};
    out[`Team ${side}`] = `${names.slice(0, -1).join(", ")} & ${names.at(-1)}`;
  }
  return out;
}
