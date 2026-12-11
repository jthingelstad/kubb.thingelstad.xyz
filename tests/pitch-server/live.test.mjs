// GET /live (server 33; PROTOCOL.md section 5 "live"): a lasting pitch (a 3.0 record, not
// a Quick Pitch) reports an entry while anyone is on it, open or not, carrying its tag,
// name, whether it is Open and the accounts playing there. GET /open never shows one
// that has no open game, and adds only `name` and `tag` to a lasting pitch's join and
// watch rows. 2.0's `games` stays byte for byte.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Harness } from "./harness.mjs";
import { step } from "../../backend/pitch-server/core.mjs";
import {
  cleanEntry,
  listing,
  live,
  playing,
  report,
} from "../../backend/pitch-server/src/lobby.mjs";

const TAG = "#K7QM3RXT";
const r3 = (extra = {}) => ({ rev: 3, ...extra });
const fixed = (extra = {}) => ({
  name: "Acorn Commons",
  scene: "beach",
  open: true,
  fixed: true,
  quick: false,
  tag: TAG,
  opened: null,
  faded: false,
  pin: null,
  ...extra,
});

function lasting(record = fixed(), options = {}) {
  const h = new Harness({ options });
  h.apply(step(h.state, { type: "record", record, now: h.now }).effects);
  return h;
}

const storeOf = () => {
  const m = new Map();
  return {
    m,
    get: (k) => m.get(k),
    set: (k, v) => m.set(k, v),
    delete: (k) => m.delete(k),
  };
};

test("a lasting pitch with someone on it is reported for /live alone", () => {
  const h = lasting();
  h.join("a", "anna", r3());
  const e = h.listings.at(-1).entry;
  assert.equal(e.players, 1);
  assert.equal(e.listed, false);
  assert.equal(e.only, true);
  assert.equal(e.scene, "beach");
  assert.deepEqual(e.rec, { tag: TAG, name: "Acorn Commons", open: true });
  assert.equal(e.state, "waiting");
  // nobody on: taken off
  h.close("a");
  assert.equal(h.listings.at(-1).entry, null);
});

test("a Quick Pitch and a pitch with no record report nothing without an open game", () => {
  const q = lasting(fixed({ quick: true }));
  q.join("a", "anna", r3());
  assert.equal(q.listings.at(-1)?.entry ?? null, null);
  const p = new Harness();
  p.join("a", "anna", r3());
  assert.equal(p.listings.at(-1)?.entry ?? null, null);
});

test("an open game on a lasting pitch is listed as before, and its rows carry name and tag", () => {
  const h = lasting(fixed(), { playingNow: true });
  h.join("a", "anna", r3());
  h.send("a", { t: "open", open: { seats: 4, state: "waiting" } });
  const e = h.listings.at(-1).entry;
  assert.equal(e.only, undefined);
  assert.equal(e.listed, undefined);
  const store = storeOf();
  const now = h.now;
  assert.equal(
    report(store, { pitch: "acrnacrn", entry: e, at: now }, now),
    true,
  );
  const rows = [...store.m.values()];
  assert.equal(listing(rows, now).length, 1);
  assert.deepEqual(Object.keys(listing(rows, now)[0]).sort(), [
    "age",
    "made",
    "pitch",
    "players",
    "seats",
    "state",
    "watchers",
  ]);
  const p = playing(rows, now, { playingNow: true });
  assert.equal(p.join[0].name, "Acorn Commons");
  assert.equal(p.join[0].tag, TAG);
  const l = live(rows, now);
  assert.equal(l.length, 1);
  assert.equal(l[0].open, true);
  assert.equal(l[0].tag, TAG);
  assert.equal(l[0].free, 3);
});

test("cleanEntry takes rec, accts and only, and refuses what is not one", () => {
  const base = { made: 1, players: 1, watchers: 0, seats: 4, state: "waiting" };
  const ok = cleanEntry({
    ...base,
    listed: false,
    only: true,
    rec: { tag: TAG, name: "Acorn Commons", open: false },
    accts: ["acct12345678"],
  });
  assert.deepEqual(ok.rec, { tag: TAG, name: "Acorn Commons", open: false });
  assert.deepEqual(ok.accts, ["acct12345678"]);
  assert.equal(ok.only, true);
  // a bad tag or name is dropped, a bad account list refuses the entry
  assert.deepEqual(cleanEntry({ ...base, rec: { tag: "x", name: 3 } }).rec, {
    tag: null,
    name: null,
    open: true,
  });
  assert.equal(cleanEntry({ ...base, accts: ["no"] }), null);
  assert.equal(cleanEntry({ ...base, accts: "acct12345678" }), null);
  assert.equal(cleanEntry({ ...base, only: "yes" }), null);
});

test("/live shows only-entries and houses that /open leaves out, never an empty pitch", () => {
  const store = storeOf();
  const now = 1_000_000;
  const base = {
    made: now,
    players: 2,
    watchers: 1,
    seats: 6,
    state: "playing",
  };
  report(
    store,
    {
      pitch: "hddnptch",
      entry: {
        ...base,
        listed: false,
        only: true,
        rec: { tag: TAG, name: null, open: false },
      },
      at: now,
    },
    now,
  );
  report(
    store,
    {
      pitch: "hsptchss",
      entry: { ...base, house: "beginner", listed: false },
      at: now,
    },
    now,
  );
  report(
    store,
    {
      pitch: "mptyptch",
      entry: { ...base, players: 0, watchers: 0, listed: false },
      at: now,
    },
    now,
  );
  const rows = [...store.m.values()];
  assert.equal(listing(rows, now).length, 0);
  const p = playing(rows, now, { playingNow: true });
  assert.equal(
    p.watch.some((r) => r.pitch === "hddnptch"),
    false,
  );
  const l = live(rows, now);
  assert.deepEqual(
    l.map((r) => r.pitch).sort(),
    ["hsptchss", "hddnptch"].sort(),
  );
  const hid = l.find((r) => r.pitch === "hddnptch");
  assert.equal(hid.open, false);
  assert.equal(hid.listed, false);
  assert.deepEqual(hid.accts, []);
});
