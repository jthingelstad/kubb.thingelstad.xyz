// tools/api-latency.mjs's sums from Logs Insights rows (it only reads logs).
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  functionSummary,
  percentile,
  rowsOf,
} from "../../tools/api-latency.mjs";

test("api latency: rows, percentiles and each function's cold starts", () => {
  assert.deepEqual(
    rowsOf([
      [
        { field: "route", value: "pitches/list" },
        { field: "n", value: "12" },
        { field: "@ptr", value: "x" },
      ],
    ]),
    [{ route: "pitches/list", n: 12 }],
  );
  assert.equal(percentile([5, 1, 3, 2, 4], 50), 3);
  assert.equal(percentile([5, 1, 3, 2, 4], 100), 5);
  assert.equal(percentile([], 50), null);
  const [site, push, unknown] = functionSummary({
    streams: [
      { stream: "a", fn: "site" },
      { stream: "b", fn: "site" },
      { stream: "c", fn: "push" },
    ],
    reports: [
      { stream: "a", invocations: 10, init: 500 },
      { stream: "b", invocations: 3, init: 600 },
      { stream: "c", invocations: 2, init: 400 },
      { stream: "d", invocations: 1 },
    ],
    first: [
      { stream: "a", ms: 1000, route: "pitches/list" },
      { stream: "b", ms: 200, route: "account" },
    ],
  });
  assert.equal(site.function, "site");
  assert.equal(site.invocations, 13);
  assert.equal(site.coldStarts, 2);
  assert.deepEqual(site.initMs, { p50: 500, p95: 600, max: 600 });
  assert.deepEqual(site.coldRequestMs, { p50: 800, p95: 1500, max: 1500 });
  assert.equal(push.coldStarts, 1);
  assert.equal(push.coldRequestMs.p50, null);
  assert.match(unknown.function, /^unknown/);
  assert.equal(unknown.coldStarts, 0);
});
