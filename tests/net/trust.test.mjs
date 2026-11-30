// A shared match checked move by move (engine 1.5.0; docs/MULTIPLAYER.md "Checked move
// by move"): the web's doors to the engine's applyFrom, rebuild and togoSeal, and the
// pitch's side of them (src/net/pitch.js): an action another member sent is refused
// for its sender or for a throw the dial cannot make, nothing changes, and the match is
// out of step (one calm card, no resync); a head the pitch offers is verified against
// the match made again from its log, never taken.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Engine, SLICE_MS } from "../../src/engine/index.js";
import { engine as newest } from "./room-engine.mjs";
import { bundleLua } from "../../tools/lua-bundle.mjs";
import { ENGINE, lineup, matchOptions, announce } from "../../src/net/lobby.js";
import { Pitch } from "../../src/net/pitch.js";
import { OUT_OF_STEP_WORDS } from "../../src/ui/out-of-step.js";
import { randomSalt } from "../../src/game/game.js";

const victim = await Engine.create({ sources: bundleLua() });
const me = announce([ENGINE]);
const members = [
  { id: "anna", connected: true, me },
  { id: "bo", connected: true, me },
];
const doc = { v: 1, teams: { A: ["anna"], B: ["bo"] } };
const start = { year: 2026, month: 11, day: 28, hour: 12, min: 0 };
const opts = matchOptions(
  doc,
  lineup(doc, members),
  { seed: 11, start },
  ENGINE,
);
const CTX = { host: "anna" };

// One honest throw by the dial, on `engine` (A's, the first): a swing a frame at a time.
function honestThrow(engine) {
  engine.setControl({ sides: ["A"], cpu: false });
  const plan = engine.frame({ dt: 1 / 60 }).aim?.plan;
  assert.ok(plan, "an aim plan");
  const arms = [0];
  const back = (plan.powerLo + plan.powerHi) / 2;
  for (let a = 0; a > -back;) arms.push((a = Math.max(-back, a - 15)));
  for (let i = 0; i < 3; i++) arms.push(-back);
  for (let a = -back; a < plan.release;)
    arms.push((a = Math.min(plan.release, a + 60)));
  for (const arm of arms) {
    const out = engine.frame({ dt: 1 / 60, arm });
    if (out.action) return out.action;
  }
  for (let i = 0; i < 10; i++) {
    const out = engine.frame({ dt: 1 / 60 });
    if (out.action) return out.action;
  }
  throw new Error("the swing made no throw");
}

function fresh() {
  newest.newMatch(opts);
  const snap = newest.snapshot();
  const h0 = newest.hash().hash;
  const a = honestThrow(newest);
  const h = newest.hash().hash;
  const after = newest.snapshot();
  victim.restore(snap);
  return { snap, h0, a, h, after };
}

test("the start's players carry their member ids, and the throw keeps launch.tip", () => {
  assert.ok(opts.teams.A.players[0].key === "anna", JSON.stringify(opts.teams));
  const { a } = fresh();
  assert.equal(a.type, "throw");
  assert.equal(typeof a.launch.tip, "number", "the square arrival's lean");
  // passed on as it came, through JSON, the field is still there
  assert.equal(JSON.parse(JSON.stringify(a)).launch.tip, a.launch.tip);
});

