// The pitch pages function (backend/pages): a pitch's share preview and the state
// an embed starts from, per state, with the fallback; and its share image.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { createRequire } from "node:module";
import test from "node:test";
import {
  APP_STORE_ID,
  ORIGIN,
  PLAY_ORIGIN,
  SITE_NAME,
  appBannerTag,
  cardOf,
  embedState,
  finalLine,
  injectPreview,
  pitchState,
  previewOf,
  SCENE_WORDS,
  readPitch,
  liveItem,
  pitchLoader,
  resultOf,
  verified,
} from "../../backend/pages/pitch.mjs";
import { gzipSync } from "node:zlib";
import { renderer } from "../../backend/pages/render.mjs";
import { createPages, siteBase } from "../../backend/pages/server.mjs";
import * as site from "../../src/site/site.mjs";
import { gamePage } from "../../src/site/layout.mjs";
import { pitchCardImage } from "../../src/site/art.mjs";

const fixture = (name) => fs.readFile(`tests/fixtures/${name}`, "utf8");
// The snapshot fixtures were captured with the sides named North and South, typed
// names as the game had then; a pitch's match now carries generated names (the
// engine's docs/NAMES.md), so the sides are renamed here, in memory, and the typed
// names kept for the test that they are left off.
const typedInPlay = await fixture("snap-in-play.json");
const renamed = (text) => {
  const s = JSON.parse(text);
  s.save.game.teams.A.name = "Mighty Maple";
  s.save.game.teams.B.name = "Lucky Larch";
  return JSON.stringify(s);
};
const inPlay = renamed(typedInPlay);
const over = renamed(await fixture("snap-over.json"));
const replay = await fixture("replay-north-south.json");
const overGame = JSON.parse(over).save.game;
// the kept replay's own last snapshot (tools/replay-fixture.mjs writes it)
const keptGame = JSON.parse(JSON.parse(replay).snap).save.game;

// A pitch's records as the api function keeps them (backend/api/dynamo-store.mjs), as
// readPitch hands them on: the state (its latest match) and the kept replay.
const M = 1_763_700_000_000; // when the pitch object was made
const r = JSON.parse(replay);
const RECORDS = {
  playing: {
    state: {
      v: 7,
      made: M,
      n: 1,
      seq: 4,
      over: false,
      snap: inPlay,
      hash: "h4",
    },
  },
  // over, its replay not kept (yet): no replay to promise, and no result verified
  // (backend/api/API.md "Verified results"): over, no winner
  over: {
    state: { v: 42, made: M, n: 1, seq: 9, over: true, snap: over, hash: "h9" },
  },
  // over, and its kept replay's result verified: the winner, the turn, the pieces
  checked: {
    state: { v: 42, made: M, n: 1, seq: 9, over: true, snap: over, hash: "h9" },
    kept: {
      v: M + 43,
      made: M,
      n: 1,
      snap: over,
      hash: "h9",
      checked: { v: M + 43, ok: true },
    },
  },
  // the state gone, the kept replay still there, its result verified
  kept: {
    kept: {
      v: M + 1000,
      made: M,
      n: r.n,
      snap: r.snap,
      hash: r.hash,
      checked: { v: M + 1000, ok: true },
    },
  },
  none: {},
};
// "waiting" comes from no record (the pitch server pushes no lobby), but an embed may
// be handed one, and its words and image are kept
const STATES = {
  waiting: { state: "waiting", v: 0 },
  ...Object.fromEntries(
    Object.entries(RECORDS).map(([k, x]) => [k, pitchState(x)]),
  ),
};

const base = gamePage({
  path: "/pitch/",
  title: `A pitch · ${site.SITE_TITLE}`,
  description:
    "A pitch of Kubb: Throwing Wood. Open the link to join the match.",
  config: { mode: "pitch" },
  script: "/assets/main.js",
  noindex: true,
});

const meta = (html, key) =>
  html.match(
    new RegExp(`<meta (?:name|property)="${key}" content="([^"]*)">`),
  )?.[1];

test("the function's site constants are the site's", () => {
  assert.equal(ORIGIN, site.ORIGIN);
  assert.equal(PLAY_ORIGIN, site.PLAY_ORIGIN);
  assert.equal(SITE_NAME, site.SITE_NAME);
  assert.equal(APP_STORE_ID, site.APP_STORE_ID);
});

// Safari's Smart App Banner on a pitch's page: the app's id, and the pitch's own link
// as its argument with nothing else in it. Only on /p/, only for a pitch that is there.
test("a pitch's page offers the app, with the pitch's link as the argument", () => {
  const code = "abcd2345";
  const banners = (html) =>
    [...html.matchAll(/<meta name="apple-itunes-app" content="([^"]*)">/g)].map(
      (m) => m[1],
    );
  assert.deepEqual(banners(base), [], "the static page carries none");
  for (const [k, s] of Object.entries(STATES)) {
    const html = injectPreview(base, { code, s, path: `/p/${code}` });
    if (k === "none") {
      assert.deepEqual(banners(html), [], "a code with nothing on it");
      continue;
    }
    assert.deepEqual(banners(html), [
      `app-id=6836326990, app-argument=https://throwingwood.com/p/${code}`,
    ]);
    const arg = new URL(banners(html)[0].split("app-argument=")[1]);
    assert.equal(arg.href, `${ORIGIN}/p/${code}`);
    assert.equal(arg.search, "");
    assert.equal(arg.hash, "");
    // in the head, before anything Safari might have to wait on
    assert.ok(html.indexOf("apple-itunes-app") < html.indexOf("</head>"));
    // never on the embed
    const embed = injectPreview(base, {
      code,
      s,
      path: `/e/${code}`,
      embed: true,
    });
    assert.deepEqual(banners(embed), [], `embed, ${k}`);
  }
  assert.equal(
    appBannerTag(code),
    `<meta name="apple-itunes-app" content="app-id=6836326990, app-argument=https://throwingwood.com/p/${code}">`,
  );
});

