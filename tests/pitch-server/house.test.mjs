// House pitches (PROTOCOL.md "House pitches"; the plan's "House pitches", Jamie,
// 2026-12-08): three pitches at Beginner, Club and Pro whose lobby the pitch makes, kept
// for good, at their level and open whatever a host writes; the bots' throws handed to
// the next person's client with the host. And with the option off, a house code is a
// pitch like any other.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Harness, id, start, act } from "./harness.mjs";
import {
  LIMITS,
  docLevel,
  houseDoc,
  houseLobby,
  houseProblem,
  listingEntry,
  resolveOptions,
} from "../../backend/pitch-server/core.mjs";
import {
  HOUSE_CODES,
  houseCopy,
  houseList,
  houseNext,
  houseOf,
} from "../../backend/pitch-server/src/house.mjs";
import { houseFor, playing } from "../../backend/pitch-server/src/lobby.mjs";

const HOUSE = "kubbhaus2cub";
const club = () => new Harness({ code: HOUSE, options: { house: "club" } });
const DAY = 24 * 3600 * 1000;

// The document a client writes at START on the house pitch: the lobby it was given,
// started, with the match header naming its people.
const startDoc = (doc, A, B = []) => ({
  ...doc,
  teams: { A, B },
  started: true,
  n: (doc.n ?? 0) + 1,
  match: {
    n: (doc.n ?? 0) + 1,
    players: { A: A.map((x) => ({ id: x })), B: B.map((x) => ({ id: x })) },
    cpu: B.length ? null : "B",
  },
});

test("the option: null by default, a seat level or nothing else", () => {
  assert.equal(resolveOptions().house, null);
  assert.equal(resolveOptions().playingNow, false);
  for (const l of ["beginner", "club", "pro"])
    assert.equal(resolveOptions({ house: l }).house, l);
  for (const bad of ["kid", "Club", 1, true])
    assert.throws(() => resolveOptions({ house: bad }));
  assert.throws(() => resolveOptions({ playingNow: "on" }));
});

test("the first player finds the house's lobby, made by the pitch", () => {
  const h = club();
  const j = h.join("a", "anna");
  assert.equal(j.t, "joined");
  assert.equal(j.v, 1, "the pitch's own write, version 1");
  assert.equal(j.by, null);
  assert.deepEqual(j.doc, houseDoc("club"));
  assert.deepEqual(j.doc.house, { level: "club", name: null });
  assert.equal(j.doc.settings.computer, "club");
  assert.equal(j.doc.open, true);
  assert.equal(j.host, id("anna"));
  // the next player gets the same lobby; nothing written again
  const k = h.join("b", "bert");
  assert.equal(k.v, 1);
  assert.deepEqual(k.doc, j.doc);
});

test("off: the same code is a pitch like any other (no lobby made, nothing kept)", () => {
  const h = new Harness({ code: HOUSE });
  const j = h.join("a", "anna");
  assert.equal(j.v, 0);
  assert.equal(j.doc, null);
  h.close("a");
  h.tick(30 * DAY);
  assert.equal(h.wiped, 1, "wiped after 30 days, as any pitch");
});

test("kept for good: never idle-wiped, and no alarm for it", () => {
  const h = club();
  h.join("a", "anna");
  h.close("a");
  h.tick(LIMITS.hostGraceMs);
  assert.equal(h.alarm, null, "nothing more to wake for");
  h.tick(400 * DAY);
  assert.equal(h.wiped, 0);
  const j = h.join("b", "bert");
  assert.equal(j.doc.house.level, "club");
});

test("a lobby write or a start that changes the level, a seat's level, the door or the mark is refused `house`", () => {
  const h = club();
  const j = h.join("a", "anna");
  const base = j.doc;
  const bad = [
    { ...base, settings: { computer: "pro", togo: "on" } },
    { ...base, settings: { computer: "kid" } },
    { ...base, settings: undefined },
    { ...base, open: false },
    { ...base, house: undefined },
    { ...base, house: { level: "pro", name: null } },
    {
      ...base,
      teams: { A: [id("anna")], B: ["cpu:1"] },
      computers: { "cpu:1": { level: "pro" } },
    },
  ];
  for (const doc of bad) {
    h.send("a", { t: "set", id: "w", base: 1, doc });
    const f = h.take("a").at(-1);
    assert.equal(f.t, "error", JSON.stringify(doc));
    assert.equal(f.code, "house");
    assert.equal(f.re, "set");
    assert.equal(f.id, "w");
  }
  h.send(
    "a",
    start(1, 1, {
      doc: { ...startDoc(base, [id("anna")]), settings: { computer: "pro" } },
    }),
  );
  assert.equal(h.take("a").at(-1).code, "house");
  assert.equal(h.state.doc.v, 1, "nothing written");
  // a write that keeps the house what it is is taken: a side, the scene, a seat at the level
  const ok = {
    ...base,
    teams: { A: [id("anna")], B: ["cpu:1"] },
    computers: { "cpu:1": { level: "club", name: "Bold Birch" } },
    settings: { ...base.settings, scene: "night" },
  };
  h.send("a", { t: "set", id: "w2", base: 1, doc: ok });
  assert.equal(h.take("a").at(-1).t, "ok");
  h.send("a", start(2, 1, { doc: startDoc(ok, [id("anna")], []) }));
  assert.equal(h.take("a").at(-1).t, "ok");
});

