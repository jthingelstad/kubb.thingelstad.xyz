// PitchDO in the Workers pool, protocol revision 2 (PROTOCOL.md section 3a), the only
// one it takes: a join that does not say it told to update; a member's key over a real
// socket, kept through an eviction; the host's kick closing the socket 4001; the log
// after a full join; and an observer at a pitch nobody plays.
import { env } from "cloudflare:workers";
import { evictDurableObject, runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import {
  actMsg,
  connect,
  join,
  member,
  newCode,
  startMsg,
  waitUntil,
} from "./helpers.js";

const stub = (code) => env.PITCH.get(env.PITCH.idFromName(code));
const R2 = { rev: 2 };
const NOKEY = { key: null }; // an impostor holds no key

describe("PitchDO, revision 2", () => {
  it("refuses a join that does not say revision 2, and makes no pitch", async () => {
    const code = newCode();
    for (const rev of [undefined, 1]) {
      const old = await join(code, "anna", { rev });
      expect(old.joined).toMatchObject({ t: "error", code: "update", rev: 2 });
      old.close();
    }
    const rec = await runInDurableObject(stub(code), (_i, state) =>
      state.storage.sql.exec("SELECT count(*) AS n FROM records").one(),
    );
    expect(rec.n).toBe(0);
    const a = await join(code, "anna", R2);
    expect(a.joined.t).toBe("joined");
    a.close();
  });

  it("mints a key, refuses the member id without it, and keeps it through an eviction", async () => {
    const code = newCode();
    const a = await join(code, "anna", R2);
    expect(a.joined.rev).toBe(2);
    expect(a.joined.key).toMatch(/^[A-Za-z0-9_-]{32}$/);
    const o = await join(code, "olga", { role: "observer", ...R2 });
    expect(o.joined.host).toBe(member("anna"));

    const evil = await join(code, "anna", NOKEY);
    expect(evil.joined).toMatchObject({ t: "error", code: "bad-key" });
    expect(a.closed).toBeNull();

    a.close();
    await waitUntil(() => o.inbox.some((f) => f.t === "member"));
    await evictDurableObject(stub(code));
    const again = await join(code, "anna", { ...R2, key: a.joined.key });
    expect(again.joined).toMatchObject({ t: "joined", key: a.joined.key });
    const evil2 = await join(code, "anna", NOKEY);
    expect(evil2.joined.code).toBe("bad-key");
    for (const c of [o, again, evil, evil2]) c.close();
  });

  it("kick: the member is told replaced, closed 4001, and refused again", async () => {
    const code = newCode();
    const a = await join(code, "anna", R2);
    const b = await join(code, "bert", R2);
    a.send({ t: "kick", member: member("bert") });
    const told = await b.next((f) => f.t === "error");
    expect(told).toMatchObject({ code: "replaced", why: "kicked" });
    await waitUntil(() => b.closed);
    expect(b.closed.code).toBe(4001);
    const left = await a.next((f) => f.t === "left");
    expect(left).toMatchObject({ id: member("bert"), kicked: true });
    const back = await join(code, "bert", { ...R2, key: b.joined.key });
    expect(back.joined).toMatchObject({ code: "replaced", why: "kicked" });
    for (const c of [a, back]) c.close();
  });

  it("a house on one Wi-Fi: fourteen members from one address join an invite-only pitch, and a kick there binds the id only", async () => {
    const code = newCode();
    const HOUSE = "203.0.113.50";
    const tv = await join(code, "tv", R2, { ip: HOUSE });
    const guests = [];
    for (let i = 0; i < 13; i++)
      guests.push(await join(code, `guest${i}`, R2, { ip: HOUSE }));
    for (const c of guests) expect(c.joined.t).toBe("joined");
    tv.send({ t: "kick", member: member("guest0") });
    await waitUntil(() => guests[0].closed);
    const late = await join(code, "late-guest", R2, { ip: HOUSE });
    expect(late.joined.t).toBe("joined");
    for (const c of [tv, late, ...guests]) c.close();
  });

  it("a kick from another place binds the member's place, and an open pitch has at most eight members a place", async () => {
    const code = newCode();
    const HOME = "203.0.113.9";
    const a = await join(code, "anna", R2, { ip: "198.51.100.4" });
    const g = await join(code, "grief", R2, { ip: HOME });
    a.send({ t: "kick", member: member("grief") });
    await waitUntil(() => g.closed);
    // a new member id from the same place: refused as the member taken off
    const again = await join(code, "grief-two", R2, { ip: HOME });
    expect(again.joined).toMatchObject({ code: "replaced", why: "kicked" });
    // the place is a hash in the pitch's storage, never the address
    await runInDurableObject(stub(code), async (_, state) => {
      const rows = state.storage.sql
        .exec("SELECT v FROM records")
        .toArray()
        .map((r) => r.v)
        .join("\n");
      expect(rows).not.toContain(HOME);
      expect(rows).toMatch(/"kickedPlaces":\["[0-9a-f]{16}"\]/);
    });
    // an open pitch, another place: eight members, then full
    a.send({ t: "open", open: { seats: 12, state: "waiting" } });
    const many = [];
    for (let i = 0; i < 8; i++)
      many.push(
        await join(code, `hh${i}`, R2, { ip: "2001:db8:1:2::" + (i + 1) }),
      );
    for (const c of many) expect(c.joined.t).toBe("joined");
    const ninth = await join(code, "hh9", R2, { ip: "2001:db8:1:2:ffff::9" });
    expect(ninth.joined).toMatchObject({ code: "full" });
    for (const c of [a, again, ninth, ...many]) c.close();
  });

  it("a place is named the same before and after the object sleeps, joined or not", async () => {
    const code = newCode();
    const HOME = "203.0.113.10";
    // a socket opens on a fresh pitch and has not joined when the object is evicted
    const early = await connect(code, { ip: HOME });
    await evictDurableObject(stub(code));
    const a = await join(code, "anna", R2, { ip: "198.51.100.5" });
    early.send({ t: "join", member: member("early"), rev: 2 });
    expect(await early.next((f) => f.t === "joined")).toBeTruthy();
    a.send({ t: "kick", member: member("early") });
    await waitUntil(() => early.closed);
    // a new socket from the same place: the same name, so the kick holds
    const again = await join(code, "early-two", R2, { ip: HOME });
    expect(again.joined).toMatchObject({ code: "replaced", why: "kicked" });
    for (const c of [a, again]) c.close();
  });

  it("a full join gets the log after it", async () => {
    const code = newCode();
    const a = await join(code, "anna", R2);
    a.send(startMsg(1));
    await a.next((f) => f.t === "ok" && f.re === "start");
    for (let s = 1; s <= 3; s++) {
      a.send(actMsg(s));
      await a.next((f) => f.t === "ok" && f.re === "act" && f.seq === s);
    }
    const c = await join(code, "carl", R2);
    expect(c.joined.match).toMatchObject({ full: true, seq: 3, log: 1 });
    const page = await c.next((f) => f.t === "log");
    expect(page).toMatchObject({ n: 1, i: 0, of: 1 });
    expect(page.start).toMatchObject({
      snap: startMsg(1).snap,
      h0: startMsg(1).h,
      hosts: [member("anna")],
    });
    expect(page.acts.map((e) => [e.seq, e.m])).toEqual([
      [1, member("anna")],
      [2, member("anna")],
      [3, member("anna")],
    ]);
    // the key is in the members record, never in a frame another member saw
    const rec = await runInDurableObject(stub(code), (_i, state) =>
      JSON.parse(
        state.storage.sql
          .exec("SELECT v FROM records WHERE k = 'members'")
          .one().v,
      ),
    );
    const anna = rec.find((m) => m.id === member("anna"));
    expect(anna.key).toBe(a.joined.key);
    expect(JSON.stringify([c.joined, page])).not.toContain(a.joined.key);
    for (const x of [a, c]) x.close();
  });

  it("an observer at a pitch nobody is playing is answered as at an unused code", async () => {
    const unused = await connect(newCode());
    unused.send({
      t: "join",
      member: "probe-member-01",
      role: "observer",
      ...R2,
    });
    const answer = await unused.next((f) => f.t === "error");

    const code = newCode();
    const a = await join(code, "anna", R2);
    a.close();
    await waitUntil(async () =>
      runInDurableObject(
        stub(code),
        (inst) => ![...inst.state.members.values()].some((m) => m.conn),
      ),
    );
    const idle = await connect(code);
    idle.send({
      t: "join",
      member: "probe-member-01",
      role: "observer",
      ...R2,
    });
    expect(await idle.next((f) => f.t === "error")).toEqual(answer);
    expect(answer.code).toBe("no-pitch");
    unused.close();
    idle.close();
  });
});
