// The hand-off of a browser's saved settings from throwingwood.com to the game's own
// host (src/net/handoff.js), with a fake frame, window and storage.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";
import {
  HANDOFF_DONE,
  HANDOFF_FROM,
  HANDOFF_HOST,
  handedKey,
  takeKeys,
  takeOldStorage,
} from "../../src/net/handoff.js";
import { ORIGIN, PLAY_HOST } from "../../src/site/site.mjs";
import { GAME_HOST, PUBLIC_ORIGIN, linkOrigin } from "../../src/site/config.js";

function storage(init = {}) {
  const map = new Map(Object.entries(init));
  return {
    map,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    key: (i) => [...map.keys()][i] ?? null,
    get length() {
      return map.size;
    },
  };
}

// A page with one frame, whose answer the test posts.
function page() {
  const listeners = new Set();
  const frames = [];
  const win = {
    addEventListener: (type, fn) => type === "message" && listeners.add(fn),
    removeEventListener: (type, fn) => listeners.delete(fn),
  };
  const doc = {
    createElement: () => {
      const frame = {
        contentWindow: {},
        style: {},
        setAttribute() {},
        removed: false,
        remove() {
          this.removed = true;
        },
      };
      frames.push(frame);
      return frame;
    },
    body: { append() {} },
  };
  const post = (data, { origin = HANDOFF_FROM, source } = {}) => {
    for (const fn of [...listeners])
      fn({ data, origin, source: source ?? frames[0].contentWindow });
  };
  return { win, doc, frames, post, listeners };
}

test("the hand-off's hosts are the site's", () => {
  assert.equal(HANDOFF_FROM, ORIGIN);
  assert.equal(HANDOFF_HOST, PLAY_HOST);
});

test("only the game's keys are handed, and never the mark", () => {
  assert.ok(handedKey("kubb:name"));
  assert.ok(handedKey("kubb.member"));
  assert.ok(handedKey("kubb.pitch.abcd2345"));
  assert.ok(!handedKey(HANDOFF_DONE));
  assert.ok(!handedKey("other"));
  assert.ok(!handedKey(7));
});

test("a key already here is kept; the others are copied", () => {
  const s = storage({ "kubb:name": '"Mighty Maple"' });
  const n = takeKeys(s, {
    "kubb:name": '"Lucky Larch"',
    "kubb:muted": "true",
    "kubb.member": "m-1",
    "kubb:handoff": "1",
    elsewhere: "x",
    "kubb:bad": 3,
  });
  assert.equal(n, 2);
  assert.equal(s.getItem("kubb:name"), '"Mighty Maple"');
  assert.equal(s.getItem("kubb:muted"), "true");
  assert.equal(s.getItem("kubb.member"), "m-1");
  assert.equal(s.getItem("elsewhere"), null);
  assert.equal(s.getItem("kubb:handoff"), null);
  assert.equal(takeKeys(s, null), 0);
  assert.equal(takeKeys(s, ["kubb:x"]), 0);
});

test("on another host nothing is framed", async () => {
  const p = page();
  const s = storage();
  for (const host of ["throwingwood.com", "127.0.0.1", "localhost"])
    assert.equal(
      await takeOldStorage({ host, storage: s, doc: p.doc, win: p.win }),
      "elsewhere",
    );
  assert.equal(p.frames.length, 0);
  assert.equal(s.length, 0);
});

test("the first time on the game's host: the keys come over, once", async () => {
  const p = page();
  const s = storage({ "kubb:muted": "false" });
  const going = takeOldStorage({
    host: HANDOFF_HOST,
    storage: s,
    doc: p.doc,
    win: p.win,
    waitMs: 5000,
  });
  assert.equal(p.frames[0].src, "https://throwingwood.com/handoff/");
  // another origin, another window or another message is not the answer
  p.post(
    { kubbHandoff: 1, keys: { "kubb:name": '"Evil"' } },
    { origin: "https://x.example" },
  );
  p.post({ kubbHandoff: 1, keys: { "kubb:name": '"Evil"' } }, { source: {} });
  p.post({ hello: 1 });
  assert.equal(s.getItem("kubb:name"), null);
  p.post({
    kubbHandoff: 1,
    keys: { "kubb:name": '"Lucky Larch"', "kubb:muted": "true" },
  });
  assert.equal(await going, "taken");
  assert.equal(s.getItem("kubb:name"), '"Lucky Larch"');
  assert.equal(s.getItem("kubb:muted"), "false");
  assert.ok(s.getItem(HANDOFF_DONE));
  assert.ok(p.frames[0].removed);
  assert.equal(p.listeners.size, 0);
  // and never again
  assert.equal(
    await takeOldStorage({
      host: HANDOFF_HOST,
      storage: s,
      doc: p.doc,
      win: p.win,
    }),
    "done",
  );
  assert.equal(p.frames.length, 1);
});

test("no answer in time: the game goes on, and does not wait again", async () => {
  const p = page();
  const s = storage();
  assert.equal(
    await takeOldStorage({
      host: HANDOFF_HOST,
      storage: s,
      doc: p.doc,
      win: p.win,
      waitMs: 5,
    }),
    "none",
  );
  assert.ok(s.getItem(HANDOFF_DONE));
  assert.ok(p.frames[0].removed);
});

test("throwingwood.com/handoff/ posts the game's keys to the game's host alone, and only framed", async () => {
  const code = await fs.readFile("public/js/handoff.js", "utf8");
  const run = (framed) => {
    const posts = [];
    const win = {};
    win.parent = framed
      ? { postMessage: (data, target) => posts.push({ data, target }) }
      : win;
    vm.runInNewContext(code, {
      window: win,
      localStorage: storage({
        "kubb:name": '"Lucky Larch"',
        "kubb.member": "m-1",
        other: "x",
      }),
    });
    return posts;
  };
  assert.deepEqual(run(false), []);
  const [post] = run(true);
  assert.equal(post.target, "https://play.throwingwood.com");
  // made in another realm: compared as JSON
  assert.deepEqual(JSON.parse(JSON.stringify(post.data)), {
    kubbHandoff: 1,
    keys: { "kubb:name": '"Lucky Larch"', "kubb.member": "m-1" },
  });
});

test("blocked storage, whose getter throws, never stops the page", async () => {
  const p = page();
  const desc = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    get() {
      throw new Error("SecurityError");
    },
  });
  try {
    assert.equal(
      await takeOldStorage({
        host: "throwingwood.com",
        doc: p.doc,
        win: p.win,
      }),
      "elsewhere",
    );
    assert.equal(
      await takeOldStorage({ host: HANDOFF_HOST, doc: p.doc, win: p.win }),
      "elsewhere",
    );
    assert.equal(p.frames.length, 0);
  } finally {
    if (desc) Object.defineProperty(globalThis, "localStorage", desc);
    else delete globalThis.localStorage;
  }
});

test("a pitch's link names throwingwood.com on the game's host, this page's origin elsewhere", () => {
  assert.equal(GAME_HOST, PLAY_HOST);
  assert.equal(PUBLIC_ORIGIN, ORIGIN);
  assert.equal(
    linkOrigin({
      hostname: "play.throwingwood.com",
      origin: "https://play.throwingwood.com",
    }),
    "https://throwingwood.com",
  );
  assert.equal(
    linkOrigin({ hostname: "127.0.0.1", origin: "http://127.0.0.1:4322" }),
    "http://127.0.0.1:4322",
  );
});
