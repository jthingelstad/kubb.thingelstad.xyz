// The PIN (Throwing Wood 2.1.2; PROTOCOL.md section 4c; the plan's "The PIN"): a lock,
// not a way in, like a meeting passcode. With the Worker's PITCH_PIN on (the core's
// `pin`), the host of a revision 3 connection sets four digits or clears them; the pitch
// keeps a salted hash only. Every new member's join, player or observer, carries the PIN;
// a missing or wrong one is refused `pin` and makes no member. A member already on the
// pitch is never asked again, and a change removes no one. Five wrong tries from one
// place wait ten minutes. A revision 2 join to a pitch with a PIN is refused `update`.
// House pitches refuse one. A revision 2 member (the App Store's 2.0 apps) gets byte for
// byte the frames it got before.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Harness, id } from "./harness.mjs";
import { LIMITS, OPTIONS } from "../../backend/pitch-server/core.mjs";
import {
  cleanEntry,
  listing,
  playing,
  report,
} from "../../backend/pitch-server/src/lobby.mjs";

const ON = { pin: true };
const r3 = (extra = {}) => ({ rev: 3, ...extra });

// anna hosts on 2.1.2 and sets the PIN
function locked(options = ON, pin = "4071") {
  const h = new Harness({ options });
  h.join("a", "anna", r3());
  h.send("a", { t: "pin", pin });
  return h;
}

test("off by default; the limits are five tries and ten minutes", () => {
  assert.equal(OPTIONS.pin, false);
  assert.equal(LIMITS.pinTries, 5);
  assert.equal(LIMITS.pinWaitMs, 10 * 60 * 1000);
});

test("the host sets it: revision 3 members are told, the pitch keeps only a salted hash", () => {
  const h = new Harness({ options: ON });
  h.join("a", "anna", r3());
  h.join("b", "bert", r3());
  h.join("c", "cara"); // a 2.0 app
  for (const k of ["a", "b", "c"]) h.take(k);
  const s = h.state.s;
  h.send("a", { t: "pin", pin: "4071" });
  const [toA] = h.take("a");
  const [toB] = h.take("b");
  assert.deepEqual(
    { ...toB, ts: 0 },
    { t: "pin", pin: true, by: id("anna"), ts: 0 },
  );
  assert.equal(toA.pin, true);
  assert.equal(h.take("c").length, 0, "a 2.0 app is told nothing");
  assert.equal(h.state.s, s, "unstamped: no one's s moves");
  // only a hash, salted, never the digits, in the store or any frame
  const kept = h.store.pitch.pin;
  assert.match(kept.hash, /^[0-9a-f]{64}$/);
  assert.equal(typeof kept.salt, "string");
  assert.doesNotMatch(JSON.stringify(h.store), /4071/);
  // a revision 3 join and resync say so; cleared, they do not
  const d = h.join("d", "dora", r3({ pin: "4071" }));
  assert.equal(d.pin, true);
  h.send("b", { t: "resync" });
  assert.equal(h.take("b").find((f) => f.t === "state").pin, true);
  h.send("a", { t: "pin", pin: null });
  assert.equal(h.take("b")[0].pin, false);
  assert.equal(h.store.pitch.pin, undefined);
  h.send("b", { t: "resync" }, { dt: 2000 });
  assert.equal("pin" in h.take("b").find((f) => f.t === "state"), false);
  assert.doesNotMatch(JSON.stringify([...h.inbox.values()]), /4071/);
});

