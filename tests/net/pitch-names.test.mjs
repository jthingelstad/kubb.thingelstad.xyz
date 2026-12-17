// Names on a shared pitch in 2.1 (src/net/pitch-names.js; the engine's docs/NAMES.md
// section 12): a name with a themed word (engine 2.1.0) goes onto a pitch only once it
// is open and every member's engine has the themes. A pitch's own name rides in the
// document's top-level `pitchName`, kept by the engine's reducers, shown only when the
// engine's pitch.checkName takes it. The cases of a 1.13 peer (classic names for the
// App Store's 2.0 iPhone, a 1.13 match's lineup, 1.13's reducers and checks) went with
// web 3.2.0 (3.2 alone, docs/ENGINES.md).
import { test } from "node:test";
import assert from "node:assert/strict";
import { engine } from "./room-engine.mjs";
import {
  ENGINE,
  announce,
  lobbyOf,
  setOptions,
  joinTeam,
} from "../../src/net/lobby.js";
import { Names } from "../../src/game/names.js";
import {
  checkedLineup,
  lineupFor,
  pinPitchShown,
  pitchNameOf,
  pitchNameShown,
  pitchSafeName,
  spinPitchName,
  themedEngine,
  typedSafe,
  withPitchName,
} from "../../src/net/pitch-names.js";
import { Pitch } from "../../src/net/pitch.js";

let n = 1;
const names = new Names(engine, { seed: () => n++ });

// a themed player and team name, spun from the themes' words alone
function themed(kind) {
  for (const t of names.themes()) {
    for (let i = 0; i < 40; i++) {
      const r = names.spin(kind, { surprise: true, theme: t.id });
      if (r.reels.some((x) => x.classic === false)) return r.text;
    }
  }
  throw new Error(`no themed ${kind} name`);
}

test("the engines: 2.1 and later have the themed words, 1.13 does not", () => {
  assert.equal(ENGINE, "3.2");
  assert.equal(themedEngine("3.0"), true);
  assert.equal(themedEngine("2.1"), true);
  assert.equal(themedEngine("2.10"), true);
  assert.equal(themedEngine("1.13"), false);
  assert.equal(themedEngine(null), false);
  assert.equal(themedEngine("bad"), false);
  assert.ok(names.themes().length >= 5);
});

// A Pitch over a stand-in room: members announce what they carry, as the pitch's
// presence says it.
function pitchWith(otherMe, { hostIsMe = true } = {}) {
  const sent = [];
  const game = { engine, names };
  const p = new Pitch({ game });
  p.names = names;
  p.carries = [ENGINE];
  p.name = themed("player");
  p.sentName = names.classic("player", p.name);
  const doc = joinTeam(joinTeam(lobbyOf(null), "me", "A"), "them", "B");
  p.room = {
    status: "open",
    you: "me",
    host: hostIsMe ? "me" : "them",
    doc,
    me: { name: names.classic("player", p.name), ...announce(p.carries) },
    members: [
      { id: "me", connected: true, me: { ...announce(p.carries) } },
      { id: "them", connected: true, me: { name: "Lucky Larch", ...otherMe } },
    ],
    isHost() {
      return this.host === this.you;
    },
    setMe(patch) {
      Object.assign(this.me, patch);
      sent.push(patch);
    },
  };
  return { p, sent };
}

test("with every member on the newest the themed name goes as it is", () => {
  const { p, sent } = pitchWith(announce([ENGINE]));
  assert.equal(p.roomEngine().engine, ENGINE);
  assert.equal(p.themesSafe(), true);
  p.sayName();
  assert.deepEqual(sent, [{ name: p.name }]);
});

test("before the pitch is open nothing themed goes", () => {
  const { p } = pitchWith(announce([ENGINE]));
  p.room.status = "connecting";
  assert.equal(p.themesSafe(), false);
});

// Jamie, 2026-12-10: "the pitches should either be known by their tag, or a name given
// to them. Never the name generator."
test("a pitch's name: a typed one is shown, a spun one never; kept by the engine's reducers", () => {
  const n1 = { name: "Grandma's Garden" };
  const again = { name: "Bricker Backyard" };
  const spun = spinPitchName("beach", 5);
  assert.ok(spun?.name);
  assert.equal(pitchNameShown(n1.name), true);
  assert.equal(pitchNameShown(spun.name), false, "the game's own: its tag");
  assert.equal(pitchNameOf({ ...lobbyOf(null), pitchName: spun.name }), null);
  const doc = withPitchName(lobbyOf(null), n1.name);
  assert.equal(doc.pitchName, n1.name);
  assert.equal(pitchNameOf(doc), n1.name);
  // the name stays through a game option's write (3.0's setOptions
  // takes no scene: the scene is the pitch's)
  assert.equal(setOptions(doc, { raising: "auto" }).pitchName, n1.name);
  // text the typed rules refuse (3.0.1) is never shown, nor written
  assert.equal(pitchNameOf({ ...doc, pitchName: "Typed@Text" }), null);
  assert.equal(withPitchName(doc, "Typed@Text"), null);
  assert.equal(withPitchName(doc, n1.name), null, "nothing changes");
  // no name while a match runs
  assert.equal(withPitchName({ ...doc, started: true }, again.name), null);
  // a house pitch shows its fixed name and is never renamed
  const house = { ...lobbyOf(null), house: { level: "club", name: null } };
  assert.equal(pitchNameOf(house), "Clubhouse Green");
  assert.equal(withPitchName(house, n1.name), null);
  assert.equal(pitchNameShown("Clubhouse Green"), false, "a house's, its own");
});

