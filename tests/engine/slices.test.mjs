// Sliced throws in the page's own engine host (engine 1.7.0, its docs/SESSION.md "Sliced
// throws"; docs/CLIENT.md "Sliced throws"): src/engine/index.js's sliced calls, advance
// and finish, against the same calls made whole. Slicing changes when a throw is computed,
// never what: a match played with every release, every applied action, the computer's
// skipped turn, a rebuild and a replay's steps sliced ends every action on the hash the
// unsliced match does, and what is drawn mid-flight is the finished throw's. An engine
// without `slices` (1.5 and 1.4, carried for the iPhone builds people have) takes the old path:
// no call it is sent carries `slice`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Engine, SLICE_MS } from "../../src/engine/index.js";
import { bundleLua, carriedEngines } from "../../tools/lua-bundle.mjs";
import "../net/room-engine.mjs";
import { ENGINE, lineup, matchOptions, announce } from "../../src/net/lobby.js";

const START = { year: 2026, month: 11, day: 28, hour: 12, min: 0 };
const newest = () => Engine.create({ sources: bundleLua() });
const engineOf = async (mm) => {
  const c = carriedEngines().find((e) => e.mm === mm);
  return c ? Engine.create({ sources: bundleLua(c.dir) }) : null;
};

// A computer against computer match, frame by frame as the page's loop feeds it. With
// `sliced`, each release (and the computer's raises and punishment kubbs, which come as
// actions with their need) goes through Engine.sliced and is advanced a frame at a time,
// `budget` ms a slice (0: one step a slice), while the picture is probed as a client
// draws it: never past `computed`. Returns the actions with the hash after each.
function playFrames(e, { sliced, budget = SLICE_MS, seed = 7, maxTurns = 4 }) {
  e.newMatch({ seed, cpu: "both", start: START, maxTurns });
  const out = [];
  const stats = { inFlight: 0, probes: 0, held: 0, checked: 0 };
  for (let f = 0; f < 200000; f++) {
    const n = e.need();
    if (n.kind === "over") break;
    let full = null;
    const r = e.frame({ dt: 1 / 60 }, sliced ? (x) => (full = x) : null);
    if (!(r.event === "release" && r.action)) continue;
    if (r.inFlight) {
      stats.inFlight += 1;
      const shown = [];
      let t = 0;
      while (!full) {
        e.advance(budget);
        if (full) break;
        const s = e.showAt(t);
        stats.probes += 1;
        if (s.pending) continue;
        assert.equal(s.provisional, true);
        assert.equal(s.done, false);
        assert.ok(t <= s.computed + 1e-9 || s.held, "past computed is held");
        if (s.held) stats.held += 1;
        else shown.push({ t, items: s.items });
        t = Math.min(t + 1 / 60, s.computed);
      }
      assert.deepEqual(full.action, r.action, "the release's own action");
      assert.ok(full.recording, "the finished answer has the recording");
      assert.equal(full.flight?.done, true);
      // what was drawn mid-flight is the finished throw's, piece for piece
      for (const { t: at, items } of shown.slice(-3)) {
        assert.deepEqual(e.showAt(at).items, items, `pieces at ${at}`);
        stats.checked += 1;
      }
    }
    out.push({ type: r.action.type, hash: e.hash().hash, action: r.action });
  }
  return { out, stats };
}

test("a sliced computer match ends every action on the unsliced hash", async () => {
  const e = await newest();
  if (!e.has("slices")) return; // the newest carried engine is older than 1.7.0
  const whole = playFrames(e, { sliced: false });
  const four = playFrames(e, { sliced: true });
  const one = playFrames(e, { sliced: true, budget: 0 });
  assert.ok(whole.out.length >= 8, `${whole.out.length} actions`);
  assert.deepEqual(
    four.out.map((a) => a.hash),
    whole.out.map((a) => a.hash),
  );
  assert.deepEqual(
    one.out.map((a) => a.hash),
    whole.out.map((a) => a.hash),
  );
  assert.ok(one.stats.inFlight > 0, "a release went in flight");
  assert.ok(one.stats.checked > 0, "pieces drawn mid-flight were checked");
  assert.equal(e.job, null);
});

// A pitch's match: each action another member sent applied with the live check, sliced,
// then the whole match made again from its log, sliced.
test("applyFrom and rebuild sliced give the unsliced hashes", async () => {
  const src = await newest();
  if (!src.has("slices")) return;
  const me = announce([ENGINE]);
  const members = [
    { id: "anna", connected: true, me },
    { id: "bo", connected: true, me },
  ];
  const doc = { v: 1, teams: { A: ["anna"], B: ["bo"] } };
  const opts = {
    ...matchOptions(
      doc,
      lineup(doc, members),
      { seed: 5, start: START },
      ENGINE,
    ),
    cpu: "both",
    maxTurns: 4,
  };
  src.newMatch(opts);
  const snap = src.snapshot();
  const h0 = src.hash().hash;
  const log = [];
  for (let f = 0; f < 200000 && src.need().kind !== "over"; f++) {
    const r = src.frame({ dt: 1 / 60 });
    if (r.action) log.push({ a: r.action, from: "anna", h: src.hash().hash });
  }
  assert.ok(log.length >= 4, `${log.length} actions`);

  const dst = await newest();
  dst.restore(snap);
  let flights = 0;
  for (const [i, x] of log.entries()) {
    let full = null;
    const r = dst.applyFrom(
      { a: x.a, from: x.from, ctx: { host: "anna" }, check: true },
      (y) => (full = y),
    );
    if (r.inFlight) {
      flights += 1;
      // incoming actions wait: one applied now is refused as in flight
      while (!full) dst.advance(0);
    } else full = r;
    assert.notEqual(full.ok, false, `action ${i + 1}: ${full.why}`);
    assert.equal(dst.hash().hash, x.h, `action ${i + 1}`);
  }
  assert.ok(flights > 0, "an applyFrom went in flight");

  const again = await newest();
  again.restore(snap);
  let done = null;
  const r = again.rebuild(
    {
      start: snap,
      h0,
      log,
      ctx: { host: ["anna"] },
      check: true,
      head: { h: log.at(-1).h },
    },
    (y) => (done = y),
  );
  if (r.inFlight) while (!done) again.advance(SLICE_MS);
  else done = r;
  assert.equal(done.ok, true, done.why);
  assert.equal(done.hash, log.at(-1).h);
});