test("only the host, only four digits, never a house pitch, nothing from revision 2 or while off", () => {
  const h = locked();
  h.join("b", "bert", r3({ pin: "4071" }));
  h.join("o", "olga", r3({ role: "observer", pin: "4071" }));
  for (const [conn, msg, code] of [
    ["b", { t: "pin", pin: "1111" }, "not-host"],
    ["o", { t: "pin", pin: "1111" }, "observer"],
    ["a", { t: "pin", pin: "123" }, "bad-message"],
    ["a", { t: "pin", pin: "12345" }, "bad-message"],
    ["a", { t: "pin", pin: 1234 }, "bad-message"],
    ["a", { t: "pin", pin: "12a4" }, "bad-message"],
    ["a", { t: "pin" }, "bad-message"],
  ]) {
    h.take(conn);
    h.send(conn, msg);
    assert.equal(h.take(conn).at(-1).code, code, JSON.stringify(msg));
  }
  // a revision 2 host, or the switch off: the unknown message it always was
  const old = new Harness({ options: ON });
  old.join("a", "anna");
  old.send("a", { t: "pin", pin: "1234" });
  const [e] = old.take("a");
  assert.equal(e.code, "bad-message");
  assert.equal(old.state.pin, null);
  const off = new Harness({});
  off.join("a", "anna", r3());
  off.send("a", { t: "pin", pin: "1234" });
  assert.equal(off.take("a")[0].code, "bad-message");
  // a house pitch
  const house = new Harness({
    options: { ...ON, house: "club" },
    code: "kubbhaus2cub",
  });
  house.join("a", "anna", r3());
  house.take("a");
  house.send("a", { t: "pin", pin: "1234" });
  assert.equal(house.take("a")[0].code, "house");
  assert.equal(house.state.pin, null);
});

test("a new member's join carries it: missing or wrong is refused pin, and no member is made", () => {
  const h = locked();
  h.take("a");
  const before = h.state.members.size;
  for (const [i, [extra, why]] of [
    [r3(), "needed"],
    [r3({ pin: "0000" }), "wrong"],
    [r3({ pin: 4071 }), "wrong"],
    [r3({ role: "observer" }), "needed"],
    [r3({ role: "observer", pin: "9999" }), "wrong"],
  ].entries()) {
    const e = h.join(`b${i}`, "bert", extra);
    assert.equal(e.t, "error");
    assert.equal(e.code, "pin");
    assert.equal(e.why, why);
    assert.equal(typeof e.message, "string");
    assert.equal(h.state.members.size, before);
  }
  assert.equal(h.take("a").length, 0, "nobody is told of a refused join");
  const ok = h.join("b9", "bert", r3({ pin: "4071" }));
  assert.equal(ok.t, "joined");
  const w = h.join("o", "olga", r3({ role: "observer", pin: "4071" }));
  assert.equal(w.t, "joined");
});

test("a member already on the pitch is never asked again; a change removes no one", () => {
  const h = new Harness({ options: ON });
  h.join("a", "anna", r3());
  h.join("b", "bert", r3());
  h.join("c", "cara"); // a 2.0 app, on before the PIN
  h.send("a", { t: "pin", pin: "4071" });
  // all three stay, and come back without it, the 2.0 app too
  assert.equal(h.state.members.size, 3);
  h.close("b");
  h.close("c");
  assert.equal(h.join("b2", "bert", r3()).t, "joined");
  assert.equal(h.join("c2", "cara").t, "joined");
  // a new PIN: nobody is taken off, and the old one no longer lets anyone new in
  h.send("a", { t: "pin", pin: "8888" });
  assert.equal(h.state.members.size, 3);
  assert.equal(h.join("d", "dora", r3({ pin: "4071" })).why, "wrong");
  assert.equal(h.join("d2", "dora", r3({ pin: "8888" })).t, "joined");
  // one who left is new again, and is asked
  h.send("b2", { t: "leave" });
  assert.equal(h.join("b3", "bert", r3()).why, "needed");
  // and after a sleep the PIN still holds
  h.wake({ dt: 1000 });
  assert.equal(h.join("e", "emil", r3({ pin: "4071" })).why, "wrong");
  assert.equal(h.join("e2", "emil", r3({ pin: "8888" })).t, "joined");
});

