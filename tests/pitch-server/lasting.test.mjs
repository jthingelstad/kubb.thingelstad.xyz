// A pitch that lasts (PROTOCOL.md section 4a; the owner, 2026-12-08: "30 days, 1 hour,
// 10 minutes"): a group's link is played over days and weeks. A pitch nobody is on is
// kept 30 days; a player arriving after an hour with no player on finds the lobby as the
// group comes back to it; a running match nobody of it has been on for 10 minutes ends.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Harness, id, start, act } from "./harness.mjs";
import { LIMITS, freshLobby } from "../../backend/pitch-server/core.mjs";

const HOUR = LIMITS.freshGapMs;
const TEN = LIMITS.abandonMs;
const DAY = 24 * 3600 * 1000;

// The lobby document a client writes at START: teams, options, a computer seat on B,
// best of 3 and the match header.
const startDoc = (A, B, extra = {}) => ({
  v: 7,
  teams: { A, B },
  computers: { "cpu:1": { level: "pro", name: "Bold Birch" } },
  options: { scene: "night" },
  settings: { computer: "club" },
  open: false,
  series: { of: 3, games: [{ n: 1, win: "A" }] },
  started: true,
  n: 2,
  match: {
    n: 2,
    players: {
      A: A.map((x) => ({ id: x })),
      B: B.map((x) =>
        x.startsWith("cpu:") ? { id: x, cpu: true } : { id: x },
      ),
    },
  },
  ...extra,
});

// Anna and Bert play match 1 (Bert's side has the computer too).
function played() {
  const h = new Harness();
  h.join("a", "anna");
  h.join("b", "bert");
  const doc = startDoc([id("anna")], [id("bert"), "cpu:1"], { n: 1 });
  doc.match.n = 1;
  h.send("a", start(h.state.doc.v, 1, { doc }));
  h.send("a", act(1));
  for (const c of ["a", "b"]) h.take(c);
  return h;
}

// Match 1 played to its end; the winner card is on screen (the document still says
// started) when everyone closes the app.
function finished() {
  const h = played();
  h.send("b", act(2, { over: true }));
  for (const c of ["a", "b"]) h.take(c);
  return h;
}

test("a pitch nobody is on is kept 30 days", () => {
  assert.equal(LIMITS.idleMs, 30 * DAY);
  assert.equal(LIMITS.freshGapMs, 3600 * 1000);
  assert.equal(LIMITS.abandonMs, 10 * 60 * 1000);
  const h = finished();
  h.close("a");
  h.close("b");
  h.tick(29 * DAY);
  assert.equal(h.wiped, 0);
  h.tick(DAY);
  assert.equal(h.wiped, 1);
});

test("a week later the first player finds a fresh lobby: no winner card, nobody gone on a team", () => {
  const h = finished();
  const v = h.state.doc.v;
  h.close("a");
  h.close("b", { dt: 1000 });
  const j = h.join("c", "carl", {}, { dt: 7 * DAY });
  assert.equal(j.t, "joined");
  assert.equal(j.v, v + 1, "a new version of the document");
  assert.equal(j.doc.started, false);
  assert.equal(j.doc.match, null);
  assert.deepEqual(j.doc.teams, { A: [], B: ["cpu:1"] }, "the computer stays");
  assert.deepEqual(j.doc.options, { scene: "night" });
  assert.deepEqual(j.doc.computers, {
    "cpu:1": { level: "pro", name: "Bold Birch" },
  });
  assert.deepEqual(
    j.doc.series,
    { of: 3, games: [] },
    "a new series, same length",
  );
  assert.equal(j.host, id("carl"));
  // the next match is number 2, and Carl may start it
  h.send("c", start(j.v, 2, { doc: { ...j.doc, started: true, n: 2 } }));
  assert.equal(h.take("c").find((f) => f.t === "ok")?.re, "start");
});

