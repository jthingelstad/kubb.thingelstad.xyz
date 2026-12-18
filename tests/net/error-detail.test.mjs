// Error reports, version 2 (API.md "An error report"; Jamie, 2026-12-18: "make sure the
// error reports have enough information for Claude to be able to investigate and work on
// it"): the moment, the breadcrumbs and the game with every name a placeholder
// (src/net/error-detail.js, src/net/crumbs.js, src/game/error-game.js), the api's checks
// that keep or drop each part, and the tools that read them (tools/errors.mjs show and
// replay, tools/sourcemap.mjs). The last test is the demonstration: an error seeded on
// the local stand-in's api, read back as `errors:show` prints it and played again.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import { createApi } from "../../backend/api/core.mjs";
import { checkErrorReport, LIMITS } from "../../backend/api/checks.mjs";
import { memoryStore } from "../../backend/api/memory-store.mjs";
import { memoryRecords } from "../../backend/api/records.mjs";
import { Engine } from "../../src/engine/index.js";
import { errorDetailOf } from "../../src/game/error-game.js";
import {
  Crumbs,
  crumb,
  detail,
  resetCrumbs,
  setDetail,
} from "../../src/net/crumbs.js";
import {
  DETAIL_LIMITS,
  contextProblem,
  crumbsProblem,
  fitGame,
  gameProblem,
  leaks,
  placeholderGame,
  placeholderSwaps,
  swapTokens,
} from "../../src/net/error-detail.js";
import { ERROR_LIMITS, ErrorReporter } from "../../src/net/errors.js";
import { checkoutEngines } from "../../tools/engines.mjs";
import {
  describeGroup,
  groupErrors,
  replayError,
} from "../../tools/errors.mjs";
import { bundleLua } from "../../tools/lua-bundle.mjs";
import {
  decodeVlq,
  frameAddress,
  mapStack,
  originalPosition,
} from "../../tools/sourcemap.mjs";

const sources = bundleLua();
const T0 = Date.UTC(2026, 11, 18, 15, 0, 0);
const NAMES = [
  "Mighty Moose",
  "Gerda Fjord",
  "Ole Ask",
  "Oak Owls",
  "Bot Bjorn",
];

// A match against the computer with typed-looking names and a member id, played
// `steps` actions in, its trail as src/game/game.js keeps it.
const TEAMS = {
  A: {
    name: "Mighty Moose",
    players: [{ name: "Gerda Fjord", key: "m_7f3a9c" }, { name: "Ole Ask" }],
  },
  B: { name: "Oak Owls", players: [{ name: "Bot Bjorn" }] },
};

async function matchTrail({ steps = 14, teams = TEAMS } = {}) {
  const engine = await Engine.create({ sources });
  engine.newMatch({
    seed: 11,
    cpu: "both",
    start: { year: 2026, month: 11, day: 16, hour: 9, min: 5 },
    maxTurns: 3,
    teams,
  });
  const trail = {
    kind: "match",
    start: engine.snapshot(),
    actions: [],
    now: null,
  };
  for (let i = 0; i < steps && engine.need().kind !== "over"; i++) {
    const n = engine.need();
    let action;
    if (n.kind === "raise") {
      action = { type: "raise", choice: n.default };
      engine.apply(action);
    } else if (n.kind === "punish") {
      action = { type: "punish", x: n.cursor.x, y: n.cursor.y };
      engine.apply(action);
    } else {
      let out;
      for (let f = 0; f < 600 && !out?.action; f++)
        out = engine.frame({ dt: 1 / 60 });
      action = out.action;
    }
    trail.actions.push(action);
  }
  trail.now = engine.snapshot();
  return { engine, trail };
}

const noNames = (text) => {
  const lower = String(text).toLowerCase();
  for (const n of [...NAMES, "gerda_fjord", "ole_ask", "bot_bjorn", "m_7f3a9c"])
    assert.ok(!lower.includes(n.toLowerCase()), `"${n}" is still in it`);
};