test("each state's words", () => {
  const winner = overGame.teams[overGame.winner].name;
  const turns = overGame.turn;
  const keptWinner = keptGame.teams[keptGame.winner].name;
  assert.deepEqual(
    Object.fromEntries(
      Object.entries(STATES).map(([k, st]) => {
        const p = previewOf(st);
        return [k, p && [p.title, p.description]];
      }),
    ),
    {
      waiting: [
        "A pitch waiting for players · Kubb: Throwing Wood",
        "Waiting for players. Join the pitch.",
      ],
      playing: [
        "Mighty Maple vs Lucky Larch · Kubb: Throwing Wood",
        "In play: turn 2",
      ],
      over: [
        "Mighty Maple vs Lucky Larch · Kubb: Throwing Wood",
        "The match is over.",
      ],
      checked: [
        "Mighty Maple vs Lucky Larch · Kubb: Throwing Wood",
        `Final: ${winner} won, 1 to 0, in ${turns} turns. Watch the replay.`,
      ],
      kept: [
        "Mighty Maple vs Lucky Larch · Kubb: Throwing Wood",
        `Final: ${keptWinner} won, 1 to 0, in ${keptGame.turn} turns. Watch the replay.`,
      ],
      none: null,
    },
  );
  assert.equal(STATES.playing.v, 7);
  assert.equal(STATES.kept.v, M + 1000);
  // beside a finished state, the kept replay counts only when it is this match
  const kept = RECORDS.kept.kept;
  const finished = (n, made = M) => ({
    v: 9,
    made,
    n,
    seq: 372,
    over: true,
    snap: r.snap,
    hash: r.hash,
  });
  const own = pitchState({ state: finished(r.n), kept });
  assert.equal(own.replay, true);
  assert.match(previewOf(own).description, /Watch the replay\.$/);
  assert.deepEqual(embedState(own, "abcd2345").match, { n: r.n, hash: r.hash });
  const rematch = pitchState({ state: finished(r.n + 1), kept });
  assert.equal(rematch.replay, false);
  assert.doesNotMatch(previewOf(rematch).description, /replay/);
  // the code wiped and used again: another pitch object, not this replay
  assert.equal(pitchState({ state: finished(r.n, M + 1), kept }).replay, false);
  assert.equal(pitchState({ state: finished(r.n), kept: null }).replay, false);
  // a rematch in play shows the rematch, not the last match
  assert.equal(
    pitchState({ state: { ...RECORDS.playing.state, n: 2 }, kept }).state,
    "playing",
  );
  // a snapshot that cannot be read is no state; the kept replay is then shown
  assert.equal(
    pitchState({ state: { v: 1, snap: "{not json" } }).state,
    "none",
  );
  assert.equal(
    pitchState({ state: { v: 1, snap: "{not json" }, kept }).state,
    "over",
  );
  // the names from the match's start where the snapshot has none
  const nameless = JSON.parse(inPlay);
  delete nameless.save.game.teams.A.name;
  delete nameless.save.game.teams.B.name;
  const named = pitchState({
    state: {
      ...RECORDS.playing.state,
      snap: JSON.stringify(nameless),
      names: { A: "Wobbly Towers", B: "Birch Batons" },
    },
  });
  assert.deepEqual(named.teams, { A: "Wobbly Towers", B: "Birch Batons" });
  // a side of one's typed name (3.0) shows when the match's start carries it (the pitch
  // server took it only from that player's signed card), never on the snapshot's word
  const typedSnap = JSON.parse(inPlay);
  typedSnap.save.game.teams.A.name = "Anna Smith";
  typedSnap.save.game.teams.A.players = [{ name: "Anna Smith" }];
  const typedState = (names) =>
    pitchState({
      state: {
        ...RECORDS.playing.state,
        snap: JSON.stringify(typedSnap),
        ...(names ? { names } : {}),
      },
    }).teams.A;
  assert.equal(typedState({ A: "Anna Smith", B: "Lucky Larch" }), "Anna Smith");
  assert.equal(typedState(null), "Team A");
  assert.equal(typedState({ A: "Someone Else", B: "Lucky Larch" }), "Team A");
});

