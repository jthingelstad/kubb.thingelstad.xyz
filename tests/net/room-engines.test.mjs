// The room's engine through the web's wrappers (src/net/lobby.js, sync.js) with the
// engines this checkout carries (docs/ENGINES.md: the newest, 2.1, and 1.13 live beside
// it for the App Store's 2.0 apps, since web 1.45.0). The
// rules are kubb-engine's (pitch/engines.lua and its tests); what these pin is the web's
// side of the rule: a page announces its one engine, a player on an older client (the
// iPhone's App Store 1.4.0 and TestFlight builds to 1.6.0, on 1.8 and 1.9, since they
// were dropped; its older builds; a build on 0.9) leaves the pitch with no engine in
// common, so START cannot run, and a match on an engine this page does not carry is
// never this page's to play.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Pitch } from "../../src/net/pitch.js";
import { Engine } from "../../src/engine/index.js";
import { bundleLua, carriedEngines } from "../../tools/lua-bundle.mjs";
import {
  ENGINE,
  useRoomEngine,
  roomEngineFor,
  carriedBy,
  announce,
  speakAs,
  startCheck,
  startMatch,
  commitAction,
  mayPlay,
  optionsOf,
  optionRows,
  setOptions,
  lineup,
  matchOptions,
  engineConstants,
  setTeamName,
  lobbyOf,
  joinTeam,
  setPitch,
  pitchOf,
  gameOptions,
} from "../../src/net/lobby.js";
import { decide, rider } from "../../src/net/sync.js";
import { pitchFeatures } from "../../src/net/lobby.js";
import { senderMay } from "../../src/net/seats.js";
import { roomMinor } from "../../src/net/room-engine.js";

const engines = carriedEngines();
const newest = await Engine.create({ sources: bundleLua(engines[0].dir) });
useRoomEngine(newest);

const APP_VERSION = JSON.parse(
  readFileSync(new URL("../../package.json", import.meta.url)),
).version;
const doc = { v: 1, teams: { A: ["a"], B: ["b"] } };
const page = announce(engines.map((e) => e.mm));
// the iPhone app's 1.0.0, build 260 (the App Store's until 1.1.0): engine 1.0 alone,
// which the site no longer carries (dropped 2026-11-28)
const iphone10 = { engine: "1.0+engines", engines: ["1.0"] };
// its 1.1.0 builds (the App Store's, the TestFlight Beta's): 1.4, carrying 1.0 beside it
const iphone14 = { engine: "1.4+engines", engines: ["1.4", "1.0"] };
// its 1.2.0 build 306: 1.5, carrying 1.4 and 1.0 beside it (1.5 dropped 2026-12-01)
const iphone15 = { engine: "1.5+engines", engines: ["1.5", "1.4", "1.0"] };
// its 1.3.0 build 319: 1.7, carrying 1.5 and 1.4 beside it (1.7 dropped 2026-12-01)
const iphone17 = { engine: "1.7+engines", engines: ["1.7", "1.5", "1.4"] };
// the App Store's 1.4.0 (build 359) and the TestFlight builds to 1.6.0: 1.8, or 1.9
// with 1.8 beside it (both dropped with web 1.21.0)
const iphone18 = {
  engine: "1.8+engines",
  engines: ["1.8", "1.7", "1.5", "1.4"],
};
const iphone19 = {
  engine: "1.9+engines",
  engines: ["1.9", "1.8", "1.7", "1.5"],
};
// the iPhone app on engine 0.9, carrying 0.8 and 0.7 beside it
const iphone09 = { engine: "0.9+engines", engines: ["0.9", "0.8", "0.7"] };
const member = (id, me) => ({ id, connected: true, me });

// the App Store's iPhone 2.0.0: engine 1.13 alone (kept live here beside 3.0)
const iphone20 = { engine: "1.13+engines", engines: ["1.13"] };
// the 2.1.2 TestFlight apps (build 675): 2.1, with 1.13 beside it
const iphone212 = { engine: "2.1+engines", engines: ["2.1", "1.13"] };

