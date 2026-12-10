// The served badges the api counts (backend/api/badges.mjs, API.md "Badges"; the list is
// src/badges/badges-over.json): a count of pitches made and pitches played on; an event
// on its days in US Central time (a late evening on the last day is the next day in UTC
// and still counts); a first-N line taken once, atomically, never past N however many
// ask at once; Tester from the kept matches after a TestFlight build said so; and a level
// is never lowered. In memory and over DynamoDB on a fake.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  dynamoAccountsStore,
  memoryAccountsStore,
} from "../../backend/api/accounts-store.mjs";
import {
  SERVED,
  centralDay,
  createBadges,
  servedCount,
} from "../../backend/api/badges.mjs";
import { fakeDynamo } from "./fake-dynamo.mjs";

const T0 = Date.UTC(2026, 11, 10, 18, 0, 0);
const def = (id) => SERVED.find((d) => d.id === id);
const ID = (n) => `acct${String(n).padStart(12, "0")}`;

function setup(kind) {
  let t = T0;
  const now = () => t;
  const store =
    kind === "dynamo"
      ? dynamoAccountsStore({ client: fakeDynamo(), table: "accounts", now })
      : memoryAccountsStore({ now });
  const lines = [];
  const badges = createBadges({
    store,
    pitches: null,
    runBadges: async () => ({ ok: true, counts: [] }),
    now,
    log: (l) => lines.push(l),
  });
  const badge = (id, b) => store.get(`acct#${id}`, `badge#${b}`);
  return { store, badges, badge, lines, advance: (ms) => (t += ms) };
}

test("the event's day is the match's day in US Central time", () => {
  // July 11, 10 PM Central is July 12, 3 AM UTC: still the 11th
  assert.equal(centralDay(Date.UTC(2027, 6, 12, 3, 0)), "2027-07-11");
  assert.equal(centralDay(Date.UTC(2027, 6, 12, 4, 59)), "2027-07-11");
  assert.equal(centralDay(Date.UTC(2027, 6, 12, 5, 0)), "2027-07-12");
  // July 9 starts at midnight Central, 5 AM UTC (daylight time)
  assert.equal(centralDay(Date.UTC(2027, 6, 9, 4, 59)), "2027-07-08");
  assert.equal(centralDay(Date.UTC(2027, 6, 9, 5, 0)), "2027-07-09");
  const e = def("usNationals");
  const row = (t, scene = "tournament", n = 1) => ({
    sk: `match#device#${n}`,
    rec: { scene },
    at: Date.UTC(2027, 6, 20),
    t,
  });
  assert.equal(servedCount(e, [row(Date.UTC(2027, 6, 12, 3, 0))]), 1);
  assert.equal(servedCount(e, [row(Date.UTC(2027, 6, 12, 5, 30))]), 0);
  assert.equal(servedCount(e, [row(Date.UTC(2027, 6, 9, 4, 30))]), 0);
  assert.equal(servedCount(e, [row(Date.UTC(2027, 6, 10, 18), "day")]), 0);
  // a row without the match's time is judged by when it was kept
  assert.equal(
    servedCount(e, [
      {
        sk: "match#abc#1",
        rec: { scene: "tournament" },
        at: Date.UTC(2027, 6, 10, 18),
      },
    ]),
    1,
  );
});

test("pitches made and pitches played on are counted from the account's rows", () => {
  const rows = [
    { sk: "made#aaaaaaaaaa" },
    { sk: "made#bbbbbbbbbb" },
    { sk: "played#aaaaaaaaaa" },
    { sk: "match#aaaaaaaaaa#0001", rec: { pitch: "aaaaaaaaaa" } },
    { sk: "match#cccccccccc#0001", rec: { pitch: "cccccccccc" } },
    { sk: "match#device#x", rec: { pitch: "dddddddddd" } },
  ];
  assert.equal(servedCount(def("pitchMaker"), rows), 2);
  assert.equal(servedCount(def("pitchHopper"), rows), 2);
});

