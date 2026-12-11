// tools/tags-backfill.mjs: what before tags gets its tag, once (API.md "Tags").
import { test } from "node:test";
import assert from "node:assert/strict";
import { memoryAccountsStore } from "../../backend/api/accounts-store.mjs";
import { createTags, pitchTarget } from "../../backend/api/tags.mjs";
import { backfillTags, targetsOf } from "../../tools/tags-backfill.mjs";

const NOW = 1_800_000_000_000;
const S = NOW / 1000;
const ROWS = [
  { pk: "acct#a1", sk: "email" },
  { pk: "acct#a1", sk: "card" },
  { pk: "acct#a1", sk: "session#x", exp: S + 60 },
  { pk: "acct#a1", sk: "match#device#" + "f".repeat(32) },
  { pk: "acct#a2", sk: "email" },
  // records: a 3.0 pitch, an owned place from before 3.0, a Quick Pitch, an unowned place
  { pk: "pitch#AAAA", sk: "place", name: "Mighty Meadow", made: NOW - 5 },
  { pk: "pitch#BBBB", sk: "place", name: "Old Field", maker: "abc" },
  {
    pk: "pitch#CCCC",
    sk: "place",
    name: "Quick One",
    made: NOW - 5,
    quick: true,
  },
  { pk: "pitch#DDDD", sk: "place", name: "Nobody's" },
  // the pitches table: two games, the replay that repeats game 2, a shared match's
  // replay alone, and one past its time
  { pk: "pitch#AAAA", sk: "game#1", made: 7, n: 1, exp: S + 99 },
  { pk: "pitch#AAAA", sk: "game#2", made: 7, n: 2, exp: S + 99 },
  { pk: "pitch#AAAA", sk: "replay", made: 7, n: 2, exp: S + 99 },
  { pk: "pitch#SHAR", sk: "replay", made: 9, n: 1, exp: S + 99 },
  { pk: "pitch#OLD1", sk: "game#1", made: 3, n: 1, exp: S - 1 },
  { pk: "pitch#AAAA", sk: "state", exp: S + 99 },
];

async function* rows() {
  yield* ROWS;
}

const setup = () => {
  const store = memoryAccountsStore({ now: () => NOW });
  return { store, tags: createTags({ store, now: () => NOW }) };
};

test("targetsOf: what should carry a tag", () => {
  assert.deepEqual(
    ROWS.flatMap((r) => targetsOf(r, S)).map((t) => t.kind),
    [
      "player",
      "game",
      "player",
      "pitch",
      "pitch",
      "pitch", // a Quick Pitch's too (2026-12-10)
      "game",
      "game",
      "game",
      "game",
    ],
  );
});

test("a dry run counts and writes nothing; the run gives each one tag; again gives none", async () => {
  const { store, tags } = setup();
  const dry = await backfillTags({ rows: rows(), tags, now: () => NOW });
  assert.deepEqual(dry, {
    players: { had: 0, given: 2, failed: 0 },
    pitches: { had: 0, given: 3, failed: 0 },
    pitchGames: { had: 0, given: 3, failed: 0 },
    deviceGames: { had: 0, given: 1, failed: 0 },
  });
  assert.equal(await tags.tagFor(pitchTarget("AAAA")), null);

  const run = await backfillTags({
    rows: rows(),
    tags,
    write: true,
    now: () => NOW,
  });
  assert.deepEqual(run, dry);
  const tagRows = [...store.items.values()].filter((r) =>
    r.pk.startsWith("tag#"),
  );
  assert.equal(tagRows.length, 9);
  assert.equal(new Set(tagRows.map((r) => r.pk)).size, 9);
  for (const r of tagRows) assert.ok(await tags.resolve(r.pk.slice(4)));

  const again = await backfillTags({
    rows: rows(),
    tags,
    write: true,
    now: () => NOW,
  });
  assert.deepEqual(again, {
    players: { had: 2, given: 0, failed: 0 },
    pitches: { had: 3, given: 0, failed: 0 },
    pitchGames: { had: 3, given: 0, failed: 0 },
    deviceGames: { had: 1, given: 0, failed: 0 },
  });
});

test("a pitch record keeps its tag (the link previews read it), only where it is", async () => {
  const { store, tags } = setup();
  // the accounts table holds the records; the rest are rows the scan reads
  for (const r of ROWS.filter((r) => r.sk === "place")) await store.put(r);
  // one taken away since the scan read it
  await store.del("pitch#BBBB", "place");
  await backfillTags({
    rows: rows(),
    tags,
    store,
    write: true,
    now: () => NOW,
  });
  for (const code of ["AAAA", "CCCC"]) {
    const tag = await tags.tagFor(pitchTarget(code));
    assert.match(tag, /^#[2-9A-HJKMNP-TV-Z]{8}$/);
    assert.equal((await store.get(`pitch#${code}`, "place")).tag, tag);
  }
  // never a record made where there was none
  assert.equal(await store.get("pitch#BBBB", "place"), null);
  // a dry run writes nothing
  const fresh = setup();
  for (const r of ROWS.filter((r) => r.sk === "place"))
    await fresh.store.put(r);
  await backfillTags({
    rows: rows(),
    tags: fresh.tags,
    store: fresh.store,
    now: () => NOW,
  });
  assert.equal((await fresh.store.get("pitch#AAAA", "place")).tag, undefined);
});
