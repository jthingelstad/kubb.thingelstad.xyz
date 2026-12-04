// The hand-off of a browser's saved settings from throwingwood.com to the game's own
// host (src/net/handoff.js), with a fake frame, window and storage.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";
import {
  HANDOFF_CLEARED,
  HANDOFF_DONE,
  HANDOFF_FROM,
  HANDOFF_HOST,
  handedKey,
  takeKeys,
  tookAll,
  takeOldStorage,
} from "../../src/net/handoff.js";
import { ORIGIN, PLAY_HOST } from "../../src/site/site.mjs";
import { linkOrigin } from "../../src/site/config.js";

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
        contentWindow: {
          posts: [],
          postMessage(data, target) {
            this.posts.push({ data, target });
          },
        },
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
  assert.ok(!handedKey(HANDOFF_CLEARED));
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
    lingerMs: 10,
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
  // every key is here: the frame is told so, to throwingwood.com alone, and stays a
  // moment for the answer to reach it
  assert.deepEqual(p.frames[0].contentWindow.posts, [
    { data: { kubbHandoff: 1, taken: true }, target: HANDOFF_FROM },
  ]);
  assert.ok(!p.frames[0].removed);
  await new Promise((r) => setTimeout(r, 30));
  assert.ok(p.frames[0].removed);
  assert.ok(s.getItem(HANDOFF_CLEARED));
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

test("taken before the answer existed: framed once more, unawaited, to clear the old copy", async () => {
  const p = page();
  const s = storage({ [HANDOFF_DONE]: "1", "kubb.member": "m-new" });
  const how = await takeOldStorage({
    host: HANDOFF_HOST,
    storage: s,
    doc: p.doc,
    win: p.win,
    waitMs: 5000,
    lingerMs: 0,
  });
  // the page goes on at once; the frame asks in the background
  assert.equal(how, "done");
  assert.equal(p.frames.length, 1);
  p.post({ kubbHandoff: 1, keys: { "kubb.member": "m-old" } });
  // this host's own member id is kept, and the old copy is told to go
  assert.equal(s.getItem("kubb.member"), "m-new");
  assert.deepEqual(p.frames[0].contentWindow.posts, [
    { data: { kubbHandoff: 1, taken: true }, target: HANDOFF_FROM },
  ]);
  assert.ok(s.getItem(HANDOFF_CLEARED));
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

test("a key refused for a full storage: the old copy is not told to go", async () => {
  const p = page();
  const s = storage();
  s.setItem = (k, v) => {
    if (k === "kubb.member") throw new Error("QuotaExceededError");
    s.map.set(k, String(v));
  };
  const keys = { "kubb:name": '"Lucky Larch"', "kubb.member": "m-1" };
  assert.ok(!tookAll(s, keys));
  const going = takeOldStorage({
    host: HANDOFF_HOST,
    storage: s,
    doc: p.doc,
    win: p.win,
    waitMs: 5000,
  });
  p.post({ kubbHandoff: 1, keys });
  assert.equal(await going, "taken");
  assert.deepEqual(p.frames[0].contentWindow.posts, []);
  assert.ok(p.frames[0].removed);
  assert.ok(!tookAll(s, null));
  assert.ok(
    tookAll(storage({ "kubb.member": "m-2" }), { "kubb.member": "m-1" }),
  );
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
    const listeners = [];
    const win = { addEventListener: (type, fn) => listeners.push(fn) };
    win.parent = framed
      ? { postMessage: (data, target) => posts.push({ data, target }) }
      : win;
    const local = storage({
      "kubb:name": '"Lucky Larch"',
      "kubb.member": "m-1",
      other: "x",
    });
    vm.runInNewContext(code, { window: win, localStorage: local });
    const answer = (data, origin, source = win.parent) =>
      listeners.forEach((fn) => fn({ data, origin, source }));
    return Object.assign(posts, { local, answer });
  };
  assert.deepEqual([...run(false)], []);
  const posts = run(true);
  const [post] = posts;
  assert.equal(post.target, "https://play.throwingwood.com");
  // made in another realm: compared as JSON
  assert.deepEqual(JSON.parse(JSON.stringify(post.data)), {
    kubbHandoff: 1,
    keys: { "kubb:name": '"Lucky Larch"', "kubb.member": "m-1" },
  });
  // the answer from anyone else, or anything but "taken", changes nothing
  posts.answer({ kubbHandoff: 1, taken: true }, "https://x.example");
  posts.answer(
    { kubbHandoff: 1, taken: true },
    "https://play.throwingwood.com",
    {},
  );
  posts.answer({ kubbHandoff: 1 }, "https://play.throwingwood.com");
  assert.equal(posts.local.getItem("kubb.member"), "m-1");
  // the game's host kept them: the member id goes from here, the prefs stay
  posts.answer(
    { kubbHandoff: 1, taken: true },
    "https://play.throwingwood.com",
  );
  assert.equal(posts.local.getItem("kubb.member"), null);
  assert.equal(posts.local.getItem("kubb:name"), '"Lucky Larch"');
  assert.equal(posts.local.getItem("other"), "x");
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

test("a pitch's link names this page's origin: play.throwingwood.com on the game's host", () => {
  assert.equal(
    linkOrigin({
      hostname: "play.throwingwood.com",
      origin: "https://play.throwingwood.com",
    }),
    "https://play.throwingwood.com",
  );
  assert.equal(
    linkOrigin({ hostname: "127.0.0.1", origin: "http://127.0.0.1:4322" }),
    "http://127.0.0.1:4322",
  );
});

test("offline, nothing is asked and nothing is marked: a visit online asks", async () => {
  const p = page();
  const s = storage();
  assert.equal(
    await takeOldStorage({
      host: HANDOFF_HOST,
      storage: s,
      doc: p.doc,
      win: p.win,
      offline: true,
    }),
    "offline",
  );
  assert.equal(p.frames.length, 0);
  assert.equal(s.getItem("kubb:handoff"), null);
});
