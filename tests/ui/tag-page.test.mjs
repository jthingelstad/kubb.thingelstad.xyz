// /t/<TAG> (src/ui/tag-page.js), drawn into a small stand-in DOM (tests/ui/fake-dom.mjs)
// from a fake api's answers, one of each kind as the api gives them
// (tests/api/tags.test.mjs): a player, an Open and an Invite only pitch, a kept game and
// one past the replay window, and the answers that find nothing. Also the tag line
// (src/ui/tag-line.js) and Find by tag (src/ui/find-tag.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeDom, byTest, allByTest } from "./fake-dom.mjs";

// wasmoon reads `document` as it loads: bring the modules in first, then the stand-in.
const {
  bootTagPage,
  gameLineWords,
  gameResultWords,
  seatName,
  TAG_PAGE_TEXT: T,
} = await import("../../src/ui/tag-page.js");
const { tagLine, TAG_LINE_TEXT } = await import("../../src/ui/tag-line.js");
const { findTagForm, FIND_TAG_TEXT } = await import("../../src/ui/find-tag.js");
const { EXPIRED_REPLAY } = await import("../../src/replay/player.js");
const { body, copied } = fakeDom();

const text = (el) => el?.textContent ?? null;

async function page(outcome, opts = {}) {
  const root = document.createElement("div");
  body.append(root);
  const asked = [];
  const api = {
    lookup: async (tag) => {
      asked.push(tag);
      return outcome;
    },
  };
  const went = [];
  const shown = await bootTagPage(root, {
    on: true,
    api,
    tag: "#K7QM3RXT",
    home: () => went.push("home"),
    go: (code) => went.push(code),
    ...opts,
  });
  return { root, shown, asked, went };
}

const found = (answer) => ({ kind: "found", answer });

test("tag page: a player: name, avatar, country, badges, pitches and tag", async () => {
  const list = {
    badges: [
      { id: "throws", name: "Throws" },
      { id: "matches", name: "Matches" },
    ],
  };
  const { root, asked, shown } = await page(
    found({
      kind: "player",
      tag: "#K7QM3RXT",
      player: {
        tag: "#K7QM3RXT",
        name: "Mighty Maple",
        king: "beach-king",
        country: "Sweden",
        badges: { throws: [120, 2] },
        pitches: 2,
        pitchesTotal: 2,
        pitchList: [
          {
            tag: "#P2TCH5XY",
            name: "Quiet Fjord",
            scene: "beach",
            games: 4,
            made: true,
          },
          { tag: "#P3TCH5XY", name: null, scene: "snow", games: 2 },
        ],
      },
    }),
    {
      engine: async () => ({}),
      sceneNames: () => [["beach", "Beach"]],
      badgeList: () => list,
    },
  );
  assert.deepEqual(asked, ["#K7QM3RXT"]);
  assert.equal(shown.state, "player");
  assert.equal(text(byTest(root, "tag-page-name")), "Mighty Maple");
  // the city only when they set one, never the country (the Player board)
  assert.equal(text(byTest(root, "tag-page-line")), "Beach king");
  assert.equal(
    root.querySelector("[data-art]").dataset.art,
    "beach-king",
    "the avatar",
  );
  const tag = byTest(root, "tag-page-tag");
  assert.equal(text(tag.querySelector(".tag-text")), "#K7QM3RXT");
  assert.ok(byTest(root, "tag-page-badges"));
  // each pitch by its name, else its tag, and a row opens it
  const rows = allByTest(root, "tag-page-pitch");
  assert.deepEqual(
    rows.map((r) => text(byTest(r, "you-row-name"))),
    ["Quiet Fjord", "#P3TCH5XY"],
  );
  assert.match(text(rows[0]), /Beach · made it · 4 games/);
  // no JOIN, no WATCH on a player
  assert.equal(byTest(root, "tag-page-join"), null);
  assert.equal(byTest(root, "tag-page-watch"), null);
});

test("tag page: a player with no badges and no engine still shows", async () => {
  const { root } = await page(
    found({
      kind: "player",
      tag: "#K7QM3RXT",
      player: {
        tag: "#K7QM3RXT",
        name: "Mighty Maple",
        king: "day-king",
        country: null,
        pitches: [],
      },
    }),
  );
  assert.equal(text(byTest(root, "tag-page-name")), "Mighty Maple");
  assert.equal(byTest(root, "tag-page-badges"), null);
  assert.equal(byTest(root, "tag-page-pitches"), null);
  // nothing under the card is said in plain words, not an empty strip
  assert.match(text(byTest(root, "tag-page-badges-none")), /No badges yet/);
  assert.match(text(byTest(root, "tag-page-pitches-none")), /No pitches yet/);
});

const card = (o) => ({
  name: "Quiet Fjord",
  scene: "beach",
  mode: "open",
  games: 3,
  faded: null,
  quick: false,
  tag: "#P2TCH5XY",
  players: [
    { name: "Mighty Maple", king: "day-king", games: 3, tag: "#K7QM3RXT" },
  ],
  ...o,
});

