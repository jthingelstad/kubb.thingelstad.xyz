// The pitch record (Throwing Wood 3.0; backend/api/API.md "The pitch record",
// PROTOCOL.md 4d): the making step asks the api for the pitch (POST pitches) and joins
// its code with the PIN on the first join; a faded pitch's refusal carries its name and
// scene for the card; a code with no record is a 404 keyed on its status.
import { test } from "node:test";
import assert from "node:assert/strict";
import { findingApi } from "../../src/net/finding.js";
import { PitchClient, PitchError } from "../../src/net/pitch-client.js";
import {
  pitchBody,
  makeError,
  START_PITCH,
  FADED_WORDS,
} from "../../src/net/pitch.js";
import { MAKE_WORDS } from "../../src/ui/make-pitch.js";

const CODE = "abcdefghjkmn";

function fakeFetch(answer) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    return answer(String(url), init);
  };
  return { fetch, calls };
}
const json = (status, body) => ({
  status,
  ok: status >= 200 && status < 300,
  json: async () => body,
});

test("makePitch posts the body to pitches and answers the pitch", async () => {
  const { fetch, calls } = fakeFetch(() =>
    json(201, { pitch: { code: CODE, name: "Oak Hollow", scene: "day" } }),
  );
  const api = findingApi({ base: "/api", fetch });
  const rec = await api.makePitch({
    name: "Oak Hollow",
    scene: "day",
    quick: true,
  });
  assert.equal(rec.code, CODE);
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /\/api\/pitches$/);
  assert.equal(calls[0].init.method, "POST");
  assert.equal(calls[0].init.credentials, "same-origin");
  assert.deepEqual(JSON.parse(calls[0].init.body), {
    name: "Oak Hollow",
    scene: "day",
    quick: true,
  });
});

test("pitchRecord: a 404 is no record, even CloudFront's HTML; other failures throw", async () => {
  const html = {
    status: 404,
    ok: false,
    json: async () => {
      throw new SyntaxError("Unexpected token <");
    },
  };
  const none = findingApi({ base: "/api", fetch: async () => html });
  assert.equal(await none.pitchRecord(CODE), null);
  const made = findingApi({
    base: "/api",
    fetch: async () => json(200, { pitch: { code: CODE, made: 1 } }),
  });
  assert.equal((await made.pitchRecord(CODE)).made, 1);
  const down = findingApi({
    base: "/api",
    fetch: async () => json(503, { error: "unavailable" }),
  });
  await assert.rejects(() => down.pitchRecord(CODE), { code: "unavailable" });
});

test("pitchBody: a Quick Pitch is its name and scene; a lasting one its mode, point and PIN", () => {
  assert.deepEqual(
    pitchBody({
      quick: true,
      name: "N",
      scene: "night",
      mode: "open",
      pin: "1234",
      point: { lat: 1, lon: 2 },
    }),
    { name: "N", scene: "night", quick: true },
  );
  assert.deepEqual(
    pitchBody({ quick: false, name: "N", scene: "day", mode: "invite" }),
    { name: "N", scene: "day", mode: "invite" },
  );
  assert.deepEqual(
    pitchBody({
      quick: false,
      name: "N",
      scene: "day",
      mode: "open",
      pin: "0420",
      point: { lat: 1, lon: 2 },
    }),
    { name: "N", scene: "day", mode: "open", pin: "0420" },
    "a point only when nearby",
  );
  assert.deepEqual(
    pitchBody({
      quick: false,
      name: "N",
      scene: "day",
      mode: "nearby",
      point: { lat: 44.98, lon: -93.27, accuracy: 30 },
    }),
    {
      name: "N",
      scene: "day",
      mode: "nearby",
      point: { lat: 44.98, lon: -93.27 },
    },
  );
});

