// The site api's Web Function entry (backend/api/web.mjs): a Node HTTP server, on
// 127.0.0.1 only, around the same core.mjs api, and the logs it leaves.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";
import { createApi } from "../../backend/api/core.mjs";
import { memoryStore } from "../../backend/api/memory-store.mjs";
import {
  BODY_LIMIT,
  endpointOf,
  toRequest,
  webHandler,
} from "../../backend/api/web.mjs";
import { LIMITS, ORIGIN_HEADER } from "../../backend/api/checks.mjs";
import { logLine } from "../../backend/log.mjs";

const EDGE = "an-edge-key-for-the-web-tests";
const ORIGIN = "https://throwingwood.com";

// console.log and console.error's arguments while `fn` runs
async function captured(fn) {
  const lines = [];
  const { log, error } = console;
  console.log = (...a) => lines.push(...a);
  console.error = (...a) => lines.push(...a);
  try {
    await fn();
  } finally {
    console.log = log;
    console.error = error;
  }
  return lines;
}

async function serving(api, opts, fn) {
  const server = createServer(webHandler(api, opts));
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    return await fn(base);
  } finally {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  }
}

const siteApi = (logs = []) =>
  createApi({
    routes: "site",
    store: memoryStore(),
    origins: [ORIGIN],
    originKey: { key: async () => EDGE },
    limits: LIMITS,
    log: (e) => logs.push(e),
  });

test("web api: routes, the origin gate and errors as JSON, as on the function", async () => {
  const logs = [];
  await serving(siteApi(logs), {}, async (base) => {
    const nothing = await fetch(`${base}/api/nothing`);
    assert.equal(nothing.status, 404);
    assert.match(nothing.headers.get("content-type"), /application\/json/);
    assert.equal((await nothing.json()).error, "not-found");

    // the gate: no key, a wrong key, then CloudFront's key
    const none = await fetch(`${base}/api/report`, {
      method: "POST",
      body: "{}",
    });
    assert.equal(none.status, 403);
    assert.equal((await none.json()).error, "forbidden");
    const wrong = await fetch(`${base}/api/report`, {
      method: "POST",
      headers: { [ORIGIN_HEADER]: "wrong" },
      body: "{}",
    });
    assert.equal(wrong.status, 403);
    const bad = await fetch(`${base}/api/report`, {
      method: "POST",
      headers: { [ORIGIN_HEADER]: EDGE, origin: ORIGIN },
      body: "{not json",
    });
    assert.equal(bad.status, 400);
    assert.equal((await bad.json()).error, "bad-message");
    assert.equal(bad.headers.get("access-control-allow-origin"), ORIGIN);

    // a body past the route's own limit is core's to refuse
    const big = await fetch(`${base}/api/report`, {
      method: "POST",
      headers: { [ORIGIN_HEADER]: EDGE },
      body: "x".repeat(LIMITS.bodyBytes + 1),
    });
    assert.equal(big.status, 413);
    assert.equal((await big.json()).error, "too-big");

    // push is the push function's, not this one's
    assert.equal(
      (await fetch(`${base}/api/push`, { method: "POST", body: "{}" })).status,
      404,
    );
  });
  const lines = logs.filter((l) => l.event === "request");
  assert.deepEqual(
    lines.map((l) => [l.route, l.status, l.code]),
    [
      ["other", 404, "not-found"],
      ["report", 403, "forbidden"],
      ["report", 403, "forbidden"],
      ["report", 400, "bad-message"],
      ["report", 413, "too-big"],
      ["other", 404, "not-found"],
    ],
  );
  assert.ok(!JSON.stringify(logs).includes(EDGE));
});

test("web api: a body past the function's limit is refused before the api, with its request line", async () => {
  let asked = 0;
  const api = {
    handle: async () => {
      asked++;
      return { status: 200, headers: {}, body: "" };
    },
  };
  let res;
  const lines = await captured(() =>
    serving(api, { limit: 1000 }, async (base) => {
      res = await fetch(`${base}/api/game`, {
        method: "POST",
        body: "x".repeat(1001),
      });
      assert.equal(res.status, 413);
      assert.deepEqual(await res.json(), {
        error: "too-big",
        message: "That request is too big.",
      });
    }),
  );
  assert.equal(asked, 0);
  const [line] = lines.map((l) => (typeof l === "string" ? JSON.parse(l) : l));
  assert.equal(line.event, "request");
  assert.equal(line.route, "other");
  assert.equal(line.method, "POST");
  assert.equal(line.status, 413);
  assert.equal(line.code, "too-big");
  assert.equal(BODY_LIMIT, LIMITS.pushBytes);
});