test("this checkout carries 3.1 with 3.0, 2.1 and 1.13 live", () => {
  assert.equal(ENGINE, "3.1");
  assert.deepEqual(
    engines.map((e) => e.mm),
    ["3.1", "3.0", "2.1", "1.13"],
  );
  assert.equal(newest.version, engines[0].version);
  // a match of an engine not registered is looked up on the newest (and refused to play)
  for (const v of ["1.9.1", "1.8.1", "1.7.0", "1.4.1", "1.0.0", "0.9.0", null])
    assert.equal(roomMinor(v), ENGINE, v);
  // what a page says of itself: its engines, newest first, and no app version
  // since 3.0.3 the whole version, and that it takes bot names
  assert.deepEqual(page, {
    engine: "3.1.1+engines",
    engines: ["3.1", "3.0", "2.1", "1.13"],
    features: ["botNames"],
  });
  assert.deepEqual(carriedBy(page), ["3.1", "3.0", "2.1", "1.13"]);
  // what a shared match offers: 1.5's checks, 1.7's sliced throws, 1.8's ground and
  // 1.9's transfer
  for (const f of [
    "applyFrom",
    "reasons",
    "rebuild",
    "snapshotEngine",
    "togoBlind",
    "slices",
    "ground",
    "snapshotTransfer",
  ])
    assert.ok(newest.has(f), f);
  // the pitch is fixed for the match (engine 1.10.0): no groundDelta
  assert.equal(newest.has("groundDelta"), false);
  assert.equal(pitchFeatures("3.1").togoBlind, true);
  assert.equal(pitchFeatures("3.1").engine, "3.1");
  // the pitch's fields apart from the game's (3.0)
  assert.equal(pitchFeatures("3.1").pitchFixed, true);
  // an engine not loaded (3.0, 2.1 and 1.13 are loaded only when a pitch plays on them)
  // says nothing
  for (const mm of ["3.0", "2.1", "1.13", "1.9", "1.8", "1.7", "1.5", "1.4"])
    assert.deepEqual(pitchFeatures(mm), {});
});

test("a pitch with a 2.0 iPhone plays 1.13, with a 2.1.2 one 2.1; web tabs alone play 3.1", () => {
  const two = [member("a", page), member("b", page)];
  assert.equal(roomEngineFor(doc, two, "a").engine, "3.1");
  const staged = [
    member("a", page),
    member("b", { engine: "3.0.4+engines", engines: ["3.0", "1.13"] }),
  ];
  assert.equal(roomEngineFor(doc, staged, "a").engine, "3.0");
  const phone = [member("a", page), member("b", iphone20)];
  assert.equal(roomEngineFor(doc, phone, "a").engine, "1.13");
  assert.equal(roomEngineFor(doc, phone, "b").engine, "1.13");
  const beta = [member("a", page), member("b", iphone212)];
  assert.equal(roomEngineFor(doc, beta, "a").engine, "2.1");
  assert.equal(roomEngineFor(doc, beta, "b").engine, "2.1");
  // an iPhone watching does not hold the pitch back
  assert.equal(
    roomEngineFor(doc, [...two, member("w", iphone20)], "a").engine,
    "3.1",
  );
});

// Engine 3.0 (its docs/PITCH.md "The pitch and the game"): the pitch's scene, who can
// join and name are written by setPitch and read by pitchOf; setOptions is the game's
// alone and takes no scene, and gameOptions sends one only to an older engine.
test("3.0: the pitch's fields by setPitch; setOptions takes no scene", () => {
  const made = setPitch(setOptions(null, { wind: "light" }), {
    scene: "snow",
    open: true,
    name: null,
  });
  const p = pitchOf(made);
  assert.equal(p.scene, "snow");
  assert.equal(p.open, true);
  assert.equal(p.name, null);
  assert.equal(made.settings.scene, "snow", "where 1.13 and 2.1 read it");
  assert.equal(made.options.wind, "light", "the game's option kept");
  // the game's options change; the scene does not
  const d = setOptions(made, {
    scene: "beach",
    opening: "2-4-6",
    raising: "toss",
  });
  assert.equal(pitchOf(d ?? made).scene, "snow");
  assert.equal(
    setOptions(made, { scene: "beach" }),
    undefined,
    "nothing to change",
  );
  // and back to Invite only, as a retried making writes it
  assert.equal(pitchOf(setPitch(made, { open: false })).open, false);
  assert.deepEqual(gameOptions({ scene: "x", wind: "light" }, "snow"), {
    wind: "light",
  });
});