test("a match's names, player ids and member ids become placeholders, and it still replays to the error", async () => {
  const { engine, trail } = await matchTrail();
  const game = placeholderGame({ trail, engine: engine.version });
  noNames(JSON.stringify(game));
  assert.equal(game.kind, "match");
  assert.equal(game.engine, engine.version);
  assert.equal(game.cut, undefined);
  assert.equal(game.actions.length, trail.actions.length);
  assert.equal(gameProblem(game), null);
  const now = JSON.parse(game.now);
  assert.equal(now.opts.teams.A.name, "Team A");
  assert.deepEqual(
    now.save.game.teams.A.players.map((p) => [p.name, p.id]),
    [
      ["Player A1", "paa"],
      ["Player A2", "pab"],
    ],
  );
  assert.equal(now.opts.teams.A.players[0].key, "member1");
  // played again from its start on the engine, it reaches the snapshot taken at the error
  const r = await replayError(game, { engines: checkoutEngines() });
  assert.ok(r.ok, r.lines.join("\n"));
  assert.match(r.lines.join("\n"), /Reaches the snapshot taken at the error/);
});

test("a practice replays its RESET and BATONS or KUBBS steps through their own methods", async () => {
  const game = {
    kind: "practice",
    engine: (await Engine.create({ sources })).version,
    opts: { level: "club", drill: false },
    ops: [
      { type: "drill", on: true },
      { type: "reset" },
      { type: "drill", on: false },
      { type: "reset" },
    ],
  };
  assert.equal(gameProblem(game), null);
  const r = await replayError(game, { engines: checkoutEngines() });
  assert.ok(r.ok, r.lines.join("\n"));
  assert.match(r.lines.join("\n"), /Practice: 4 of 4 steps applied/);
});

test("a name that is also the engine's own word (a player called Turn) is swapped only where a player stands, and never breaks the snapshot", async () => {
  const sw = [
    ["Turn", "Player A1"],
    ["turn", "paa"],
  ];
  const text =
    '{"save":{"game":{"turn":2,"phase":"turn","inkast":{"turn":1},"teams":{"A":{"players":[{"id":"turn","name":"Turn"}]}}},"order":{"ids":["turn"]},"text":"Turn throws"}}';
  const out = swapTokens(text, sw);
  assert.equal(
    out,
    '{"save":{"game":{"turn":2,"phase":"turn","inkast":{"paa":1},"teams":{"A":{"players":[{"id":"paa","name":"Player A1"}]}}},"order":{"ids":["paa"]},"text":"Player A1 throws"}}',
  );
  // the engine's own "turn" is still there, so the leak check cuts the part: safe, never broken
  assert.ok(leaks(out, sw));
  // a real match with that player: whatever is sent restores on the engine
  const { engine, trail } = await matchTrail({
    teams: {
      A: { name: "Mighty Moose", players: [{ name: "Turn" }] },
      B: { name: "Oak Owls", players: [{ name: "Bot Bjorn" }] },
    },
  });
  const game = placeholderGame({ trail, engine: engine.version });
  for (const part of [game?.now, game?.start].filter(Boolean)) {
    const fresh = await Engine.create({ sources });
    assert.doesNotThrow(() => fresh.restore(part));
  }
});

test("a name left inside other text (the score sheet's lines) is swapped as a word, and a part that still holds one is cut", () => {
  const swaps = [
    ["Oak Owls", "Team B"],
    ["Mighty Moose", "Team A"],
  ];
  assert.equal(
    swapTokens(
      '{"text":"Oak Owls resigned: Mighty Moose wins","n":0.0}',
      swaps,
    ),
    '{"text":"Team B resigned: Team A wins","n":0.0}',
  );
  // a word that only holds a name is not touched
  assert.equal(swapTokens('{"t":"Oak Owlsome"}', swaps), '{"t":"Oak Owlsome"}');
  // a name written with an escape the swap cannot see is caught by the check, and the
  // part goes
  const start = JSON.stringify({
    opts: { teams: { A: { name: "Åsa", players: [{ name: "Åsa" }] } } },
  });
  const escaped = start
    .replace("Åsa", "\\u00c5sa")
    .replace(/"name":"Åsa"}/, '"name":"\\u00c5sa"}');
  const g = placeholderGame({
    trail: { kind: "match", start: escaped, actions: [], now: escaped },
  });
  assert.equal(g.now, undefined);
  assert.equal(g.start, undefined);
  assert.deepEqual(g.cut, ["now-names", "start-names"]);
  assert.deepEqual(placeholderSwaps([JSON.parse(start)]), [["Åsa", "Team A"]]);
});