test("someone who comes back keeps their place on the team, with their own key", () => {
  const h = finished();
  h.close("a");
  h.close("b");
  const j = h.join("b2", "bert", {}, { dt: 2 * DAY });
  assert.equal(j.t, "joined");
  assert.deepEqual(j.doc.teams, { A: [], B: [id("bert"), "cpu:1"] });
  assert.equal(j.you, id("bert"));
  // Anna is still a member (away), and comes back as herself
  const k = h.join("a2", "anna", {}, { dt: 10 });
  assert.equal(k.t, "joined");
  assert.equal(k.you, id("anna"));
});

test("a PLAY AGAIN nobody stayed for does not start a match on the next arrival", () => {
  const h = finished();
  const doc = {
    ...startDoc([id("anna")], [id("bert")]),
    started: false,
    match: null,
    again: true,
  };
  h.send("a", { t: "set", id: "w", base: h.state.doc.v, doc });
  h.close("a");
  h.close("b");
  const j = h.join("c", "carl", {}, { dt: HOUR });
  assert.equal("again" in j.doc, false);
  assert.deepEqual(j.doc.teams, { A: [], B: [] });
});

test("inside the hour nothing is touched: a break is a break", () => {
  const h = finished();
  const v = h.state.doc.v;
  h.close("a");
  h.close("b");
  const j = h.join("c", "carl", {}, { dt: HOUR - 1 });
  assert.equal(j.v, v);
  assert.equal(j.doc.started, true, "the winner card, as before");
});

test("the hour counts from the last player, not from a watcher or a change", () => {
  const h = finished();
  h.close("a");
  h.close("b", { dt: HOUR / 2 });
  const v = h.state.doc.v;
  // an hour after Anna went but half an hour after Bert: not yet
  assert.equal(h.join("c", "carl", {}, { dt: HOUR / 2 + 1 }).v, v);
});

test("with a player on, an arrival changes nothing", () => {
  const h = finished();
  h.close("b");
  const v = h.state.doc.v;
  assert.equal(h.join("c", "carl", {}, { dt: 3 * DAY }).v, v);
});

test("an observer never freshens the lobby, and a member who watches hears the fresh one", () => {
  const h = finished();
  h.join("o", "otto", { role: "observer", member: "otto-observer-01" });
  h.close("a");
  h.close("b");
  h.take("o");
  // a member observer may stay on with no player; the lobby waits for a player
  h.tick(2 * HOUR);
  assert.equal(h.state.doc.value.started, true);
  h.join("c", "carl", {}, { dt: 1 });
  const doc = h.take("o").find((f) => f.t === "doc");
  assert.equal(doc.by, null, "written by the pitch");
  assert.equal(doc.doc.started, false);
});

test("a pitch stored before the gap was kept takes it from its members", () => {
  const h = finished();
  h.close("a");
  h.close("b");
  delete h.store.pitch.playerGone;
  h.wake({ dt: 2 * HOUR });
  assert.equal(h.state.playerGone, null);
  assert.equal(h.join("c", "carl").doc.started, false);
});

test("a match nobody of it has been on for 10 minutes ends, back to the lobby", () => {
  const h = played();
  h.join("c", "carl");
  h.close("a");
  h.close("b", { dt: 1000 });
  h.take("c");
  const at = h.now;
  h.tick(LIMITS.hostGraceMs); // first the host's grace (it stays: no match player is on)
  assert.equal(h.alarm, at + TEN, "woken for it");
  h.tick(TEN - LIMITS.hostGraceMs - 1);
  assert.equal(h.state.match.over, false);
  h.tick(1);
  assert.equal(h.state.match.over, true);
  const doc = h.take("c").find((f) => f.t === "doc");
  assert.equal(doc.doc.started, false);
  assert.deepEqual(doc.doc.teams, { A: [], B: ["cpu:1"] }, "Carl picks a side");
  assert.ok(
    h.notes.some((n) => n.what === "abandoned" && n.n === 1 && n.seq === 1),
  );
  // no kept replay: the match never finished
  assert.equal(
    h.pushes.some((p) => p.topic === "keep"),
    false,
  );
  // Carl takes the host (no match runs) and starts match 2
  assert.equal(h.state.host, id("carl"));
  h.send("c", start(h.state.doc.v, 2));
  assert.equal(h.take("c").find((f) => f.t === "ok")?.n, 2);
});