// backend/api/API.md "Verified results": a finished match's result shows only once the
// api has played it again and its final snapshot is the engine's, for this very kept
// replay (or it is a shared match, checked before it was kept). Otherwise, and when the
// check refused it, the link says the match is over and nothing from its snapshot.
test("a finished match shows its result only once verified", () => {
  const kept = RECORDS.kept.kept;
  const { checked: _, ...bare } = kept;
  const cases = [
    [kept, true],
    [bare, false],
    [{ ...kept, checked: { v: kept.v, ok: false } }, false],
    // a verdict on an earlier version of the replay (a rematch kept over it)
    [{ ...kept, checked: { v: kept.v - 1, ok: true } }, false],
    [{ ...bare, sealed: true }, true],
    [null, false],
  ];
  for (const [k, want] of cases) assert.equal(verified(k), want);
  for (const [k, want] of cases.slice(0, 5)) {
    const s = pitchState({ kept: k });
    assert.equal(s.state, "over");
    assert.equal(s.verified, want);
    assert.equal(s.replay, true, "the replay is offered either way");
    assert.deepEqual(s.teams, STATES.kept.teams);
    const words = previewOf(s);
    const card = cardOf(s);
    const embed = embedState(s, "abcd2345");
    const result = resultOf(k);
    if (want) {
      assert.equal(s.winner, keptGame.winner);
      assert.match(words.description, /^Final: /);
      assert.ok(card.pieces.length > 0);
      assert.match(embed.final, /^Final/);
      assert.equal(result.winner, keptGame.winner);
      assert.equal(result.turn, keptGame.turn);
    } else {
      assert.equal(s.winner, null);
      assert.equal(s.turn, null);
      assert.equal(s.how, null);
      assert.equal(words.description, "The match is over. Watch the replay.");
      assert.equal(card.line, "Over · tap to watch");
      assert.deepEqual(card.pieces, []);
      assert.equal(embed.final, "Match over");
      assert.equal(embed.turn, null);
      assert.deepEqual(result, {
        teams: STATES.kept.teams,
        winner: null,
        turn: null,
        how: null,
        computer: null,
      });
    }
  }
  // a finished state shows the kept replay's verified result only when it is this
  // match's: a rematch's state beside the last match's verdict shows no winner
  const state = { ...RECORDS.checked.state };
  assert.equal(pitchState(RECORDS.checked).verified, true);
  assert.equal(
    pitchState({ state: { ...state, n: 2 }, kept: RECORDS.checked.kept })
      .winner,
    null,
  );
});

test("a match against the computer says so, naming the bot by its level", () => {
  // the engine names a side the computer plays alone "Computer" (its default); the
  // page, its card and the embed show it as "<Level> Bot" (backend/bot-name.mjs)
  const named = (cpu) => {
    const snap = JSON.parse(over);
    snap.save.game.teams[cpu].name = "Computer";
    return JSON.stringify(snap);
  };
  const vsComputer = (cpu, level) =>
    pitchState({
      state: { ...RECORDS.over.state, snap: named(cpu), cpu, level },
      kept: {
        v: M + 5,
        made: M,
        n: 1,
        snap: named(cpu),
        hash: "h9",
        cpu,
        level,
        checked: { v: M + 5, ok: true },
      },
    });
  const w = overGame.winner;
  const l = w === "A" ? "B" : "A";
  const name = { A: overGame.teams.A.name, B: overGame.teams.B.name };
  // the person won
  const person = vsComputer(l, "club");
  assert.deepEqual(person.computer, { side: l, level: "club" });
  assert.equal(person.teams[l], "Club Bot");
  assert.equal(
    previewOf(person).description,
    `Final: ${name[w]} won, against Club Bot, in ${overGame.turn} turns. Watch the replay.`,
  );
  assert.deepEqual(cardOf(person).teams, person.teams);
  assert.equal(embedState(person, "abcd2345").teams[l], "Club Bot");
  // the computer won
  const bot = vsComputer(w, "pro");
  assert.equal(
    previewOf(bot).description,
    `Final: Pro Bot won, against ${name[l]}, in ${overGame.turn} turns. Watch the replay.`,
  );
  assert.equal(finalLine(bot), `Final: Pro Bot 1, ${name[l]} 0`);
  // a level it does not know: "Bot"; no computer, the usual form
  assert.match(
    previewOf(vsComputer(l, "grand")).description,
    /won, against Bot, in/,
  );
  assert.equal(STATES.over.computer, null);
  // a computer side under a name of its own keeps it
  const own = pitchState({
    kept: {
      v: M + 5,
      made: M,
      n: 1,
      snap: over,
      cpu: l,
      level: "pro",
      sealed: true,
    },
  });
  assert.equal(own.teams[l], name[l]);
  assert.match(
    previewOf(own).description,
    new RegExp(`against ${name[l]} \\(Pro Bot\\), in`),
  );
  // the kept replay alone says it too
  assert.deepEqual(
    pitchState({
      kept: { v: M + 5, made: M, n: 1, snap: over, cpu: l, level: "pro" },
    }).computer,
    { side: l, level: "pro" },
  );
  assert.equal(
    resultOf({
      v: M + 5,
      made: M,
      n: 1,
      snap: named(l),
      cpu: l,
      level: "beginner",
      sealed: true,
    }).teams[l],
    "Beginner Bot",
  );
});

test("the preview goes into the page's head; the fallback leaves it as built", () => {
  const code = "abcd2345";
  for (const [k, s] of Object.entries(STATES)) {
    const html = injectPreview(base, { code, s, path: `/p/${code}` });
    if (k === "none") {
      assert.equal(html, base);
      continue;
    }
    const p = previewOf(s);
    assert.equal(html.match(/<title>([^<]*)<\/title>/)[1], p.title);
    assert.equal(meta(html, "og:title"), p.title);
    assert.equal(meta(html, "description"), p.description);
    assert.equal(meta(html, "og:description"), p.description);
    assert.equal(meta(html, "og:url"), `${PLAY_ORIGIN}/p/${code}`);
    assert.equal(meta(html, "twitter:card"), "summary_large_image");
    // a result not yet verified is another image from the verified one
    const v = `${s.v}${k === "over" ? "-u" : ""}`;
    const image = `${PLAY_ORIGIN}/og/${code}.png${s.v ? `?v=${v}` : ""}`;
    assert.equal(meta(html, "og:image"), image);
    assert.equal(meta(html, "twitter:image"), image);
    assert.equal(meta(html, "og:image:width"), "1200");
    assert.ok(!html.includes('id="kubb-pitch"'), "no state block on /p/");
  }
});

