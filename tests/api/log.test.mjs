// The functions' error lines (backend/log.mjs, API.md "Logs"): where it happened, the
// error's name, message and the first frames of its stack, never an email address; and
// a background job that throws writes its line before Lambda tries it again.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  errorLine,
  logLine,
  noAddresses,
  stackOf,
  STACK_LINES,
} from "../../backend/log.mjs";
import { makeHandler } from "../../backend/api/handler.mjs";

function captured(run) {
  const lines = [];
  const was = [console.log, console.error];
  console.log = (l) => lines.push(["log", l]);
  console.error = (l) => lines.push(["error", l]);
  try {
    run();
  } finally {
    [console.log, console.error] = was;
  }
  return lines.map(([level, l]) => [
    level,
    typeof l === "string" ? JSON.parse(l) : l,
  ]);
}

test("errorLine: where, name, message and the stack's first frames", () => {
  const line = errorLine("signin mail", new RangeError("too far"));
  assert.equal(line.event, "error");
  assert.equal(line.error, "signin mail");
  assert.equal(line.name, "RangeError");
  assert.equal(line.message, "too far");
  assert.match(line.stack, /^at /);
  assert.ok(line.stack.split("\n").length <= STACK_LINES);
  // a thrown value that is no Error still says what it was
  assert.deepEqual(errorLine("x", "plain"), {
    event: "error",
    error: "x",
    name: undefined,
    message: "plain",
    stack: undefined,
  });
  assert.equal(stackOf(null), undefined);
  const deep = new Error("deep");
  deep.stack = [
    "Error: deep",
    ...Array.from(
      { length: 30 },
      (_, i) => `    at f${i} (/var/task/a.mjs:${i}:1)`,
    ),
  ].join("\n");
  assert.equal(stackOf(deep).split("\n").length, STACK_LINES);
});

test("logLine: an error line never carries an email address", () => {
  const lines = captured(() => {
    logLine(
      errorLine(
        "signin mail",
        new Error("Email address is not verified: Pat.Doe+x@mail.example.org"),
      ),
    );
    logLine({ event: "request", route: "x@y.example.com" });
  });
  assert.equal(lines[0][0], "error");
  assert.equal(lines[0][1].message, "Email address is not verified: <address>");
  // other lines are written as they are
  assert.equal(lines[1][0], "log");
  assert.equal(lines[1][1].route, "x@y.example.com");
  assert.equal(noAddresses("no one here"), "no one here");
  assert.equal(noAddresses(7), 7);
});

test("makeHandler: a verify or device check job that throws logs why and throws again", async () => {
  const lines = [];
  const handle = makeHandler(
    {
      verify: async () => {
        throw new Error("getGame failed");
      },
      deviceCheck: async () => ({ check: "ok" }),
    },
    (l) => lines.push(l),
  );
  await assert.rejects(handle({ verify: { pitch: "p", n: 1 } }), /getGame/);
  assert.equal(lines.length, 1);
  assert.equal(lines[0].error, "verify job");
  assert.equal(lines[0].message, "getGame failed");
  assert.deepEqual(await handle({ deviceCheck: {} }), { check: "ok" });
  assert.equal(lines.length, 1);
});