test("a code played before the switch keeps its teams and gets the house's level and door", () => {
  // played as an ordinary pitch first
  const h = new Harness({ code: HOUSE });
  h.join("a", "anna");
  const doc = {
    teams: { A: [id("anna")], B: ["cpu:1"] },
    computers: { "cpu:1": { level: "pro", name: "Bold Birch" } },
    settings: { computer: "kid", scene: "night" },
    open: false,
  };
  h.send("a", { t: "set", id: "w", base: 0, doc });
  h.close("a");
  // the switch goes on: the object wakes with the house option
  h.options = { house: "club" };
  h.wake({ dt: 1000 });
  const j = h.join("a2", "anna");
  assert.equal(j.v, 2);
  assert.deepEqual(j.doc.teams, doc.teams);
  assert.deepEqual(j.doc.computers, {
    "cpu:1": { level: "club", name: "Bold Birch" },
  });
  assert.deepEqual(j.doc.settings, { computer: "club", scene: "night" });
  assert.equal(j.doc.open, true);
  assert.deepEqual(j.doc.house, { level: "club", name: null });
  assert.equal(houseProblem(j.doc, "club"), null);
});

test("the bots' throws go with the host: on `leave` at once to the next person of the match", () => {
  const h = club();
  const j = h.join("a", "anna");
  h.join("b", "bert");
  const doc = startDoc(j.doc, [id("anna"), id("bert")]);
  h.send("a", start(1, 1, { doc }));
  h.send("a", act(1));
  h.take("b");
  h.send("a", { t: "leave" });
  const got = h.take("b");
  const left = got.find((f) => f.t === "left");
  assert.equal(left.host, id("bert"), "Bert's client throws for the bots now");
  // and Bert, as host, may act for the computer side
  h.send("b", act(2));
  assert.equal(h.take("b").at(-1).t, "ok");
});

test("a host that went away does not take the bots back on a house pitch", () => {
  const h = club();
  const j = h.join("a", "anna");
  h.join("b", "bert");
  h.send("a", start(1, 1, { doc: startDoc(j.doc, [id("anna"), id("bert")]) }));
  h.close("a");
  h.tick(LIMITS.hostGraceMs);
  assert.equal(h.state.host, id("bert"));
  assert.equal(h.state.hostHome, null, "no host to come back on a house pitch");
  const k = h.join("a2", "anna", {}, { dt: 1000 });
  assert.equal(k.host, id("bert"), "Bert keeps it");
});

test("an ordinary pitch keeps the host it passed from (the Apple TV's rule)", () => {
  const h = new Harness();
  h.join("a", "anna");
  h.join("b", "bert");
  h.close("a");
  h.tick(LIMITS.hostGraceMs);
  assert.equal(h.state.host, id("bert"));
  assert.equal(h.state.hostHome, id("anna"));
  assert.equal(h.join("a2", "anna", {}, { dt: 1000 }).host, id("anna"));
});

test("a match whose people have all left ends at once, and the stranger waiting can play", () => {
  const h = club();
  const j = h.join("a", "anna");
  // Carl came from the open games list and waits in the lobby
  h.join("c", "carl");
  h.send("a", start(1, 1, { doc: startDoc(j.doc, [id("anna")]) }));
  h.send("a", act(1));
  h.take("c");
  h.send("a", { t: "leave" });
  const got = h.take("c");
  assert.equal(h.state.match.over, true, "ended, not left for 10 minutes");
  assert.equal(h.notes.at(-1).what, "abandoned");
  const doc = got.find((f) => f.t === "doc");
  assert.equal(doc.doc.started, false);
  assert.equal(doc.doc.house.level, "club", "still the house's lobby");
  assert.equal(got.find((f) => f.t === "host").host, id("carl"));
  // Carl starts the next match
  h.send(
    "c",
    start(h.state.doc.v, 2, { doc: startDoc(doc.doc, [id("carl")]) }),
  );
  assert.equal(h.take("c").at(-1).t, "ok");
});