test("a pitch with an iPhone on 1.9, 1.8, 1.7 or 1.5 has no engine in common since they were dropped", () => {
  for (const iphone of [iphone19, iphone18, iphone17, iphone15]) {
    const phone = [member("a", page), member("b", iphone)];
    assert.equal(roomEngineFor(doc, phone, "a").engine, null);
    assert.equal(roomEngineFor(doc, phone, "b").engine, null);
  }
});

test("a pitch with an iPhone on 1.4 has no engine in common", () => {
  const phone = [member("a", page), member("b", iphone14)];
  assert.equal(roomEngineFor(doc, phone, "a").engine, null);
  assert.equal(roomEngineFor(doc, phone, "b").engine, null);
});

test("pitch.decide with verify says rebuild where it said adopt", () => {
  const d = { started: true, match: { n: 1, seq: 5, snap: "{}" } };
  assert.equal(decide({ n: 1, seq: 2 }, d, null).kind, "adopt");
  const v = decide({ n: 1, seq: 2 }, d, null, false, { verify: true });
  assert.equal(v.kind, "rebuild");
  assert.equal(v.why, "gap");
  assert.equal(
    decide({ n: 1, seq: 5 }, d, null, false, { verify: true }).kind,
    "same",
  );
});

test("the sender is checked against the acting team", () => {
  const mm = ENGINE;
  const ctx = {
    players: { A: [{ id: "a" }, { id: "a2" }], B: [{ id: "b" }] },
    cpu: null,
    host: "a",
    connected: ["a", "a2", "b"],
  };
  const throwA = {
    kind: "throw",
    side: "A",
    setup: { thrower: { key: "a" } },
  };
  const t = { type: "throw" };
  assert.equal(senderMay(t, throwA, ctx, "a", mm), true, "its thrower");
  assert.equal(senderMay(t, throwA, ctx, "a2", mm), true, "a team-mate");
  assert.equal(senderMay(t, throwA, ctx, "b", mm), false, "the other side");
  assert.equal(senderMay(t, throwA, ctx, "w", mm), false, "a watcher");
  const throwB = {
    kind: "throw",
    side: "B",
    setup: { thrower: { key: "b" } },
  };
  assert.equal(senderMay(t, throwB, ctx, "a", mm), true, "the host stands in");
  assert.equal(senderMay(t, throwB, ctx, "a2", mm), false);
  // a resignation only for the sender's own side, never the host's for another
  const r = { type: "resign", side: "B" };
  assert.equal(senderMay(r, throwA, ctx, "b", mm), true);
  assert.equal(senderMay(r, throwA, ctx, "a", mm), false);
  assert.equal(senderMay({ type: "resign" }, throwA, ctx, "b", mm), false);
  // the computer's throw is the host's
  const cpu = { ...throwB, cpu: true };
  assert.equal(senderMay(t, cpu, ctx, "a", mm), true);
  assert.equal(senderMay(t, cpu, ctx, "b", mm), false);
  // a raise: the defending side, or the host
  const raise = { kind: "raise", side: "B" };
  assert.equal(senderMay({ type: "raise" }, raise, ctx, "b", mm), true);
  assert.equal(senderMay({ type: "raise" }, raise, ctx, "a2", mm), false);
});