// The engine's docs/NAMES.md section 6: the pitch card leaves off a name the game did
// not make. A typed name (as the captured fixture has), markup or a $ sequence never
// reaches the page, the image or the embed's state block: the side is "Team A".
test("a team name the game did not make is left off: Team A / Team B", () => {
  const typed = pitchState({
    state: { ...RECORDS.playing.state, snap: typedInPlay },
  });
  assert.deepEqual(typed.teams, { A: "Team A", B: "Team B" });
  assert.equal(
    previewOf(typed).title,
    "Team A vs Team B · Kubb: Throwing Wood",
  );
  for (const bad of ['</script><b x="1">&', "$& $1 $` $'", "Anna", "North"]) {
    const snap = JSON.parse(inPlay);
    snap.save.game.teams.A.name = bad;
    const s = pitchState({
      state: { ...RECORDS.playing.state, snap: JSON.stringify(snap) },
    });
    const html = injectPreview(base, {
      code: "abcd2345",
      s,
      path: "/e/abcd2345",
      embed: true,
    });
    assert.ok(!html.includes(bad), bad);
    assert.equal(html.match(/<title>/g).length, 1);
    assert.equal(
      meta(html, "og:title"),
      "Team A vs Lucky Larch · Kubb: Throwing Wood",
    );
    const block = html.match(
      /<script type="application\/json" id="kubb-pitch">(.*?)<\/script>/s,
    )[1];
    const state = JSON.parse(block);
    assert.equal(state.state, "playing");
    assert.equal(state.teams.A, "Team A");
    assert.equal(state.turn, 2);
  }
  // a side of one may carry its player's name; a side of several needs a team's
  const snap = JSON.parse(inPlay);
  const players = snap.save.game.teams.A.players?.length ?? 1;
  snap.save.game.teams.A.name = "Wobbly Towers";
  assert.equal(
    pitchState({
      state: { ...RECORDS.playing.state, snap: JSON.stringify(snap) },
    }).teams.A,
    "Wobbly Towers",
  );
  assert.ok(players >= 1);
});

test("the server: each state's page, and the built page on any failure", async () => {
  const calls = [];
  const handle = createPages({
    load: async (code) => {
      calls.push(code);
      if (code === "bbbbbbbb") throw new Error("down");
      return (
        RECORDS[
          { pppppppp: "playing", vvvvvvvv: "checked", cccccccc: "over" }[code]
        ] ?? RECORDS.none
      );
    },
    base: async (file) =>
      file === "/embed/index.html"
        ? base.replace("<title>", "<title>embed ")
        : base,
    render: async () => Buffer.from("png"),
    site: ORIGIN,
  });
  const get = async (url, method = "GET") => {
    const out = { status: 0, headers: {}, body: "" };
    await handle(
      { url, method },
      {
        writeHead(status, headers) {
          out.status = status;
          out.headers = headers;
        },
        end(body) {
          out.body = body == null ? "" : body;
        },
      },
    );
    return out;
  };
  const playing = await get("/pitch/index.html?pitch=pppppppp");
  assert.equal(playing.status, 200);
  assert.equal(
    meta(playing.body, "og:title"),
    "Mighty Maple vs Lucky Larch · Kubb: Throwing Wood",
  );
  assert.match(playing.headers["cache-control"], /s-maxage=60/);
  const done = await get("/pitch/index.html?pitch=vvvvvvvv");
  assert.match(done.headers["cache-control"], /s-maxage=300/);
  // over, its result not verified yet: asked again within a minute
  const unchecked = await get("/pitch/index.html?pitch=cccccccc");
  assert.match(unchecked.headers["cache-control"], /s-maxage=60/);
  assert.equal(meta(unchecked.body, "description"), "The match is over.");
  const embed = await get("/embed/index.html?pitch=vvvvvvvv");
  assert.match(embed.body, /id="kubb-pitch"/);
  assert.equal(meta(embed.body, "og:url"), `${PLAY_ORIGIN}/e/vvvvvvvv`);
  for (const url of [
    "/pitch/index.html?pitch=uuuuuuuu",
    "/pitch/index.html?pitch=bbbbbbbb",
    "/pitch/index.html?pitch=NOT-A-CODE",
    "/pitch/index.html",
  ]) {
    const r = await get(url);
    assert.equal(r.status, 200, url);
    assert.equal(r.body, base, url);
  }
  assert.ok(!calls.includes("NOT-A-CODE"), "a bad code is never read");
  // the image: a PNG per state, the site's own image otherwise
  const png = await get("/share/kubb.png?pitch=vvvvvvvv");
  assert.equal(png.headers["content-type"], "image/png");
  assert.match(png.headers["cache-control"], /s-maxage=86400/);
  assert.match(
    (await get("/share/kubb.png?pitch=pppppppp")).headers["cache-control"],
    /s-maxage=300/,
  );
  for (const code of ["uuuuuuuu", "bbbbbbbb", "NOT-A-CODE"]) {
    const r = await get(`/share/kubb.png?pitch=${code}`);
    assert.equal(r.status, 302, code);
    assert.equal(r.headers.location, `${ORIGIN}/share/kubb.png`);
  }
  assert.equal(
    (await get("/pitch/index.html?pitch=pppppppp", "HEAD")).body,
    "",
  );
  assert.equal((await get("/elsewhere")).status, 404);
  assert.equal((await get("/pitch/index.html", "POST")).status, 405);
  // no page to be had: 502, and CloudFront serves the static one
  const away = createPages({
    load: async () => RECORDS.playing,
    base: async () => {
      throw new Error("no site");
    },
    render: async () => Buffer.alloc(0),
    site: ORIGIN,
  });
  const res = { writeHead: (s) => (res.status = s), end() {} };
  await away({ url: "/pitch/index.html?pitch=pppppppp", method: "GET" }, res);
  assert.equal(res.status, 502);
});