test("five wrong tries from a place wait ten minutes; another place does not", () => {
  const h = locked();
  const tryFrom = (conn, place, pin, dt = 0) => {
    h.from(conn, place);
    return h.join(conn, "mallory", r3({ pin }), { dt });
  };
  for (let i = 0; i < LIMITS.pinTries; i++)
    assert.equal(tryFrom(`m${i}`, "evil", "0000").why, "wrong");
  // now even the right PIN waits, and says how long
  const wait = tryFrom("m9", "evil", "4071");
  assert.equal(wait.why, "wait");
  assert.equal(wait.retry, LIMITS.pinWaitMs);
  // a join with no PIN at all waits too, and is no try
  assert.equal(tryFrom("m10", "evil", undefined).why, "wait");
  // another place is not held
  assert.equal(
    h.from("x", "home").join("x", "xena", r3({ pin: "4071" })).t,
    "joined",
  );
  // the wait survives a sleep (the pitch record keeps it)
  h.wake({ dt: 60_000 });
  assert.equal(tryFrom("m11", "evil", "4071").why, "wait");
  // ten minutes on, the right PIN gets in
  assert.equal(tryFrom("m12", "evil", "4071", LIMITS.pinWaitMs).t, "joined");
  // no PIN given is never counted as a try
  const g = locked();
  for (let i = 0; i < 10; i++) {
    g.from(`n${i}`, "phone");
    assert.equal(g.join(`n${i}`, "nils", r3()).why, "needed");
  }
  g.from("n", "phone");
  assert.equal(g.join("n", "nils", r3({ pin: "4071" })).t, "joined");
  // nor is a place's tries a place's name in any frame
  assert.doesNotMatch(JSON.stringify([...h.inbox.values()]), /evil/);
});

test("a revision 2 join to a pitch with a PIN is refused update; to one without, as before", () => {
  const h = locked();
  const e = h.join("c", "cara");
  assert.equal(e.code, "update");
  assert.equal(e.rev, 3);
  assert.equal(h.join("p", "otto", { role: "observer" }).code, "update");
  assert.equal(h.state.members.size, 1);
  // cleared, the 2.0 app joins
  h.send("a", { t: "pin", pin: null });
  assert.equal(h.join("c2", "cara").t, "joined");
  // with the switch off a PIN kept from before asks nothing
  const off = locked();
  off.state.opts = { ...off.state.opts, pin: false };
  assert.equal(off.join("c", "cara").t, "joined");
});

test("revision 2 members get byte for byte the same frames on a pitch with a PIN", () => {
  // cara (2.0) is on; anna (2.1.2) hosts; bert (2.1.2) and olga (watching) join later
  const play = (withPin) => {
    const h = new Harness({ options: ON });
    h.join("a", "anna", r3());
    h.join("c", "cara");
    if (withPin) h.send("a", { t: "pin", pin: "4071" });
    h.join("b", "bert", r3(withPin ? { pin: "4071" } : {}), { dt: 10 });
    if (withPin) h.join("x", "xavier", r3({ pin: "1234" })); // refused
    h.join(
      "o",
      "olga",
      r3({ role: "observer", ...(withPin ? { pin: "4071" } : {}) }),
    );
    if (withPin) h.send("a", { t: "pin", pin: "5555" }, { dt: 10 });
    else h.tick(10);
    h.send("c", { t: "resync" }, { dt: 10 });
    h.close("c", { dt: 10 });
    const back = h.join("c2", "cara", {}, { dt: 10 });
    h.send("c2", { t: "resync" }, { dt: 2000 });
    // the member key is random on every run: the rest is compared byte for byte
    return JSON.stringify([h.take("c"), { ...back, key: "" }, h.take("c2")]);
  };
  const plain = play(false);
  assert.equal(play(true), plain);
  assert.doesNotMatch(plain, /"pin"/);
});

test("the open games list keeps a pitch with a PIN, with pin: true on it alone", () => {
  // the core reports it
  const h = locked();
  h.send("a", { t: "open", open: { seats: 4, state: "waiting" } });
  h.tick(1000);
  const entry = h.listings.at(-1).entry;
  assert.equal(entry.pin, true);
  h.send("a", { t: "pin", pin: null });
  h.tick(2000);
  assert.equal("pin" in h.listings.at(-1).entry, false);
  // the list carries it on that entry, in games and Playing now's join and watch
  assert.equal(cleanEntry({ ...entry, pin: "yes" }), null);
  const now = entry.made + 1000;
  const store = new Map();
  report(store, { pitch: "k7mpq2rstwxy", entry, at: 1 }, now);
  report(
    store,
    { pitch: "m3nbv8cxzqrt", entry: { ...entry, pin: undefined }, at: 1 },
    now,
  );
  report(
    store,
    {
      pitch: "w4w4w4w4w4w4",
      entry: { ...entry, state: "playing", listed: false },
      at: 1,
    },
    now,
  );
  const rows = [...store.values()];
  const games = listing(rows, now);
  assert.deepEqual(
    games.map((g) => [g.pitch, g.pin]),
    [
      ["k7mpq2rstwxy", true],
      ["m3nbv8cxzqrt", undefined],
    ],
  );
  // an entry without a PIN is exactly the seven fields it always was
  assert.deepEqual(Object.keys(games[1]), [
    "pitch",
    "made",
    "age",
    "players",
    "watchers",
    "seats",
    "state",
  ]);
  const p = playing(rows, now, { playingNow: true });
  assert.equal(p.join.find((g) => g.pitch === "k7mpq2rstwxy").pin, true);
  assert.equal("pin" in p.join.find((g) => g.pitch === "m3nbv8cxzqrt"), false);
  assert.equal(p.watch[0].pin, true);
});

