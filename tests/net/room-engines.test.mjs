// The room's engine through the web's wrappers (src/net/lobby.js, sync.js) with the four
// engines this checkout carries for new and existing matches
// (docs/ENGINES.md). The rules are kubb-engine's
// (pitch/engines.lua and its tests); what these pin is the web's side of the rule: a
// page announces all four, a pitch with a 1.4 player plays 1.4, a player on an older client
// (the iPhone's 1.0.0 since 1.0 was dropped, or a build on 0.9) leaves the pitch with no
// engine in common, so START cannot run, and a match on an engine this page does not
// carry is never this page's to play.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Pitch } from "../../src/net/pitch.js";
import { Engine } from "../../src/engine/index.js";
import { bundleLua, carriedEngines } from "../../tools/lua-bundle.mjs";
import {
  ENGINE,
  useRoomEngine,
  useOlderEngine,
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
} from "../../src/net/lobby.js";
import { decide, rider } from "../../src/net/sync.js";
import { pitchFeatures } from "../../src/net/lobby.js";
import { senderMay } from "../../src/net/seats.js";
import { roomMinor } from "../../src/net/room-engine.js";

const engines = carriedEngines();
const [newest, seventeen, fifteen, fourteen] = await Promise.all(
  engines.map(({ dir }) => Engine.create({ sources: bundleLua(dir) })),
);
useRoomEngine(newest);
useOlderEngine(seventeen);
useOlderEngine(fifteen);
useOlderEngine(fourteen);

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
// its 1.2.0 build 306 (TestFlight Dev): 1.5, carrying 1.4 and 1.0 beside it
const iphone15 = { engine: "1.5+engines", engines: ["1.5", "1.4", "1.0"] };
// the iPhone app on engine 0.9, carrying 0.8 and 0.7 beside it
const iphone09 = { engine: "0.9+engines", engines: ["0.9", "0.8", "0.7"] };
const member = (id, me) => ({ id, connected: true, me });

test("this checkout carries 1.8, 1.7, 1.5 and 1.4", () => {
  assert.equal(ENGINE, "1.8");
  assert.deepEqual(
    engines.map((e) => e.mm),
    ["1.8", "1.7", "1.5", "1.4"],
  );
  assert.equal(newest.version, engines[0].version);
  assert.equal(fifteen.version, "1.5.0");
  assert.equal(fourteen.version, "1.4.2");
  assert.equal(roomMinor("1.4.1"), "1.4");
  assert.equal(roomMinor("1.5.0"), "1.5");
  // a match of any other engine is looked up on the newest (and refused to play)
  assert.equal(roomMinor("1.0.0"), ENGINE);
  assert.equal(roomMinor("0.9.0"), ENGINE);
  assert.equal(roomMinor(null), ENGINE);
  // what a page says of itself: all four, and no app version
  assert.deepEqual(page, {
    engine: "1.8+engines",
    engines: ["1.8", "1.7", "1.5", "1.4"],
  });
  assert.deepEqual(carriedBy(page), ["1.8", "1.7", "1.5", "1.4"]);
  // what a shared match on each offers: 1.5's checks on 1.5 and 1.7, 1.7's sliced
  // throws on 1.7 and newer, none before 1.5 (features)
  const checks = [
    "applyFrom",
    "reasons",
    "rebuild",
    "snapshotEngine",
    "togoBlind",
  ];
  assert.deepEqual(seventeen.features.sort(), [...checks, "slices"].sort());
  assert.deepEqual(
    newest.features.sort(),
    [...checks, "slices", "ground"].sort(),
  );
  assert.deepEqual(fifteen.features.sort(), checks);
  assert.deepEqual(fourteen.features, []);
  for (const mm of ["1.8", "1.7", "1.5"]) {
    assert.equal(pitchFeatures(mm).togoBlind, true);
    assert.equal(pitchFeatures(mm).engine, mm);
  }
  assert.deepEqual(pitchFeatures("1.4"), {});
});