test("on an ordinary pitch the same match waits its 10 minutes, as before", () => {
  const h = new Harness();
  h.join("a", "anna");
  h.join("c", "carl");
  const doc = startDoc({ n: 0 }, [id("anna")]);
  h.send("a", start(0, 1, { doc }));
  h.send("a", { t: "leave" });
  assert.equal(h.state.match.over, false);
  h.tick(LIMITS.abandonMs);
  assert.equal(h.state.match.over, true);
});

test("a dropped person holds the match its 10 minutes on a house pitch too", () => {
  const h = club();
  const j = h.join("a", "anna");
  h.join("c", "carl");
  h.send("a", start(1, 1, { doc: startDoc(j.doc, [id("anna")]) }));
  h.close("a");
  h.tick(LIMITS.hostGraceMs);
  assert.equal(h.state.match.over, false);
  h.tick(LIMITS.abandonMs);
  assert.equal(h.state.match.over, true);
});

test("its listing: while anyone is on, open or not, with its level; off the list when nobody is", () => {
  const h = club();
  h.join("a", "anna");
  let e = h.listings.at(-1).entry;
  assert.deepEqual(e, {
    made: h.state.made,
    players: 1,
    watchers: 0,
    seats: 12,
    state: "waiting",
    listed: false,
    house: "club",
    level: "club",
    scene: "day",
  });
  // a 2.0 host lists it as an open game: then it is in today's list too
  h.send("a", { t: "open", open: { seats: 12, state: "waiting" } });
  e = h.listings.at(-1).entry;
  assert.equal("listed" in e, false);
  h.close("a");
  assert.equal(h.listings.at(-1).entry, null);
});

test("a house pitch takes at most 8 members from one place, as an open pitch does", () => {
  const h = club();
  for (let i = 0; i < 8; i++)
    assert.equal(h.from(`c${i}`, "p1").join(`c${i}`, `p${i}x`).t, "joined");
  const f = h.from("c9", "p1").join("c9", "nine");
  assert.equal(f.code, "full");
});

test("unknownPitch refuse does not shut a house pitch", () => {
  const h = new Harness({
    code: HOUSE,
    options: { house: "pro", unknownPitch: "refuse" },
  });
  assert.equal(h.join("a", "anna").t, "joined");
});

test("houseLobby, houseProblem and docLevel", () => {
  assert.deepEqual(houseLobby(null, "pro"), houseDoc("pro"));
  assert.equal(houseLobby(houseDoc("pro"), "pro"), null, "already one");
  assert.equal(houseProblem(houseDoc("beginner"), "beginner"), null);
  assert.equal(houseProblem(houseDoc("beginner"), "club"), "house");
  assert.equal(houseProblem(null, "club"), "doc");
  // the bots' level
  assert.equal(docLevel(houseDoc("pro"), "pro"), "pro");
  assert.equal(docLevel(null), null);
  const people = { teams: { A: ["x"], B: ["y"] } };
  assert.equal(docLevel(people), null, "people on both sides, no bot");
  assert.equal(
    docLevel({ teams: { A: ["x"], B: [] }, settings: { computer: "pro" } }),
    "pro",
  );
  assert.equal(docLevel({ teams: { A: ["x"], B: [] } }), "club", "the default");
  assert.equal(
    docLevel({ teams: { A: ["x"], B: [] }, settings: { computer: "kid" } }),
    null,
    "Kid is no level",
  );
  assert.equal(
    docLevel({
      teams: { A: ["x", "cpu:1"], B: ["y", "cpu:2"] },
      computers: { "cpu:1": { level: "pro" }, "cpu:2": { level: "beginner" } },
    }),
    "mixed",
  );
});

test("off, an ordinary open pitch's listing is exactly as before (no Playing now fields)", () => {
  const h = new Harness();
  h.join("a", "anna");
  h.send("a", {
    t: "open",
    open: { seats: 12, state: "waiting", score: { A: 1, B: 2 } },
  });
  assert.deepEqual(Object.keys(h.listings.at(-1).entry).sort(), [
    "made",
    "players",
    "seats",
    "state",
    "watchers",
  ]);
  // a full game under way is not reported
  h.send("a", { t: "open", open: { seats: 1, state: "playing" } });
  assert.equal(h.listings.at(-1).entry, null);
});