test("an action made while a job is in flight finishes it first, in order", async () => {
  const e = await newest();
  if (!e.has("slices")) return;
  e.newMatch({ seed: 3, cpu: "both", start: START, maxTurns: 2 });
  const ref = await newest();
  ref.newMatch({ seed: 3, cpu: "both", start: START, maxTurns: 2 });
  let full = null;
  let r;
  for (let f = 0; f < 20000; f++) {
    r = e.frame({ dt: 1 / 60 }, (x) => (full = x));
    if (r.action) break;
  }
  let want;
  for (let f = 0; f < 20000; f++) {
    want = ref.frame({ dt: 1 / 60 });
    if (want.action) break;
  }
  if (!r.inFlight) return; // the throw fit in one slice: nothing to finish
  assert.equal(full, null);
  // a hash, a snapshot: the match whole, so the job is finished first
  assert.equal(e.hash().hash, ref.hash().hash);
  assert.ok(full?.recording, "done had the finished answer");
  assert.equal(e.job, null);
  // a new session drops a job, never completing it; a replacement the engine refuses
  // (a restore of a snapshot it cannot read) leaves the session and its job as they were
  e.sliceMs = 0; // one step a slice: the throw is surely in flight
  let dropped = 0;
  e.newMatch({ seed: 4, cpu: "both", start: START, maxTurns: 2 });
  for (let f = 0; f < 20000; f++) {
    r = e.frame({ dt: 1 / 60 }, (x) => (dropped = x));
    if (r.action) break;
  }
  assert.equal(r.inFlight, true);
  assert.throws(() => e.restore('{"v":1,"not":"a snapshot"}'), /restore/);
  assert.ok(e.job, "a refused restore keeps the job");
  e.finish();
  assert.ok(dropped?.recording, "and it completes as before");
  for (let f = 0; f < 20000; f++) {
    r = e.frame({ dt: 1 / 60 }, () => (dropped = true));
    if (r.action) break;
  }
  if (r.inFlight) {
    e.newMatch({ seed: 4, cpu: "both", start: START, maxTurns: 2 });
    assert.equal(e.job, null);
    assert.notEqual(dropped, true);
  }
});

test("a job a done starts while another is finished is finished too, before the call", async () => {
  const e = await newest();
  if (!e.has("slices")) return;
  e.sliceMs = 0;
  e.newMatch({ seed: 6, cpu: "both", start: START, maxTurns: 3 });
  const ref = await newest();
  ref.newMatch({ seed: 6, cpu: "both", start: START, maxTurns: 3 });
  // the first release's done goes straight on to the next release (as a replay's
  // NEXT THROW waiting on its throw goes on to the next throw)
  let landed = 0;
  const onward = () => {
    landed += 1;
    for (let f = 0; f < 20000; f++) {
      const r = e.frame(
        { dt: 1 / 60 },
        landed < 2 ? onward : () => (landed += 1),
      );
      if (r.action) return;
    }
  };
  let r;
  for (let f = 0; f < 20000; f++) {
    r = e.frame({ dt: 1 / 60 }, onward);
    if (r.action) break;
  }
  assert.equal(r.inFlight, true);
  // a call that needs the match whole meets no job, whatever the dones started
  const h = e.hash().hash;
  assert.equal(e.job, null);
  assert.equal(landed, 3, "three throws landed");
  for (let n = 0, f = 0; n < 3 && f < 60000; f++)
    if (ref.frame({ dt: 1 / 60 }).action) n += 1;
  assert.equal(h, ref.hash().hash);
});

for (const mm of ["1.5", "1.4"])
  test(`an engine without slices (${mm}) is called as it always was`, async () => {
    const old = await engineOf(mm);
    if (!old) return;
    assert.equal(old.has("slices"), false);
    const sent = [];
    const door = old._kubbCall;
    old._kubbCall = (m, a) => {
      sent.push([m, a]);
      return door(m, a);
    };
    const ref = await engineOf(mm);
    for (const e of [old, ref])
      e.newMatch({ seed: 7, cpu: "both", start: START, maxTurns: 2 });
    let done = 0;
    let n = 0;
    for (let f = 0; f < 50000 && n < 4; f++) {
      const r = old.frame({ dt: 1 / 60 }, () => (done += 1));
      const w = ref.frame({ dt: 1 / 60 });
      assert.equal(!!r.inFlight, false);
      if (r.action) {
        n += 1;
        assert.ok(r.recording || r.need, "the whole answer at the release");
        assert.equal(old.hash().hash, ref.hash().hash);
      }
      assert.equal(!!w.action, !!r.action);
    }
    assert.ok(n > 0);
    assert.equal(done, 0, "done is for a sliced call only");
    assert.equal(old.job, null);
    assert.ok(
      sent.every(([m, a]) => !/"slice"/.test(a ?? "") && m !== "advance"),
      "no call carried slice",
    );
  });