test("a pitch with the iPhone app on 1.5 (1.2.0, TestFlight Dev) plays 1.5", () => {
  const phone = [member("a", page), member("b", iphone15)];
  assert.equal(roomEngineFor(doc, phone, "a").engine, "1.5");
  assert.equal(roomEngineFor(doc, phone, "b").engine, "1.5");
  // with an iPhone on 1.4 on a team too, 1.4: the newest every player carries
  const doc3 = { v: 1, teams: { A: ["a", "c"], B: ["b"] } };
  const three = [...phone, member("c", iphone14)];
  assert.equal(roomEngineFor(doc3, three, "a").engine, "1.4");
});

test("a pitch with the iPhone app on 1.4 (1.1.0) plays 1.4", () => {
  const phone = [member("a", page), member("b", iphone14)];
  assert.equal(roomEngineFor(doc, phone, "a").engine, "1.4");
  assert.equal(roomEngineFor(doc, phone, "b").engine, "1.4");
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

// An older match engine has no applyFrom: the page checks who sent an action with
// senderMay over pitch.mayAct, the same rule as 1.5's, on the match's own engine.
for (const mm of ["1.4"])
  test(`on a ${mm} match the sender is checked before an action is applied`, () => {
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
    assert.equal(
      senderMay(t, throwB, ctx, "a", mm),
      true,
      "the host stands in",
    );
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
  // a watcher on 1.0 does not count: the pitch plays 1.8
  assert.equal(
    roomEngineFor(doc, [...two, member("w", iphone10)], "a").engine,
    "1.8",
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

test("a mixed lobby can start Minnesota on 1.7 and must replace it on 1.8", () => {
  const oldDoc = setOptions(doc, { scene: "minnesota" }, "1.7");
  const rows = (card) =>
    card.rows.find(([key]) => key === "scene")[2].map(([id]) => id);
  assert.ok(rows(optionRows("minnesota", "1.7")).includes("minnesota"));
  const modern = optionRows("minnesota", "1.8");
  assert.ok(rows(modern).includes("snow"));
  assert.ok(!rows(modern).includes("minnesota"));
  const mixed = [member("a", page), member("b", announce(["1.7"]))];
  const current = [member("a", page), member("b", page)];
  const check = (members, d) => {
    const mm = roomEngineFor(d, members, "a").engine;
    const lu = lineup(d, members);
    return startCheck(lu.players, speakAs(members, mm), "a", mm, d);
  };
  assert.equal(check(mixed, oldDoc).ok, true);
  const refused = check(current, oldDoc);
  assert.equal(refused.ok, false);
  assert.equal(refused.why, "scene");
  assert.equal(refused.text, modern.unavailable);
  assert.equal(
    check(current, setOptions(oldDoc, { scene: "snow" }, "1.8")).ok,
    true,
  );
});

test("a host reads and writes the picked scene through the engine negotiated for the lobby", async (t) => {
  const mm = "1.4";
  const newer = t.mock.method(newest, "call"),
    older = t.mock.method(fourteen, "call");
  const day = setOptions(null, { scene: "day" }, mm);
  let stored = day;
  const host = {
    room: { isHost: () => true },
    roomEngine: () => ({ engine: mm }),
    engineOf: async () => fourteen,
    write: (fn) => {
      const d = fn(stored);
      if (d) stored = d;
    },
  };
  newer.mock.resetCalls();
  older.mock.resetCalls();
  await Pitch.prototype.setOption.call(host, "scene", "minnesota");
  assert.equal(stored.settings.scene, "minnesota");
  assert.equal(stored.options.surface, "snow");
  const seen = (mock) => mock.mock.calls.map((c) => c.arguments[0]);
  assert.deepEqual(seen(older), ["pitch.optionsOf", "pitch.setOptions"]);
  assert.deepEqual(seen(newer), []);

  // A pick delayed by an engine load cannot change a renegotiated catalogue.
  stored = day;
  host.engineOf = async () => {
    host.roomEngine = () => ({ engine: engines[0].mm });
    return fourteen;
  };
  await Pitch.prototype.setOption.call(host, "scene", "minnesota");
  assert.equal(stored, day);
});