test("applyFrom: the honest throw is taken; the other side's, a stranger's and a bent one are refused with nothing changed", () => {
  const { a, h, snap } = fresh();
  const before = victim.hash().hash;
  const refuse = (action, from) => {
    const r = victim.applyFrom({ a: action, from, ctx: CTX, check: true });
    assert.equal(r.ok, false, JSON.stringify(r));
    assert.equal(victim.hash().hash, before, "nothing changed");
    return r;
  };
  const other = refuse(a, "bo");
  assert.equal(other.refused, "sender");
  assert.equal(other.why, "a throw for the other side");
  const stranger = refuse(a, "zed");
  assert.equal(stranger.refused, "sender");
  assert.equal(stranger.why, "not a player of this match");
  const bent = refuse(
    { ...a, launch: { ...a.launch, speed: a.launch.speed * 1.3 } },
    "anna",
  );
  assert.equal(bent.refused, "dial");
  // without its lean the throw is not the plan's either
  const { tip, ...noTip } = a.launch;
  assert.ok(tip !== undefined);
  assert.equal(refuse({ ...a, launch: noTip }, "anna").ok, false);
  // the resignation for a team the sender is not on
  const resign = refuse({ type: "resign", side: "A" }, "bo");
  assert.equal(resign.refused, "sender");
  // and the honest one
  const ok = victim.applyFrom({ a, from: "anna", ctx: CTX, check: true });
  assert.notEqual(ok.ok, false, JSON.stringify(ok));
  assert.equal(victim.hash().hash, h);
  victim.restore(snap);
});

test("rebuild: a forged head is never verified; the log's own state is", () => {
  const { snap, h0, a, h, after } = fresh();
  const forged = JSON.parse(after);
  forged.save.turn = (forged.save.turn ?? 1) + 5;
  const log = [{ a, from: "anna", h }];
  const good = victim.rebuild({
    start: snap,
    h0,
    log,
    ctx: { host: ["anna"] },
    head: { h, snap: after },
  });
  assert.equal(good.ok, true);
  assert.equal(good.verified, true);
  const bad = victim.rebuild({
    start: snap,
    h0,
    log,
    ctx: { host: ["anna"] },
    head: { h, snap: JSON.stringify(forged) },
  });
  assert.equal(bad.ok, true, "the log is honest");
  assert.equal(bad.verified, false, "the head is not the match made again");
  assert.equal(bad.hash, h);
  // a log with an action from the wrong member stops there: out of step
  const wrong = victim.rebuild({
    start: snap,
    h0,
    log: [{ a, from: "bo", h }],
    ctx: { host: ["anna"] },
  });
  assert.equal(wrong.ok, false);
  assert.equal(wrong.outOfStep, true);
  assert.equal(wrong.refusedAt, 0);
  assert.equal(wrong.applied, 0);
});

test("a blind baton's salt: 16 bytes of the secure source, 32 lowercase hex", () => {
  const a = randomSalt();
  const b = randomSalt();
  assert.match(a, /^[0-9a-f]{32}$/);
  assert.notEqual(a, b);
});

test("the strict door: a snapshot with a field the engine never writes is refused", () => {
  const { after } = fresh();
  const s = JSON.parse(after);
  s.extra = 1;
  assert.throws(() => victim.restoreChecked(JSON.stringify(s)));
  victim.restoreChecked(after);
});

// ---------- the pitch's side (src/net/pitch.js), with a stand-in game and socket ----------

function pitchOn({ host = "anna", you = "bo", log = null } = {}) {
  const p = Object.create(Pitch.prototype);
  const shown = [];
  const said = { resync: 0, kicked: [], adopted: [] };
  Object.assign(p, {
    code: "abcdefghjkmn",
    mode: "match",
    matchMm: ENGINE,
    refused: null,
    observe: false,
    outOfStep: null,
    rebuildWait: null,
    queue: [],
    local: { n: 1, seq: 0 },
    head: { seq: 0, h: null },
    match: { players: null, cpu: null, host },
    acts: [],
    log: [],
    home: () => {},
    refreshSeat: () => {},
    net: { textContent: "", hidden: true, classList: { toggle() {} } },
    awayLine: () => "",
    cards: {
      notice(o) {
        shown.push(o);
        return () => {};
      },
    },
    room: {
      host,
      you,
      members: members.map((m) => ({ ...m })),
      log,
      status: "open",
      isHost: () => you === host,
      resync: () => said.resync++,
      kick: (id) => (said.kicked.push(id), true),
    },
    game: {
      engine: victim,
      phase: "idle",
      setSeat() {},
      applyRemote(a, trust) {
        return trust
          ? victim.applyFrom({
              a,
              from: trust.from,
              ctx: trust.ctx,
              check: true,
            })
          : victim.apply(a);
      },
      adopt(snap) {
        said.adopted.push(snap);
        victim.restoreChecked(snap);
      },
    },
  });
  return { p, shown, said };
}

