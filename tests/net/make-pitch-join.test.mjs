// Signing in on the making card (3.0, src/ui/make-pitch.js): the pitch knows a member's
// account only from its join, so the card token is asked again and the pitch joined
// again with it (Pitch.joinSignedIn), and the card comes back once the pitch is open.
import { test } from "node:test";
import assert from "node:assert/strict";
import { engine } from "./room-engine.mjs";
import { Pitch } from "../../src/net/pitch.js";

void engine;

function pitchWith({ token = "tw1.card", pitches = true } = {}) {
  const room = {
    status: "open",
    joined: true,
    rejoined: 0,
    // as PitchClient's: the status stays "open", joined clears until the new joined
    rejoin() {
      this.rejoined++;
      this.joined = false;
      setTimeout(() => (this.joined = true), 50);
    },
  };
  const p = Object.create(Pitch.prototype);
  p.pitches = pitches;
  p.room = room;
  p.renewed = 0;
  p.cardKeep = {
    renew: async () => {
      p.renewed++;
      return token;
    },
  };
  return { p, room };
}

test("signed in on the card: the card token is renewed, the pitch joined again and open", async () => {
  const { p, room } = pitchWith();
  await p.joinSignedIn(room);
  assert.equal(p.renewed, 1);
  assert.equal(room.rejoined, 1);
  assert.equal(room.joined, true, "waited for the new connection's joined");
});

test("an account with no card, or the pitches switch off: no join again", async () => {
  const a = pitchWith({ token: null });
  await a.p.joinSignedIn(a.room);
  assert.equal(a.room.rejoined, 0);
  const b = pitchWith({ pitches: false });
  await b.p.joinSignedIn(b.room);
  assert.equal(b.p.renewed, 0);
  assert.equal(b.room.rejoined, 0);
});
