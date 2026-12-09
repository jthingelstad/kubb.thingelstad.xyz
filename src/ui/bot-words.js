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