for (const kind of ["memory", "dynamo"]) {
  test(`${kind}: a count badge goes up a level and is never lowered`, async () => {
    const s = setup(kind);
    const id = ID(1);
    await s.store.put({ pk: `acct#${id}`, sk: "made#aaaaaaaaaa", at: T0 });
    await s.badges.settle(id);
    assert.equal((await s.badge(id, "pitchMaker")).level, "beginner");
    for (const c of "bcde")
      await s.store.put({
        pk: `acct#${id}`,
        sk: `made#${c.repeat(10)}`,
        at: T0,
      });
    await s.badges.settle(id);
    const club = await s.badge(id, "pitchMaker");
    assert.equal(club.level, "club");
    assert.equal(club.count, 5);
    // pitches gone (deleted), the level stays
    for (const c of "bcde")
      await s.store.del(`acct#${id}`, `made#${c.repeat(10)}`);
    await s.badges.settle(id);
    const kept = await s.badge(id, "pitchMaker");
    assert.equal(kept.level, "club");
    assert.equal(kept.count, 1);
    assert.ok(kept.earned.beginner && kept.earned.club);
    const sum = await s.store.get(`acct#${id}`, "badges");
    assert.deepEqual(sum.b.pitchMaker, [1, 2]);
  });

  test(`${kind}: the first N take one place each, never past N, however many ask at once`, async () => {
    const s = setup(kind);
    const n = def("firstHundred").first.n;
    const ids = Array.from({ length: n + 20 }, (_, i) => ID(i + 1));
    for (const id of ids)
      await s.store.put({ pk: `acct#${id}`, sk: "email", email: "x" });
    // every account settled twice at the same moment
    await Promise.all([...ids, ...ids].map((id) => s.badges.settle(id)));
    const won = [];
    for (const id of ids) if (await s.badge(id, "firstHundred")) won.push(id);
    assert.equal(won.length, n);
    assert.equal((await s.store.get("first#firstHundred", "line")).n, n);
    for (const id of won) {
      const b = await s.badge(id, "firstHundred");
      assert.equal(b.level, "one");
      assert.equal(b.count, 1);
    }
    // closed for good: a later account, and those too late, stay out
    const late = ID(999);
    await s.store.put({ pk: `acct#${late}`, sk: "email", email: "x" });
    await s.badges.settle(late);
    for (const id of [...ids, late]) await s.badges.settle(id);
    assert.equal(await s.badge(late, "firstHundred"), null);
    assert.equal((await s.store.get("first#firstHundred", "line")).n, n);
    assert.equal(s.lines.filter((l) => l.badges === "first-won").length, n);
  });

  test(`${kind}: a failed first-N write leaves nothing behind, and the next settle takes the place`, async () => {
    const s = setup(kind);
    const id = ID(1);
    await s.store.put({ pk: `acct#${id}`, sk: "email", email: "x" });
    let fail = true;
    const flaky = {
      ...s.store,
      async takePlace(args) {
        if (fail) throw new Error("ProvisionedThroughputExceededException");
        return s.store.takePlace(args);
      },
    };
    const badges = createBadges({
      store: flaky,
      pitches: null,
      runBadges: async () => ({ ok: true, counts: [] }),
    });
    await assert.rejects(badges.settle(id));
    assert.equal(await s.store.get(`acct#${id}`, "first#firstHundred"), null);
    assert.equal(await s.store.get("first#firstHundred", "line"), null);
    assert.equal(await s.badge(id, "firstHundred"), null);
    fail = false;
    await badges.settle(id);
    assert.equal((await s.badge(id, "firstHundred")).level, "one");
    assert.equal((await s.store.get("first#firstHundred", "line")).n, 1);
  });

  test(`${kind}: the first makers line takes only accounts that made a pitch`, async () => {
    const s = setup(kind);
    const a = ID(1);
    const b = ID(2);
    await s.store.put({ pk: `acct#${a}`, sk: "email", email: "x" });
    await s.store.put({ pk: `acct#${b}`, sk: "email", email: "x" });
    await s.store.put({ pk: `acct#${b}`, sk: "made#aaaaaaaaaa", at: T0 });
    await s.badges.settle(a);
    await s.badges.settle(b);
    assert.equal(await s.badge(a, "firstMakers"), null);
    assert.equal((await s.badge(b, "firstMakers")).level, "one");
    // a makes a pitch later: still in time, still one of the first
    await s.store.put({ pk: `acct#${a}`, sk: "made#bbbbbbbbbb", at: T0 });
    await s.badges.settle(a);
    assert.equal((await s.badge(a, "firstMakers")).level, "one");
    assert.equal((await s.store.get("first#firstMakers", "line")).n, 2);
  });

  test(`${kind}: Tester counts the matches kept after the build said so`, async () => {
    const s = setup(kind);
    const id = ID(1);
    const match = (n) =>
      s.store.put({
        pk: `acct#${id}`,
        sk: `match#device#${n}`,
        rec: {},
        at: T0 + n,
      });
    await match(1);
    s.advance(10);
    assert.equal(await s.badges.noteChannel(id, "testflight"), true);
    assert.equal(await s.badges.noteChannel(id, "testflight"), false);
    assert.equal(await s.badges.noteChannel(id, "appstore"), false);
    await s.badges.settle(id);
    assert.equal(await s.badge(id, "tester"), null);
    await match(20);
    await s.badges.settle(id);
    assert.equal((await s.badge(id, "tester")).level, "one");
  });

  test(`${kind}: the event badge counts a Tournament match on its days`, async () => {
    const s = setup(kind);
    const id = ID(1);
    await s.store.put({
      pk: `acct#${id}`,
      sk: "match#device#1",
      rec: { scene: "tournament" },
      at: Date.UTC(2027, 6, 12, 3, 5),
      t: Date.UTC(2027, 6, 12, 3, 0),
    });
    await s.badges.settle(id);
    const b = await s.badge(id, "usNationals");
    assert.equal(b.level, "one");
    const sum = await s.store.get(`acct#${id}`, "badges");
    assert.equal(sum.levels, 1);
  });
}