test("the server keeps only placeholders: a game with a real name is dropped and the error kept", async () => {
  const { engine, trail } = await matchTrail({ steps: 4 });
  const game = placeholderGame({ trail, engine: engine.version });
  assert.equal(gameProblem(game), null);
  const named = { ...game, now: trail.now };
  assert.match(gameProblem(named), /not a placeholder/);
  const thrower = {
    ...game,
    actions: [...game.actions, { type: "thrower", id: "gerda_fjord" }],
  };
  assert.match(gameProblem(thrower), /thrower/);
  assert.match(gameProblem({ ...game, extra: 1 }), /carries no `extra`/);
  assert.match(
    gameProblem({ kind: "practice", opts: { note: "Hi Gerda" } }),
    /token/,
  );
  const r = {
    kind: "error",
    source: "error",
    message: "TypeError: x is undefined",
    client: "web",
    v: 2,
    context: { screen: "/solo", conn: "none", nickname: "Gerda" },
    crumbs: [{ t: -10, k: "tap", n: "solo-start" }],
    game: named,
  };
  const out = checkErrorReport({ r }, 1000);
  assert.deepEqual(out.dropped, ["context", "game"]);
  assert.equal(out.game, undefined);
  assert.equal(out.context, undefined);
  assert.deepEqual(out.crumbs, r.crumbs);
  assert.throws(
    () => checkErrorReport({ r: { ...r, v: 3 } }, 1000),
    /`v` is 2/,
  );
});

test("context and crumbs: only numbers, booleans and short tokens from code", () => {
  assert.equal(
    contextProblem({
      since: 312400,
      hidden: false,
      online: true,
      conn: "open",
      screen: "/pitch",
      level: "club",
      phase: "aim",
      need: "throw",
      side: "A",
      turn: 3,
      actions: 41,
      settings: { raising: "hand", cpuSpeed: 2, fastCpu: false },
      device: "phone",
      viewport: { w: 390, h: 844 },
      dpr: 3,
      memory: 4,
      heap: 120,
      osVersion: "18.2",
      pressure: "warning",
      pitchTag: "#K7QM3RXT",
      gameTag: "#2B9CDXYZ",
    }),
    null,
  );
  // a match's tags in their one form only; never a player's, which no field carries
  assert.match(contextProblem({ gameTag: "K7QM3RXT" }), /gameTag/);
  assert.match(contextProblem({ pitchTag: "#k7qm3rxt" }), /pitchTag/);
  assert.match(contextProblem({ pitchTag: "#K7QM3RXI" }), /pitchTag/);
  assert.match(contextProblem({ playerTag: "#K7QM3RXT" }), /no `playerTag`/);
  assert.match(contextProblem({ ua: "Mozilla" }), /no `ua`/);
  assert.match(contextProblem({ screen: "hello there" }), /screen/);
  assert.match(contextProblem({ device: "iPhone15,2" }), /device/);
  assert.match(
    contextProblem({ settings: { name: "Gerda Fjord" } }),
    /setting/,
  );
  assert.equal(crumbsProblem([{ t: -5, k: "screen", n: "/solo" }]), null);
  assert.match(
    crumbsProblem([{ t: 5, k: "screen", n: "/solo" }]),
    /before the error/,
  );
  assert.match(crumbsProblem([{ t: -5, k: "typed", n: "x" }]), /`k`/);
  assert.match(crumbsProblem([{ t: -5, k: "tap", n: "Gerda Fjord" }]), /token/);
  assert.match(
    crumbsProblem(
      Array(DETAIL_LIMITS.crumbs + 1).fill({ t: 0, k: "page", n: "online" }),
    ),
    /at most/,
  );
});

test("the page's crumbs: the last 30, oldest first, never a code-shaped or typed word", () => {
  let now = 1000;
  const c = new Crumbs({ now: () => now, max: 3 });
  c.add("screen", "/home");
  now = 2000;
  c.add("tap", "Gerda Fjord"); // not a token: dropped
  c.add("tap", "pitch-7k3m9p2q"); // shaped like a pitch code: dropped
  c.add("net", "open");
  now = 2500;
  c.add("tap", "solo-start");
  c.add("play", "throw");
  assert.deepEqual(c.read(3000), [
    { t: -1000, k: "net", n: "open" },
    { t: -500, k: "tap", n: "solo-start" },
    { t: -500, k: "play", n: "throw" },
  ]);
  assert.equal(c.conn, "open");
  assert.equal(c.screen, "/home");
});