test("a late action for the ended match is refused `over`, and its player goes to the lobby", () => {
  const h = played();
  h.close("a");
  h.close("b");
  h.tick(TEN);
  const j = h.join("a2", "anna", { n: 1, seq: 1 });
  assert.equal(j.doc.started, false);
  assert.equal(j.match.over, true);
  h.send("a2", act(2));
  const r = h.take("a2").find((f) => f.t === "refused");
  assert.equal(r.why, "over");
});

test("a match player back within the 10 minutes keeps the match going", () => {
  const h = played();
  h.close("a");
  h.close("b");
  const j = h.join("b2", "bert", { n: 1, seq: 1 }, { dt: TEN - 1 });
  assert.equal(j.doc.started, true);
  h.tick(TEN);
  assert.equal(h.state.match.over, false);
  h.send("b2", act(2));
  assert.equal(h.take("b2").find((f) => f.t === "ok")?.seq, 2);
});

test("a host who plays no side does not hold a match open for players who are gone", () => {
  const h = new Harness();
  h.join("tv", "apple-tv");
  h.join("a", "phone-a");
  const doc = startDoc([id("phone-a")], ["cpu:1"], { n: 1 });
  doc.match.n = 1;
  h.send("tv", start(h.state.doc.v, 1, { doc }));
  h.close("a");
  h.tick(TEN);
  assert.equal(h.state.match.over, true);
  assert.equal(h.state.doc.value.started, false);
  assert.deepEqual(h.state.doc.value.teams, { A: [], B: ["cpu:1"] });
});

test("the ended match survives a restart: still over, never ended twice", () => {
  const h = played();
  h.close("a");
  h.close("b");
  h.tick(TEN);
  const v = h.state.doc.v;
  h.wake({ dt: 5 });
  assert.equal(h.state.match.over, true);
  assert.equal(h.state.doc.v, v);
  assert.equal(h.notes.filter((n) => n.what === "abandoned").length, 1);
});

test("freshLobby: the engine's backToLobby and pruneTeams on the document as it is", () => {
  assert.equal(freshLobby(null, []), null);
  const lobby = { teams: { A: ["m-aaaaaaaa"], B: [] }, started: false };
  assert.equal(freshLobby(lobby, ["m-aaaaaaaa"]), null, "nothing to change");
  const out = freshLobby(lobby, []);
  assert.deepEqual(out.teams, { A: [], B: [] });
  assert.deepEqual(
    lobby.teams.A,
    ["m-aaaaaaaa"],
    "the original is not changed",
  );
  // unknown fields stay, a series' games stay when nobody moved
  const doc = {
    x: 1,
    started: true,
    match: { n: 1 },
    series: { of: 5, games: [{ n: 1, win: "B" }] },
    teams: { A: ["m-aaaaaaaa"], B: ["cpu:2"] },
  };
  const f = freshLobby(doc, ["m-aaaaaaaa"]);
  assert.deepEqual(f, {
    x: 1,
    started: false,
    match: null,
    series: doc.series,
    teams: doc.teams,
  });
});

test("the 10 minutes count from a player who leaves on purpose too (Codex on PR #293)", () => {
  const h = played();
  h.tick(TEN + 1000); // a long think: the last action is well over 10 minutes old
  h.close("a");
  h.send("b", { t: "leave" });
  assert.equal(
    h.state.match.over,
    false,
    "not ended the moment the last one goes",
  );
  h.wake({ dt: TEN - 1 }); // and the time is kept through a sleep
  h.tick(0);
  assert.equal(h.state.match.over, false);
  h.tick(1);
  assert.equal(h.state.match.over, true);
});

test("a watcher who leaves does not hold the clock", () => {
  const h = played();
  h.join("o", "otto", { role: "observer" });
  h.close("a");
  h.close("b");
  h.send("o", { t: "leave" }, { dt: TEN - 1 });
  h.tick(1);
  assert.equal(h.state.match.over, true);
});
