// The social release's switches as the page reads them (src/net/social.js): on only
// when the site's /versions.json says exactly true, off on any failure, and the local
// ?social= override on 127.0.0.1 and localhost alone.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import {
  readSocial,
  forcedSocial,
  startSocial,
  socialOn,
  socialReady,
  resetSocial,
} from "../../src/net/social.js";
import { versionsFile } from "../../src/site/versions.mjs";

beforeEach(() => resetSocial());

const answer =
  (body, ok = true) =>
  async () => ({
    ok,
    json: async () => (typeof body === "string" ? JSON.parse(body) : body),
  });
const release = { version: "1.0.0", engine: "1.13.13" };

test("a part is on only when the file says exactly true", () => {
  assert.deepEqual(
    readSocial({ schema: 1, social: { accounts: true, pitches: false } }),
    { accounts: true },
  );
  for (const v of ["true", 1, null, {}, [true]])
    assert.deepEqual(readSocial({ schema: 1, social: { accounts: v } }), {});
  assert.deepEqual(readSocial({ schema: 2, social: { accounts: true } }), {});
  assert.deepEqual(readSocial({ schema: 1 }), {});
  assert.deepEqual(readSocial({ schema: 1, social: [true] }), {});
  assert.deepEqual(readSocial(null), {});
  // a name not on the list is never on
  assert.deepEqual(readSocial({ schema: 1, social: { seasons: true } }), {});
  // today's file: every part on (accounts on 2026-12-09, the rest with web 1.47.0,
  // typed names with 3.0 on 2026-12-10, chips and emotes with 3.0.25 on 2026-12-14)
  assert.deepEqual(readSocial(versionsFile(release)), {
    accounts: true,
    pitches: true,
    badges: true,
    names: true,
    bots: true,
    typedNames: true,
    chips: true,
    emotes: true,
  });
  assert.deepEqual(
    readSocial(
      versionsFile(release, {
        social: {
          accounts: true,
          pitches: true,
          badges: true,
          names: true,
          bots: true,
          typedNames: false,
          chips: false,
          emotes: false,
        },
      }),
    ),
    {
      accounts: true,
      pitches: true,
      badges: true,
      names: true,
      bots: true,
    },
  );
});

test("the local override: 127.0.0.1 and localhost only, known names only", () => {
  assert.deepEqual(
    [...forcedSocial("?social=accounts,badges,pitches", "127.0.0.1")],
    ["accounts", "badges", "pitches"],
  );
  assert.deepEqual(
    [...forcedSocial("?social=accounts", "localhost")],
    ["accounts"],
  );
  assert.deepEqual(
    [...forcedSocial("?social=accounts,nope", "127.0.0.1")],
    ["accounts"],
  );
  assert.equal(
    forcedSocial("?social=accounts", "play.throwingwood.com").size,
    0,
  );
  assert.equal(forcedSocial("", "127.0.0.1").size, 0);
});

test("one ask of /versions.json; off before the answer and on any failure", async () => {
  let asked = [];
  const fetch = async (url, opts) => {
    asked.push([url, opts.credentials]);
    return answer({ schema: 1, social: { accounts: true, pitches: false } })();
  };
  const p = startSocial({
    fetch,
    search: "",
    hostname: "play.throwingwood.com",
  });
  assert.equal(socialOn("accounts"), false);
  assert.equal(startSocial({ fetch }), p, "asked once");
  await p;
  assert.deepEqual(asked, [["/versions.json", "omit"]]);
  assert.equal(socialOn("accounts"), true);
  assert.equal(socialOn("pitches"), false);

  for (const fetch of [
    async () => {
      throw new Error("offline");
    },
    answer({ schema: 1, social: { accounts: true } }, false),
    async () => ({
      ok: true,
      json: async () => {
        throw new SyntaxError("not JSON");
      },
    }),
    answer({ schema: 9, social: { accounts: true } }),
  ]) {
    resetSocial();
    await startSocial({ fetch, hostname: "play.throwingwood.com" });
    assert.equal(socialOn("accounts"), false);
  }
  // no fetch at all, and a page that never asked
  resetSocial();
  await startSocial({ fetch: null });
  assert.equal(socialOn("accounts"), false);
  resetSocial();
  assert.deepEqual(await socialReady(), {});
});

test("a slow answer is no answer", async () => {
  const fetch = (url, { signal }) =>
    new Promise((_, reject) =>
      signal.addEventListener("abort", () => reject(new Error("aborted"))),
    );
  await startSocial({ fetch, timeoutMs: 20, hostname: "127.0.0.1" });
  assert.equal(socialOn("accounts"), false);
});

test("the override turns a part on whatever the file says", async () => {
  await startSocial({
    fetch: answer({ schema: 1, social: { accounts: false, pitches: false } }),
    search: "?social=pitches",
    hostname: "127.0.0.1",
  });
  assert.equal(socialOn("pitches"), true);
  assert.equal(socialOn("accounts"), false);
});

test("the embed asks but keeps nothing in another site's frame", async () => {
  const kept = new Map();
  const was = globalThis.localStorage;
  globalThis.localStorage = {
    getItem: (k) => kept.get(k) ?? null,
    setItem: (k, v) => kept.set(k, v),
  };
  try {
    const fetch = answer({ schema: 1, social: { accounts: true } });
    await startSocial({
      fetch,
      hostname: "play.throwingwood.com",
      keep: false,
    });
    assert.equal(socialOn("accounts"), true, "on for this page");
    assert.equal(kept.size, 0, "nothing written");
    resetSocial();
    await startSocial({ fetch, hostname: "play.throwingwood.com" });
    assert.equal(kept.has("kubb:social"), true, "the game's page keeps it");
  } finally {
    if (was === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = was;
  }
});
