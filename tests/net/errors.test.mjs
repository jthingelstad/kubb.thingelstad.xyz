// The web game's error reports (src/net/errors.js): what is read from a browser event,
// what is scrubbed, what is never sent, and how often.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ErrorReporter,
  ERROR_FIELDS,
  ERROR_LIMITS,
  PER_DAY,
  PER_PAGE,
  STACK_LINES,
  STORE_KEY,
  errorReport,
  errorsEnabled,
  firstFrame,
  modeOf,
  ours,
  platformOf,
  readEvent,
  scrubMessage,
  scrubText,
} from "../../src/net/errors.js";

const ORIGIN = "https://play.throwingwood.com";
const T0 = Date.UTC(2026, 11, 4, 16, 0, 0);

function memoryStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    map: m,
  };
}

function boom(message, line = 12) {
  const e = new TypeError(message);
  e.stack = `TypeError: ${message}\n    at f (${ORIGIN}/assets/main-AB12.js:${line}:34)\n    at g (${ORIGIN}/assets/main-AB12.js:99:1)`;
  return {
    type: "error",
    message,
    error: e,
    filename: `${ORIGIN}/assets/main-AB12.js`,
  };
}

function reporter(over = {}) {
  const sent = [];
  let t = T0;
  const r = new ErrorReporter({
    on: true,
    base: "/api",
    origin: ORIGIN,
    storage: memoryStorage(),
    now: () => t,
    send: (url, body) => sent.push({ url, body: JSON.parse(body) }),
    context: {
      version: "1.30.0",
      commit: "16c1be7",
      engine: "1.13.0",
      mode: "solo",
      os: "ios",
      browser: "safari",
      installed: true,
    },
    ...over,
  });
  return { r, sent, tick: (ms) => (t += ms) };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

test("an uncaught error goes once to /api/report as kind error, with only its fields", async () => {
  const { r, sent } = reporter();
  const got = r.capture(boom("x is undefined"));
  await settle();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].url, "/api/report");
  assert.deepEqual(sent[0].body.r, got);
  assert.equal(got.kind, "error");
  assert.equal(got.source, "error");
  assert.equal(got.message, "TypeError: x is undefined");
  assert.match(got.stack, /main-AB12\.js:12:34/);
  assert.equal(got.version, "1.30.0");
  assert.equal(got.installed, true);
  for (const k of Object.keys(got)) assert.ok(ERROR_FIELDS.includes(k), k);
  // the same error again is not sent again
  r.capture(boom("x is undefined"));
  await settle();
  assert.equal(sent.length, 1);
});

test("an unhandled rejection: an Error, an ApiError's code, a plain value", () => {
  const { r } = reporter();
  const e = new Error("no answer");
  e.name = "ApiError";
  e.code = "timeout";
  const a = r.capture({ type: "unhandledrejection", reason: e });
  assert.equal(a.source, "rejection");
  assert.equal(a.message, "ApiError (timeout): no answer");
  const b = r.capture({ type: "unhandledrejection", reason: "just text" });
  assert.equal(b.message, "just text");
  assert.equal(b.stack, undefined);
  const c = r.capture({ type: "unhandledrejection", reason: undefined });
  assert.equal(c.message, "undefined");
});

test("at most PER_PAGE a page and PER_DAY a day on the device", async () => {
  const storage = memoryStorage();
  const { r, sent } = reporter({ storage });
  for (let i = 0; i < PER_PAGE + 3; i++) r.capture(boom(`e${i}`, i + 1));
  await settle();
  assert.equal(sent.length, PER_PAGE);
  // new pages the same day share the day's count
  let pages = 0;
  while (JSON.parse(storage.getItem(STORE_KEY)).n < PER_DAY && pages < 10) {
    const next = reporter({ storage });
    for (let i = 0; i < PER_PAGE; i++) next.r.capture(boom(`p${pages}-${i}`));
    pages++;
  }
  assert.equal(JSON.parse(storage.getItem(STORE_KEY)).n, PER_DAY);
  const late = reporter({ storage });
  assert.equal(late.r.capture(boom("one more")), null);
  // the next day is a new count
  late.tick(24 * 3600 * 1000);
  assert.ok(late.r.capture(boom("tomorrow")));
});

