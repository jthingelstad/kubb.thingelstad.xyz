// The pitch record (Throwing Wood 3.0; PROTOCOL.md "The pitch record"): the object reads
// the api's record when a pitch opens and hands it to the core as a `record` event. A 3.0
// pitch's name, scene and who can join are written into the lobby by the pitch and held
// there; its PIN is the record's; a faded pitch turns joins away; a Quick Pitch ends 24
// hours after the last person leaves; and the game's options are the host's on every
// pitch. A 2.0 host's setAccess is still taken, and a pitch with no record is as before.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Harness, act, id, start } from "./harness.mjs";
import {
  LIMITS,
  cleanRecord,
  gameChanged,
  recordLobby,
  recordProblem,
  step,
} from "../../backend/pitch-server/core.mjs";
import { createHash } from "node:crypto";

// as the api makes it (backend/api/social.mjs pinHashOf)
const pinHashOf = (code, salt, pin) =>
  createHash("sha256")
    .update(`throwing-wood pin ${code} ${salt} ${pin}`)
    .digest("hex");

const DAY = 24 * 3600 * 1000;
const NAME = "Acorn Commons";
const SALT = "AbCdEfGhIjKlMnOpQrStUvWxYz012345";
const r3 = (extra = {}) => ({ rev: 3, ...extra });

const fixed = (extra = {}) => ({
  name: NAME,
  scene: "beach",
  open: false,
  fixed: true,
  quick: false,
  tag: null,
  opened: null,
  faded: false,
  pin: null,
  ...extra,
});

function read(h, record, dt = 0) {
  h.now += dt;
  const r = step(h.state, { type: "record", record, now: h.now });
  h.apply(r.effects);
  return r.effects;
}

const errorOf = (h, conn) => h.take(conn).findLast((f) => f.t === "error");

test("cleanRecord takes only what it knows", () => {
  assert.equal(cleanRecord(null), null);
  assert.equal(cleanRecord("x"), null);
  const r = cleanRecord({
    ...fixed(),
    pin: { salt: "short", hash: "z" },
    opened: 1.5,
    extra: 1,
  });
  assert.deepEqual(r, { ...fixed(), pin: null });
  assert.deepEqual(cleanRecord({ name: 3, open: "yes" }), {
    name: null,
    scene: null,
    open: null,
    fixed: false,
    quick: false,
    tag: null,
    opened: null,
    faded: false,
    pin: null,
  });
});

test("a lasting pitch's tag (engine 3.0.2): written once into the lobby as pitchTag, and kept", () => {
  const TAG = "#K7QM3RXT";
  // only the one form; a Quick Pitch's too (server 31)
  assert.equal(cleanRecord(fixed({ tag: TAG })).tag, TAG);
  for (const bad of ["K7QM3RXT", "#k7qm3rxt", "#K7QM3RXO", 7])
    assert.equal(cleanRecord(fixed({ tag: bad })).tag, null);
  assert.equal(cleanRecord(fixed({ tag: TAG, quick: true })).tag, TAG);
  const h = new Harness();
  read(h, fixed({ tag: TAG }));
  const base = h.join("a", "anna", r3()).doc;
  assert.equal(base.pitchTag, TAG);
  // a lobby written before tags takes it at the next join
  const before = { ...base };
  delete before.pitchTag;
  assert.equal(
    recordLobby(before, cleanRecord(fixed({ tag: TAG }))).pitchTag,
    TAG,
  );
  assert.equal(
    recordProblem(cleanRecord(fixed({ tag: TAG })), before, before),
    null,
  );
  // once there, a write that drops or changes it is refused
  const rec = cleanRecord(fixed({ tag: TAG }));
  assert.equal(
    recordProblem(rec, base, { ...base, pitchTag: "#22222222" }),
    "tag",
  );
  assert.equal(recordProblem(rec, base, before), "tag");
  assert.equal(recordProblem(rec, base, base), null);
  // no tag on the record: none written
  assert.equal("pitchTag" in recordLobby(null, cleanRecord(fixed())), false);
});