test("a pitch with the iPhone app's 1.0.0 has no engine in common since 1.0 was dropped", () => {
  const two = [member("a", page), member("b", page)];
  const phone = [member("a", page), member("b", iphone10)];
  assert.deepEqual(roomEngineFor(doc, phone, "a"), {
    engine: null,
    missing: ["b"],
    unknown: [],
  });
  assert.equal(roomEngineFor(doc, phone, "b").engine, null);
  // a watcher on 1.0 does not count: the pitch plays the newest
  assert.equal(
    roomEngineFor(doc, [...two, member("w", iphone10)], "a").engine,
    ENGINE,
  );
  // and with a 1.1.0 iPhone beside it, still nothing every player carries
  const three = [...phone, member("c", iphone14)];
  assert.equal(roomEngineFor(doc, three, "a").engine, null);
});

test("a player on an older client: no engine in common, so START cannot run", () => {
  const two = [member("a", page), member("b", page)];
  assert.equal(roomEngineFor(doc, two, "a").engine, ENGINE);
  // the iPhone still on 0.9 as a player: no engine every player carries
  const phone = [member("a", page), member("b", iphone09)];
  assert.deepEqual(roomEngineFor(doc, phone, "a"), {
    engine: null,
    missing: ["b"],
    unknown: [],
  });
  // and as host: the same
  assert.equal(roomEngineFor(doc, phone, "b").engine, null);
  // a client too old to name its engine
  const silent = [member("a", page), member("b", {})];
  assert.deepEqual(roomEngineFor(doc, silent, "a").unknown, ["b"]);
  // a watcher on 0.9 does not count: the pitch plays the newest
  const watched = [...two, member("w", iphone09)];
  assert.equal(roomEngineFor(doc, watched, "a").engine, ENGINE);
  // START's own check refuses the 0.9 player on the newest
  const players = {
    A: [{ id: "a", name: "Mighty Maple" }],
    B: [{ id: "b", name: "Lucky Larch" }],
  };
  const ok = startCheck(players, speakAs(phone, ENGINE), "a", ENGINE);
  assert.equal(ok.ok, false);
  assert.deepEqual([...ok.differ, ...ok.unknown], ["b"]);
});

test("a match started on the newest plays there; one on 0.9 is never this page's", () => {
  const members = [member("a", page), member("b", page)];
  const players = {
    A: [{ id: "a", name: "Mighty Maple" }],
    B: [{ id: "b", name: "Lucky Larch" }],
  };
  newest.newMatch({ seed: 6, cpu: null });
  const snap = newest.snapshot();
  const hash = newest.hash().hash;
  const d = startMatch(
    { ...doc },
    { snap, hash, players, cpu: null, host: "a", members },
  );
  assert.equal(d.match.engine, ENGINE);
  assert.equal(mayPlay(ENGINE, d.match).ok, true);
  // a match an iPhone host started on 0.9: this page may not play it
  assert.equal(mayPlay(ENGINE, { ...d.match, engine: "0.9" }).ok, false);

  const asked = [];
  const call = newest.call.bind(newest);
  newest.call = (name, args) => (asked.push(name), call(name, args));
  try {
    const next = commitAction(
      { ...d },
      { n: 1, seq: 1, snap, hash, action: { type: "x" }, over: false },
    );
    assert.equal(next.match.seq, 1);
    assert.equal(
      decide({ n: 1, seq: 0 }, next, undefined, false).kind,
      "adopt",
    );
    const w = rider(1, 1, { type: "x" }, { engine: newest.version });
    assert.equal(w.e, newest.version);
    // the rider names the client and the engine, never the app's version
    assert.equal(w.c, "web");
    // (web 0.15.0 runs on engine 0.15.0: the engine's field may say the same number)
    const { e: engineField, ...rest } = w;
    assert.equal(engineField, newest.version);
    assert.ok(!JSON.stringify(rest).includes(APP_VERSION));
    // the bridge says pitch., the engine's own spelling since 0.13
    assert.deepEqual(asked, [
      "pitch.commitAction",
      "pitch.decide",
      "pitch.rider",
    ]);
  } finally {
    newest.call = call;
  }
});

