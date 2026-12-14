// Emotes over real sockets (Throwing Wood 3.0, PROTOCOL.md section 5 "emote"): relayed
// only to connections that said `emotes: 1`, kept with the match in the object's own
// table through an eviction (the socket's flag in its attachment), pushed in the `keep`
// beside the log, and the account in no frame.
import { env } from "cloudflare:workers";
import { evictDurableObject, runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { CARD, signCard } from "../card.mjs";
import { CARD_TEST_KEY } from "./receiver.mjs";
import {
  actMsg,
  join,
  member,
  newCode,
  receiverGet,
  settle,
  startMsg,
  waitUntil,
} from "./helpers.js";

const stub = (code) => env.PITCH.get(env.PITCH.idFromName(code));
const ANNA = "AnnaAccount00001";
const BERT = "BertAccount00002";
const now = () => Math.floor(Date.now() / 1000);
const card = (acct) =>
  signCard(
    {
      acct,
      name: "Brave Birch",
      king: "mars",
      iat: now(),
      exp: now() + CARD.ttl,
    },
    CARD_TEST_KEY,
  );

describe("emotes", () => {
  it("relays to opted-in connections, keeps them through an eviction, and pushes them in the keep", async () => {
    const code = newCode();
    const anna = await join(code, "anna", {
      create: true,
      rev: 3,
      emotes: 1,
      card: card(ANNA),
    });
    const bert = await join(code, "bert", {
      rev: 3,
      emotes: 1,
      card: card(BERT),
    });
    const carl = await join(code, "carl", { rev: 3 }); // no flag
    const players = {
      A: [{ id: member("anna") }],
      B: [{ id: member("bert") }],
    };
    anna.send({
      ...startMsg(1, 0),
      doc: { started: true, n: 1, match: { n: 1, players } },
    });
    expect((await anna.next((f) => f.re === "start")).t).toBe("ok");
    bert.send({ t: "emote", id: "crying-baton" });
    expect(await anna.next((f) => f.t === "emote")).toEqual({
      t: "emote",
      m: member("bert"),
      id: "crying-baton",
    });
    // carl is refused as a guest, and hears nothing
    carl.send({ t: "emote", id: "crying-baton" });
    expect(await carl.next((f) => f.t === "error")).toMatchObject({
      code: "no-card",
      re: "emote",
    });
    const rows = await runInDurableObject(stub(code), (_i, state) =>
      state.storage.sql.exec("SELECT count(*) AS n FROM emotes").one(),
    );
    expect(rows.n).toBe(1);

    await evictDurableObject(stub(code));
    anna.send({ t: "emote", id: "laughing-kubb" });
    expect(await bert.next((f) => f.t === "emote")).toMatchObject({
      m: member("anna"),
      id: "laughing-kubb",
    });
    anna.send(actMsg(1, 1, { over: true }));
    const keep = await waitUntil(async () =>
      (await receiverGet(`/received?pitch=${code}`)).taken.find(
        (m) => m.topic === "keep",
      ),
    );
    expect(
      keep.body.emotes.map((e) => [e.s, e.by, e.seat, e.id, e.acct]),
    ).toEqual([
      [0, "B", 0, "crying-baton", BERT],
      [0, "A", 0, "laughing-kubb", ANNA],
    ]);
    expect(keep.body.log).toHaveLength(1);
    await settle();
    expect(carl.inbox.some((f) => f.t === "emote")).toBe(false);
    for (const c of [anna, bert, carl]) {
      expect(JSON.stringify(c.inbox)).not.toContain(ANNA);
      expect(JSON.stringify(c.inbox)).not.toContain(BERT);
      c.close();
    }
  });
});