test("not ours: other origins, extensions, Script error., ResizeObserver, resources", () => {
  const { r, sent } = reporter();
  assert.equal(
    r.capture({ ...boom("x"), filename: "https://evil.example/inject.js" }),
    null,
  );
  const ext = boom("y");
  ext.error.stack = "Error: y\n    at chrome-extension://abc/content.js:1:2";
  assert.equal(r.capture(ext), null);
  assert.equal(
    r.capture({ type: "error", message: "Script error.", filename: "" }),
    null,
  );
  assert.equal(
    r.capture({
      type: "error",
      message: "ResizeObserver loop completed with undelivered notifications.",
    }),
    null,
  );
  // an image that failed to load
  assert.equal(r.capture({ type: "error" }), null);
  assert.equal(sent.length, 0);
  assert.equal(ours({ message: "m", stack: "", file: "" }, ORIGIN), true);
  // a script written into the page itself (a wallet extension's, iOS Safari,
  // 2026-12-06): its file is the page, never one of the game's script files
  assert.equal(
    ours(
      {
        message:
          "TypeError: undefined is not an object (evaluating 'window.ethereum.selectedAddress = undefined')",
        stack: `global code@${ORIGIN}/p/abcdefgh23:1:16`,
        file: `${ORIGIN}/p/abcdefgh23`,
      },
      ORIGIN,
    ),
    false,
  );
  assert.equal(
    ours({ message: "m", stack: "", file: `${ORIGIN}/` }, ORIGIN),
    false,
  );
  // the game's own script files are its own, with or without a query
  assert.equal(
    ours(
      { message: "m", stack: "", file: `${ORIGIN}/assets/main-AB12.js` },
      ORIGIN,
    ),
    true,
  );
  assert.equal(
    ours({ message: "m", stack: "", file: `${ORIGIN}/js/pwa.js?v=2` }, ORIGIN),
    true,
  );
});

test("off: nothing is sent, but a test hook still sees it; a throwing send is swallowed", async () => {
  const seen = [];
  const { r, sent } = reporter({ on: false, onReport: (x) => seen.push(x) });
  r.capture(boom("quiet"));
  await settle();
  assert.equal(sent.length, 0);
  assert.equal(seen.length, 1);
  const loud = reporter({
    send: () => {
      throw new Error("offline");
    },
  });
  assert.ok(loud.r.capture(boom("still fine")));
  await settle();
  const none = reporter({ on: false });
  assert.equal(none.r.capture(boom("x")), null);
});

