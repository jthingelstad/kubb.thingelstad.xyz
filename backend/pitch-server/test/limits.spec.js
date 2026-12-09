// The object's limits (PROTOCOL.md section 9, README.md "Configuration"): sockets a
// pitch, new pitches and connections from one address, a push given up, the idle wipe
// of a pitch whose push could not be delivered, and the listing reports' pace.
import { env } from "cloudflare:workers";
import { runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { admit } from "../src/worker.mjs";
import { pitchOptions } from "../src/pitch-do.mjs";
import { refusedForGood } from "../src/push.mjs";
import {
  actMsg,
  connect,
  join,
  newCode,
  raw,
  receiverGet,
  receiverPost,
  settle,
  startMsg,
  waitUntil,
} from "./helpers.js";

const stub = (code) => env.PITCH.get(env.PITCH.idFromName(code));
const outbox = (code) =>
  runInDurableObject(stub(code), (_i, state) =>
    state.storage.sql
      .exec("SELECT k, tries FROM outbox ORDER BY rowid")
      .toArray(),
  );
const setEnv = (code, vars) =>
  runInDurableObject(stub(code), (inst) => {
    inst.env = { ...inst.env, ...vars };
  });
const upgrade = (code, headers = {}) =>
  raw(`/ws?pitch=${code}`, { headers: { Upgrade: "websocket", ...headers } });

describe("configuration", () => {
  it("reads the core's limits from the environment, positive integers only", () => {
    expect(
      pitchOptions(
        {
          ACTS_PER_MINUTE: "60",
          STARTS_PER_HOUR: "12",
          ACTS_MAX: "2000",
          OBSERVERS_MAX: "nonsense",
          ACTS_BURST: "-1",
        },
        "abcdefgh",
      ).limits,
    ).toEqual({ actsPerMinute: 60, startsPerHour: 12, actsMax: 2000 });
    expect(pitchOptions({}, "abcdefgh").limits).toBeUndefined();
  });

  it("gives up only on a refusal a retry cannot change", () => {
    for (const s of [400, 403, 404, 413, 422])
      expect(refusedForGood(s)).toBe(true);
    for (const s of [0, 200, 401, 408, 429, 500, 503])
      expect(refusedForGood(s)).toBe(false);
  });
});

describe("per address", () => {
  const fake = (success) => ({
    calls: [],
    async limit(o) {
      this.calls.push(o);
      return { success };
    },
  });
  const req = (ip) =>
    new Request("http://pitch.test/ws?pitch=abcdefgh", {
      headers: ip ? { "CF-Connecting-IP": ip } : {},
    });

  it("admit: a connection over the address's budget is refused 429", async () => {
    const yes = fake(true);
    expect(
      await admit(req("203.0.113.9"), null, { CONNECT_LIMIT: yes }),
    ).toBeNull();
    expect(yes.calls).toEqual([{ key: "203.0.113.9" }]);
    const no = fake(false);
    const r = await admit(req("203.0.113.9"), null, { CONNECT_LIMIT: no });
    expect(r.status).toBe(429);
    // no address (local), no binding, or a binding that fails: let through
    expect(await admit(req(null), null, { CONNECT_LIMIT: no })).toBeNull();
    expect(await admit(req("203.0.113.9"), null, {})).toBeNull();
    const broken = {
      limit: async () => {
        throw new Error("down");
      },
    };
    expect(
      await admit(req("203.0.113.9"), null, { CONNECT_LIMIT: broken }),
    ).toBeNull();
  });

  it("the Worker carries both rate limiters", () => {
    expect(typeof env.CONNECT_LIMIT?.limit).toBe("function");
    expect(typeof env.PITCHES_LIMIT?.limit).toBe("function");
  });

  it("new pitches from one address: about 30 a minute, then 429; an existing pitch still opens", async () => {
    const ip = "198.51.100.77";
    const codes = [];
    let refusedAt = null;
    // Cloudflare's limiter counts approximately (the simulated one too: a CI run
    // refused at the 36th), so the budget is a floor and the refusal must come soon after
    for (let i = 0; i < 120 && refusedAt === null; i++) {
      const code = newCode("np");
      const res = await upgrade(code, { "CF-Connecting-IP": ip });
      if (res.status === 429) refusedAt = i;
      else {
        expect(res.status).toBe(101);
        res.webSocket.accept();
        res.webSocket.close(1000, "done");
        codes.push(code);
      }
    }
    expect(refusedAt).not.toBeNull();
    expect(refusedAt).toBeGreaterThanOrEqual(30);
    expect(refusedAt).toBeLessThan(90);
    // a pitch that exists is not new: joined once before, it opens for the same address
    const made = await join(newCode("np"), "anna");
    const code = made.joined.pitch;
    const again = await upgrade(code, { "CF-Connecting-IP": ip });
    expect(again.status).toBe(101);
    again.webSocket.accept();
    again.webSocket.close(1000, "done");
    made.close();
  });
});

describe("sockets a pitch", () => {
  it("over SOCKETS_MAX, an old socket that never joined makes way; else 503", async () => {
    const code = newCode();
    const a = await join(code, "anna");
    await setEnv(code, { SOCKETS_MAX: "3" });
    const b = await join(code, "bert");
    const idle = await connect(code); // never joins
    // full: the idle one is too new to make way
    expect((await upgrade(code)).status).toBe(503);
    // later, it is old enough: it is closed for the new one
    await runInDurableObject(stub(code), (inst) => {
      inst.clock = () => Date.now() + 10_000;
    });
    const res = await upgrade(code);
    expect(res.status).toBe(101);
    res.webSocket.accept();
    await waitUntil(() => idle.closed);
    expect(idle.closed.code).toBe(4002);
    // members are never put out for it
    expect(a.closed).toBeNull();
    expect(b.closed).toBeNull();
    res.webSocket.close(1000, "done");
    a.close();
    b.close();
  });
});

describe("a push that cannot be delivered", () => {
  async function opened(code) {
    const a = await join(code, "anna");
    await waitUntil(async () => (await outbox(code)).length === 0);
    return a;
  }

  it("refused for good (a 4xx): given up at once, never tried again", async () => {
    const code = newCode();
    const a = await opened(code);
    await receiverPost("/control", {
      fail: 1,
      failPitch: code,
      failStatus: 413,
    });
    a.send(startMsg(1));
    await a.next((f) => f.t === "ok" && f.re === "start");
    await waitUntil(async () => (await outbox(code)).length === 0);
    const tried = (
      await receiverGet(`/received?pitch=${code}`)
    ).attempts.filter((x) => x.k === "start:1");
    expect(tried.length).toBe(1);
    const left = await runInDurableObject(
      stub(code),
      (inst) => inst.retry.size,
    );
    expect(left).toBe(0);
    a.close();
  });

  it("a 429 is tried again, as a 5xx is", async () => {
    const code = newCode();
    const a = await opened(code);
    await receiverPost("/control", {
      fail: 1,
      failPitch: code,
      failStatus: 429,
    });
    a.send(startMsg(1));
    await a.next((f) => f.t === "ok" && f.re === "start");
    await waitUntil(async () =>
      (await outbox(code)).some((r) => r.tries === 1),
    );
    a.close();
  });

  it("failing PUSH_TRIES_MAX times: given up, and the idle pitch is wiped on time", async () => {
    const code = newCode();
    const a = await opened(code);
    await setEnv(code, { PUSH_TRIES_MAX: "2" });
    await receiverPost("/control", { fail: 100, failPitch: code });
    a.send(startMsg(1));
    await a.next((f) => f.t === "ok" && f.re === "start");
    a.send(actMsg(1, 1, { over: true }));
    await a.next((f) => f.t === "ok" && f.re === "act");
    await waitUntil(async () => (await outbox(code)).length === 3);
    a.close();
    await settle(100);
    // the retries are due: each fails its second time and is given up
    await runInDurableObject(stub(code), (inst) => {
      inst.clock = () => Date.now() + 10 * 60_000;
    });
    await runDurableObjectAlarm(stub(code));
    await waitUntil(async () => (await outbox(code)).length === 0);
    // nobody on it, nothing pending: wiped 30 days after its last change
    const alarm = await runInDurableObject(stub(code), (_i, s) =>
      s.storage.getAlarm(),
    );
    expect(alarm).not.toBeNull();
    await runInDurableObject(stub(code), (inst) => {
      inst.clock = () => Date.now() + 31 * 24 * 3600_000;
    });
    await runDurableObjectAlarm(stub(code));
    await waitUntil(() =>
      runInDurableObject(
        stub(code),
        (_i, s) =>
          s.storage.sql.exec("SELECT COUNT(*) AS n FROM records").toArray()[0]
            .n === 0,
      ),
    );
    await receiverPost("/control", { fail: 0, failPitch: code });
  });
});

describe("listing reports", () => {
  it("members coming and going report at most one a second, the last word included", async () => {
    const code = newCode();
    const a = await join(code, "anna");
    a.send({ t: "open", open: { seats: 12, state: "waiting" } });
    await settle(50);
    const before = await runInDurableObject(
      stub(code),
      (inst) => inst.listSent,
    );
    // 20 joins and leaves in well under a second
    for (let i = 0; i < 10; i++) {
      const c = await join(code, `p${i}`);
      c.close();
    }
    const quick = await runInDurableObject(stub(code), (inst) => inst.listSent);
    expect(quick - before).toBeLessThanOrEqual(2);
    // the newest one goes when the second is over: one player on, as it is
    const lobby = env.LOBBY.get(env.LOBBY.idFromName("open"));
    await waitUntil(async () => {
      const e = (await lobby.list()).find((g) => g.pitch === code);
      return e && e.players === 1;
    });
    a.close();
  });
});

describe("Throwing Wood 2.1.2's switches", () => {
  it("the crowd hollers only while CROWD_HOLLERS is exactly on", () => {
    for (const [v, on] of [
      [undefined, false],
      ["off", false],
      ["ON", false],
      ["on", true],
    ])
      expect(pitchOptions({ CROWD_HOLLERS: v }, "abcdefgh").crowdShout).toBe(
        on,
      );
  });
});

describe("Throwing Wood 2.1.2's PIN switch", () => {
  it("the PIN only while PITCH_PIN is exactly on", () => {
    for (const [v, on] of [
      [undefined, false],
      ["off", false],
      ["ON", false],
      ["on", true],
    ])
      expect(pitchOptions({ PITCH_PIN: v }, "abcdefgh").pin).toBe(on);
  });
});
