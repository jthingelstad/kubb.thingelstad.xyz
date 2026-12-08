// A Kid match on a pitch (PROTOCOL.md "Kid matches"): with REFUSE_KID unset, as on the
// deployed Workers until release day, it starts as any match does; with REFUSE_KID "on"
// its start is refused `kid`, and a match that is not a Kid match still starts.
import { env } from "cloudflare:workers";
import { runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { pitchOptions } from "../src/pitch-do.mjs";
import { join, member, newCode, startMsg } from "./helpers.js";

const stub = (code) => env.PITCH.get(env.PITCH.idFromName(code));
const setEnv = (code, vars) =>
  runInDurableObject(stub(code), (inst) => {
    inst.env = { ...inst.env, ...vars };
  });

// The document a host's START writes: the Kid computer chosen, the host on Team A and
// nobody on Team B, which the computer plays.
const kidDoc = (computer = "kid") => ({
  started: true,
  n: 1,
  settings: { computer },
  match: {
    players: { A: [{ id: member("anna"), name: "Mighty Maple" }], B: [] },
    cpu: ["B"],
  },
});

async function host(code) {
  const a = await join(code, "anna", { create: true });
  expect(a.joined.t).toBe("joined");
  return a;
}

describe("Kid matches", () => {
  it("reads REFUSE_KID: on only when exactly on", () => {
    expect(pitchOptions({}, "abcdefgh").refuseKid).toBe(false);
    expect(pitchOptions({ REFUSE_KID: "off" }, "abcdefgh").refuseKid).toBe(
      false,
    );
    expect(pitchOptions({ REFUSE_KID: "true" }, "abcdefgh").refuseKid).toBe(
      false,
    );
    expect(pitchOptions({ REFUSE_KID: "on" }, "abcdefgh").refuseKid).toBe(true);
  });

  it("starts a Kid match as today while REFUSE_KID is off", async () => {
    const code = newCode();
    const a = await host(code);
    a.send({ ...startMsg(1), doc: kidDoc() });
    const ok = await a.next((f) => f.re === "start");
    expect(ok.t).toBe("ok");
    a.close();
  });

  it("refuses a Kid match's start with REFUSE_KID on, and takes any other", async () => {
    const code = newCode();
    await setEnv(code, { REFUSE_KID: "on" });
    const a = await host(code);
    a.send({ ...startMsg(1), doc: kidDoc() });
    const no = await a.next((f) => f.re === "start");
    expect(no.t).toBe("error");
    expect(no.code).toBe("kid");
    expect(no.id).toBe("go1");
    // the lobby is as it was: the host picks another level and starts
    a.send({ ...startMsg(1), doc: kidDoc("club") });
    const ok = await a.next((f) => f.re === "start");
    expect(ok.t).toBe("ok");
    a.close();
  });

  it("takes a lobby write that chooses Kid with REFUSE_KID on (a 2.0 app's kept options)", async () => {
    const code = newCode();
    await setEnv(code, { REFUSE_KID: "on" });
    const a = await host(code);
    a.send({
      t: "set",
      id: "w1",
      base: 0,
      doc: { teams: { A: [], B: [] }, settings: { computer: "kid" } },
    });
    const ok = await a.next((f) => f.re === "set");
    expect(ok.t).toBe("ok");
    a.close();
  });
});
