import { test } from "node:test";
import assert from "node:assert/strict";
import f from "../fixtures/social-contract.json" with { type: "json" };
import { Engine } from "../../src/engine/index.js";
import { bundleLua } from "../../tools/lua-bundle.mjs";
import { scrubMessage } from "../../src/net/errors.js";
import { keepGuestGame, sendGuestGames } from "../../src/net/guest-games.js";
import {
  readList,
  appendRows,
  rowAction,
  rowLine,
} from "../../src/net/pitch-list.js";
import { checkErrorReport } from "../../backend/api/checks.mjs";

test("social contract shared with Apple", async (t) => {
  const e = await Engine.create({ sources: bundleLua() });
  t.after(() => e.lua.global.close());
  const { ctx, need, allowed } = f.seats;
  for (const [me, expected] of Object.entries(allowed))
    assert.equal(e.call("pitch.mayAct", { ctx, need, me }).value, expected);
  assert.equal(e.call("pitch.engineFor", f.mixed).value.engine, f.engine);
  for (const [message, expected] of f.redact) {
    assert.equal(scrubMessage(message), expected);
    assert.equal(
      checkErrorReport({ r: { kind: "error", source: "error", message } }, 100)
        .message,
      expected,
    );
  }
  const rows = f.pages.reduce(
    (prev, pitches) => appendRows(prev, readList({ pitches }).pitches),
    [],
  );
  assert.deepEqual(rows.map(rowAction), f.actions);
  assert.ok(rowLine(rows[0], { now: rows[0].last }).includes("4 days ago"));
  const { code, n, owners, sends } = f.claim;
  let list = [];
  const store = { get: () => list, set: (_, v) => (list = v) };
  const now = Date.now();
  keepGuestGame(
    { kind: "pitch", code, n, at: now, proof: "a".repeat(64) },
    now,
    store,
  );
  for (const [i, forAccount] of owners.entries()) {
    let sent = false;
    await sendGuestGames({
      url: "/api",
      store,
      now,
      forAccount,
      claim: async () => {
        sent = true;
        throw Error("offline");
      },
    });
    assert.equal(sent, sends[i]);
  }
});
