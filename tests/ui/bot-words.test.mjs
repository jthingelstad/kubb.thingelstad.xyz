// "Bot" for "computer" (src/ui/bot-words.js), behind the social switch `bots`: with it
// off every phrase is today's, byte for byte; on, the bot words. Only words change.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { startSocial, resetSocial } from "../../src/net/social.js";
import { VERSIONS_SCHEMA } from "../../src/site/versions.mjs";
import { bot, botsOn, BOT_WORDS } from "../../src/ui/bot-words.js";
import { seatLine, seatSpoken } from "../../src/ui/lobby.js";
import { handoffCpu } from "../../src/ui/handoff-words.js";
import { headerLine } from "../../src/game/hud.js";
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

test("the home menu's entries are the phrases the page relabels", () => {
  // src/main.js bootHome: bot() over these two links' own text
  const page = homeScreen();
  for (const [key, words] of [
    ["home-solo", "Play the computer"],
    ["home-watch", "Watch the computer"],
  ]) {
    const m = page.match(new RegExp(`data-test="${key}">([^<]*)<`));
    assert.equal(m?.[1], words, key);
    assert.ok(Object.hasOwn(BOT_WORDS, words), key);
  }
});