test("the reporter sends version 2 and cuts the game, then the crumbs, to fit", async () => {
  const { engine, trail } = await matchTrail({ steps: 4 });
  resetCrumbs();
  crumb("screen", "/solo");
  crumb("tap", "solo-start");
  setDetail(() =>
    errorDetailOf({
      trail,
      engine,
      phase: "aim",
      need: { kind: "throw", side: "A" },
      mode: "match",
      matchRaising: "hand",
      cpuSpeed: 1,
      fastCpu: false,
    }),
  );
  const sent = [];
  const reporter = new ErrorReporter({
    on: true,
    origin: "https://play.throwingwood.com",
    storage: null,
    send: (url, body) => sent.push(JSON.parse(body).r),
    detail: () =>
      detail({ base: { since: 5000, hidden: false, device: "phone" } }),
  });
  const err = new TypeError("x is undefined");
  err.stack =
    "TypeError: x is undefined\n    at applyFrom (https://play.throwingwood.com/assets/main-AB12CD34.js:6:1597)";
  const r = reporter.capture({
    type: "error",
    error: err,
    message: err.message,
    filename: "https://play.throwingwood.com/assets/main-AB12CD34.js",
  });
  await new Promise((res) => setTimeout(res, 0));
  assert.equal(r.v, 2);
  assert.equal(r.context.screen, "/solo");
  assert.equal(r.context.conn, "none");
  assert.equal(r.context.need, "throw");
  assert.equal(r.context.settings.raising, "hand");
  assert.deepEqual(
    r.crumbs.map((c) => `${c.k}:${c.n}`),
    ["screen:/solo", "tap:solo-start"],
  );
  assert.equal(r.game.kind, "match");
  noNames(JSON.stringify(sent[0]));
  // what the reporter sends, the server takes whole
  const out = checkErrorReport(
    { r: sent[0] },
    JSON.stringify({ r: sent[0] }).length,
  );
  assert.equal(out.dropped, undefined);
  // over the limit: the game goes first
  const big = fitGame({
    kind: "practice",
    ops: Array(DETAIL_LIMITS.ops).fill({ type: "throw", pad: "x".repeat(200) }),
  });
  assert.ok(big.ops.length < DETAIL_LIMITS.ops && big.cut.includes("ops-size"));
  setDetail(null);
  assert.ok(ERROR_LIMITS.bytes <= LIMITS.bodyBytes);
});

test("a web frame maps back to its source through the deploy's source map", async () => {
  assert.deepEqual(decodeVlq("AAgBC"), [0, 0, 16, 1]);
  // a map of one line: column 0 is src/a.js 1:1, column 10 is src/net/b.js 5:3 (named go)
  const map = {
    version: 3,
    sources: ["../src/a.js", "../src/net/b.js"],
    names: ["go"],
    mappings: "AAAA,UCIEA",
  };
  assert.deepEqual(originalPosition(map, 1, 12), {
    source: "src/net/b.js",
    line: 5,
    column: 3,
    name: "go",
  });
  // only the game's own hosts are fetched: a report cannot point the tool elsewhere
  assert.equal(
    frameAddress("at x (https://evil.example/assets/main-AB12CD34.js:1:1)"),
    null,
  );
  assert.deepEqual(
    frameAddress(
      "at x (https://play.throwingwood.com/assets/main-AB12CD34.js:1:12)",
    ),
    {
      url: "https://play.throwingwood.com/assets/main-AB12CD34.js",
      line: 1,
      column: 12,
    },
  );
  const lines = await mapStack(
    "TypeError: x\n    at go (https://play.throwingwood.com/assets/main-AB12CD34.js:1:12)",
    async () => map,
  );
  assert.equal(lines.at(-1), "  → src/net/b.js:5:3 (go)");
});