test("a refused join is told whose pitch it is: its name, scene and host, checked", () => {
  // what the Pin board's welcome card draws before the PIN ("Brave Birch's pitch has a
  // PIN"): nothing more than the link's own preview shows
  const h = new Harness({ options: ON });
  h.join("a", "anna", r3({ me: { name: "Brave Birch" } }));
  h.send("a", {
    t: "set",
    base: 0,
    doc: {
      teams: { A: [], B: [] },
      pitchName: "Acorn Commons",
      settings: { scene: "snow" },
    },
  });
  h.send("a", { t: "pin", pin: "4827" });
  const pitch = { name: "Acorn Commons", scene: "snow", host: "Brave Birch" };
  assert.deepEqual(h.join("b", "bert", r3()).pitch, pitch);
  assert.deepEqual(h.join("c", "bert", r3({ pin: "0000" })).pitch, pitch);
  // a name the game does not make, or none, is null; an unknown scene is the default
  const k = new Harness({ options: ON });
  k.join("a", "anna", r3({ me: { name: "Typed Name" } }));
  k.send("a", {
    t: "set",
    base: 0,
    doc: {
      teams: { A: [], B: [] },
      pitchName: "My Secret Club",
      settings: { scene: "moon" },
    },
  });
  k.send("a", { t: "pin", pin: "4827" });
  assert.deepEqual(k.join("b", "bert", r3()).pitch, {
    name: null,
    scene: "day",
    host: null,
  });
  // the wait carries it too
  const w = locked();
  for (let i = 0; i < LIMITS.pinTries; i++)
    w.from(`m${i}`, "evil").join(`m${i}`, "mallory", r3({ pin: "0000" }));
  const wait = w.from("m9", "evil").join("m9", "mallory", r3({ pin: "4071" }));
  assert.equal(wait.why, "wait");
  assert.deepEqual(wait.pitch, { name: null, scene: "day", host: null });
});

test("Playing now's rows carry the scene, never the host's city", () => {
  const h = new Harness({ options: { playingNow: true, cardCity: true } });
  h.join("a", "anna", r3());
  h.send("a", {
    t: "set",
    base: 0,
    doc: { teams: { A: [], B: [] }, settings: { scene: "snow" } },
  });
  h.send("a", { t: "open", open: { seats: 4, state: "waiting" } });
  h.tick(1000);
  const entry = h.listings.at(-1).entry;
  assert.equal(entry.scene, "snow");
  const now = entry.made + 1000;
  const store = new Map();
  report(store, { pitch: "k7mpq2rstwxy", entry, at: 1 }, now);
  // an entry from a pitch server before this one has no scene: the default
  report(
    store,
    { pitch: "m3nbv8cxzqrt", entry: { ...entry, scene: undefined }, at: 1 },
    now,
  );
  const rows = [...store.values()];
  const p = playing(rows, now, { playingNow: true });
  assert.deepEqual(p.join.map((g) => [g.pitch, g.scene]).sort(), [
    ["k7mpq2rstwxy", "snow"],
    ["m3nbv8cxzqrt", "day"],
  ]);
  assert.equal(cleanEntry({ ...entry, scene: "moon" }), null);
  // games stays the seven fields it always was
  assert.equal("scene" in listing(rows, now)[0], false);
  // no city anywhere on the list
  assert.doesNotMatch(JSON.stringify(p), /city|Uppsala/);
});