test("tag page: an Open pitch: its card, its regulars, JOIN to its link", async () => {
  const { root } = await page(
    found({
      kind: "pitch",
      tag: "#P2TCH5XY",
      pitch: card({ join: true, code: "abcd2345abcd" }),
    }),
  );
  assert.equal(text(byTest(root, "tag-page-name")), "Quiet Fjord");
  assert.equal(text(byTest(root, "tag-page-line")), "Beach · Open");
  assert.equal(text(byTest(root, "tag-page-games")), "3 games");
  assert.equal(
    text(byTest(root, "tag-page-tag").querySelector(".tag-text")),
    "#P2TCH5XY",
  );
  const regular = byTest(root, "tag-page-regular");
  assert.match(text(regular), /Mighty Maple/);
  assert.match(text(regular), /#K7QM3RXT/);
  const join = byTest(root, "tag-page-join");
  assert.equal(join.getAttribute("href"), "/p/abcd2345abcd");
  assert.equal(text(join), T.join);
});

test("tag page: an Invite pitch shows its name and Invite, never a code", async () => {
  const { root } = await page(
    found({
      kind: "pitch",
      tag: "#P2TCH5XY",
      pitch: card({ mode: "invite", join: false, players: [] }),
    }),
  );
  assert.equal(text(byTest(root, "tag-page-line")), "Beach · Invite");
  assert.equal(byTest(root, "tag-page-join"), null);
  assert.equal(
    text(byTest(root, "tag-page-regulars")).includes(T.regularsNone),
    true,
  );
  // even a code that came by mistake is no JOIN without `join`
  const { root: r2 } = await page(
    found({
      kind: "pitch",
      tag: "#P2TCH5XY",
      pitch: card({ mode: "invite", join: false, code: "abcd2345abcd" }),
    }),
  );
  assert.equal(byTest(r2, "tag-page-join"), null);
  assert.ok(!r2.textContent.includes("abcd2345abcd"));
  // a faded pitch says so, and offers no JOIN
  const { root: r3 } = await page(
    found({
      kind: "pitch",
      tag: "#P2TCH5XY",
      pitch: card({ faded: 1, join: false }),
    }),
  );
  assert.ok(byTest(r3, "tag-page-faded"));
  assert.equal(byTest(r3, "tag-page-join"), null);
});

const REPLAY = { engine: "3.0", n: 2, snap: "{}", log: [] };
const gameAnswer = (o = {}, replay = REPLAY) => ({
  kind: "game",
  tag: "#G4MEG4ME",
  game: {
    tag: "#G4MEG4ME",
    n: 2,
    at: Date.UTC(2026, 11, 8, 20),
    sealed: false,
    pitch: { tag: "#P2TCH5XY", name: "Quiet Fjord" },
    result: {
      teams: { A: "Mighty Maple", B: "Computer" },
      winner: "A",
      turn: 14,
      how: "king",
      computer: { side: "B", level: "club" },
    },
    players: [
      { side: "A", name: "Mighty Maple", tag: "#K7QM3RXT", bot: false },
      { side: "B", name: null, tag: null, bot: true },
    ],
    expired: false,
    ...o,
  },
  replay,
});

test("tag page: a game: who won, its players by name and tag, its pitch, WATCH", async () => {
  const watched = [];
  const { root } = await page(found(gameAnswer()), {
    watch: async (data, back) => {
      watched.push({ data, back });
      return { ok: true };
    },
  });
  assert.equal(text(byTest(root, "tag-page-name")), "Mighty Maple won");
  assert.match(
    text(byTest(root, "tag-page-line")),
    /^Game 2 · 14 turns · 8 Dec 2026$/,
  );
  const players = allByTest(root, "tag-page-player");
  assert.equal(players.length, 2);
  assert.match(text(players[0]), /Mighty Maple/);
  assert.match(text(players[0]), /#K7QM3RXT/);
  // the bot by its bot words, with no tag
  assert.equal(
    players[1].querySelector(".find-text").textContent,
    seatName({ bot: true }, "club"),
  );
  assert.equal(players[1].querySelector(".tag-line"), null);
  const pitch = byTest(root, "tag-page-pitch");
  assert.equal(pitch.querySelector("a").getAttribute("href"), "/t/P2TCH5XY");
  assert.match(text(pitch), /#P2TCH5XY/);
  // nothing on the page names a pitch's code
  assert.ok(!/\/p\//.test(JSON.stringify(root.textContent)));
  // WATCH plays the replay, wrapped as a kept replay is (src/replay/fetch.js)
  byTest(root, "tag-page-watch").dispatch("click");
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(watched.length, 1);
  assert.deepEqual(watched[0].data, {
    ...REPLAY,
    at: Date.UTC(2026, 11, 8, 20),
    kept: Date.UTC(2026, 11, 8, 20),
    sealed: false,
    tag: "#G4MEG4ME",
  });
  assert.equal(root.firstChild.hidden, true, "the card steps aside");
  watched[0].back();
  assert.equal(root.firstChild.hidden, false, "and comes back after");
});

test("tag page: a replay that will not play says so; the card stays", async () => {
  const { root } = await page(found(gameAnswer()), {
    watch: async () => ({
      problem: "This match was made on an older version.",
    }),
  });
  byTest(root, "tag-page-watch").dispatch("click");
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(
    text(byTest(root, "tag-page-watch-said")),
    "This match was made on an older version.",
  );
  assert.equal(root.firstChild.hidden, false);
});

test("tag page: a game past the replay window says so, with no WATCH", async () => {
  const { root } = await page(
    found(gameAnswer({ expired: true, pitch: null }, null)),
    { watch: async () => ({ ok: true }) },
  );
  assert.equal(byTest(root, "tag-page-watch"), null);
  assert.equal(text(byTest(root, "tag-page-watch-said")), EXPIRED_REPLAY);
  assert.equal(
    text(byTest(root, "tag-page-pitch")).includes(T.sharedMatch),
    true,
  );
});

test("tag page: a game's result in words", () => {
  const g = gameAnswer().game;
  assert.equal(gameResultWords(g), "Mighty Maple won");
  // the bot's side by its bot words (Computer while `bots` is off)
  assert.match(
    gameResultWords({ ...g, result: { ...g.result, winner: "B" } }),
    /^(Club Bot|Computer) won$/,
  );
  // a device match: no team names, the winning seat's name
  assert.equal(
    gameResultWords({
      ...g,
      result: {
        teams: null,
        winner: "A",
        turn: null,
        computer: { side: "B", level: null },
      },
    }),
    "Mighty Maple won",
  );
  assert.equal(gameResultWords({ ...g, result: null }), "Match over");
  assert.equal(
    gameResultWords({ ...g, result: { winner: null } }),
    "Match over",
  );
  assert.equal(gameLineWords({ n: null, at: null, result: null }), "A game");
  assert.equal(seatName({ name: null, bot: false }), T.aGuest);
});

test("tag page: nothing has that tag: one sentence and Find by tag", async () => {
  const { root, shown, went } = await page({ kind: "none" });
  assert.equal(shown.state, "none");
  assert.equal(text(byTest(root, "tag-page-said")), "Nothing has that tag.");
  const form = byTest(root, "find-tag");
  assert.ok(form);
  const field = byTest(form, "find-tag-field");
  field.value = " #p2tch5xy ";
  form.dispatch("submit");
  assert.deepEqual(went, ["P2TCH5XY"]);
});

test("tag page: slow down, accounts off and no answer each say one sentence", async () => {
  const slow = await page({ kind: "slow" });
  assert.equal(
    text(byTest(slow.root, "tag-page-said")),
    "Too many tries. Wait a few minutes and try again.",
  );
  const off = await page({ kind: "off" });
  assert.equal(text(byTest(off.root, "tag-page-said")), T.off);
  const failed = await page({ kind: "failed" });
  assert.equal(text(byTest(failed.root, "tag-page-said")), T.failed);
  assert.ok(byTest(failed.root, "tag-page-again"), "TRY AGAIN");
  // accounts off on this page: nothing is asked
  const closed = await page(found({}), { on: false });
  assert.deepEqual(closed.asked, []);
  assert.equal(text(byTest(closed.root, "tag-page-said")), T.off);
});

test("tag line: the tag with its #, COPY, and nothing without a tag", async () => {
  assert.equal(tagLine(null), null);
  assert.equal(tagLine("nope"), null);
  const el = tagLine("k7qm3rxt", { test: "x" });
  assert.equal(el.querySelector(".tag-text").textContent, "#K7QM3RXT");
  const copy = byTest(el, "x-copy");
  assert.equal(copy.textContent, TAG_LINE_TEXT.copy);
  copy.dispatch("click");
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(copied.slice(-1), ["#K7QM3RXT"]);
  assert.equal(copy.textContent, TAG_LINE_TEXT.copied);
});

test("Find by tag: a bad tag says so and goes nowhere; a good one goes to its page", () => {
  const went = [];
  const form = findTagForm({ go: (code) => went.push(code) });
  const field = byTest(form, "find-tag-field");
  const said = byTest(form, "find-tag-said");
  for (const bad of ["", "K7QM", "K7QM3RX0", "hello world"]) {
    field.value = bad;
    form.dispatch("submit");
    assert.equal(said.textContent, FIND_TAG_TEXT.bad, bad);
  }
  assert.deepEqual(went, []);
  for (const good of ["#K7QM3RXT", "k7qm3rxt", "  #k7qm3rxt  "]) {
    field.value = good;
    form.dispatch("submit");
  }
  assert.deepEqual(went, ["K7QM3RXT", "K7QM3RXT", "K7QM3RXT"]);
  assert.equal(said.textContent, "");
});