test("a 3.0 pitch's lobby is written by the pitch from its record, at the first join", () => {
  const h = new Harness();
  const effects = read(h, fixed());
  assert.equal(
    effects.some((e) => e.kind === "persist"),
    false,
    "a pitch nobody has played stays fresh",
  );
  const j = h.join("a", "anna", r3());
  assert.equal(j.v, 1);
  assert.equal(j.by, null);
  assert.deepEqual(j.doc, recordLobby(null, cleanRecord(fixed())));
  assert.equal(j.doc.settings.scene, "beach");
  assert.equal(j.doc.pitchName, NAME);
  assert.equal(j.doc.open, false);
  // kept with the pitch, and read back after a sleep
  assert.deepEqual(h.store.pitch.record, cleanRecord(fixed()));
  h.wake();
  assert.deepEqual(h.state.record, cleanRecord(fixed()));
  // nothing written again for the next player
  assert.equal(h.join("b", "bert", r3()).v, 1);
});

test("a document from before keeps its teams, options and who can join, and takes the scene and name", () => {
  const doc = {
    v: 1,
    teams: { A: ["x"], B: [] },
    options: { opening: "on" },
    settings: { computer: "pro", scene: "day" },
    open: true,
  };
  assert.equal(
    recordLobby({ ...doc, open: undefined }, cleanRecord(fixed())).open,
    false,
  );
  const out = recordLobby(doc, cleanRecord(fixed()));
  assert.deepEqual(out, {
    ...doc,
    settings: { computer: "pro", scene: "beach" },
    pitchName: NAME,
  });
  assert.equal(recordLobby(out, cleanRecord(fixed())), null);
  // open is left alone when the record does not say
  assert.equal(
    recordLobby({ ...out, open: true }, cleanRecord(fixed({ open: null }))),
    null,
  );
});

test("the scene and the name stay the record's; who can join too, but a 2.0 host's setAccess", () => {
  const h = new Harness();
  read(h, fixed());
  const base = h.join("a", "anna", r3()).doc;
  h.join("b", "bert"); // a 2.0 app, revision 2
  for (const doc of [
    { ...base, settings: { scene: "night" } },
    { ...base, settings: {} },
    { ...base, pitchName: "Acorn Field" },
    { ...base, open: true },
  ]) {
    h.send("a", { t: "set", id: "w", base: 1, doc });
    const f = errorOf(h, "a");
    assert.equal(f?.code, "fixed", JSON.stringify(doc));
  }
  assert.equal(h.state.doc.v, 1);
  // anna (3.0) hosts; the record's open is false. A 2.0 host's setAccess: pass the host
  h.close("a");
  h.tick(LIMITS.hostGraceMs);
  assert.equal(h.state.host, id("bert"));
  h.take("b");
  h.send("b", { t: "set", id: "w", base: 1, doc: { ...base, open: true } });
  const opened = h.take("b").at(-1);
  assert.equal(opened.t, "ok", JSON.stringify(opened));
  // a 3.0 write that keeps the document's open is taken; the record is unchanged
  h.join("a", "anna", r3());
  h.send("a", {
    t: "set",
    id: "w",
    base: 2,
    doc: { ...base, open: true, teams: { A: [id("anna")], B: [] } },
  });
  const kept = h.take("a").at(-1);
  assert.equal(kept.t, "ok", JSON.stringify(kept));
  assert.equal(h.state.record.open, false);
});

test("a 3.0 pitch's PIN is its record's: asked of the first player too, never changed by a frame", () => {
  const h = new Harness({ options: { pin: true } });
  const pin = { salt: SALT, hash: pinHashOf(h.code, SALT, "0427") };
  read(h, fixed({ pin }));
  h.send("a", { t: "join", member: id("anna"), rev: 3 });
  const f = errorOf(h, "a");
  assert.equal(f.code, "pin");
  assert.equal(f.why, "needed");
  assert.equal(f.pitch.name, NAME, "the welcome card names the record's pitch");
  assert.equal(f.pitch.scene, "beach");
  assert.equal(h.join("a", "anna", r3({ pin: "0427" })).t, "joined");
  h.send("a", { t: "pin", pin: null });
  assert.equal(errorOf(h, "a").code, "fixed");
  assert.deepEqual(h.state.pin, pin);
  // a 2.0 app cannot give it
  h.send("b", { t: "join", member: id("bert"), rev: 2 });
  assert.equal(errorOf(h, "b").code, "update");
});

test("a faded pitch turns every join away: `faded` with its name and scene, `no-pitch` for 2.0", () => {
  const h = new Harness();
  read(h, fixed({ faded: true }));
  h.send("a", { t: "join", member: id("anna"), rev: 3 });
  const f = errorOf(h, "a");
  assert.equal(f.code, "faded");
  assert.deepEqual(f.pitch, { name: NAME, scene: "beach" });
  h.send("b", { t: "join", member: id("bert"), rev: 2 });
  assert.equal(errorOf(h, "b").code, "no-pitch");
  assert.equal(h.state.members.size, 0);
});