test("pitch: an action refused by applyFrom is out of step: one calm card, no resync, nothing more applied", () => {
  const { a, h } = fresh();
  const before = victim.hash().hash;
  const { p, shown, said } = pitchOn();
  assert.equal(p.trusted(), true);
  p.queue.push({
    seq: 1,
    action: a,
    hash: h,
    due: 0,
    from: "bo",
    host: "anna",
  });
  p.queue.push({
    seq: 2,
    action: a,
    hash: h,
    due: 0,
    from: "anna",
    host: "anna",
  });
  p.drain();
  assert.equal(said.resync, 0, "a refusal is not a resync");
  assert.equal(victim.hash().hash, before, "the last good state");
  assert.equal(p.outOfStep.refused, "sender");
  assert.equal(p.outOfStep.from, "bo");
  assert.equal(p.queue.length, 0, "nothing more is played");
  assert.equal(shown.length, 1);
  assert.equal(shown[0].test, "out-of-step");
  assert.equal(shown[0].title, OUT_OF_STEP_WORDS.title);
  assert.equal(shown[0].text, OUT_OF_STEP_WORDS.text, "a player's words");
  assert.deepEqual(
    shown[0].actions.map(([label]) => label),
    [OUT_OF_STEP_WORDS.wait, OUT_OF_STEP_WORDS.leave],
  );
  // nothing this browser makes is sent for it now
  let sent = 0;
  p.room.act = () => sent++;
  p.onAction({ type: "raise" }, "{}", "h");
  assert.equal(sent, 0);
  assert.equal(p.controlHere().sides.length, 0);
});

test("pitch: the host's out-of-step card offers TAKE OFF, NEW MATCH and LEAVE", () => {
  const { a, h } = fresh();
  const { p, shown, said } = pitchOn({ you: "anna" });
  p.rematch = () => said.resync--;
  p.queue.push({
    seq: 1,
    action: a,
    hash: h,
    due: 0,
    from: "bo",
    host: "anna",
  });
  p.drain();
  assert.equal(shown[0].text, OUT_OF_STEP_WORDS.host);
  const labels = shown[0].actions.map(([label]) => label);
  assert.match(labels[0], /^TAKE OFF /);
  assert.deepEqual(labels.slice(1), [
    OUT_OF_STEP_WORDS.newMatch,
    OUT_OF_STEP_WORDS.leave,
  ]);
  shown[0].actions[0][1]();
  assert.deepEqual(said.kicked, ["bo"]);
  // the card again, without the member taken off
  assert.match(shown.at(-1).actions[0][0], /^NEW MATCH$/);
});

test("pitch: a forged head is rebuilt, not adopted; a log the engine refuses is out of step", () => {
  const { snap, h0, a, h, after } = fresh();
  const forged = JSON.parse(after);
  forged.save.turn = (forged.save.turn ?? 1) + 5;
  const forgedText = JSON.stringify(forged);
  const log = {
    n: 1,
    start: { snap, h0, meta: null, hosts: ["anna"] },
    acts: [{ seq: 1, id: "x", m: "anna", a, h, ts: 0 }],
  };
  const one = pitchOn({ log });
  one.p.rebuildMatch({ n: 1, seq: 1, hash: h, snap: forgedText, over: false });
  assert.equal(one.p.outOfStep, null, "the log is honest: in step");
  assert.equal(one.p.local.seq, 1);
  assert.deepEqual(
    one.said.adopted,
    [after],
    "the rebuilt state, never the head",
  );
  assert.ok(!one.said.adopted.includes(forgedText));
  assert.equal(victim.hash().hash, h);
  assert.equal(one.p.acts.length, 1, "the log is whole here now");

  const bad = pitchOn({
    log: { ...log, acts: [{ ...log.acts[0], m: "bo" }] },
  });
  bad.p.rebuildMatch({ n: 1, seq: 1, hash: h, snap: after, over: false });
  assert.equal(bad.p.outOfStep.from, "bo");
  assert.equal(bad.p.local.seq, 0, "the last good state: the start");
  assert.equal(bad.shown[0].test, "out-of-step");

  // the log not here yet: nothing is taken or sent until it is
  const wait = pitchOn({ log: null });
  wait.p.rebuildMatch({ n: 1, seq: 1, hash: h, snap: after, over: false });
  assert.ok(wait.p.rebuildWait);
  assert.deepEqual(wait.said.adopted, []);
  wait.p.room.log = log;
  wait.p.onLog();
  assert.equal(wait.p.rebuildWait, null);
  assert.deepEqual(wait.said.adopted, [after]);
});

