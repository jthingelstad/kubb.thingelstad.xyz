// "<Level> Bot" in the reel (backend/bot-name.mjs, the plan's "Club Bot" everywhere): a
// side the replay's setup names "Computer" is drawn and captioned as its bot name, at
// its players' level; every other name is left as it is.
import { test } from "node:test";
import assert from "node:assert/strict";
import { botName, botTeam, isBotName } from "../../backend/bot-name.mjs";
import { botSides, shownTeams, withBots } from "../../backend/reels/render.mjs";
import { resultLine } from "../../backend/reels/highlights.mjs";

const solo = (level) => ({
  setup: {
    cpu: ["B"],
    teams: {
      A: { name: "Mighty Maple", players: [{ name: "Mighty Maple" }] },
      B: { name: "Computer", players: [{ name: "Computer", level }] },
    },
  },
  log: [],
});

test("the bot's name is its level's", () => {
  assert.equal(botName("beginner"), "Beginner Bot");
  assert.equal(botName("club"), "Club Bot");
  assert.equal(botName("pro"), "Pro Bot");
  assert.equal(botName("grand"), "Bot");
  assert.equal(botName(undefined), "Bot");
  assert.equal(botTeam("Computer", "club"), "Club Bot");
  assert.equal(botTeam("Lucky Larch", "club"), "Lucky Larch");
  for (const n of ["Bot", "Club Bot", "Pro Bot", "Beginner Bot"])
    assert.ok(isBotName(n), n);
  for (const n of ["Computer", "Grand Bot", "club bot", null])
    assert.equal(isBotName(n), false, String(n));
});

test("a replay's computer side is shown as its bot, in cards and captions", () => {
  assert.deepEqual(botSides(solo("club")), { B: "Club Bot" });
  assert.deepEqual(botSides(solo("pro")), { B: "Pro Bot" });
  // no player level: the match's `computer` setting (a pitch's empty side), else the
  // engine's default, Club (a normalized setup leaves it out)
  const pitchSide = solo();
  pitchSide.setup.computer = "beginner";
  assert.deepEqual(botSides(pitchSide), { B: "Beginner Bot" });
  assert.deepEqual(botSides(solo()), { B: "Club Bot" });
  // a level the engine does not make: "Bot"
  assert.deepEqual(botSides(solo("grand")), { B: "Bot" });
  // a match between people, or a computer side under a name of its own: nothing
  const people = { setup: { teams: { A: { name: "A" }, B: { name: "B" } } } };
  assert.deepEqual(botSides(people), {});
  assert.deepEqual(botSides(null), {});

  const scan = {
    teams: { A: "Mighty Maple", B: "Computer" },
    end: {
      winner: "B",
      winnerName: "Computer",
      turns: 9,
      teams: { A: "Mighty Maple", B: "Computer" },
    },
    throws: [
      { side: "A", team: "Mighty Maple" },
      { side: "B", team: "Computer" },
    ],
  };
  const named = withBots(scan, solo("pro"));
  assert.deepEqual(named.teams, { A: "Mighty Maple", B: "Pro Bot" });
  assert.deepEqual(named.end.teams, named.teams);
  assert.equal(named.end.winnerName, "Pro Bot");
  assert.deepEqual(
    named.throws.map((t) => t.team),
    ["Mighty Maple", "Pro Bot"],
  );
  // the plates keep it (it is not a generated name, and not "Team B")
  assert.deepEqual(shownTeams(named.teams), named.teams);
  assert.match(resultLine(named.end, named.teams), /Pro Bot/);
  assert.doesNotMatch(JSON.stringify(named), /Computer/);
  // the scan given is left as it was; one with no computer side comes back as is
  assert.equal(scan.end.winnerName, "Computer");
  assert.equal(withBots(scan, { setup: {} }), scan);
});

test("a reel draws a side of one's typed name (3.0), held to the outline and the never-fine words", () => {
  assert.deepEqual(shownTeams({ A: "Anna Smith", B: "Club Bot" }), {
    A: "Anna Smith",
    B: "Club Bot",
  });
  assert.deepEqual(shownTeams({ A: " Anna", B: "Shit Head" }), {
    A: "Team A",
    B: "Team B",
  });
});