test("scrubbed: queries, fragments and pitch codes never leave", () => {
  const code = "abcdefgh23";
  assert.equal(
    scrubText(`at f (${ORIGIN}/p/${code}?solo=1#x:3:4)`),
    `at f (${ORIGIN}/p/-:3:4)`,
  );
  assert.equal(scrubText(`${ORIGIN}/e/${code}`), `${ORIGIN}/e/-`);
  assert.equal(
    scrubMessage(`Pitch ${code} closed (${ORIGIN}/api/replay?pitch=${code})`),
    `Pitch - closed (${ORIGIN}/api/replay)`,
  );
  assert.equal(scrubText(scrubText(`${ORIGIN}/p/${code}?a`)), `${ORIGIN}/p/-`);
  // words are not codes
  assert.equal(
    scrubMessage("Cannot read properties"),
    "Cannot read properties",
  );
  const r = errorReport(
    readEvent({
      type: "unhandledrejection",
      reason: Object.assign(new Error(`no pitch ${code}`), {
        stack: `Error\n at ${ORIGIN}/p/${code}?watch=1:1:2`,
      }),
    }),
  );
  assert.ok(!JSON.stringify(r).includes(code));
  assert.ok(!JSON.stringify(r).includes("watch=1"));
  // a normal Error's stack repeats its message in its first line
  const plain = new Error(`no pitch ${code}`);
  assert.ok(plain.stack.includes(code));
  const r2 = errorReport(
    readEvent({ type: "unhandledrejection", reason: plain }),
  );
  assert.ok(r2.stack.startsWith("Error: no pitch -"), r2.stack);
  assert.ok(!JSON.stringify(r2).includes(code));
  // the page's own code, whatever it is made of, goes exactly
  for (const own of ["aaaaaaaaaa", "2345678923"]) {
    const r3 = errorReport(
      readEvent({
        type: "unhandledrejection",
        reason: new Error(`no pitch ${own}`),
      }),
      { codes: [own] },
    );
    assert.ok(!JSON.stringify(r3).includes(own), JSON.stringify(r3));
    assert.equal(r3.message, "Error: no pitch -");
  }
  // an address keeps its path: the game's script names are not codes
  assert.equal(
    scrubMessage(`at f (${ORIGIN}/assets/main-WJ2TM5K2.js:1:2)`),
    `at f (${ORIGIN}/assets/main-WJ2TM5K2.js:1:2)`,
  );
});

test("cut to the limits", () => {
  const e = boom("m".repeat(1000));
  e.error.stack = Array.from(
    { length: 100 },
    (_, i) => `at f${i} (${ORIGIN}/a.js:${i}:1)`,
  ).join("\n");
  const r = errorReport(readEvent(e));
  assert.ok([...r.message].length <= ERROR_LIMITS.messageChars);
  assert.ok([...r.stack].length <= ERROR_LIMITS.stackChars);
  assert.equal(STACK_LINES, 60);
  assert.equal(r.stack.split("\n").length, STACK_LINES);
});

test("the device in short fixed lists, the mode, where it is on", () => {
  const ua = {
    iphone:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
    ipadDesktop:
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15",
    chromeIos:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1",
    android:
      "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36",
    samsung:
      "Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0 Mobile Safari/537.36",
    edge: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 Edg/131.0",
    firefox:
      "Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0",
  };
  assert.deepEqual(platformOf(ua.iphone), { os: "ios", browser: "safari" });
  assert.deepEqual(platformOf(ua.ipadDesktop, 5), {
    os: "ios",
    browser: "safari",
  });
  assert.deepEqual(platformOf(ua.ipadDesktop, 0), {
    os: "mac",
    browser: "safari",
  });
  assert.deepEqual(platformOf(ua.chromeIos), { os: "ios", browser: "chrome" });
  assert.deepEqual(platformOf(ua.android), {
    os: "android",
    browser: "chrome",
  });
  assert.deepEqual(platformOf(ua.samsung), {
    os: "android",
    browser: "samsung",
  });
  assert.deepEqual(platformOf(ua.edge), { os: "windows", browser: "edge" });
  assert.deepEqual(platformOf(ua.firefox), { os: "linux", browser: "firefox" });
  assert.deepEqual(platformOf(""), { os: "other", browser: "other" });
  assert.equal(modeOf("pitch", "?solo=1"), "solo");
  assert.equal(modeOf("pitch", "?watch=1"), "watch");
  assert.equal(modeOf("pitch", "?observe=1"), "observe");
  assert.equal(modeOf("pitch", ""), "pitch");
  assert.equal(modeOf("home", ""), "home");
  assert.equal(modeOf("something", ""), "other");
  assert.equal(
    errorsEnabled({ host: "play.throwingwood.com" }, "play.throwingwood.com"),
    true,
  );
  assert.equal(
    errorsEnabled({ host: "play.throwingwood.com" }, "127.0.0.1"),
    false,
  );
  assert.equal(errorsEnabled(null, "play.throwingwood.com"), false);
  assert.equal(firstFrame("Error: x\n    at f (a.js:1:2)"), "at f (a.js:1:2)");
});
