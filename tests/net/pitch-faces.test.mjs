// The picture beside a name where a player acts (Throwing Wood 3.0, src/ui/art.js
// faceImg): a signed-in member's avatar, a bot seat's level avatar, a guest's grey mark.
// A match keeps each player's as it was at START (Pitch.takeFaces), so one who drops
// keeps theirs to the winner card.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Pitch } from "../../src/net/pitch.js";
import "./room-engine.mjs"; // the room engine isSeat asks

const card = (king) => ({ name: "Grandma Jo", king, signedIn: true });

function pitchWith(members, { pitches = true, doc = null } = {}) {
  const p = Object.create(Pitch.prototype);
  p.pitches = pitches;
  p.mode = "match";
  p.room = { members, doc, you: members[0]?.id ?? null };
  p.botLevel = () => "pro";
  return p;
}

test("a member's face is their card's avatar, a guest's the grey mark, a seat's its level", () => {
  const p = pitchWith(
    [
      { id: "m1", card: card("beach-king") },
      { id: "m2", me: { name: "Mighty Maple" } },
    ],
    { doc: { computers: { "cpu:1": { level: "beginner" } } } },
  );
  const one = p.faceOf("m1");
  assert.equal(one.card?.king, "beach-king");
  assert.deepEqual(p.faceOf("m2"), {});
  assert.deepEqual(p.faceOf("cpu:1"), { bot: "beginner" });
  assert.deepEqual(p.faceOf("cpu:2"), { bot: "pro" }, "the match's level");
  assert.equal(p.faceOf(null), null);
  // no faces while the social pitches are off
  assert.equal(
    pitchWith([{ id: "m1", card: card("day-king") }], {
      pitches: false,
    }).faceOf("m1"),
    null,
  );
});

test("a match keeps each player's face from START: one who drops keeps theirs", () => {
  const members = [{ id: "m1", card: card("night-baton") }];
  const p = pitchWith(members);
  p.takeFaces({
    players: {
      A: [{ id: "m1", name: "Grandma Jo" }],
      B: [{ id: "cpu:1", cpu: true, level: "club" }],
    },
  });
  members.length = 0; // m1 left
  assert.equal(p.faceOf("m1").card?.king, "night-baton");
  assert.deepEqual(p.faceOf("cpu:1", "club"), { bot: "club" });
  assert.deepEqual(p.faceOf("m9"), {}, "never in the match: a guest's mark");
});

test("the winner card's faces are the winning side's, a whole computer side one bot", () => {
  const p = pitchWith([{ id: "m1", card: card("snow-kubb") }, { id: "m2" }]);
  const m = {
    players: { A: [{ id: "m1" }, { id: "m2" }], B: [{ cpu: true }] },
    cpu: "B",
  };
  const faces = p.winnerFaces({ winner: { winner: "A" } }, m);
  assert.equal(faces.length, 2);
  assert.equal(faces[0].card.king, "snow-kubb");
  assert.deepEqual(faces[1], {});
  assert.deepEqual(p.winnerFaces({ winner: { winner: "B" } }, m), [
    { bot: "pro" },
  ]);
  assert.equal(p.winnerFaces({ winner: {} }, m), null);
});
