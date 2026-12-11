// The pitch record (PROTOCOL.md 4d): the object reads it from the api before it takes a
// connection, and every connection waits for a read in flight.
import { describe, expect, it } from "vitest";
import {
  connect,
  member,
  newCode,
  receiverGet,
  receiverPost,
  settle,
} from "./helpers.js";

const record = (extra = {}) => ({
  name: "Acorn Commons",
  scene: "beach",
  open: false,
  fixed: true,
  quick: false,
  opened: null,
  faded: false,
  pin: null,
  ...extra,
});

const reads = async (code) =>
  (await receiverGet(`/received?pitch=${code}`)).reads;

async function joinRev3(code, name) {
  const c = await connect(code);
  c.send({ t: "join", member: member(name), rev: 3 });
  return c.next((f) => f.t === "joined" || f.t === "error");
}

describe("the pitch record", () => {
  it("a 3.0 pitch's lobby is written from its record at the first join", async () => {
    const code = newCode();
    await receiverPost("/control", { recordPitch: code, record: record() });
    const j = await joinRev3(code, "anna");
    expect(j.t).toBe("joined");
    expect(j.doc).toMatchObject({
      settings: { scene: "beach" },
      open: false,
      pitchName: "Acorn Commons",
    });
    expect((await reads(code)).length).toBe(1);
  });

  it("no record: the pitch is as before, and the read is not a push", async () => {
    const code = newCode();
    const j = await joinRev3(code, "anna");
    expect(j.t).toBe("joined");
    expect(j.doc).toBeNull();
    const got = await receiverGet(`/received?pitch=${code}`);
    expect(got.reads.length).toBe(1);
    expect(got.attempts.some((a) => a.topic === "record")).toBe(false);
  });

  it("two connections while the read is out both wait for it", async () => {
    const code = newCode();
    await receiverPost("/control", {
      recordPitch: code,
      record: record({ faded: true }),
      recordDelayMs: 300,
    });
    const [a, b] = await Promise.all([
      joinRev3(code, "anna"),
      (async () => {
        await settle(20);
        return joinRev3(code, "bert");
      })(),
    ]);
    expect([a.code, b.code]).toEqual(["faded", "faded"]);
    expect(a.pitch).toEqual({ name: "Acorn Commons", scene: "beach" });
    expect((await reads(code)).length).toBe(1);
  });

  it("a `record` frame reads it again with a player on, and the lobby takes the new scene", async () => {
    const code = newCode();
    await receiverPost("/control", { recordPitch: code, record: record() });
    const c = await connect(code);
    c.send({ t: "join", member: member("anna"), rev: 3 });
    const j = await c.next((f) => f.t === "joined" || f.t === "error");
    expect(j.doc.settings.scene).toBe("beach");
    // the owner changed it (PUT pitch/<code>/scene), then asks
    await receiverPost("/control", {
      recordPitch: code,
      record: record({ scene: "snow" }),
    });
    c.send({ t: "record" });
    const d = await c.next((f) => f.t === "doc");
    expect(d.by).toBeNull();
    expect(d.doc.settings.scene).toBe("snow");
    expect((await reads(code)).length).toBe(2);
  });
});
