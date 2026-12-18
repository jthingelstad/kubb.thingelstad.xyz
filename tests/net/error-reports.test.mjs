// The clients' error reports, kept for good (API.md "An error report"): the object the api
// keeps under errors/ (backend/api/records.mjs) and the tool that groups them by fault
// (tools/errors.mjs). The call itself is tested in tests/api/api.test.mjs.
import assert from "node:assert/strict";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import { createApi } from "../../backend/api/core.mjs";
import { errorFingerprint } from "../../backend/api/checks.mjs";
import { memoryStore } from "../../backend/api/memory-store.mjs";
import {
  errorKey,
  errorText,
  memoryRecords,
  s3Errors,
} from "../../backend/api/records.mjs";
import {
  describeGroup,
  describeTags,
  fingerprintOf,
  groupErrors,
} from "../../tools/errors.mjs";

const T0 = Date.UTC(2026, 11, 18, 15, 0, 0);
const DAY = 24 * 3600 * 1000;

test("an error report is kept gzipped under errors/<day>/, its fields as sent to the log", async () => {
  const sent = [];
  const keep = s3Errors({
    client: { send: async (command) => sent.push(command.input) },
    bucket: "games",
  });
  const key = await keep({ t: T0, error: '{"message":"x","front":"web"}' });
  assert.match(
    key,
    /^errors\/2026-12-18\/\d{13}-[2-9a-hjkmnp-z]{8}\.json\.gz$/,
  );
  const [put] = sent;
  assert.equal(put.Bucket, "games");
  assert.equal(put.Key, key);
  assert.equal(put.ContentEncoding, "gzip");
  assert.deepEqual(JSON.parse(gunzipSync(put.Body).toString()), {
    t: T0,
    error: { message: "x", front: "web" },
  });
  assert.equal(
    errorKey({ t: T0, tail: "abcdefgh" }),
    `errors/2026-12-18/${T0}-abcdefgh.json.gz`,
  );
  assert.equal(errorText({ t: 5, error: "{}" }), '{"t":5,"error":{}}');
});

// Reports sent through the api and read back as `errors:show` reads them.
async function keptThroughApi(reports) {
  let t = T0;
  const records = memoryRecords();
  const api = createApi({
    store: memoryStore({ now: () => t }),
    keepError: records.keepError,
    now: () => t,
    log: () => {},
  });
  for (const [dt, r] of reports) {
    t = T0 + dt;
    const res = await api.handle({
      method: "POST",
      path: "/report",
      query: new URLSearchParams(),
      headers: {},
      body: Buffer.from(JSON.stringify({ r })),
    });
    assert.equal(res.status, 200, res.body);
  }
  return [...records.kept].map(([key, text]) => ({
    ...JSON.parse(String(text)),
    file: `build/${key}`,
  }));
}

const WEB = {
  kind: "error",
  source: "error",
  message: "TypeError: x is undefined",
  stack:
    "TypeError: x is undefined\n    at f (https://play.throwingwood.com/assets/main-AB12CD34.js:12:34)",
  version: "3.2.12",
  commit: "16c1be7",
  engine: "3.2.0",
  client: "web",
  mode: "solo",
  os: "ios",
  browser: "safari",
  installed: false,
};
const APP = {
  kind: "error",
  source: "error",
  message: "PitchError: no seat 3",
  stack: "KubbPitch/PitchController.swift:412",
  version: "3.2.0",
  build: "877",
  engine: "3.2.0",
  client: "ios",
  mode: "pitch",
  os: "ios",
};