test("the host sets the computer's level; the match starts with it", () => {
  const set = setOptions(
    { v: 1, teams: { A: ["a"], B: [] } },
    { wind: "light", computer: "pro" },
  );
  assert.deepEqual(set.settings, { computer: "pro" });
  const o = optionsOf(set);
  assert.equal(o.computer, "pro");
  assert.equal(o.scene, "day");
  assert.equal(o.wind, "light");
  assert.ok(engineConstants().MATCH_OPTIONS.some(([k]) => k === "computer"));
  const lu = lineup(set, [member("a", page)]);
  assert.equal(lu.cpu, "B");
  const start = { year: 2026, month: 11, day: 20, hour: 12, min: 0 };
  const m = matchOptions(set, lu, { seed: 7, start });
  assert.equal(m.computer, "pro");
  newest.newMatch(m);
  const opts = JSON.parse(newest.snapshot()).opts;
  assert.equal(opts.computer, "pro");
  assert.deepEqual(
    opts.teams.B.players.map((p) => p.level),
    ["pro"],
  );
});

test("a side's team name is the document's own key, kept by the engine's reducers", () => {
  const d0 = { v: 1, teams: { A: [], B: [] } };
  const d1 = setTeamName(d0, "A", "Wobbly Towers");
  assert.deepEqual(d1.teamNames, { A: "Wobbly Towers" });
  assert.equal(setTeamName(d1, "A", "Wobbly Towers"), undefined, "no change");
  assert.equal(setTeamName(d1, "C", "Wobbly Towers"), undefined);
  // the engine's reducers keep a key they do not know
  const d2 = joinTeam(d1, "a", "A");
  assert.deepEqual(d2.teamNames, { A: "Wobbly Towers" });
  const d3 = setOptions(d2, { wind: "light" });
  assert.deepEqual(d3.teamNames, { A: "Wobbly Towers" });
  assert.deepEqual(lobbyOf(d3).teams.A, ["a"]);
  // a side of one plays under its player's name; the host puts the team's name on a
  // side of several (src/net/pitch.js start)
  const lu = lineup(joinTeam(d3, "b", "A"), [
    member("a", { ...page, name: "Mighty Maple" }),
    member("b", { ...page, name: "Lucky Larch" }),
  ]);
  const start = { year: 2026, month: 11, day: 20, hour: 12, min: 0 };
  const m = matchOptions(d3, lu, { seed: 7, start });
  assert.equal(
    m.teams.A.name,
    "Team A",
    "the engine's default, renamed by the host",
  );
});

test("a host writes a game option through the engine negotiated for the lobby; the scene stays the pitch's", async (t) => {
  const mm = ENGINE;
  const calls = t.mock.method(newest, "call");
  const day = setPitch(null, { scene: "day" }, mm);
  let stored = day;
  const host = {
    room: { isHost: () => true },
    roomEngine: () => ({ engine: mm }),
    engineOf: async () => newest,
    write: (fn) => {
      const d = fn(stored);
      if (d) stored = d;
    },
  };
  const seen = (mock) => mock.mock.calls.map((c) => c.arguments[0]);

  // The scene was chosen when the pitch was made (src/ui/make-pitch.js): the lobby
  // cannot change it, and nothing is asked of the engine.
  calls.mock.resetCalls();
  await Pitch.prototype.setOption.call(host, "scene", "snow");
  assert.equal(stored, day);
  assert.deepEqual(seen(calls), []);

  calls.mock.resetCalls();
  await Pitch.prototype.setOption.call(host, "wind", "light");
  assert.equal(stored.options.wind, "light");
  assert.equal(stored.settings.scene, "day");
  assert.deepEqual(seen(calls), [
    "pitch.optionsOf",
    "pitch.features",
    "pitch.setOptions",
  ]);

  // A pick delayed by an engine load cannot change a renegotiated catalogue.
  stored = day;
  host.engineOf = async () => {
    host.roomEngine = () => ({ engine: "1.14" });
    return newest;
  };
  await Pitch.prototype.setOption.call(host, "wind", "light");
  assert.equal(stored, day);
});
