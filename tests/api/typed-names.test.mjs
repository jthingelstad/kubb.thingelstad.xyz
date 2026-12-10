// Typed names in the api (backend/api/typed-names.mjs, API.md "Typed names"): the port of
// the engine's names.typed, held to the vendored engine on a corpus; the word list; and
// the check with a stand-in for Claude Haiku. No test here ever calls the real model.
import assert from "node:assert/strict";
import { test } from "node:test";
import { Engine } from "../../src/engine/index.js";
import { bundleLua } from "../../tools/lua-bundle.mjs";
import { memoryAccountsStore } from "../../backend/api/accounts-store.mjs";
import {
  TYPED_LIMITS,
  badWord,
  createTypedNames,
  haikuJudge,
  typedShape,
} from "../../backend/api/typed-names.mjs";
import RULES from "../../backend/api/typed-rules.json" with { type: "json" };
import PITCH_NAME_LIST from "../../backend/pitch-server/pitch-names.json" with { type: "json" };

const engine = await Engine.create({ sources: bundleLua() });

// a corpus over every rule, both kinds, and the engine's own names
const generated = [];
for (let i = 0; i < 30; i++)
  for (const kind of ["player", "team"])
    generated.push(engine.call("names.roll", { kind, seed: i + 1 }).text);
const CORPUS = [
  "Sam",
  "Al",
  "Jo Jo",
  "  Sam   Smith ",
  "Sam\tSmith",
  "O’Brien",
  "O'Brien",
  "Mary‐Kate",
  "Mary-Kate",
  "Jr.",
  "J.R. Ewing",
  "Sam & Max",
  "Sam && Max",
  "-Sam",
  "Sam-",
  "Sam.",
  "Sam'",
  "x".repeat(24),
  "x".repeat(25),
  "Ünïcödé Çafé",
  "Nguyễn Văn An",
  "Аdmin",
  "Zoë",
  "sam@home",
  "www Sam",
  "Ht Tp Sam",
  "x.co",
  "café.fr",
  "Sam.Jones",
  "12345 Sam",
  "1234 Sam",
  "1234",
  "...",
  "Computer",
  "computer",
  "Team A",
  "team b",
  "Player 7",
  "Player Seven",
  "Robo Bot",
  "Robots Rule",
  "Botany Bay",
  "The Admin",
  "Staffordshire",
  "Official Kubb",
  "Throwing-Wood",
  "Throwing Wood Fan",
  "Planet Kubb",
  "Pitch Side",
  "Kubb Engine",
  "Sapling Meadow",
  "Clubhouse Green",
  "Baseline Grounds",
  "Emoji 🪵",
  "Tab\u0000Null",
  "\ud800bad",
  ...RULES.never.slice(0, 5),
  ...RULES.never.slice(0, 3).map((s) => s.toUpperCase()),
  ...PITCH_NAME_LIST.names.slice(0, 20),
  ...generated,
];

test("the port gives the engine's names.typed on every name of the corpus", () => {
  assert.equal(
    RULES.rules,
    1,
    "typed-rules.json is from a rules version the port knows",
  );
  for (const kind of ["player", "pitch"])
    for (const text of CORPUS) {
      const want = engine.call("names.typed", { kind, text });
      const got = typedShape(kind, text);
      assert.deepEqual(
        { ok: got.ok, text: got.text, why: got.why, generated: got.generated },
        { ...want, why: want.why ?? null, text: want.text ?? null },
        `${kind} ${JSON.stringify(text)}`,
      );
    }
});

test("the word list catches look-alikes and leaves words that only hold the letters", () => {
  for (const bad of [
    "F u c k",
    "Fuuuck",
    "Sh1t Happens",
    "B1tch",
    "Big Dick",
    "Dicks",
  ])
    assert.ok(badWord(bad), bad);
  for (const fine of [
    "Scunthorpe",
    "Swanky Sam",
    "The Therapist",
    "Hancock",
    "Dickens",
    "Cockburn",
    "Penistone",
    "Assassin",
    "Class Act",
    "Grass Hopper",
    "Sussex Kubb",
    "Peacock",
  ])
    assert.equal(badWord(fine), null, fine);
});

