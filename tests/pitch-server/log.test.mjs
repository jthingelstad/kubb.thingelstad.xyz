// The pitch server's log lines (backend/pitch-server/src/log.mjs): what is written, when,
// and at which level. The deployed Workers set LOG; `wrangler dev` and the tests do not.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  caught,
  LOG_EVENTS,
  say,
  short,
} from "../../backend/pitch-server/src/log.mjs";

function sink() {
  const lines = [];
  const at = (level) => (line) => lines.push({ level, line });
  return { lines, log: at("log"), warn: at("warn"), error: at("error") };
}

test("a failure is always written; the rest only when LOG is on", () => {
  const quiet = sink();
  for (const event of Object.keys(LOG_EVENTS))
    say({}, event, { pitch: "abcdefgh23" }, quiet);
  assert.deepEqual(
    quiet.lines.map((l) => [l.level, l.line.event]),
    [
      ["warn", "push-failed"],
      ["warn", "push-dropped"],
      ["warn", "keep-too-long"],
      ["warn", "outbox-full"],
      ["warn", "push-capped"],
      ["warn", "listing-failed"],
      ["warn", "record-failed"],
      ["warn", "lobby-failed"],
      ["error", "alarm-failed"],
      ["error", "exception"],
    ],
  );
  const loud = sink();
  for (const event of Object.keys(LOG_EVENTS))
    say({ LOG: "1" }, event, { pitch: "abcdefgh23" }, loud);
  assert.equal(loud.lines.length, Object.keys(LOG_EVENTS).length);
  assert.deepEqual(loud.lines[0], {
    level: "log",
    line: { event: "join", pitch: "abcdefgh23" },
  });
});

test("a line is one object, and an event that is not on the list is no line", () => {
  const out = sink();
  assert.equal(say({ LOG: "1" }, "made-up", { a: 1 }, out), false);
  assert.equal(
    say(
      { LOG: "1" },
      "push-failed",
      {
        pitch: "abcdefgh23",
        k: "act:1:4",
        topic: "act",
        status: 503,
        tries: 1,
      },
      out,
    ),
    true,
  );
  assert.deepEqual(out.lines, [
    {
      level: "warn",
      line: {
        event: "push-failed",
        pitch: "abcdefgh23",
        k: "act:1:4",
        topic: "act",
        status: 503,
        tries: 1,
      },
    },
  ]);
  assert.equal(short(new Error("x".repeat(500))).length, 200);
  assert.equal(short(null), "");
});

test("caught: an error nothing else caught is written as an exception and thrown again", async () => {
  const out = sink();
  assert.equal(
    await caught({}, "alarm", { pitch: "abcdefgh23" }, async () => 7, out),
    7,
  );
  assert.equal(out.lines.length, 0);
  await assert.rejects(
    caught(
      {},
      "alarm",
      { pitch: "abcdefgh23" },
      async () => {
        throw new TypeError("no such row");
      },
      out,
    ),
    /no such row/,
  );
  assert.deepEqual(out.lines, [
    {
      level: "error",
      line: {
        event: "exception",
        where: "alarm",
        pitch: "abcdefgh23",
        name: "TypeError",
        message: "no such row",
      },
    },
  ]);
});
