import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import test from "node:test";
import { analyzeReport } from "../../src/pitchside/report.js";
import {
  MAX_BYTES,
  MAX_LINE_BYTES,
  readReport,
} from "../../src/pitchside/read.js";

const fixture = (name) =>
  readFileSync(
    new URL("../fixtures/pitchside/" + name + ".txt", import.meta.url),
    "utf8",
  );

test("the tagged reader and the archived game keep their release bytes", () => {
  execFileSync(process.execPath, ["tools/pitchside-notation.mjs", "check"]);
});

test("US Nationals, July 2011: the six figures keep Pitchside's scoresheet order and values", () => {
  const r = analyzeReport(fixture("us-nationals-2011"));
  assert.equal(r.result, "Team Knockerheads beat Kubbsicles");
  assert.equal(r.detail, "King down in turn 8");
  assert.deepEqual(
    r.metrics.map((m) => [m.label, m.A, m.B]),
    [
      ["Hit %", "15 of 24 · 63%", "16 of 24 · 67%"],
      ["1st baton efficiency", "7 of 16 · 44%", "7 of 20 · 35%"],
      [
        "Zero B @ T#",
        "Not reached. 1 base kubb left.",
        "T17 · turn 6, baton 5",
      ],
      ["Rethrows", "0 of 16", "2 of 20"],
      [
        "Batons to clear the field",
        "4 on average, 3 of 3 turns cleared",
        "3.7 on average, 3 of 3 turns cleared",
      ],
      ["From 8 metres", "4 of 12 · 33%", "6 of 13 · 46%"],
    ],
  );
  assert.equal(r.turnCount, 8);
  assert.deepEqual(r.turns[0], {
    turn: 1,
    side: "A",
    summary: "nothing felled",
    hits: 0,
    batons: 6,
    note: "0-fer on the open.",
  });
  assert.deepEqual(
    r.players.find((p) => p.id === "m"),
    {
      id: "m",
      name: "Mark Blazel",
      side: "A",
      hits: 8,
      batons: 12,
      hitPct: 8 / 12,
    },
  );
  assert.deepEqual(r.warnings, []);
});

// Pitchside's own real Throwing Wood export, with fictional team and player names.
// PitchsideKit/Tests/NotationTests/Fixtures/six-pack-v-full-house.txt at 5b00d0d.
test("the Throwing Wood export matches native winners, attributed batons and zero-base spot", () => {
  const r = analyzeReport(fixture("throwing-wood"));
  assert.equal(r.result, "Full House beat Six Pack");
  assert.equal(r.detail, "King down in turn 12");
  assert.equal(r.turnCount, 12);
  assert.equal(r.players.length, 12);
  assert.deepEqual(r.players[0], {
    id: "wes",
    name: "Wes",
    side: "A",
    hits: 2,
    batons: 6,
    hitPct: 2 / 6,
  });
  assert.equal(r.metrics[2].B, "T30 · turn 10, baton 6");
  assert.deepEqual(r.warnings, []);
});

test("missing denominators, missing throwers and an unplayed side stay explicit", () => {
  const r = analyzeReport("1. G");
  assert.equal(r.detail, "Resignation in turn 1");
  assert.equal(r.metrics[0].A, "0 of 0 · -");
  assert.equal(r.metrics[1].B, "0 of 0 · -");
  assert.equal(r.metrics[4].B, "No field kubbs to clear");
  assert.equal(r.metrics[5].A, "None thrown");
  assert.deepEqual(r.players, []);
  assert.equal(r.turns[0].summary, "resigned");
  assert.equal(r.turns[0].batons, 0);
});

test("unprefixed throws are attributed only to a sole Throwing Wood roster member", () => {
  const header = '[Team A Players "Maya (m)"]\n';
  assert.deepEqual(analyzeReport(header + "1. - G").players, []);
  const scored = '[Scored by "Throwing Wood 1"]\n';
  assert.deepEqual(analyzeReport(scored + header + "1. - G").players, [
    { id: "m", name: "Maya", side: "A", hits: 0, batons: 1, hitPct: 0 },
  ]);
  assert.deepEqual(
    analyzeReport(scored + '[Team A Players "Maya (m), Sam (s)"]\n1. - G')
      .players,
    [],
  );
});

test("the native lenient reader keeps readable older games and reports their notation issues", () => {
  const r = analyzeReport('[Team A "A"]\n1. F- G');
  assert.equal(r.winner, "B");
  assert.ok(r.warnings.some((w) => w.includes('Read "F-" as F')));
  assert.ok(
    r.warnings.some((w) => w.includes("grammar could not read line 2")),
  );
  assert.throws(
    () => analyzeReport("a meaningless document"),
    /not a Planet Kubb/,
  );
  assert.throws(() => analyzeReport("1. - -"), /no recorded result/);
  assert.throws(
    () => analyzeReport('[Rules "Kid rules, six from the start"]\n1. - G'),
    /Kid rules/,
  );
});

test("limits count UTF-8 bytes per file and per line, with CR or LF boundaries", () => {
  const line = "#" + "é".repeat(MAX_LINE_BYTES / 2 - 1) + "x"; // exactly 8192 UTF-8 bytes
  assert.equal(analyzeReport('[Team A "A"]\r\n1. G\r\n' + line).winner, "B");
  assert.throws(() => analyzeReport("1. G\n" + line + "x"), /8 KiB/);
  assert.throws(() => analyzeReport("é".repeat(MAX_BYTES / 2 + 1)), /256 KiB/);
  const good = "1. G\n" + "\n".repeat(MAX_BYTES - 5);
  assert.equal(analyzeReport(good).winner, "B");
  assert.throws(() => analyzeReport(good + "\n"), /256 KiB/);
});

test("aborted and oversize reads stop before starting a worker", async () => {
  await assert.rejects(
    readReport("1. G", "unused", { signal: AbortSignal.abort() }),
    { name: "AbortError" },
  );
  await assert.rejects(
    readReport("x".repeat(MAX_BYTES + 1), "unused"),
    /256 KiB/,
  );
});