test("the built page is fetched once a minute at most", async () => {
  let t = 0;
  let fetched = 0;
  const get = siteBase({
    site: ORIGIN,
    now: () => t,
    fetchImpl: async (url) => {
      fetched++;
      assert.equal(url, `${ORIGIN}/pitch/index.html`);
      return { ok: true, text: async () => "<html>" };
    },
  });
  await get("/pitch/index.html");
  t = 59_000;
  await get("/pitch/index.html");
  assert.equal(fetched, 1);
  t = 61_000;
  await get("/pitch/index.html");
  assert.equal(fetched, 2);
});

test("the share image renders per state at 1200 x 630", async () => {
  const require = createRequire(import.meta.url);
  const render = renderer({
    wasm: await fs.readFile(require.resolve("@resvg/resvg-wasm/index_bg.wasm")),
    font: await fs.readFile("backend/pages/LondrinaSolid-Black.ttf"),
  });
  const sizes = {};
  for (const k of ["waiting", "playing", "over", "checked", "kept"]) {
    const png = await render(cardOf(STATES[k]));
    assert.deepEqual(
      [...png.subarray(0, 8)],
      [137, 80, 78, 71, 13, 10, 26, 10],
      k,
    );
    assert.equal(png.readUInt32BE(16), 1200, k);
    assert.equal(png.readUInt32BE(20), 630, k);
    assert.ok(
      png.length > 10_000 && png.length < 400_000,
      `${k}: ${png.length}`,
    );
    sizes[k] = png.length;
  }
  // the pieces differ: a set-out pitch is not the end of a match
  assert.notEqual(sizes.waiting, sizes.over);
  assert.equal(cardOf(STATES.none), null);
  // a fallen king when the match ended on him; no pieces at all before the result is
  // verified (a forged final snapshot draws nothing)
  assert.deepEqual(cardOf(STATES.over).pieces, []);
  const pieces = cardOf(STATES.checked).pieces;
  const king = pieces.find((p) => p.kind === "king");
  assert.equal(king.standing, !/^king/.test(overGame.how));
});

test("share cards reserve mowing for Tournament grass and show the painted Court halves", () => {
  for (const scene of [
    "day",
    "beach",
    "night",
    "snow",
    "minnesota",
    "mars",
    "neon",
    "bw",
    "court",
    "unknown",
    "tournament",
  ]) {
    const svg = pitchCardImage({ scene });
    assert.equal(
      (svg.match(/opacity="0.35"/g) ?? []).length,
      scene === "tournament" ? 3 : 0,
      scene,
    );
    assert.equal(svg.includes('fill="#2d6383"'), scene === "court");
  }
  const card = cardOf({
    ...STATES.playing,
    scene: "tournament",
    surface: "sand",
  });
  assert.doesNotMatch(pitchCardImage(card), /opacity="0.35"/);
});

test("a pitch just made: its host's name from the first moment, round plates, TAP TO WATCH", async () => {
  const waiting = pitchState({ open: { made: M, host: "Cheerful Cedar" } });
  assert.deepEqual(waiting, { state: "waiting", v: M, host: "Cheerful Cedar" });
  const p = previewOf(waiting);
  assert.equal(
    p.title,
    "Cheerful Cedar is waiting for players · Kubb: Throwing Wood",
  );
  assert.equal(p.description, "Waiting for players. Join the pitch.");
  const card = cardOf(waiting);
  assert.equal(card.host, "Cheerful Cedar");
  assert.equal(card.line, "Is waiting for players");
  const svg = pitchCardImage(card);
  assert.match(svg, />CHEERFUL CEDAR</);
  assert.match(svg, />IS WAITING FOR PLAYERS</);
  assert.doesNotMatch(svg, />A PITCH</);
  // the plates are round: 8 px at 1200 wide
  assert.match(svg, /<rect x="56" y="48" [^>]*rx="8"/);
  // a host's typed name (pitch server 30: from their signed card) is shown; one out of
  // the outline, or with a never-fine word, is left off: the pitch is "A PITCH"
  const own = pitchState({ open: { made: M, host: "Anna Smith" } });
  assert.equal(own.host, "Anna Smith");
  assert.equal(
    previewOf(own).title,
    "Anna Smith is waiting for players · Kubb: Throwing Wood",
  );
  for (const bad of [" Anna", "x", "Anna\nSmith", "Shit Head"])
    assert.equal(pitchState({ open: { made: M, host: bad } }).host, null, bad);
  const typed = pitchState({ open: { made: M, host: "x" } });
  assert.equal(typed.host, null);
  assert.match(pitchCardImage(cardOf(typed)), />A PITCH</);
  assert.equal(
    previewOf(typed).title,
    "A pitch waiting for players · Kubb: Throwing Wood",
  );
  // a match on the pitch since it was made is what the link shows
  assert.equal(
    pitchState({
      open: { made: M - 1, host: "Cheerful Cedar" },
      state: RECORDS.playing.state,
    }).state,
    "playing",
  );
  // the state line says TAP TO WATCH where there is something to watch
  assert.match(cardOf(STATES.playing).line, / · tap to watch$/);
  assert.match(cardOf(STATES.kept).line, / · tap to watch$/);
  assert.doesNotMatch(cardOf(STATES.over).line, /tap to watch/);
  // and the image draws
  const require = createRequire(import.meta.url);
  const render = renderer({
    wasm: await fs.readFile(require.resolve("@resvg/resvg-wasm/index_bg.wasm")),
    font: await fs.readFile("backend/pages/LondrinaSolid-Black.ttf"),
  });
  const png = await render(card);
  assert.equal(png.readUInt32BE(16), 1200);
});