test("pitch: what comes in while a rebuild is computed in slices follows on from its head", () => {
  if (!victim.has("slices")) return;
  newest.newMatch(opts);
  const snap = newest.snapshot();
  const h0 = newest.hash().hash;
  const a1 = honestThrow(newest);
  const h1 = newest.hash().hash;
  const after1 = newest.snapshot();
  const a2 = honestThrow(newest);
  const h2 = newest.hash().hash;
  victim.restore(snap);
  const log = {
    n: 1,
    start: { snap, h0, meta: null, hosts: ["anna"] },
    acts: [{ seq: 1, id: "x", m: "anna", a: a1, h: h1, ts: 0 }],
  };
  const { p, said } = pitchOn({ log });
  p.aimIn = { holdFor: () => 0 };
  p.game.sliceable = () => true;
  victim.sliceMs = 0; // one step a slice: the rebuild is surely in flight
  try {
    p.rebuildMatch({ n: 1, seq: 1, hash: h1, snap: after1, over: false });
    assert.ok(p.rebuilding, "the rebuild is in flight");
    // the next action arrives meanwhile: held, not taken against the old head
    p.onActs([{ n: 1, seq: 2, a: a2, h: h2, from: "anna", ts: 0 }]);
    assert.equal(p.local.seq, 0);
    victim.finish();
    assert.equal(p.rebuilding, null);
    assert.deepEqual(said.adopted, [after1], "the rebuilt state");
    assert.equal(p.local.seq, 2, "the held action follows on from the head");
    assert.equal(victim.hash().hash, h2);
    assert.equal(said.resync, 0, "no gap, no resync");
    assert.equal(p.acts.length, 2, "the log is whole");
  } finally {
    victim.sliceMs = SLICE_MS;
  }
});

test("the pitch sends an oversized 1.9 head in transfer form and keeps its canonical snapshot", (t) => {
  const action = { type: "throw" };
  const snap = JSON.stringify({ text: "é".repeat(32 * 1024) });
  // This head is under the cap in JS code units, and over it on the wire.
  assert.ok(snap.length < 64 * 1024);
  const transfer = "transfer snapshot";
  const engine = {
    has: t.mock.fn((key) => key === "snapshotTransfer"),
    snapshotTransfer: t.mock.fn(() => transfer),
    need: () => ({ kind: "over" }),
  };
  const { p } = pitchOn();
  p.game.engine = engine;
  p.room.act = t.mock.fn();
  p.room.limits = { snapBytes: 64 * 1024 };
  p.local.n = 1;

  p.onAction(action, snap, "h1");
  assert.deepEqual(engine.snapshotTransfer.mock.calls[0].arguments, [snap]);
  assert.deepEqual(p.room.act.mock.calls[0].arguments, [
    { n: 1, seq: 1, a: action, h: "h1", snap: transfer, over: true },
  ]);
  assert.equal(p.overSnap, snap);

  p.onAction(action, "ordinary head", "h2");
  assert.equal(p.room.act.mock.calls[1].arguments[0].snap, "ordinary head");
  assert.equal(engine.snapshotTransfer.mock.callCount(), 1);

  engine.has = () => false;
  p.onAction(action, snap, "h3");
  assert.equal(p.room.act.mock.calls[2].arguments[0].snap, snap);
  assert.equal(engine.snapshotTransfer.mock.callCount(), 1);
});
