// Watch a pitch's `lobby` push (PROTOCOL.md "Watch a pitch"): sent once, signed, the
// code and how many players only, at most one a pitch in WATCH_GAP_MS (the newest
// waiting for its turn), and only where watchPush is on (here a code starting with
// DEV_WATCH_PREFIX, "wa").
import { env } from "cloudflare:workers";
import { runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { join, newCode, receiverGet, settle, waitUntil } from "./helpers.js";

const stub = (code) => env.PITCH.get(env.PITCH.idFromName(code));
const lobbies = async (code) =>
  (await receiverGet(`/received?pitch=${code}`)).taken.filter(
    (m) => m.topic === "lobby",
  );

describe("lobby pushes", () => {
  it("a player coming to the lobby: one signed push, the newest of the rest after the gap", async () => {
    const code = newCode("wa");
    const a = await join(code, "anna");
    await waitUntil(async () => (await lobbies(code)).length === 1);
    const [first] = await lobbies(code);
    expect(first).toMatchObject({ v: 1, pitch: code, topic: "lobby" });
    expect(first.k).toMatch(/^lobby:\d+$/);
    expect(first.body).toEqual({ pitch: code, people: 1 });
    expect(typeof first.made).toBe("number");
    // a second player within the gap waits its turn; nothing more goes now
    const b = await join(code, "bert");
    await settle(100);
    expect((await lobbies(code)).length).toBe(1);
    const waiting = await runInDurableObject(stub(code), (inst) => ({
      people: inst.lobbyPending?.people ?? null,
      sent: inst.lobbySent,
      timer: inst.lobbyTimer !== null,
    }));
    expect(waiting).toEqual({ people: 2, sent: 1, timer: true });
    // nothing waits in the outbox for it
    const outbox = await runInDurableObject(stub(code), (_i, s) =>
      s.storage.sql.exec("SELECT k FROM outbox").toArray(),
    );
    expect(outbox.filter((r) => r.k.startsWith("lobby"))).toEqual([]);
    a.close();
    b.close();
  });

  it("off: no lobby push", async () => {
    const code = newCode();
    const a = await join(code, "anna");
    await waitUntil(async () =>
      (await receiverGet(`/received?pitch=${code}`)).taken.some(
        (m) => m.k === "open",
      ),
    );
    await settle(100);
    expect(await lobbies(code)).toEqual([]);
    a.close();
  });
});