test("a pitch with a name of its own (3.0) is that name while it waits; a spun one never", async () => {
  const open = { made: M, host: "Cheerful Cedar" };
  const named = pitchState({ open, place: { name: "Bricker Backyard" } });
  assert.deepEqual(named, {
    state: "waiting",
    v: M,
    host: "Cheerful Cedar",
    pitch: "Bricker Backyard",
  });
  const p = previewOf(named);
  // the Join board's "What the friend gets": its name, who sent it and its scene
  assert.equal(p.title, "Bricker Backyard");
  assert.equal(p.description, "Cheerful Cedar invites you");
  assert.match(pitchCardImage(cardOf(named)), />BRICKER BACKYARD</);
  const beach = pitchState({
    open,
    place: { name: "Bricker Backyard", scene: "beach", pin: true },
  });
  assert.equal(beach.scene, "beach");
  assert.equal(
    previewOf(beach).description,
    "Cheerful Cedar invites you · Beach",
  );
  assert.equal(cardOf(beach).scene, "beach");
  // never its PIN or its code
  assert.doesNotMatch(JSON.stringify(previewOf(beach)), /PIN|pin|abcd2345/);
  // a scene the card does not know is the day's, and is not named
  const odd = pitchState({
    open,
    place: { name: "Bricker Backyard", scene: "moon" },
  });
  assert.equal(odd.scene, undefined);
  assert.equal(previewOf(odd).description, "Cheerful Cedar invites you");
  // nobody to name: the old words
  const nobody = pitchState({
    open: { made: M, host: null },
    place: { name: "Bricker Backyard" },
  });
  assert.equal(
    previewOf(nobody).description,
    "Waiting for players. Join the pitch.",
  );
  // its maker's typed name is kept, and the pitch is still known by its own
  const typedHost = pitchState({
    open: { made: M, host: "Anna Smith" },
    place: { name: "Bricker Backyard" },
  });
  assert.equal(typedHost.host, "Anna Smith");
  assert.equal(cardOf(typedHost).host, "Bricker Backyard");
  // pulled up, or not one line of text: the maker's name as before
  for (const place of [
    { name: "Bricker Backyard", faded: M },
    { name: "Two\nlines" },
    { name: " padded " },
    { name: "x".repeat(41) },
    { name: null },
  ])
    assert.equal(pitchState({ open, place }).pitch, undefined, place.name);
  // a name the game made (Jamie, 2026-12-10: "Never the name generator") is never
  // shown: the pitch goes by its tag, kept on the record (backend/api/social.mjs)
  const TAGGED = "#K7MPQ2RS";
  for (const name of ["Acorn Field", "Brave Kings", null]) {
    const tagged = pitchState({ open, place: { name, tag: TAGGED } });
    assert.equal(tagged.pitch, TAGGED, name);
    assert.equal(previewOf(tagged).title, "#K7MPQ2RS");
    // no tag yet (the backfill has not reached it): the maker's name as before
    assert.equal(pitchState({ open, place: { name } }).pitch, undefined, name);
  }
  // a tag that is not one is not shown
  assert.equal(pitchState({ open, place: { tag: "#nope" } }).pitch, undefined);
  // pulled up: neither
  assert.equal(
    pitchState({ open, place: { tag: TAGGED, faded: M } }).pitch,
    undefined,
  );
  // the production reader keeps a record with no expiry, and only that kind
  const now = M / 1000;
  assert.deepEqual(liveItem("place", { name: "B" }, now), { name: "B" });
  assert.equal(liveItem("place", { name: "B", exp: now - 1 }, now), null);
  assert.equal(liveItem("open", { made: M }, now), null);
  assert.equal(liveItem("open", { made: M, exp: now - 1 }, now), null);
  assert.ok(liveItem("open", { made: M, exp: now + 1 }, now));
  assert.equal(liveItem("place", undefined, now), null);
  // readPitch hands the record's name and tag on
  const items = {
    open: { made: M, host: "Cheerful Cedar", exp: 2e9 },
    place: { name: "Bricker Backyard" },
  };
  const read = await readPitch(
    async (_pk, sk) => items[sk] ?? null,
    "abcd2345",
  );
  assert.equal(pitchState(read).pitch, "Bricker Backyard");
  items.place = { name: "Acorn Field", tag: TAGGED };
  const readTag = await readPitch(
    async (_pk, sk) => items[sk] ?? null,
    "abcd2345",
  );
  assert.equal(pitchState(readTag).pitch, TAGGED);
});