test("Playing now on: a game under way is reported with its score, full or not", () => {
  const h = new Harness({ options: { playingNow: true } });
  h.join("a", "anna");
  h.join("b", "bert");
  h.send("a", {
    t: "set",
    id: "w",
    base: 0,
    doc: { teams: { A: [id("anna")], B: [] }, settings: { computer: "pro" } },
  });
  h.send("a", {
    t: "open",
    open: { seats: 2, state: "playing", score: { A: 3, B: 1 } },
  });
  assert.deepEqual(h.listings.at(-1).entry, {
    made: h.now,
    players: 2,
    watchers: 0,
    seats: 2,
    state: "playing",
    listed: false,
    level: "pro",
    score: { A: 3, B: 1 },
    scene: "day",
  });
  assert.deepEqual(listingEntry(h.state).score, { A: 3, B: 1 });
  // a score that is not one is refused, and nothing changes
  for (const score of [{ A: -1, B: 0 }, { A: 1 }, "3-1", { A: 1.5, B: 0 }]) {
    h.send("a", { t: "open", open: { seats: 2, state: "playing", score } });
    assert.equal(h.take("a").at(-1).code, "bad-message");
  }
  // a waiting game is reported only while listed, as before
  h.send("a", { t: "open", open: { seats: 2, state: "waiting" } });
  assert.equal(h.listings.at(-1).entry, null);
});

// ---------- nobody waits, nobody is taken off (Jamie, 2026-12-08) ----------

const NEXT = houseCopy(HOUSE, 2);
const copy = (options = {}) =>
  new Harness({
    code: HOUSE,
    options: { house: "club", houseNext: NEXT, ...options },
  });

// A join's frames, whatever they are (a `house` frame is neither `joined` nor `error`).
const joinRaw = (h, conn, name, extra = {}) => {
  h.send(conn, { t: "join", member: id(name), rev: 3, ...extra });
  return h.take(conn);
};

test("the copies: 50 a house, each a code of 14, in order, and only while the switch is on", () => {
  const on = { HOUSE_PITCHES: "on" };
  const list = houseList(on);
  assert.deepEqual(
    list.map((x) => x.level),
    ["beginner", "club", "pro"],
  );
  for (const { level, pitches } of list) {
    assert.equal(pitches.length, 50);
    assert.equal(pitches[0], HOUSE_CODES[level]);
    assert.equal(new Set(pitches).size, 50);
    pitches.forEach((p, i) => {
      assert.deepEqual(houseOf(on, p), { level, k: i + 1 });
      if (i > 0) assert.equal(p.length, 14);
      assert.equal(houseNext(on, p), pitches[i + 1] ?? null);
    });
  }
  assert.equal(houseCopy(HOUSE_CODES.beginner, 2), "kubbhaus2beg24");
  assert.equal(houseOf({}, HOUSE_CODES.club), null, "off: no house at all");
  assert.equal(houseOf(on, houseCopy(HOUSE_CODES.club, 51)), null);
  assert.equal(houseOf(on, `${HOUSE_CODES.club}22`), null, "copy 0 is none");
  assert.equal(
    houseOf({ ...on, HOUSE_COPIES: "3" }, houseCopy(HOUSE, 4)),
    null,
  );
  assert.equal(
    houseNext({ ...on, HOUSE_COPIES: "3" }, houseCopy(HOUSE, 3)),
    null,
  );
  assert.equal(
    resolveOptions({ houseNext: NEXT }).houseNext,
    null,
    "a house only",
  );
  assert.throws(() => resolveOptions({ house: "club", houseNext: "no!" }));
});

test("a revision 3 newcomer to a match under way is sent to the next copy, and joins nothing", () => {
  const h = copy();
  const j = h.join("a", "anna");
  h.send("a", start(1, 1, { doc: startDoc(j.doc, [id("anna")]) }));
  const got = joinRaw(h, "c", "carl");
  assert.deepEqual(got, [{ t: "house", go: NEXT, why: "playing" }]);
  assert.equal(h.state.members.has(id("carl")), false);
  assert.equal(h.attached.has("c"), false);
  // watching it stays open to anyone
  const w = joinRaw(h, "w", "wim", { role: "observer" });
  assert.equal(w.at(0).t, "joined");
  // a person of the match comes back to it as ever
  h.close("a");
  const k = joinRaw(h, "a2", "anna", { key: h.keys.get(id("anna")) });
  assert.equal(k.at(0).t, "joined");
});

