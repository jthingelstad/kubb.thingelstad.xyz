// tools/list-backfill.mjs: the list index for pitches made before it (API.md "The list
// of pitches"), over the memory table: only lasting Open and Open nearby pitches, never
// one pulled up, nothing written on a dry run, the same rows when run again.
import assert from "node:assert/strict";
import { test } from "node:test";
import { memoryAccountsStore } from "../../backend/api/accounts-store.mjs";
import { backfillList } from "../../tools/list-backfill.mjs";

const T0 = Date.UTC(2026, 11, 11, 18, 0, 0);

async function* each(rows) {
  yield* rows;
}

test("list backfill: lasting Open and Open nearby pitches only, once", async () => {
  const store = memoryAccountsStore({ now: () => T0 });
  const place = (code, x) => ({
    pk: `pitch#${code}`,
    sk: "place",
    made: T0 - 1000,
    scene: "beach",
    maker: "a1",
    ...x,
  });
  const rows = [
    place("open1", { mode: "open", name: "Café", tag: "#ABCDEFGH", games: 4 }),
    place("near1", { mode: "nearby", area: "45:-94", listed: true }),
    place("inv1", { mode: "invite" }),
    place("quick1", { mode: "invite", quick: true }),
    place("gone1", { mode: "open", faded: T0 - 10 }),
    // a place from before 3.0, listed: Open nearby
    {
      pk: "pitch#old1",
      sk: "place",
      name: "Brave Kings",
      maker: "a2",
      listed: true,
      changed: T0 - 5000,
    },
    // not a place row
    { pk: "pitch#open1", sk: "player#a1", games: 2 },
  ];
  const dry = await backfillList({ rows: each(rows), store });
  assert.deepEqual(dry, { listed: 3, skipped: 3, failed: 0 });
  assert.deepEqual(await store.query("list#open"), []);
  const wrote = await backfillList({ rows: each(rows), store, write: true });
  assert.deepEqual(wrote, dry);
  const index = await store.query("list#open");
  assert.deepEqual(index.map((r) => r.sk).sort(), [
    "pitch#near1",
    "pitch#old1",
    "pitch#open1",
  ]);
  const open = index.find((r) => r.sk === "pitch#open1");
  assert.equal(open.name, "Café");
  assert.equal(open.fold, "cafe");
  assert.equal(open.tag, "#ABCDEFGH");
  assert.equal(open.games, 4);
  assert.equal(index.find((r) => r.sk === "pitch#old1").mode, "nearby");
  // again: the same rows
  await backfillList({ rows: each(rows), store, write: true });
  assert.equal((await store.query("list#open")).length, 3);
});