test("the PIN gate shows only names the engine takes (Codex on iOS #229), never a spun one", () => {
  const spun = spinPitchName("beach", 5).name;
  const check = (a) => engine.call("names.check", a);
  assert.deepEqual(
    pinPitchShown({ name: spun, scene: "beach", host: "Mighty Maple" }, check),
    { name: null, scene: "beach", host: "Mighty Maple" },
  );
  assert.deepEqual(
    pinPitchShown({ name: "Grandma's Garden", scene: "beach" }, check),
    { name: "Grandma's Garden", scene: "beach", host: null },
  );
  assert.deepEqual(
    pinPitchShown(
      { name: "Typed@Text", scene: "day", host: "Typed@Host" },
      check,
    ),
    { name: null, scene: "day", host: null },
  );
  assert.deepEqual(pinPitchShown(null, check), {
    name: null,
    scene: null,
    host: null,
  });
});

// Typed names (3.0, docs/CLIENT.md "Names"): a typed name goes as it is only when the
// next match is on 3.0 and every other member carries 3.0; otherwise names.fallback's
// classic name, which 2.1's and 1.13's checks take.
test("a typed name goes as it is only where every member's engine takes it", () => {
  const carried = { a: ["3.0", "2.1"], b: ["3.0"], c: ["2.1", "1.13"] };
  const carriedOf = (m) => carried[m.id];
  const on = (engine, ids) =>
    typedSafe({
      engine,
      members: ids.map((id) => ({ id })),
      you: "a",
      carriedOf,
    });
  assert.equal(on("3.0", ["a", "b"]), true);
  assert.equal(on("3.0", ["a", "b", "c"]), false);
  assert.equal(on("2.1", ["a", "b"]), false);
  assert.equal(on(null, ["a"]), false);
  assert.equal(on("3", ["a"]), false);

  const typed = "Grandma Jo";
  assert.equal(names.passes("player", typed), false);
  assert.equal(pitchSafeName(names, "player", typed, true, true), typed);
  const fell = pitchSafeName(names, "player", typed, true, false);
  assert.notEqual(fell, typed);
  assert.equal(fell, names.classic("player", typed));
  assert.equal(names.passes("player", fell), true);
  // a generated name is unchanged by the typed switch
  const made = names.roll("player").text;
  assert.equal(pitchSafeName(names, "player", made, true, true), made);
});

test("the engine's typed check: cleaned, refused with a why", () => {
  const ok = names.typed("player", "  Grandma   Jo ");
  assert.equal(ok.ok, true);
  assert.equal(ok.text, "Grandma Jo");
  assert.equal(names.typed("player", "Ab").why, "short");
  assert.equal(names.typed("player", "x@y").why, "handle");
});

test("START keeps a typed name the engine passed on its member, on a 3.0 match", () => {
  const typed = "Grandma Jo";
  const made = names.roll("player").text;
  const members = [
    { id: "m1", me: { name: typed } },
    { id: "m2", me: { name: made } },
    { id: "m3", me: { name: "Sneaky Typed" } },
  ];
  const out = engine.call("names.check", { document: {}, members });
  const refused = new Set((out.refused ?? []).map((x) => x.from));
  const passing = new Set(
    (out.names ?? [])
      .filter((n) => (n.ok || n.default) && !refused.has(n.from))
      .map((n) => n.from),
  );
  assert.ok(
    passing.has("members[0].me.name"),
    "the engine takes the typed name",
  );
  // m3's name did not pass on its member (as when the pitch server dropped it)
  passing.delete("members[2].me.name");
  const lu = {
    players: {
      A: [
        { id: "m1", name: typed },
        { id: "m2", name: made },
      ],
      B: [
        { id: "m3", name: "Sneaky Typed" },
        { id: "s1", name: typed, cpu: true },
      ],
    },
  };
  const got = checkedLineup(lu, {
    members,
    passing,
    passes: (t) => names.passes("player", t),
    fallback: (n) => `Player ${n}`,
  });
  assert.deepEqual(
    got.players.A.map((p) => p.name),
    [typed, made],
  );
  assert.deepEqual(
    got.players.B.map((p) => p.name),
    ["Player 1", "Player 2"],
  );
  // a 3.0 match keeps it; a 2.x match takes its stand-in, which 2.x's names take
  assert.equal(lineupFor(got, "3.0", names), got);
  const two = lineupFor(got, "2.1", names);
  assert.equal(two.players.A[0].name, names.classic("player", typed));
  assert.equal(names.passes("player", two.players.A[0].name), true);
  assert.equal(two.players.A[1].name, made);
});

// Codex on #408: before 3.0's record the pitch server does not judge pitchTag, so the
// lobby's title takes the document's tag only in its one form, never other text.
test("the lobby's tag is a tag or nothing: other text in pitchTag never titles a pitch", async () => {
  const { Pitch } = await import("../../src/net/pitch.js");
  const social = await import("../../src/net/social.js");
  social.resetSocial();
  await social.startSocial({
    fetch: null,
    search: "?social=accounts,names",
    hostname: "localhost",
  });
  try {
    const p = Object.create(Pitch.prototype);
    const tagOf = (pitchTag) => {
      p.room = { doc: { ...lobbyOf(null), pitchTag } };
      return p.pitchTag();
    };
    assert.equal(tagOf("#K7QM3RXT"), "#K7QM3RXT");
    assert.equal(tagOf("Rude words here"), null);
    assert.equal(tagOf("#k7qm3rxt"), null, "not in its one form");
    assert.equal(tagOf(" #K7QM3RXT"), null);
    assert.equal(tagOf(null), null);
    assert.equal(tagOf(undefined), null);
  } finally {
    social.resetSocial();
  }
});