test("errors:show groups one fault's reports, the most common first", async () => {
  const entries = await keptThroughApi([
    [0, APP],
    [1000, WEB],
    [
      DAY,
      {
        ...WEB,
        version: "3.2.13",
        commit: "abcdef1",
        os: "android",
        browser: "chrome",
        stack:
          "TypeError: x is undefined\n    at f (https://throwingwood.com/assets/main-ZZ99YY88.js:40:2)",
      },
    ],
    [2 * DAY, { ...APP, message: "PitchError: no seat 4", build: "878" }],
    [3 * DAY, WEB],
  ]);
  const groups = groupErrors(entries);
  assert.equal(groups.length, 2);
  const [web, app] = groups;
  assert.equal(web.count, 3);
  assert.equal(web.first, T0 + 1000);
  assert.equal(web.last, T0 + 3 * DAY);
  assert.deepEqual([...web.clients], [["web", 3]]);
  assert.deepEqual([...web.versions].sort(), [
    ["web 3.2.12 16c1be7", 2],
    ["web 3.2.13 abcdef1", 1],
  ]);
  assert.deepEqual([...web.engines], [["3.2.0", 3]]);
  assert.equal(web.devices.get("ios safari"), 2);
  assert.equal(web.devices.get("android chrome"), 1);
  assert.equal(app.count, 2);
  assert.equal(app.message, "PitchError: no seat 4", "the latest report's");
  assert.deepEqual([...app.versions].sort(), [
    ["ios 3.2.0 (877)", 1],
    ["ios 3.2.0 (878)", 1],
  ]);
  const lines = describeGroup(web, 1).join("\n");
  assert.match(lines, /^#1 {2}3 reports {2}fp [0-9a-f]{16} /);
  assert.match(
    lines,
    /Versions: web 3\.2\.12 16c1be7 ×2, web 3\.2\.13 abcdef1 ×1/,
  );
  assert.match(lines, /Latest: build\/errors\/\d{4}-\d{2}-\d{2}\//);
  // what is kept names no one: the fields the log line has, nothing more
  for (const e of entries)
    assert.deepEqual(
      Object.keys(e.error).sort(),
      Object.keys(e.error)
        .filter((k) =>
          [
            "source",
            "message",
            "stack",
            "version",
            "commit",
            "build",
            "engine",
            "mode",
            "os",
            "browser",
            "installed",
            "sig",
            "fp",
            "front",
          ].includes(k),
        )
        .sort(),
    );
});

test("errors:show prints a device's text without control characters", () => {
  const [g] = groupErrors([
    {
      t: T0,
      error: {
        message: "bad\u001b[31m red\u202e",
        stack: "at x\u0007 (a.js:1:2)",
        front: "web",
        fp: "0123456789abcdef",
      },
    },
  ]);
  const text = describeGroup(g).join("\n");
  assert.ok(!/[\u0000-\u0009\u000b-\u001f\u202e]/.test(text), text);
});

test("a kept report with no fp is grouped by the same fingerprint the api makes", () => {
  const e = {
    message: "Index 12 out of range",
    stack: "A/B.swift:3",
    front: "ios",
  };
  assert.equal(fingerprintOf(e), errorFingerprint({ ...e, client: "ios" }));
  assert.equal(
    fingerprintOf({ ...e, fp: "feedfacefeedface" }),
    "feedfacefeedface",
  );
});

test("a report's match tags: a game's replay is saved while it is served, a pitch only linked", async () => {
  const asked = [];
  const saved = [];
  const answers = {
    "#2B9CDXYZ": {
      kind: "found",
      answer: {
        kind: "game",
        game: {
          tag: "#2B9CDXYZ",
          n: 3,
          pitch: { tag: "#K7QM3RXT", name: "Fjord" },
          players: [{}, {}],
        },
        replay: { start: "{}", log: [] },
      },
    },
    "#K7QM3RXT": {
      kind: "found",
      answer: {
        kind: "pitch",
        pitch: { name: "Fjord", code: "ABCD", players: [{ name: "Gerda" }] },
      },
    },
    "#3C9CDXYZ": {
      kind: "found",
      answer: {
        kind: "game",
        game: { n: 1, pitch: null, players: [{}], expired: true },
        replay: null,
      },
    },
  };
  const tools = {
    lookup: async (tag) => (asked.push(tag), answers[tag] ?? { kind: "none" }),
    save: async (code, answer) => (
      saved.push([code, answer.kind]),
      `build/errors/tags/${code}.json`
    ),
  };
  const lines = await describeTags(
    { gameTag: "#2B9CDXYZ", pitchTag: "#K7QM3RXT" },
    tools,
  );
  assert.deepEqual(asked, ["#2B9CDXYZ", "#K7QM3RXT"]);
  assert.deepEqual(saved, [["2B9CDXYZ", "game"]]);
  assert.match(
    lines[0],
    /^ {2}Game #2B9CDXYZ: game 3 of a pitch, 2 seats, .*replay saved to build\/errors\/tags\/2B9CDXYZ\.json$/,
  );
  assert.equal(
    lines[1],
    "  Pitch #K7QM3RXT: https://play.throwingwood.com/t/K7QM3RXT",
  );
  // never the pitch's code, its name or a player's
  assert.doesNotMatch(lines.join("\n"), /ABCD|Fjord|Gerda/);
  const device = await describeTags({ gameTag: "#3C9CDXYZ" }, tools);
  assert.match(
    device[0],
    /a match on one device, 1 seat, .*no replay: a match on one device keeps none/,
  );
  const gone = await describeTags({ gameTag: "#4D9CDXYZ" }, tools);
  assert.match(gone[0], /no such tag/);
  assert.deepEqual(await describeTags({ gameTag: "nope" }, tools), []);
});