// The demonstration (API.md "An error report"): an error from a solo match on the local
// stand-in's api (tools/pitch-dev.mjs takes the same createApi and memoryRecords), kept
// as the bucket keeps it, then read as `npm run errors:show` prints it and played again
// as `npm run errors:replay` does. KUBB_ERRORS_DEMO=1 prints both.
test("demonstration: an error seeded on the local stand-in, shown and replayed from the kept report alone", async () => {
  const { engine, trail } = await matchTrail({ steps: 9 });
  let clock = T0 - 90_000;
  resetCrumbs({ now: () => clock });
  for (const [k, n] of [
    ["screen", "/home"],
    ["tap", "menu-solo"],
    ["screen", "/solo"],
    ["tap", "solo-start"],
    ["count", "match_started_solo"],
    ...trail.actions.map((a) => ["play", a.type]),
    ["page", "hidden"],
    ["page", "visible"],
  ]) {
    clock += k === "play" ? 6200 : 1300;
    crumb(k, n);
  }
  clock += 2100;
  setDetail(() =>
    errorDetailOf({
      trail,
      engine,
      mode: "match",
      phase: "aim",
      need: engine.need(),
      matchRaising: "hand",
      cpuSpeed: 2,
      fastCpu: true,
    }),
  );
  let sent = null;
  const reporter = new ErrorReporter({
    on: true,
    origin: "https://play.throwingwood.com",
    storage: null,
    now: () => T0,
    send: (url, body) => (sent = body),
    context: {
      version: "3.2.15",
      commit: "0123abcd",
      engine: engine.version,
      mode: "solo",
      os: "ios",
      browser: "safari",
      installed: true,
    },
    detail: () =>
      detail({
        base: {
          since: 312400,
          hidden: false,
          online: true,
          device: "phone",
          viewport: { w: 390, h: 844 },
          dpr: 3,
        },
      }),
  });
  const err = new TypeError(
    "undefined is not an object (evaluating 'need.side')",
  );
  err.stack = [
    "applyFrom@https://play.throwingwood.com/assets/main-AB12CD34.js:6:1597",
    "onActs@https://play.throwingwood.com/assets/main-AB12CD34.js:9:2210",
  ].join("\n");
  reporter.capture({
    type: "error",
    error: err,
    message: err.message,
    filename: "https://play.throwingwood.com/assets/main-AB12CD34.js",
  });
  await new Promise((res) => setTimeout(res, 0));
  setDetail(null);
  assert.ok(sent);
  noNames(sent);

  // through the api, as the local stand-in runs it
  const records = memoryRecords();
  const logged = [];
  const api = createApi({
    store: memoryStore({ now: () => T0 }),
    keepError: records.keepError,
    now: () => T0,
    log: (line) => logged.push(line),
  });
  const res = await api.handle({
    method: "POST",
    path: "/report",
    query: new URLSearchParams(),
    headers: {},
    body: Buffer.from(sent),
  });
  assert.equal(res.status, 200, res.body);
  // the log line stays small: the detail is counted, not written
  const line = logged.find((l) => l.event === "client-error");
  assert.equal(line.game, "match");
  assert.equal(line.crumbs, trail.actions.length + 7);
  assert.equal(line.screen, "/solo");
  assert.equal(line.context, undefined);

  // kept as the bucket keeps it, then read from a file as errors:show and errors:replay do
  const [[key, text]] = [...records.kept];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "errors-demo-"));
  const file = path.join(dir, key.replace(/^errors\//, ""));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, gzipSync(String(text)));
  const kept = JSON.parse(String(text));
  assert.equal(kept.error.v, 2);
  const [g] = groupErrors([{ ...kept, file: `build/${key}` }]);
  const shown = describeGroup(g, 1);
  const out = shown.join("\n");
  assert.match(out, /Context: screen \/solo, conn none, phase aim/);
  assert.match(out, /tap solo-start/);
  assert.match(out, /Game: match on .*replay: npm run errors:replay/);
  const replay = await replayError(kept.error.game, {
    engines: checkoutEngines(),
  });
  assert.ok(replay.ok, replay.lines.join("\n"));
  if (process.env.KUBB_ERRORS_DEMO)
    console.log(
      [
        "$ npm run errors:show",
        out,
        "",
        "$ npm run errors:replay -- " + `build/${key}`,
        ...replay.lines,
      ].join("\n"),
    );
  fs.rmSync(dir, { recursive: true, force: true });
});