test("web api: the request core sees, and its answer with a cookie", async () => {
  let seen;
  const api = {
    handle: async (req) => {
      seen = req;
      return {
        status: 200,
        headers: {
          "content-type": "application/json",
          "set-cookie": "__Host-tw_session=abc; Path=/; Secure; HttpOnly",
        },
        body: '{"ok":true}',
      };
    },
  };
  await serving(api, {}, async (base) => {
    const res = await fetch(`${base}/api/account?x=1&y=two`, {
      method: "POST",
      headers: {
        cookie: "__Host-tw_session=old",
        "CloudFront-Viewer-Address": "203.0.113.7:4567",
        "x-forwarded-for": "198.51.100.1",
        [ORIGIN_HEADER]: EDGE,
      },
      body: '{"a":1}',
    });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true });
    assert.deepEqual(res.headers.getSetCookie(), [
      "__Host-tw_session=abc; Path=/; Secure; HttpOnly",
    ]);
  });
  assert.equal(seen.method, "POST");
  assert.equal(seen.path, "/api/account");
  assert.equal(seen.query.get("y"), "two");
  assert.equal(seen.headers.cookie, "__Host-tw_session=old");
  assert.equal(seen.headers[ORIGIN_HEADER], EDGE);
  assert.equal(seen.ip, "203.0.113.7");
  assert.ok(Buffer.isBuffer(seen.body));
  assert.equal(seen.body.toString(), '{"a":1}');
});

test("web api: an api that throws answers 500 failed as JSON, and logs an error line", async () => {
  const api = {
    handle: async () => {
      throw new TypeError("boom");
    },
  };
  const lines = await captured(() =>
    serving(api, {}, async (base) => {
      const res = await fetch(`${base}/api/pitches/list`);
      assert.equal(res.status, 500);
      assert.equal(res.headers.get("cache-control"), "no-store");
      assert.deepEqual(await res.json(), {
        error: "failed",
        message: "Something went wrong.",
      });
    }),
  );
  const [line] = lines.map((l) => (typeof l === "string" ? JSON.parse(l) : l));
  // where, and what: the error's name, message and the first frames of its stack
  assert.equal(line.event, "error");
  assert.equal(line.error, "unhandled");
  assert.equal(line.name, "TypeError");
  assert.equal(line.message, "boom");
  assert.match(line.stack, /^at /);
});

test("web api: toRequest without a query, and endpoints", () => {
  const req = toRequest(
    {
      method: "GET",
      url: "/api/pitches/list",
      headers: { "x-forwarded-for": "198.51.100.1, 10.0.0.1" },
      socket: { remoteAddress: "10.0.0.1" },
    },
    Buffer.alloc(0),
  );
  assert.equal(req.path, "/api/pitches/list");
  assert.equal([...req.query].length, 0);
  assert.equal(req.ip, "198.51.100.1");
  assert.deepEqual(endpointOf("127.0.0.1:9001"), {
    host: "127.0.0.1",
    port: 9001,
  });
  assert.deepEqual(endpointOf("[::1]:80"), { host: "::1", port: 80 });
  assert.throws(() => endpointOf("nope"), /Invalid AWS_LAMBDA_HTTP_ENDPOINT/);
});

test("logLine: an object in a Web Function, so its fields stay fields; a line of JSON elsewhere", async () => {
  const saved = {
    format: process.env.AWS_LAMBDA_LOG_FORMAT,
    endpoint: process.env.AWS_LAMBDA_HTTP_ENDPOINT,
  };
  const restore = (k, v) =>
    v === undefined ? delete process.env[k] : (process.env[k] = v);
  try {
    delete process.env.AWS_LAMBDA_LOG_FORMAT;
    delete process.env.AWS_LAMBDA_HTTP_ENDPOINT;
    const plain = await captured(() => logLine({ event: "request", ms: 3 }));
    assert.deepEqual(plain, ['{"event":"request","ms":3}']);
    process.env.AWS_LAMBDA_HTTP_ENDPOINT = "127.0.0.1:9001";
    const web = await captured(() => logLine({ event: "request", ms: 3 }));
    assert.deepEqual(web, [{ event: "request", ms: 3 }]);
  } finally {
    restore("AWS_LAMBDA_LOG_FORMAT", saved.format);
    restore("AWS_LAMBDA_HTTP_ENDPOINT", saved.endpoint);
  }
});