test("a Quick Pitch: ends 24 hours after the last person leaves, then has faded", () => {
  const h = new Harness();
  const quick = fixed({ quick: true });
  read(h, quick);
  assert.equal(h.join("a", "anna", r3()).t, "joined");
  h.close("a");
  h.tick(LIMITS.quickIdleMs - 1000);
  assert.equal(h.wiped, 0);
  h.tick(1000);
  assert.equal(h.wiped, 1, "wiped after a day, not 30");
  assert.equal(h.state.fresh, true);
  // the api remembers it was opened: the link says it has faded
  read(h, { ...quick, opened: 1 });
  h.send("b", { t: "join", member: id("bert"), rev: 3 });
  assert.equal(errorOf(h, "b").code, "faded");
});

test("a Quick Pitch nobody has opened yet opens, even where unknown codes are refused", () => {
  const h = new Harness({ options: { unknownPitch: "refuse" } });
  read(h, fixed({ quick: true }));
  assert.equal(h.join("a", "anna", r3()).t, "joined");
  const plain = new Harness({ options: { unknownPitch: "refuse" } });
  plain.send("a", { t: "join", member: id("anna"), rev: 3 });
  assert.equal(errorOf(plain, "a").code, "no-pitch");
});

test("a place from before 3.0 only fades: its lobby, PIN and scene stay its own", () => {
  const h = new Harness({ options: { pin: true } });
  read(h, fixed({ fixed: false, open: null }));
  const j = h.join("a", "anna", r3());
  assert.equal(j.doc, null, "nothing written");
  h.send("a", {
    t: "set",
    id: "w",
    base: 0,
    doc: { settings: { scene: "night" } },
  });
  assert.equal(h.take("a").at(-1).t, "ok");
  h.send("a", { t: "pin", pin: "1234" });
  assert.equal(h.take("a").at(-1).t, "pin");
  read(h, fixed({ fixed: false, faded: true }));
  h.send("b", { t: "join", member: id("bert"), rev: 3 });
  assert.equal(errorOf(h, "b").code, "faded");
});

test("the game's options are the host's on every pitch: another player's write changing one is refused", () => {
  const h = new Harness();
  h.join("a", "anna", r3());
  h.join("b", "bert", r3());
  const base = {
    v: 1,
    teams: { A: [id("anna")], B: ["cpu:1"] },
    computers: { "cpu:1": { level: "club" } },
    options: { opening: "off", raising: "auto" },
    settings: { computer: "club", togo: "on", scene: "day" },
    series: { of: 3, games: [] },
    open: false,
  };
  h.send("a", { t: "set", id: "w", base: 0, doc: base });
  assert.equal(h.take("a").at(-1).t, "ok");
  h.take("b");
  for (const doc of [
    { ...base, options: { ...base.options, opening: "on" } },
    { ...base, settings: { ...base.settings, togo: "off" } },
    { ...base, settings: { ...base.settings, scene: "night" } },
    { ...base, computers: { "cpu:1": { level: "pro" } } },
    { ...base, teams: { A: [id("anna"), "cpu:1"], B: [] } },
    { ...base, series: { of: 5, games: [] } },
  ]) {
    h.send("b", { t: "set", id: "w", base: 1, doc });
    const f = errorOf(h, "b");
    assert.equal(f?.code, "not-host", JSON.stringify(doc));
  }
  // their own seat, and a key an engine adds or drops, are anyone's
  h.send("b", {
    t: "set",
    id: "w",
    base: 1,
    doc: {
      ...base,
      teams: { A: [id("anna"), id("bert")], B: ["cpu:1"] },
      options: { ...base.options, wind: "off" },
      settings: { computer: "club" },
    },
  });
  assert.equal(h.take("b").at(-1).t, "ok");
  // the host changes them
  h.send("a", {
    t: "set",
    id: "w",
    base: 2,
    doc: { ...base, options: { ...base.options, opening: "on" } },
  });
  assert.equal(h.take("a").at(-1).t, "ok");
});

