// Pick a pitch's pure half (src/net/pitch-list.js): the list call's query, reading its
// answer, a row's title, line and word, the one field, and the words of an empty list.
// The boards' own examples are the expected lines.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  FILTERS,
  FILTERS_SHOWN,
  countWords,
  emptyWords,
  fieldIntent,
  listQuery,
  readList,
  rowAction,
  rowLine,
  rowTitle,
  searchText,
  whenWords,
} from "../../src/net/pitch-list.js";
import { homeScreen } from "../../src/site/landing.mjs";
import { sceneName as nameOf } from "../../src/render/scenes.js";

const sceneName = (id) => nameOf(id) ?? id;
const NOW = new Date("2026-12-11T15:00:00").getTime();
const day = (n) => new Date(NOW - n * 86400000).toISOString();
const row = (over) =>
  readList({ pitches: [{ code: "abcdefgh23", why: "open", ...over }] })
    .pitches[0];
const line = (over, opts = {}) =>
  rowLine(row(over), { sceneName, now: NOW, ...opts })
    .map((p) => (p?.pin ? "PIN" : p))
    .join(" · ");

test("the filters are the board's, in its order, and the page draws the same", () => {
  assert.deepEqual(
    FILTERS.map(([, l]) => l),
    [
      "All",
      "Playing",
      "Yours",
      "Need players",
      "Following",
      "Played on",
      "House",
      "Near me",
      "New",
      "By scene",
    ],
  );
  const page = homeScreen();
  for (const [id, label] of FILTERS)
    assert.match(page, new RegExp(`data-filter="${id}"[^>]*>${label}<`));
  // the first three in the segmented bar, the rest in MORE's card (web 3.1.2)
  const seg = /<div class="pick-seg">(.*?)<\/div>/s.exec(page)[1];
  assert.deepEqual(
    [...seg.matchAll(/data-filter="([a-z]+)"/g)].map((m) => m[1]),
    FILTERS.slice(0, FILTERS_SHOWN).map(([id]) => id),
  );
  const card = /<div class="pick-more-list">(.*?)<\/div>/s.exec(page)[1];
  assert.deepEqual(
    [...card.matchAll(/data-filter="([a-z]+)"/g)].map((m) => m[1]),
    FILTERS.slice(FILTERS_SHOWN).map(([id]) => id),
  );
});

test("the query: only what is set; By scene asks All with the scene; a place only for Near me", () => {
  assert.deepEqual(listQuery(), {});
  assert.deepEqual(listQuery({ filter: "need", level: "club" }), {
    filter: "need",
    level: "club",
  });
  assert.deepEqual(listQuery({ filter: "scene", scene: "mars" }), {
    scene: "mars",
  });
  assert.deepEqual(listQuery({ filter: "all", scene: "nowhere" }), {});
  // a scene picked under By scene never narrows another filter
  assert.deepEqual(listQuery({ filter: "all", scene: "mars" }), {});
  assert.deepEqual(listQuery({ filter: "need", scene: "mars" }), {
    filter: "need",
  });
  assert.deepEqual(
    listQuery({ filter: "near", point: { lat: 44.98765, lon: -93.26543 } }),
    { filter: "near", lat: "44.99", lon: "-93.27" },
  );
  assert.deepEqual(
    listQuery({ filter: "all", point: { lat: 44.9, lon: -93.2 } }),
    {},
  );
  assert.deepEqual(listQuery({ q: "  kelp ", cursor: "c2" }), {
    q: "kelp",
    cursor: "c2",
  });
});

test("an answer is read row by row: a row with no good code goes, never the list", () => {
  const a = readList({
    pitches: [{ code: "abcdefgh23" }, { code: "BAD!" }, null],
    next: "c2",
    total: 41,
    // the api's shape: one row, a house with its level
    fallback: { code: "hhhhcccc2222", house: true, level: "pro", why: "house" },
  });
  assert.equal(a.pitches.length, 1);
  assert.equal(a.next, "c2");
  assert.equal(a.total, 41);
  assert.equal(a.fallback.length, 1);
  assert.equal(a.fallback[0].house, "pro");
  // a list of rows, and the older shape (house as its level), read the same
  assert.equal(
    readList({ fallback: [{ code: "hhhhcccc2222", house: "club" }] })
      .fallback[0].house,
    "club",
  );
  assert.deepEqual(readList({ fallback: null }).fallback, []);
  assert.deepEqual(readList(null), {
    pitches: [],
    next: null,
    total: null,
    fallback: [],
  });
  assert.equal(row({ why: "something-new" }).why, "open");
});

test("a pitch is its name, else its house's name, else its tag", () => {
  const house = { club: "Clubhouse Green" };
  assert.deepEqual(rowTitle(row({ name: "Kelp Cove" }), house), {
    text: "Kelp Cove",
    tag: false,
  });
  assert.deepEqual(rowTitle(row({ house: "club" }), house), {
    text: "Clubhouse Green",
    tag: false,
  });
  assert.deepEqual(rowTitle(row({ tag: "#Q8RT2MXA" }), house), {
    text: "#Q8RT2MXA",
    tag: true,
  });
  assert.equal(rowTitle(row({}), house).text, "A pitch");
});