test("revision 2 and the last copy: a newcomer joins and waits, as on any pitch", () => {
  const h = copy();
  const j = h.join("a", "anna");
  h.send("a", start(1, 1, { doc: startDoc(j.doc, [id("anna")]) }));
  assert.equal(
    h.join("c", "carl").t,
    "joined",
    "revision 2 knows no `house` frame",
  );
  const last = copy({ houseNext: null });
  const l = last.join("a", "anna");
  last.send("a", start(1, 1, { doc: startDoc(l.doc, [id("anna")]) }));
  assert.equal(joinRaw(last, "c", "carl").at(0).t, "joined");
});

test("a revision 3 newcomer to a full lobby is sent on (`full`)", () => {
  const h = copy();
  for (let i = 0; i < LIMITS.players; i++) h.join(`p${i}`, `play${i}x`);
  assert.deepEqual(joinRaw(h, "c", "carl"), [
    { t: "house", go: NEXT, why: "full" },
  ]);
  // on the last copy the pitch answers `full`, as before
  const last = copy({ houseNext: null });
  for (let i = 0; i < LIMITS.players; i++) last.join(`p${i}`, `play${i}x`);
  assert.equal(joinRaw(last, "c", "carl").at(-1).code, "full");
});

test("nobody is taken off a house pitch: every kick is refused `house`", () => {
  const h = copy();
  h.join("a", "anna");
  h.join("b", "bert");
  for (const msg of [
    { t: "kick", member: id("bert") },
    { t: "kick", member: "nobody" },
    { t: "kick" },
  ]) {
    h.send("a", msg);
    const f = h.take("a").at(-1);
    assert.equal(f.t, "error");
    assert.equal(f.code, "house");
    assert.equal(f.re, "kick");
  }
  h.send("b", { t: "kick", member: id("anna") });
  assert.equal(h.take("b").at(-1).code, "house");
  assert.equal(h.state.members.has(id("bert")), true);
  assert.deepEqual(h.state.kicked, []);
  assert.deepEqual(h.state.kickedPlaces, []);
  // an ordinary pitch's host still takes a member off
  const o = new Harness();
  o.join("a", "anna");
  o.join("b", "bert");
  o.send("a", { t: "kick", member: id("bert") });
  assert.deepEqual(o.state.kicked, [id("bert")]);
});

test("GET /open's house entry: a lobby with people first, else a copy nobody plays, else the last", () => {
  const pitches = ["c1xxxxxxxxxx", "c2xxxxxxxxxx", "c3xxxxxxxxxx"];
  const at = (entries) => new Map(Object.entries(entries));
  const e = (players, state = "waiting", seats = 12) => ({
    players,
    watchers: 0,
    seats,
    state,
    house: "club",
  });
  assert.equal(houseFor(pitches, at({})), pitches[0], "nobody anywhere");
  assert.equal(
    houseFor(
      pitches,
      at({ [pitches[0]]: e(2, "playing"), [pitches[2]]: e(1) }),
    ),
    pitches[2],
    "people waiting first",
  );
  assert.equal(
    houseFor(pitches, at({ [pitches[0]]: e(2, "playing") })),
    pitches[1],
    "else the first idle copy",
  );
  assert.equal(
    houseFor(
      pitches,
      at({ [pitches[0]]: e(2, "playing"), [pitches[1]]: e(0) }),
    ),
    pitches[1],
    "watchers only is idle",
  );
  assert.equal(
    houseFor(
      pitches,
      at({
        [pitches[0]]: e(2, "playing"),
        [pitches[1]]: e(12, "waiting", 12),
        [pitches[2]]: e(1, "playing"),
      }),
    ),
    pitches[2],
    "every copy busy: the last",
  );
  // through playing(): the rows the pitches report
  const now = 5_000_000;
  const row = (pitch, entry) => ({
    pitch,
    exp: now + 1,
    entry: { made: 1, ...entry },
  });
  const out = playing(
    [row(pitches[0], e(2, "playing")), row(pitches[1], e(1))],
    now,
    { houses: [{ level: "club", pitches }] },
  );
  assert.deepEqual(out.house, [
    {
      pitch: pitches[1],
      level: "club",
      name: null,
      players: 1,
      watchers: 0,
      state: "waiting",
      scene: "day",
    },
  ]);
});