test("a write on an older version is answered `no`, not `not-host` or `fixed`, so it retries", () => {
  const h = new Harness();
  read(h, fixed());
  const doc = h.join("a", "anna", r3()).doc;
  h.join("b", "bert", r3());
  // the host changes an option (v 2)
  h.send("a", {
    t: "set",
    id: "w",
    base: 1,
    doc: { ...doc, options: { opening: "on" } },
  });
  assert.equal(h.take("a").at(-1).t, "ok");
  h.take("b");
  // bert's seat, written on v 1 with the old option
  h.send("b", {
    t: "set",
    id: "s",
    base: 1,
    doc: {
      ...doc,
      options: { opening: "off" },
      teams: { A: [id("bert")], B: [] },
    },
  });
  const f = h.take("b").at(-1);
  assert.equal(f.t, "no");
  assert.equal(f.v, 2);
  // a 3.0 write on an older version whose open differs is `no` too
  h.send("b", { t: "set", id: "s", base: 1, doc: { ...doc, open: true } });
  assert.equal(h.take("b").at(-1).t, "no");
});

test("gameChanged and recordProblem, directly", () => {
  assert.equal(gameChanged(null, { options: { a: 1 } }), false);
  assert.equal(gameChanged({ options: {} }, { options: { a: 1 } }), false);
  assert.equal(gameChanged({ options: { a: 1 } }, { options: {} }), false);
  assert.equal(gameChanged({ options: { a: 1 } }, { options: { a: 2 } }), true);
  const rec = cleanRecord(fixed());
  const ok = recordLobby(null, rec);
  assert.equal(recordProblem(rec, ok, ok), null);
  assert.equal(recordProblem(rec, ok, { ...ok, open: true }), "open");
  assert.equal(recordProblem(rec, ok, { ...ok, open: true }, 2), null);
  assert.equal(
    recordProblem(rec, { ...ok, open: true }, { ...ok, open: true }),
    null,
  );
  assert.equal(recordProblem(rec, ok, null), "doc");
});

test("a 3.0 pitch with no name keeps none (server 31): nobody names it in the lobby", () => {
  const rec = cleanRecord(fixed({ name: null }));
  assert.equal(rec.name, null);
  const doc = recordLobby(null, rec);
  assert.equal("pitchName" in doc, false);
  // a write that leaves it unnamed is taken; one that names it is refused
  assert.equal(recordProblem(rec, doc, { ...doc }), null);
  assert.equal(
    recordProblem(rec, doc, { ...doc, pitchName: "Anything" }),
    "name",
  );
  // a made name is still taken, for the 3.0 iPhone builds that spun one (build 696)
  assert.equal(
    recordProblem(rec, doc, { ...doc, pitchName: "Acorn Field" }),
    null,
  );
  // a lobby holding an older name has it taken out at the next join
  const old = { ...doc, pitchName: "Robin Commons" };
  assert.equal("pitchName" in recordLobby(old, rec), false);
  // a named pitch keeps its own
  const named = cleanRecord(fixed({ name: "Back Yard Kubb" }));
  assert.equal(recordProblem(named, doc, { ...doc }), "name");
  assert.equal(
    recordProblem(named, doc, { ...doc, pitchName: "Back Yard Kubb" }),
    null,
  );
});

test("the owner changes the scene (server 32): a read with players on writes it into the lobby", () => {
  const h = new Harness();
  read(h, fixed());
  const doc = h.join("a", "anna", r3()).doc;
  h.join("b", "bert", r3());
  h.take("a");
  h.take("b");
  // anna, the owner, changed it through the api and asks the pitch to read again
  h.send("a", { t: "record" });
  assert.equal(h.recordReads, 1);
  assert.deepEqual(h.take("a"), []);
  read(h, fixed({ scene: "snow" }), 10);
  assert.equal(h.state.doc.v, 2);
  assert.equal(h.state.doc.by, null);
  assert.deepEqual(h.state.doc.value, {
    ...doc,
    settings: { ...doc.settings, scene: "snow" },
  });
  for (const conn of ["a", "b"]) {
    const f = h.take(conn).findLast((x) => x.t === "doc");
    assert.equal(f.v, 2);
    assert.equal(f.by, null);
    assert.equal(f.doc.settings.scene, "snow");
  }
  // the old scene is now refused, the new one held
  h.send("a", {
    t: "set",
    id: "w",
    base: 2,
    doc: { ...doc, settings: { scene: "beach" } },
  });
  assert.equal(errorOf(h, "a")?.code, "fixed");
  // the same record again writes nothing
  read(h, fixed({ scene: "snow" }), 10);
  assert.equal(h.state.doc.v, 2);
});