test("the line under a name: the boards' examples", () => {
  assert.equal(
    line({
      scene: "beach",
      pin: true,
      why: "friends",
      players: 2,
      friends: [{ name: "Sam" }],
    }),
    "Beach · PIN · Sam playing",
  );
  assert.equal(
    line({ scene: "day", house: "club", why: "house", players: 1 }),
    "Park · House · Club · 1 playing",
  );
  assert.equal(
    line({ scene: "mars", why: "need", free: 1, mode: "open", players: 1 }),
    "Mars · needs 1 more · Open",
  );
  assert.equal(
    line({
      scene: "day",
      why: "played",
      last: day(0),
      playedAt: Date.parse(day(2)),
    }),
    "Park · you played here · 2 days ago",
  );
  assert.equal(
    line({ scene: "tournament", why: "busy", watchers: 40, players: 4 }),
    "Tournament · 40 watching",
  );
  assert.equal(
    line({
      scene: "mars",
      why: "yours",
      mine: true,
      fadesAt: new Date(NOW + 8.5 * 86400000).toISOString(),
    }),
    "Mars · fades in 9 days",
  );
  assert.equal(
    line({ scene: "court", why: "yours", mine: true }),
    "Court · no games yet",
  );
  assert.equal(
    line({ scene: "beach", why: "open", games: 9, last: day(5) }),
    `Beach · 9 games · last game ${whenWords(day(5), NOW)}`,
  );
  assert.equal(
    line({ scene: "day", why: "open", games: 3, km: 3.6 }, { filter: "near" }),
    "Park · 3 games · 4 km",
  );
});

test("JOIN when a seat is open, WATCH when full with a game on, else the card", () => {
  assert.equal(rowAction(row({ players: 1, free: 1 })), "join");
  assert.equal(rowAction(row({ house: "club", players: 0 })), "join");
  assert.equal(rowAction(row({ house: "pro", players: 12, free: 0 })), "open");
  assert.equal(
    rowAction(row({ players: 4, free: 0, state: "playing" })),
    "watch",
  );
  assert.equal(rowAction(row({ players: 0, free: 2 })), "open");
  assert.equal(rowAction(row({ players: 2, free: 0, state: "lobby" })), "open");
});

test("the one field: a #tag goes to its page, a code or a link joins, a name searches", () => {
  assert.deepEqual(fieldIntent("#k7qm3rxt"), { kind: "tag", tag: "#K7QM3RXT" });
  assert.deepEqual(fieldIntent("#nope"), { kind: "bad-tag" });
  assert.deepEqual(fieldIntent("https://play.throwingwood.com/t/K7QM3RXT"), {
    kind: "tag",
    tag: "#K7QM3RXT",
  });
  assert.deepEqual(
    fieldIntent("https://play.throwingwood.com/p/abcdefgh2345?x=1"),
    { kind: "code", code: "abcdefgh2345" },
  );
  assert.deepEqual(fieldIntent("ABCD-EFGH-2345"), {
    kind: "code",
    code: "abcdefgh2345",
  });
  // a word that could be a code is a name while the search finds pitches by it
  assert.deepEqual(fieldIntent("sandpeak", { rows: [{}] }), {
    kind: "name",
    q: "sandpeak",
  });
  assert.deepEqual(fieldIntent("sandpeak", { rows: [] }), {
    kind: "code",
    code: "sandpeak",
  });
  assert.deepEqual(fieldIntent("Kelp Cove"), { kind: "name", q: "Kelp Cove" });
  assert.equal(searchText("#K7QM"), "");
  assert.equal(searchText(" kelp "), "kelp");
});

test("an empty list says why in one line; signed out, three filters ask to sign in", () => {
  assert.deepEqual(emptyWords("need"), {
    title: "No open seats right now.",
    text: "A house pitch always has one.",
  });
  assert.deepEqual(emptyWords("playing"), {
    title: "Nobody is playing right now.",
    text: "A house pitch always has a seat.",
  });
  assert.equal(emptyWords("yours").make, true);
  assert.equal(emptyWords("all", { q: "zzq" }).title, 'No pitch called "zzq".');
  for (const f of ["yours", "following", "played"]) {
    const e = emptyWords(f, { signedIn: false });
    assert.equal(e.signIn, true, f);
    assert.match(e.title, /^Sign in/);
  }
  assert.equal(
    emptyWords("yours", { signedIn: false }).title,
    "Sign in to keep pitches.",
  );
  assert.equal(countWords("following", 3), "3 pitches you follow.");
  assert.equal(countWords("all", 4, { q: "kelp" }), "4 pitches.");
  assert.equal(countWords("all", 40), null);
});

test("the Backyard row's line counts each team: ADD A BOT may leave them one apart", async () => {
  const { backyardLine } = await import("../../src/ui/pick-pitch.js");
  const name = (id) => nameOf(id);
  assert.match(backyardLine({ computer: "club" }, name), / · you vs Club Bot$/);
  assert.match(
    backyardLine({ bots: { A: ["pro"], B: ["club"] } }, name),
    / · 2 v 1 with bots$/,
  );
  assert.match(
    backyardLine({ bots: { A: ["pro"], B: ["club", "club"] } }, name),
    / · 2 v 2 with bots$/,
  );
});
