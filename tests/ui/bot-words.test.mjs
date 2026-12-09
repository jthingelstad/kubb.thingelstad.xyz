// "Bot" for "computer" (src/ui/bot-words.js), behind the social switch `bots`: with it
// off every phrase is today's, byte for byte; on, the bot words. Only words change.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { startSocial, resetSocial } from "../../src/net/social.js";
import { VERSIONS_SCHEMA } from "../../src/site/versions.mjs";
import {
  bot,
  botsOn,
  BOT_WORDS,
  botName,
  shownSide,
  botLevelOf,
  unbot,
} from "../../src/ui/bot-words.js";
import { seatLine, seatSpoken } from "../../src/ui/lobby.js";
import { handoffCpu } from "../../src/ui/handoff-words.js";
import { headerLine, headerName } from "../../src/game/hud.js";
import { RESUME_WORDS } from "../../src/game/solo-save.js";
import { homeScreen } from "../../src/site/landing.mjs";

beforeEach(() => resetSocial());

const switches = (bots) =>
  startSocial({
    fetch: async () => ({
      ok: true,
      json: async () => ({ schema: VERSIONS_SCHEMA, social: { bots } }),
    }),
    search: "",
    hostname: "play.example",
  });

const today = () => ({
  solo: bot("PLAY THE COMPUTER"),
  card: bot("Play the computer"),
  watch: bot("Watch the computer"),
  level: bot("Computer level"),
  seat: seatLine("Bold Birch", "pro"),
  spoken: seatSpoken("Bold Birch", "pro", 2, 3, "A"),
  handoff: handoffCpu({
    throwerCpu: true,
    thrower: "Bold Birch",
    throwerLevel: "pro",
  }),
  header: headerLine({ turn: 4, cpu: "Pro" }),
  kicker: RESUME_WORDS.kicker,
  resume: RESUME_WORDS.text({ turn: 4 }, "Park"),
});

test("off: today's words, byte for byte", async () => {
  await switches(false);
  assert.equal(botsOn(), false);
  for (const phrase of Object.keys(BOT_WORDS))
    assert.equal(bot(phrase), phrase);
  assert.deepEqual(today(), {
    solo: "PLAY THE COMPUTER",
    card: "Play the computer",
    watch: "Watch the computer",
    level: "Computer level",
    seat: "Bold Birch · computer · Pro",
    spoken: "Bold Birch, computer, Pro, 2 of 3 in Team A",
    handoff: "Bold Birch throws first · computer · Pro",
    header: "Turn 4 · computer · pro",
    kicker: "PLAY THE COMPUTER",
    resume:
      "A match against the computer is kept on this device (Park, turn 4). Carry on where you left off, or start a new one.",
  });
});

test("a value that is not exactly true leaves the words as they are", async () => {
  await switches("true");
  assert.equal(botsOn(), false);
  assert.equal(bot("PLAY THE COMPUTER"), "PLAY THE COMPUTER");
});

test("on: the bot words", async () => {
  await switches(true);
  assert.equal(botsOn(), true);
  assert.deepEqual(today(), {
    solo: "PLAY A BOT",
    card: "Play a bot",
    watch: "Watch the bots",
    level: "Bot level",
    seat: "Bold Birch · bot · Pro",
    spoken: "Bold Birch, bot, Pro, 2 of 3 in Team A",
    handoff: "Bold Birch throws first · bot · Pro",
    header: "Turn 4 · bot · pro",
    kicker: "PLAY A BOT",
    resume:
      "A match against a bot is kept on this device (Park, turn 4). Carry on where you left off, or start a new one.",
  });
  // a phrase with no row comes back as it is
  assert.equal(bot("PRACTICE"), "PRACTICE");
});

test("every bot word says bot, never computer", () => {
  for (const [off, on] of Object.entries(BOT_WORDS)) {
    assert.match(off, /computer/i, off);
    assert.doesNotMatch(on, /computer/i, on);
    assert.match(on, /\bbots?\b/i, on);
  }
});

test("the home menu paints the bot words, and goes back to today's with bots off", async () => {
  // src/main.js bootHome: unbot() over these two links' own text
  const page = homeScreen();
  for (const [key, words, before] of [
    ["home-solo", "Play a bot", "Play the computer"],
    ["home-watch", "Watch the bots", "Watch the computer"],
  ]) {
    const m = page.match(new RegExp(`data-test="${key}">([^<]*)<`));
    assert.equal(m?.[1], words, key);
    assert.equal(BOT_WORDS[before], words, key);
  }
  await switches(false);
  assert.equal(unbot("Play a bot"), "Play the computer");
  assert.equal(unbot("Watch the bots"), "Watch the computer");
  assert.equal(unbot("PRACTICE"), "PRACTICE");
  resetSocial();
  await switches(true);
  assert.equal(unbot("Play a bot"), "Play a bot");
});

test("<Level> Bot: the side the game plays, by its level", async () => {
  await switches(true);
  assert.equal(botName("club"), "Club Bot");
  assert.equal(botName("beginner"), "Beginner Bot");
  assert.equal(botName("pro"), "Pro Bot");
  assert.equal(botName(null), "Bot");
  assert.equal(botName("toString"), "Bot");
  assert.equal(shownSide("Computer", "club"), "Club Bot");
  assert.equal(shownSide("Mighty Maple", "club"), "Mighty Maple");
  // the HUD's rail: "COMPUTER" as the level's bot, a team by its own name
  assert.equal(
    headerName("COMPUTER", {
      side: "B",
      teams: { A: "Mighty Maple", B: "Computer" },
      setup: { thrower: { name: "Computer", cpu: true, level: "pro" } },
    }),
    "Pro Bot",
  );
  assert.equal(
    headerName("MIGHTY MAPLE", { side: "A", teams: { A: "Mighty Maple" } }),
    "Mighty Maple",
  );
  // a match's start: the Computer side's level, else the computer option
  assert.equal(
    botLevelOf({
      teams: {
        A: { name: "Mighty Maple", players: [{ name: "Mighty Maple" }] },
        B: { name: "Computer", players: [{ name: "Computer", level: "club" }] },
      },
    }),
    "club",
  );
  assert.equal(botLevelOf({ computer: "pro", teams: {} }), "pro");
  // the trail's start as the game keeps it: a snapshot's JSON, the options in `opts`
  const solo = JSON.parse(
    readFileSync(
      new URL("../fixtures/solo-2.1-seed2.json", import.meta.url),
      "utf8",
    ),
  );
  assert.equal(typeof solo.start, "string");
  assert.equal(botLevelOf(solo.start), "club");
  assert.equal(botLevelOf(JSON.parse(solo.start)), "club");
  assert.equal(botLevelOf("not json"), null);
  assert.equal(botLevelOf(null), null);
});

test("<Level> Bot with bots off: Computer, as before", async () => {
  await switches(false);
  assert.equal(botName("club"), "Computer");
  assert.equal(shownSide("Computer", "club"), "Computer");
});