test("a `record` frame: revision 3 players only, within the pitch's budget", () => {
  const h = new Harness();
  read(h, fixed());
  h.join("a", "anna", r3());
  h.join("b", "bert"); // revision 2
  h.send("b", { t: "record" });
  assert.equal(errorOf(h, "b")?.code, "bad-message");
  h.send("w", { t: "join", member: id("wren"), role: "observer", rev: 3 });
  h.take("w");
  h.send("w", { t: "record" });
  assert.equal(errorOf(h, "w")?.code, "observer");
  assert.equal(h.recordReads, 0);
  for (let i = 0; i < LIMITS.recordReadsBurst; i++)
    h.send("a", { t: "record" }, { dt: 100 });
  assert.equal(h.recordReads, LIMITS.recordReadsBurst);
  h.send("a", { t: "record" }, { dt: 100 });
  assert.equal(errorOf(h, "a")?.code, "rate");
  assert.equal(h.recordReads, LIMITS.recordReadsBurst);
  // the budget fills again
  h.send("a", { t: "record" }, { dt: 3600_000 / LIMITS.recordReadsPerHour });
  assert.equal(h.recordReads, LIMITS.recordReadsBurst + 1);
  // a house pitch has no record to read
  const house = new Harness({
    code: "kubbhaus2cub",
    options: { house: "club" },
  });
  house.join("a", "anna", r3());
  house.send("a", { t: "record" });
  assert.equal(house.recordReads, 0);
});

test("a match being played keeps its scene; the lobby takes the new one when it is over", () => {
  const h = new Harness();
  read(h, fixed());
  const doc = h.join("a", "anna", r3()).doc;
  h.join("b", "bert", r3());
  const playing = { ...doc, started: true, n: 1 };
  h.send("a", start(1, 1, { doc: playing }));
  const started = h.take("a").at(-1);
  assert.equal(started.t, "ok", JSON.stringify(started));
  read(h, fixed({ scene: "mars" }), 10);
  // nothing written while it runs
  assert.equal(h.state.doc.v, 2);
  assert.equal(h.state.doc.value.settings.scene, "beach");
  // the host's write during the match keeps the document's scene: taken, not `fixed`
  h.take("a");
  h.send("a", {
    t: "set",
    id: "w",
    base: 2,
    doc: { ...playing, options: { opening: "on" } },
  });
  const during = h.take("a").at(-1);
  assert.equal(during.t, "ok", JSON.stringify(during));
  // a third scene is still refused
  h.send("a", {
    t: "set",
    id: "w2",
    base: 3,
    doc: { ...playing, settings: { scene: "neon" } },
  });
  assert.equal(errorOf(h, "a")?.code, "fixed");
  // the match ends: the lobby takes the record's scene, by the pitch
  h.send("a", act(1, { over: true }));
  assert.equal(h.state.doc.v, 4);
  assert.equal(h.state.doc.by, null);
  assert.equal(h.state.doc.value.settings.scene, "mars");
  assert.equal(
    h.take("b").findLast((f) => f.t === "doc")?.doc.settings.scene,
    "mars",
  );
});

test("a match over on a 3.0 pitch reads the record again, with players on (server 32)", () => {
  const h = new Harness();
  read(h, fixed());
  const doc = h.join("a", "anna", r3()).doc;
  h.join("b", "bert", r3());
  h.send("a", start(1, 1, { doc: { ...doc, started: true, n: 1 } }));
  assert.equal(h.take("a").at(-1).t, "ok");
  assert.equal(h.recordReads, 0);
  // the owner changed the scene from the card: nobody on asked
  h.send("a", act(1, { over: true }));
  assert.equal(h.recordReads, 1);
  read(h, fixed({ scene: "snow" }), 10);
  assert.equal(h.state.doc.value.settings.scene, "snow");
  assert.equal(
    h.take("b").findLast((f) => f.t === "doc")?.doc.settings.scene,
    "snow",
  );
});

test("recordProblem (server 32): a write may keep the document's scene, never a third", () => {
  const rec = cleanRecord(fixed({ scene: "snow" }));
  const old = recordLobby(null, cleanRecord(fixed()));
  assert.equal(recordProblem(rec, old, old), null);
  assert.equal(
    recordProblem(rec, old, { ...old, settings: { scene: "snow" } }),
    null,
  );
  assert.equal(
    recordProblem(rec, old, { ...old, settings: { scene: "neon" } }),
    "scene",
  );
  assert.equal(recordProblem(rec, old, { ...old, settings: {} }), "scene");
  // before the lobby is written there is no scene to keep
  assert.equal(recordProblem(rec, null, { ...old, settings: {} }), "scene");
});