test("readPitch: a match in play costs one read; a finished one reads its open record and replay together, then its reel", async () => {
  const code = "abcd2345";
  const pk = `pitch#${code}`;
  const items = {
    state: {
      rev: 3,
      made: M,
      n: 1,
      seq: 4,
      over: false,
      z: gzipSync(inPlay),
      hash: "h4",
      exp: 2e9,
    },
  };
  const asked = [];
  const item = async (pk, sk, fields) => {
    asked.push([pk, sk, fields.join(",")]);
    return items[sk] ?? null;
  };
  const playing = pitchState(await readPitch(item, code));
  assert.equal(playing.state, "playing");
  assert.equal(playing.v, 3);
  assert.deepEqual(asked, [
    [pk, "state", "sealed,rev,made,n,seq,over,z,hash,names,cpu,level,exp"],
  ]);
  // over, with its own kept replay and the computer's side and level
  asked.length = 0;
  items.state = {
    ...items.state,
    rev: 9,
    n: r.n,
    seq: r.log.length,
    over: true,
    z: gzipSync(r.snap),
    hash: r.hash,
    cpu: "B",
    level: "club",
  };
  items.replay = {
    v: M + 1000,
    made: M,
    n: r.n,
    s: gzipSync(r.snap),
    hash: r.hash,
    exp: 2e9,
    checked: { v: M + 1000, ok: true },
  };
  const s = pitchState(await readPitch(item, code));
  assert.deepEqual(asked, [
    [pk, "state", "sealed,rev,made,n,seq,over,z,hash,names,cpu,level,exp"],
    [pk, "open", "made,host,exp"],
    [pk, "replay", "v,made,n,s,hash,cpu,level,exp,sealed,checked"],
    [pk, "place", "name,faded,tag,scene"],
    [pk, "reel", "v,state,wide,exp"],
  ]);
  assert.equal(s.state, "over");
  assert.equal(s.replay, true);
  assert.deepEqual(s.computer, { side: "B", level: "club" });
  assert.match(previewOf(s).description, /Watch the replay\.$/);
  // half a replay (the final snapshot, not yet the kept log, or the other way) is none
  for (const half of [
    { made: M, n: r.n, s: gzipSync(r.snap), exp: 2e9 },
    { v: M + 1000, made: M, n: r.n, exp: 2e9 },
  ]) {
    items.replay = half;
    const h = pitchState(await readPitch(item, code));
    assert.equal(h.state, "over");
    assert.equal(h.replay, false);
  }
  // the state gone: the kept replay alone
  delete items.state;
  items.replay = {
    v: M + 1000,
    made: M,
    n: r.n,
    s: gzipSync(r.snap),
    exp: 2e9,
  };
  const gone = pitchState(await readPitch(item, code));
  assert.equal(gone.state, "over");
  assert.equal(gone.replay, true);
  // nothing at all
  delete items.replay;
  assert.equal(pitchState(await readPitch(item, code)).state, "none");
});

// Codex on web PR #108: a finished pitch idle-wiped after 48 hours keeps its state and
// replay a year; its link used again makes a new pitch (a later `made`), whose open
// record must win over the retained final, on the preview and on the page itself.
test("a reused link: a newer open record wins over a retained finished match, through readPitch and the page", async () => {
  const code = "abcd2345";
  const later = M + 3 * 24 * 3600 * 1000;
  const items = {
    state: {
      rev: 9,
      made: M,
      n: r.n,
      seq: r.log.length,
      over: true,
      z: gzipSync(r.snap),
      hash: r.hash,
      exp: 2e9,
    },
    replay: {
      v: M + 1000,
      made: M,
      n: r.n,
      s: gzipSync(r.snap),
      hash: r.hash,
      exp: 2e9,
    },
    open: { made: later, host: "Cheerful Cedar", exp: 2e9 },
  };
  const asked = [];
  const item = async (_pk, sk) => {
    asked.push(sk);
    return items[sk] ?? null;
  };
  const records = await readPitch(item, code);
  const s = pitchState(records);
  assert.deepEqual(s, { state: "waiting", v: later, host: "Cheerful Cedar" });
  assert.deepEqual(
    asked,
    ["state", "open", "replay", "place"],
    "no reel read for it",
  );
  items.state.sealed = items.replay.sealed = true;
  assert.equal(pitchState(await readPitch(item, code)).state, "over");
  delete items.state.sealed;
  delete items.replay.sealed;
  // the old pitch's own open record (the same made) does not hide its final
  items.open = { made: M, host: "Cheerful Cedar", exp: 2e9 };
  assert.equal(pitchState(await readPitch(item, code)).state, "over");
  // nor does an open older than a later match's state
  items.open = { made: M - 1, host: "Cheerful Cedar", exp: 2e9 };
  assert.equal(pitchState(await readPitch(item, code)).state, "over");
  // the page and the embed of the reused link: the new pitch, waiting for players
  const handle = createPages({
    load: async () => records,
    base: async (file) =>
      file === "/embed/index.html"
        ? base.replace("<title>", "<title>embed ")
        : base,
    render: async () => Buffer.from("png"),
    site: ORIGIN,
  });
  const get = async (url) => {
    const out = { status: 0, body: "" };
    await handle(
      { url, method: "GET" },
      {
        writeHead(status) {
          out.status = status;
        },
        end(body) {
          out.body = body == null ? "" : String(body);
        },
      },
    );
    return out;
  };
  const page = await get(`/pitch/index.html?pitch=${code}`);
  assert.equal(page.status, 200);
  assert.equal(
    meta(page.body, "og:title"),
    "Cheerful Cedar is waiting for players · Kubb: Throwing Wood",
  );
  assert.match(page.body, /Waiting for players\. Join the pitch\./);
  assert.doesNotMatch(page.body, /Final:/);
  assert.match(page.body, new RegExp(`/og/${code}\\.png\\?v=${later}`));
  const embed = await get(`/embed/index.html?pitch=${code}`);
  const st = JSON.parse(
    embed.body.match(/id="kubb-pitch">([^<]*)</)[1].replace(/\\u003c/g, "<"),
  );
  assert.equal(st.state, "waiting");
  assert.equal(st.final, null);
  assert.equal(st.match, null, "no older kept replay is played for it");
});

