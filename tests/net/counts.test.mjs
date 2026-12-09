// The web game's anonymous counts (src/net/counts.js, docs/ANALYTICS.md): only the fixed
// lists' names go, batched, with the platform "Web" and the day's random key, and only
// the deploy build on the game's own host sends. Nothing here reaches the network: every
// counter is given its own `send`.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import test from "node:test";
import {
  ACTIONS,
  COLLECTOR,
  Counter,
  FLUSH_EVERY,
  MAX_EVENTS,
  PLATFORM,
  SCREENS,
  bodies,
  enabled,
  opponentAction,
  sceneAction,
} from "../../src/net/counts.js";

const make = (opts = {}) => {
  const sent = [];
  let t = Date.UTC(2026, 11, 4, 12);
  let keys = 0;
  const c = new Counter({
    on: true,
    send: (url, body) => sent.push({ url, body: JSON.parse(body) }),
    now: () => t,
    key: () => `key-${++keys}`,
    ...opts,
  });
  return { c, sent, tick: (ms) => (t += ms) };
};

test("the apps' collector and the platform Web", () => {
  assert.equal(
    COLLECTOR,
    "https://tinylytics.app/collector/app/kBzN1rZU3w1qyYHdjiFm",
  );
  assert.equal(PLATFORM, "Web");
});

test("only the lists' names are counted; anything else is dropped", () => {
  const seen = [];
  const { c, sent } = make({ onCount: (k, n) => seen.push(`${k}:${n}`) });
  c.screen("/p/abcdefgh2345");
  c.action("Mighty Maple");
  c.count("screen", "match_started_solo");
  c.count("event", "/home");
  c.action("match_started_solo");
  c.screen("/solo");
  assert.deepEqual(seen, ["action:match_started_solo", "screen:/solo"]);
  c.flush();
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0].body, {
    platform: "Web",
    client_key: "key-1",
    events: [
      { kind: "action", name: "match_started_solo", count: 1 },
      { kind: "screen", name: "/solo", count: 1 },
    ],
  });
  assert.equal(sent[0].url, COLLECTOR);
});

test("the names are short, lower case and fixed, as the apps' are", () => {
  for (const s of SCREENS) assert.match(s, /^\/[a-z/]+$/, s);
  for (const a of ACTIONS) assert.match(a, /^[a-z_]+$/, a);
  assert.equal(new Set(ACTIONS).size, ACTIONS.length);
  assert.equal(sceneAction("mars"), "scene_mars");
  assert.equal(sceneAction("Mars"), null);
  assert.equal(sceneAction("<script>"), null);
  assert.equal(opponentAction("club"), "opponent_club");
  assert.equal(opponentAction("kid"), null);
  for (const id of ["day", "beach", "night", "tournament", "court", "snow"])
    assert.ok(ACTIONS.includes(sceneAction(id)), id);
});

test("a screen counts when it is another than the last", () => {
  const { c } = make();
  c.screen("/online/lobby");
  c.screen("/online/lobby");
  c.screen("/online/match");
  c.screen("/online/lobby");
  assert.deepEqual(c.pending(), [
    { kind: "screen", name: "/online/lobby", count: 2 },
    { kind: "screen", name: "/online/match", count: 1 },
  ]);
});

test("counts add up and go on the timer, then start again", () => {
  const { c, sent, tick } = make();
  c.action("practice_started");
  c.action("practice_started");
  assert.equal(sent.length, 0);
  tick(FLUSH_EVERY);
  c.action("practice_started");
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0].body.events, [
    { kind: "action", name: "practice_started", count: 3 },
  ]);
  assert.deepEqual(c.pending(), []);
  assert.deepEqual(c.flush(), []);
  assert.equal(sent.length, 1);
});

test("the day's key is kept for the UTC day and made again after midnight", () => {
  const { c, sent, tick } = make();
  c.action("feedback_sent");
  c.flush();
  c.action("feedback_sent");
  c.flush();
  tick(24 * 3600 * 1000);
  c.action("feedback_sent");
  c.flush();
  assert.deepEqual(
    sent.map((s) => s.body.client_key),
    ["key-1", "key-1", "key-2"],
  );
});

test("a counter that is off sends nothing, but a test still sees the counts", () => {
  const seen = [];
  const sent = [];
  const c = new Counter({
    send: (u, b) => sent.push(b),
    onCount: (k, n) => seen.push(n),
  });
  c.action("pitch_created");
  c.flush();
  assert.deepEqual(seen, ["pitch_created"]);
  assert.deepEqual(sent, []);
});

test("batches of at most 100 events", () => {
  const events = Array.from({ length: 150 }, (_, i) => ({
    kind: "action",
    name: `a${i}`,
    count: 1,
  }));
  const out = bodies(events, "k").map((b) => JSON.parse(b));
  assert.deepEqual(
    out.map((b) => b.events.length),
    [MAX_EVENTS, 50],
  );
});

test("only the deploy build's config, on the host it names, sends", () => {
  const counts = { collector: COLLECTOR, host: "play.throwingwood.com" };
  assert.equal(enabled(counts, "play.throwingwood.com"), true);
  assert.equal(enabled(counts, "throwingwood.com"), false);
  assert.equal(enabled(counts, "127.0.0.1"), false);
  assert.equal(enabled(null, "play.throwingwood.com"), false);
});

// docs/ANALYTICS.md is the one list: every name the web counts is in it.
test("docs/ANALYTICS.md lists every screen and action the web counts", async () => {
  const doc = await fs.readFile("docs/ANALYTICS.md", "utf8");
  for (const name of [...SCREENS, ...ACTIONS])
    assert.ok(doc.includes(`\`${name}\``), name);
});

test("during a Kid match only its start and its end are counted", () => {
  const { c } = make();
  c.setKid(true);
  c.action("match_started_kid");
  c.screen("/solo");
  c.action("scene_day");
  c.action("feedback_sent");
  c.action("share_card_made");
  c.action("match_resigned");
  c.action("match_finished_kid");
  assert.deepEqual(c.pending(), [
    { kind: "action", name: "match_finished_kid", count: 1 },
    { kind: "action", name: "match_started_kid", count: 1 },
  ]);
  c.setKid(false);
  c.action("feedback_sent");
  assert.equal(c.pending().length, 3);
});

test("Kid mode's page counts nothing, not even a Kid match's start and end", () => {
  const { c } = make();
  c.hush();
  c.setKid(true);
  c.action("match_started_kid");
  c.screen("/solo");
  c.action("match_finished_kid");
  c.setKid(false);
  c.action("match_started_solo");
  assert.deepEqual(c.pending(), []);
});