function setup({ judge, on = true } = {}) {
  let t = Date.UTC(2026, 11, 10, 12);
  const asks = [];
  const lines = [];
  const counted = [];
  const store = memoryAccountsStore({ now: () => t });
  const names = createTypedNames({
    store,
    on: () => on,
    now: () => t,
    log: (l) => lines.push(l),
    judge: async (kind, list, suggest) => {
      asks.push({ kind, list, suggest });
      return judge(kind, list, suggest);
    },
  });
  const within = async (what, cap, span) => counted.push({ what, cap, span });
  return {
    names,
    asks,
    lines,
    counted,
    check: (kind, text) => names.check(kind, text, { within }),
    later: (ms) => (t += ms),
  };
}
const okAll = (kind, list) => ({
  verdicts: list.map(() => ({ ok: true, reason: "fine" })),
  suggestions: [],
});

test("a fine name is judged once, kept clean, and a second save asks nothing", async () => {
  const s = setup({ judge: okAll });
  const a = await s.check("player", "  Sam   Smith ");
  assert.deepEqual(a, { ok: true, text: "Sam Smith", generated: false });
  assert.deepEqual(s.asks, [
    { kind: "player", list: ["Sam Smith"], suggest: true },
  ]);
  assert.deepEqual(s.counted, [
    {
      what: "name-check",
      cap: TYPED_LIMITS.checksPerAccountDay,
      span: 24 * 3600,
    },
  ]);
  assert.deepEqual(await s.check("player", "Sam Smith"), a);
  assert.equal(s.asks.length, 1);
  // the same text as a pitch is judged on its own
  await s.check("pitch", "Sam Smith");
  assert.equal(s.asks.length, 2);
  // the log says the name and the verdict, never who
  assert.deepEqual(s.lines[0], {
    event: "name-check",
    kind: "player",
    name: "Sam Smith",
    verdict: "ok",
    reason: "fine",
  });
});

test("a made name passes without the model, even with typed names off", async () => {
  const s = setup({ judge: okAll, on: false });
  const made = PITCH_NAME_LIST.names[0];
  assert.deepEqual(await s.check("pitch", made), {
    ok: true,
    text: made,
    generated: true,
  });
  // a house pitch's name is made, but no pitch of one's own takes it
  const house = await s.check("pitch", RULES.house.club);
  assert.equal(house.ok, false);
  // off: a typed name goes to the picker
  const off = await s.check("player", "Sam Smith");
  assert.equal(off.ok, false);
  assert.equal(off.why, "off");
  assert.equal(off.picker, true);
  assert.equal(s.asks.length, 0);
});

test("the shape and the word list refuse before any ask", async () => {
  const s = setup({ judge: okAll });
  assert.equal((await s.check("player", "Al")).why, "short");
  assert.equal((await s.check("player", "Robo Bot")).why, "bot");
  const w = await s.check("player", "Sh1t Happens");
  assert.equal(w.why, "words");
  assert.equal(w.picker, true);
  assert.equal(s.asks.length, 0);
  assert.equal(s.lines.at(-1).verdict, "words");
});

test("a refused name comes back with suggestions that were checked again", async () => {
  const s = setup({
    judge: (kind, list, suggest) =>
      suggest
        ? {
            verdicts: [{ ok: false, reason: "rude word" }],
            suggestions: [
              "Sam the Brave",
              "Big Dick",
              "Robo Bot",
              "Sly Sam",
              "Sam Smith",
              "Kind Sam",
            ],
          }
        : {
            // the second ask: one of the three it sees is not fine after all
            verdicts: list.map((n) => ({ ok: n !== "Sly Sam", reason: "" })),
            suggestions: [],
          },
  });
  const r = await s.check("player", "Sam Smith");
  assert.equal(r.ok, false);
  assert.equal(r.why, "judged");
  // the word list and the shape took two, the model one, and the typed name itself goes
  assert.deepEqual(r.suggestions, ["Sam the Brave", "Kind Sam"]);
  assert.equal(r.picker, false);
  assert.deepEqual(s.asks[1], {
    kind: "player",
    list: ["Sam the Brave", "Sly Sam", "Kind Sam"],
    suggest: false,
  });
  // taking a suggestion asks nothing more; the refused name again neither
  assert.equal((await s.check("player", "Kind Sam")).ok, true);
  assert.deepEqual(
    (await s.check("player", "Sam Smith")).suggestions,
    r.suggestions,
  );
  assert.equal(s.asks.length, 2);
  // a verdict is kept a while, then judged again
  s.later((TYPED_LIMITS.verdictTtl + 1) * 1000);
  await s.check("player", "Sam Smith");
  assert.equal(s.asks.length, 4);
});

