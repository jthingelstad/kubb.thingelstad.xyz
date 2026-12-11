// A guest's games of today (src/net/guest-games.js): kept on the device, today's only,
// at most MOST_KEPT, and sent once when someone signs in.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  keepGuestGame,
  guestGamesToday,
  sendGuestGames,
  MOST_KEPT,
} from "../../src/net/guest-games.js";

const store = () => {
  const m = new Map();
  return {
    get: (k, d) => (m.has(k) ? JSON.parse(m.get(k)) : d),
    set: (k, v) => m.set(k, JSON.stringify(v)),
  };
};
const NOW = new Date(2026, 11, 11, 20).getTime();
const PROOF = "a".repeat(64);

test("kept today, newest first; a game sent twice is kept once", () => {
  const s = store();
  keepGuestGame(
    { kind: "device", at: NOW - 60e3, won: true, vs: ["Club Bot"] },
    NOW,
    s,
  );
  keepGuestGame(
    {
      kind: "pitch",
      at: NOW - 30e3,
      won: false,
      vs: ["Jo"],
      code: "abc",
      n: 1,
      proof: PROOF,
    },
    NOW,
    s,
  );
  keepGuestGame(
    {
      kind: "pitch",
      at: NOW - 20e3,
      won: false,
      vs: ["Jo"],
      code: "abc",
      n: 1,
      proof: PROOF,
    },
    NOW,
    s,
  );
  const list = guestGamesToday(NOW, s);
  assert.deepEqual(
    list.map((g) => g.kind),
    ["pitch", "device"],
  );
  // yesterday's are not today's
  assert.deepEqual(guestGamesToday(NOW + 86400e3, s), []);
});

test("nothing odd is kept, and never more than a day's worth", () => {
  const s = store();
  keepGuestGame({ kind: "elsewhere", at: NOW }, NOW, s);
  keepGuestGame({ kind: "pitch", at: NOW }, NOW, s); // no code
  assert.deepEqual(guestGamesToday(NOW, s), []);
  for (let i = 0; i < MOST_KEPT + 3; i++)
    keepGuestGame({ kind: "device", at: NOW - i * 1000, won: true }, NOW, s);
  assert.equal(guestGamesToday(NOW, s).length, MOST_KEPT);
});

test("signed in: each sent once, then forgotten", async () => {
  const s = store();
  keepGuestGame(
    { kind: "device", at: NOW - 2000, won: true, message: { a: 1 } },
    NOW,
    s,
  );
  keepGuestGame(
    {
      kind: "pitch",
      at: NOW - 1000,
      won: true,
      code: "abc",
      n: 2,
      proof: PROOF,
    },
    NOW,
    s,
  );
  const sent = [];
  const claims = [];
  const kept = await sendGuestGames({
    url: "http://127.0.0.1/api",
    now: NOW,
    store: s,
    resend: async (m) => (sent.push(m.message), true),
    claim: async (c) => claims.push(c),
  });
  assert.equal(kept, 2);
  assert.deepEqual(sent, [{ a: 1 }]);
  assert.deepEqual(claims, [{ pitch: "abc", n: 2, proof: PROOF }]);
  assert.deepEqual(guestGamesToday(NOW, s), []);
  assert.equal(
    await sendGuestGames({ url: "http://127.0.0.1/api", now: NOW, store: s }),
    0,
  );
});