test("a finished reel: one more GetItem, og:video tags on the pitch page, the image kept", async () => {
  const code = "abcd2345";
  const wide = `/reels/${code}/7-r1-0.7/wide.mp4`;
  const items = {
    replay: {
      v: 7,
      made: M,
      n: 1,
      s: gzipSync(r.snap),
      exp: 2e9,
      checked: { v: 7, ok: true },
    },
    reel: { v: 7, state: "done", wide, exp: 2e9 },
  };
  const item = async (pk, sk) =>
    pk === `pitch#${code}` ? (items[sk] ?? null) : null;
  const s = pitchState(await readPitch(item, code));
  assert.deepEqual(s.reel, { wide });
  assert.match(
    previewOf(s).description,
    /Watch the replay\. Watch the highlights\.$/,
  );
  const base = `<html><head><title>x</title>
<meta name="description" content="x">
<meta property="og:title" content="x">
<meta property="og:description" content="x">
<meta property="og:image" content="x">
<meta property="og:image:alt" content="x">
<meta name="twitter:image" content="x">
</head><body></body></html>`;
  const html = injectPreview(base, { code, s, path: `/p/${code}` });
  const video = `https://play.throwingwood.com${wide}`;
  for (const [k, v] of [
    ["og:video", video],
    ["og:video:secure_url", video],
    ["og:video:type", "video/mp4"],
    ["og:video:width", "1920"],
    ["og:video:height", "1080"],
  ])
    assert.ok(
      html.includes(`<meta property="${k}" content="${v}">`),
      `${k} is set`,
    );
  assert.match(
    html,
    /<meta property="og:image" content="https:\/\/play\.throwingwood\.com\/og\/abcd2345\.png\?v=7">/,
  );
  // the embed is a player already: no video tags there
  const embed = injectPreview(base, {
    code,
    s,
    path: `/e/${code}`,
    embed: true,
  });
  assert.doesNotMatch(embed, /og:video/);
});

test("no reel tags for a reel not done, of another version, of another pitch, or unreadable", async () => {
  const code = "abcd2345";
  const cases = [
    { v: 7, state: "rendering", wide: null },
    { v: 6, state: "done", wide: `/reels/${code}/6-r1-0.7/wide.mp4` },
    { v: 7, state: "done", wide: `/reels/zzzz2345/7-r1-0.7/wide.mp4` },
    { v: 7, state: "done", wide: `/reels/${code}/7-r1-0.7/tall.mp4` },
    { v: 7, state: "done", wide: "https://elsewhere.example/x.mp4" },
    { v: 7, state: "failed", why: "render" },
    "throw",
  ];
  for (const reel of cases) {
    const item = async (pk, sk) => {
      if (sk === "reel" && reel === "throw") throw new Error("boom");
      if (sk === "replay")
        return { v: 7, made: M, n: 1, s: gzipSync(r.snap), exp: 2e9 };
      if (sk === "reel") return { ...reel, exp: 2e9 };
      return null;
    };
    const s = pitchState(await readPitch(item, code));
    assert.equal(s.state, "over");
    assert.equal(s.reel, null, JSON.stringify(reel));
    assert.doesNotMatch(previewOf(s).description, /highlights/);
  }
  // no reel without a replay to go with it
  const s = pitchState({ state: null, kept: null, reel: { wide: "/reels/x" } });
  assert.equal(s.state, "none");
});

test("the preview's scene words are the game's", async () => {
  const { sceneName } = await import("../../src/render/scenes.js");
  for (const [id, word] of Object.entries(SCENE_WORDS))
    assert.equal(word, sceneName(id), id);
});

// The live tables (2026-12-11): the pitch's record lives in the api's accounts table,
// beside nothing the pitches table holds. A single-store fixture hid that the page read
// the record from the pitches table, where it never is, so no named pitch ever
// previewed by its name.
test("pitchLoader: the open record from the pitches table, the place from the accounts table", async () => {
  const M = 1765400000000;
  const code = "abcd2345";
  const tables = {
    pitches: {
      [`pitch#${code}`]: {
        open: { made: M, host: "Cheerful Cedar", exp: 2e9 },
      },
    },
    accounts: {
      [`pitch#${code}`]: {
        place: { name: "TeamSPS Kubb", scene: "tournament" },
      },
    },
  };
  const asked = [];
  const get = async (table, { pk, sk }, fields) => {
    asked.push(`${table} ${sk}`);
    assert.ok(Array.isArray(fields) && fields.length);
    return tables[table]?.[pk]?.[sk];
  };
  const load = pitchLoader({
    get,
    table: "pitches",
    accounts: "accounts",
    now: () => M / 1000,
  });
  const s = pitchState(await load(code));
  assert.equal(s.state, "waiting");
  assert.equal(s.pitch, "TeamSPS Kubb");
  const p = previewOf(s);
  assert.equal(p.title, "TeamSPS Kubb");
  assert.equal(p.description, "Cheerful Cedar invites you · Tournament");
  // the record is asked of the accounts table alone; nothing else is
  assert.deepEqual(
    asked.filter((a) => a.endsWith(" place")),
    ["accounts place"],
  );
  assert.ok(
    asked
      .filter((a) => !a.endsWith(" place"))
      .every((a) => a.startsWith("pitches ")),
  );
  // the record in the pitches table is never read as the pitch's
  tables.pitches[`pitch#${code}`].place = { name: "Wrong Table" };
  delete tables.accounts[`pitch#${code}`];
  assert.notEqual(pitchState(await load(code)).pitch, "Wrong Table");
  // no accounts table: unnamed, as before the record
  const bare = pitchLoader({ get, table: "pitches", now: () => M / 1000 });
  assert.equal(pitchState(await bare(code)).pitch ?? null, null);
});
