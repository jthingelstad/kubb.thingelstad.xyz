// Revision 3 over real sockets (PROTOCOL.md section 3b): a pitch of a 2.0 app (rev 2), a
// signed-in player (rev 3 with a card) and a guest on rev 3. The card's public fields
// reach the revision 3 members only, the account reaches no one, the start push names
// the seats' accounts, and a card that does not pass joins as a guest.
import { describe, expect, it } from "vitest";
import { CARD, signCard } from "../card.mjs";
import { pitchOptions } from "../src/pitch-do.mjs";
import { CARD_TEST_KEY } from "./receiver.mjs";
import {
  join,
  member,
  newCode,
  receiverGet,
  settle,
  startMsg,
  waitUntil,
} from "./helpers.js";

const ACCT = "Q1w2E3r4T5y6U7i8";
const now = () => Math.floor(Date.now() / 1000);
const card = (over = {}, key = CARD_TEST_KEY) =>
  signCard(
    {
      acct: ACCT,
      name: "Brave Birch",
      king: "mars",
      country: "Norway",
      city: { name: "Bergen", region: "Vestland" },
      iat: now(),
      exp: now() + CARD.ttl,
      ...over,
    },
    key,
  );

describe("player cards (revision 3)", () => {
  it("reads CARD_KEY", () => {
    expect(pitchOptions({}, "abcdefgh").cardKey).toBeUndefined();
    expect(pitchOptions({ CARD_KEY: "" }, "abcdefgh").cardKey).toBeUndefined();
    expect(pitchOptions({ CARD_KEY: "k" }, "abcdefgh").cardKey).toBe("k");
  });

  it("shows a card's city only while CARD_CITY is exactly on", () => {
    for (const [v, on] of [
      [undefined, false],
      ["off", false],
      ["On", false],
      ["on", true],
    ])
      expect(pitchOptions({ CARD_CITY: v }, "abcdefgh").cardCity).toBe(on);
  });

  it("a mixed pitch: rev 2 sees no card, rev 3 sees it, nobody sees the account", async () => {
    const code = newCode();
    const anna = await join(code, "anna", { create: true }); // a 2.0 app
    expect(anna.joined.rev).toBe(2);
    const bert = await join(code, "bert", { rev: 3, card: card() });
    expect(bert.joined.rev).toBe(3);
    expect(bert.joined.card).toEqual({ taken: true });
    const cara = await join(code, "cara", { rev: 3 });
    const shown = {
      name: "Brave Birch",
      king: "mars",
      country: "Norway",
      signedIn: true,
    };
    expect(
      cara.joined.members.find((m) => m.id === member("bert")).card,
    ).toEqual(shown);
    const toAnna = await anna.next(
      (f) => f.t === "member" && f.member.id === member("bert"),
    );
    expect("card" in toAnna.member).toBe(false);

    // the host starts a match with bert on B: the push names his account
    await settle();
    const players = {
      A: [{ id: member("anna") }],
      B: [{ id: member("bert") }],
    };
    anna.send({
      ...startMsg(1, 0),
      doc: { started: true, n: 1, match: { n: 1, players } },
    });
    expect((await anna.next((f) => f.re === "start")).t).toBe("ok");
    const pushed = await waitUntil(async () =>
      (await receiverGet(`/received?pitch=${code}`)).taken.find(
        (m) => m.topic === "start",
      ),
    );
    expect(pushed.body.accounts).toEqual({ A: [null], B: [ACCT] });

    await settle();
    for (const c of [anna, bert, cara])
      expect(JSON.stringify(c.inbox)).not.toContain(ACCT);
    for (const c of [anna, bert, cara]) c.close();
  });

  it("a card that does not pass joins as a guest", async () => {
    const code = newCode();
    const anna = await join(code, "anna", { create: true, rev: 3 });
    const bert = await join(code, "bert", {
      rev: 3,
      card: card({}, "not the key"),
    });
    expect(bert.joined.t).toBe("joined");
    expect(bert.joined.card).toMatchObject({ taken: false, why: "invalid" });
    const late = await join(code, "cara", {
      rev: 3,
      card: card({ iat: now() - 7200, exp: now() - 3600 }),
    });
    expect(late.joined.card).toMatchObject({ taken: false, why: "expired" });
    expect(late.joined.members.every((m) => !("card" in m))).toBe(true);
    for (const c of [anna, bert, late]) c.close();
  });
});