test("when the model cannot answer, the name is refused and the picker offered", async () => {
  const s = setup({
    judge: () => {
      throw new Error("down");
    },
  });
  const r = await s.check("pitch", "Grandma's Garden");
  assert.deepEqual(
    { ok: r.ok, why: r.why, picker: r.picker, suggestions: r.suggestions },
    { ok: false, why: "unavailable", picker: true, suggestions: [] },
  );
  assert.equal(s.lines.at(-1).verdict, "error");
  // nothing kept: the next try asks again
  await s.check("pitch", "Grandma's Garden");
  assert.equal(s.asks.length, 2);
});

// haikuJudge's request and its reading of the answer, against a stand-in client
function fakeClient(answer) {
  const sent = [];
  return {
    sent,
    make: async (key) => {
      sent.push({ key });
      return {
        messages: {
          create: async (req) => {
            sent.push(req);
            return typeof answer === "function" ? answer(req) : answer;
          },
        },
      };
    },
  };
}
const textAnswer = (obj, stop = "end_turn") => ({
  stop_reason: stop,
  content: [{ type: "text", text: JSON.stringify(obj) }],
});

test("haikuJudge asks Haiku at low effort for a schema'd answer, the name as data", async () => {
  const c = fakeClient(
    textAnswer({ verdicts: [{ ok: true, reason: "fine" }], suggestions: [] }),
  );
  const judge = haikuJudge({
    keys: async () => ({ ANTHROPIC_API_KEY: "test-key-not-a-secret" }),
    makeClient: c.make,
  });
  const out = await judge("pitch", ["Grandma's Garden"], true);
  assert.deepEqual(out, {
    verdicts: [{ ok: true, reason: "fine" }],
    suggestions: [],
  });
  const req = c.sent[1];
  assert.equal(req.model, "claude-haiku-5-5");
  assert.equal(req.output_config.effort, "low");
  assert.equal(req.output_config.format.type, "json_schema");
  assert.ok(!("temperature" in req) && !("thinking" in req));
  assert.deepEqual(JSON.parse(req.messages[0].content), {
    kind: "pitch name",
    names: ["Grandma's Garden"],
    suggest: true,
  });
  // one client while the key holds
  await judge("pitch", ["Grandma's Garden"], true);
  assert.equal(c.sent.filter((x) => x.key).length, 1);
});

test("haikuJudge: a refusal is a no, a cut or odd answer and a missing key throw", async () => {
  const keys = async () => ({ ANTHROPIC_API_KEY: "test-key-not-a-secret" });
  const refusal = haikuJudge({
    keys,
    makeClient: fakeClient({ stop_reason: "refusal", content: [] }).make,
  });
  assert.deepEqual(await refusal("player", ["A", "B"], false), {
    verdicts: [
      { ok: false, reason: "declined" },
      { ok: false, reason: "declined" },
    ],
    suggestions: [],
  });
  const cut = haikuJudge({
    keys,
    makeClient: fakeClient(textAnswer({}, "max_tokens")).make,
  });
  await assert.rejects(cut("player", ["A"], true));
  const odd = haikuJudge({
    keys,
    makeClient: fakeClient(textAnswer({ verdicts: [], suggestions: [] })).make,
  });
  await assert.rejects(odd("player", ["A"], true));
  const nokey = haikuJudge({
    keys: async () => ({}),
    makeClient: fakeClient(null).make,
  });
  await assert.rejects(nokey("player", ["A"], true), /no Anthropic key/);
});