test("makeError: the api's codes become the card's words", () => {
  for (const [api, card] of [
    ["bad-name", "bad-name"],
    ["bad-point", "bad-point"],
    ["slow-down", "slow-down"],
    ["bad-pin", "bad-pin"],
    ["signed-out", "make-signed-out"],
    ["bad-scene", "make-failed"],
    ["closed", "make-failed"],
  ])
    assert.equal(makeError({ code: api }).code, card, api);
  assert.equal(makeError(null).code, "make-failed");
  for (const k of ["make-signed-out", "make-failed", "bad-pin", "slow-down"])
    assert.ok(MAKE_WORDS.errors[k], k);
});

test("START A PITCH asks for a made pitch; the faded card's title is the server's", () => {
  assert.equal(START_PITCH, "/p/?make=1");
  assert.equal(FADED_WORDS.title, "This pitch has faded.");
});

// A socket that never opens: enough to read what the client would send and what it
// does with a refusal.
class QuietSocket {
  constructor() {
    this.readyState = 0;
  }
  send() {}
  close() {}
}

test("the maker's PIN goes on the first revision 3 join, never on revision 2", () => {
  const c = new PitchClient({
    url: "ws://127.0.0.1:1",
    pitch: CODE,
    member: "maker-member-id",
    rev: 3,
    pin: "0420",
    WebSocket: QuietSocket,
  });
  assert.equal(c.joinMessage().pin, "0420");
  c.close?.();
  const old = new PitchClient({
    url: "ws://127.0.0.1:1",
    pitch: CODE,
    member: "maker-member-id",
    rev: 2,
    pin: "0420",
    WebSocket: QuietSocket,
  });
  assert.equal(old.joinMessage().pin, undefined);
  old.close?.();
});

test("a faded pitch's refusal is final and carries its name and scene", async () => {
  const c = new PitchClient({
    url: "ws://127.0.0.1:1",
    pitch: CODE,
    member: "late-member-id",
    rev: 3,
    WebSocket: QuietSocket,
  });
  let failed = null;
  c.on("failed", (e) => (failed = e));
  const ready = c.ready.catch((e) => e);
  c.onError({
    t: "error",
    code: "faded",
    message: "This pitch has faded.",
    pitch: { name: "Oak Hollow", scene: "night" },
  });
  const err = await ready;
  assert.ok(err instanceof PitchError);
  assert.equal(err.code, "faded");
  assert.deepEqual(err.pitch, { name: "Oak Hollow", scene: "night" });
  assert.equal(failed, err);
  assert.equal(c.status, "closed");
});

test("the 3.0 polish's calls: who played here, open again, a tag with the session", async () => {
  const { fetch, calls } = fakeFetch((url) =>
    /players/.test(url)
      ? json(200, {
          players: [{ name: "Kai", tag: "#KAZHAMV2", games: 4, maker: true }],
          total: 28,
          next: "c2",
        })
      : /open-again/.test(url)
        ? json(200, { pitch: { code: CODE, faded: null } })
        : json(200, {
            kind: "player",
            player: { tag: "#KAZHAMV2", name: "Kai" },
          }),
  );
  const api = findingApi({ base: "/api", fetch });
  const page = await api.pitchPlayers(CODE, { sort: "last", cursor: "c1" });
  assert.equal(page.total, 28);
  assert.equal(page.next, "c2");
  assert.equal(page.players[0].maker, true);
  assert.match(
    calls[0].url,
    new RegExp(`/api/pitch/${CODE}/players\\?sort=last&cursor=c1$`),
  );
  assert.equal((await api.openAgain(CODE)).faded, null);
  assert.equal(calls[1].init.method, "POST");
  assert.match(calls[1].url, new RegExp(`/api/pitch/${CODE}/open-again$`));
  // the Player page's lookup carries the session, for "14 games with you"
  await api.lookup("#KAZHAMV2");
  assert.match(calls[2].url, /\/api\/tag\/KAZHAMV2$/);
  assert.equal(calls[2].init.credentials, "same-origin");
});

test("who played here: an answer missing its parts reads as an empty last page", async () => {
  const api = findingApi({ base: "/api", fetch: async () => json(200, {}) });
  assert.deepEqual(await api.pitchPlayers(CODE), {
    players: [],
    total: 0,
    next: null,
  });
});
