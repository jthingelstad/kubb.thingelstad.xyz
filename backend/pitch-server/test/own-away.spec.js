// Your other device (3.0; PROTOCOL.md section 3b): a player whose account already has a
// member on the pitch that is away takes that member's place, and the host with it. Two
// devices both connected stay two members, and a member seated in a running match is
// never taken.
import { describe, expect, it } from "vitest";
import { CARD, signCard } from "../card.mjs";
import { CARD_TEST_KEY } from "./receiver.mjs";
import { join, member, newCode, settle, startMsg } from "./helpers.js";

const ACCT = "Z9x8C7v6B5n4M3k2";
const now = () => Math.floor(Date.now() / 1000);
const card = (acct = ACCT) =>
  signCard(
    {
      acct,
      name: "Brave Birch",
      king: "mars",
      country: "Norway",
      iat: now(),
      exp: now() + CARD.ttl,
    },
    CARD_TEST_KEY,
  );
const ids = (c) => c.joined.members.map((m) => m.id);

describe("your other device", () => {
  it("the account's away member goes, and the host comes to the device that arrived", async () => {
    const code = newCode();
    const web = await join(code, "web", { create: true, rev: 3, card: card() });
    const cara = await join(code, "cara", { rev: 3 });
    web.close(); // away, never left
    await settle();
    const phone = await join(code, "phone", { rev: 3, card: card() });
    expect(phone.joined.t).toBe("joined");
    expect(ids(phone)).not.toContain(member("web"));
    expect(ids(phone)).toContain(member("phone"));
    expect(phone.joined.host).toBe(member("phone"));
    const left = await cara.next(
      (f) => f.t === "left" && f.id === member("web"),
    );
    expect(left.host).toBe(member("phone"));
    // the old device comes back as a new member of its own, with its kept key
    const back = await join(code, "web", { rev: 3, card: card() });
    expect(back.joined.t).toBe("joined");
    expect(back.joined.host).toBe(member("phone"));
    for (const c of [phone, cara, back]) c.close();
  });

  it("two devices both connected stay two members", async () => {
    const code = newCode();
    const web = await join(code, "web", { create: true, rev: 3, card: card() });
    const phone = await join(code, "phone", { rev: 3, card: card() });
    expect(ids(phone)).toEqual(
      expect.arrayContaining([member("web"), member("phone")]),
    );
    expect(phone.joined.host).toBe(member("web"));
    for (const c of [web, phone]) c.close();
  });

  it("another account's away member, and a guest's, stay", async () => {
    const code = newCode();
    const anna = await join(code, "anna", { create: true, rev: 3 });
    const bert = await join(code, "bert", {
      rev: 3,
      card: card("A1s2D3f4G5h6J7k8"),
    });
    const guest = await join(code, "guest", { rev: 3 });
    bert.close();
    guest.close();
    await settle();
    const phone = await join(code, "phone", { rev: 3, card: card() });
    expect(ids(phone)).toEqual(
      expect.arrayContaining([member("bert"), member("guest")]),
    );
    for (const c of [anna, phone]) c.close();
  });

  it("a member seated in a running match is never taken", async () => {
    const code = newCode();
    const anna = await join(code, "anna", { create: true, rev: 3 });
    const web = await join(code, "web", { rev: 3, card: card() });
    await settle();
    const players = { A: [{ id: member("anna") }], B: [{ id: member("web") }] };
    anna.send({
      ...startMsg(1, 0),
      doc: { started: true, n: 1, match: { n: 1, players } },
    });
    expect((await anna.next((f) => f.re === "start")).t).toBe("ok");
    web.close();
    await settle();
    const phone = await join(code, "phone", { rev: 3, card: card() });
    expect(ids(phone)).toContain(member("web"));
    for (const c of [anna, phone]) c.close();
  });
});
