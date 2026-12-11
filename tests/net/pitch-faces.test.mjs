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

// Codex on #403: the whose-turn line names whoever throws for an away thrower (the
// engine's shownActor), so its face is theirs, not the absent owner's.
test("the acting face is the one the whose-turn line names: a stand-in for one away", () => {
  const members = [
    { id: "m1", card: card("day-king") },
    { id: "m2", card: card("night-baton") },
    { id: "m3", card: card("snow-kubb") },
  ];
  const p = pitchWith(members);
  p.room.you = "m3"; // watching
  const players = { A: [{ id: "m1" }, { id: "m2" }], B: [{ id: "m3" }] };
  const need = { kind: "throw", side: "A", setup: { thrower: { key: "m1" } } };
  const at = (connected) => {
    const ctx = { players, cpu: null, host: "m3", connected };
    p.ctx = () => ctx;
    return p.actorFace(need)?.card?.king;
  };
  assert.equal(at(["m1", "m2", "m3"]), "day-king", "the thrower, there");
  assert.equal(at(["m2", "m3"]), "night-baton", "m1 away: m2 throws for them");
  // on the stand-in's own browser it reads YOUR THROW FOR m1: m1's face
  p.room.you = "m2";
  assert.equal(at(["m2", "m3"]), "day-king");
  // Codex on #403: the header and the moment row name the owner, so they show the
  // owner's face (actorFace with owner) even while m2 throws for them
  p.room.you = "m3";
  assert.equal(p.actorFace(need, { owner: true })?.card?.king, "day-king");
  p.whoWords = () => ({ text: "M2 THROWS FOR M1", mine: false });
  const who = p.who(need);
  assert.equal(
    who.face?.card?.king,
    "night-baton",
    "the status pill: the stand-in",
  );
  assert.equal(who.ownerFace?.card?.king, "day-king", "the header: the owner");
});

test("joining mid-match takes the faces of the players there (onState's enterMatch)", () => {
  const p = pitchWith([{ id: "m1", card: card("beach-king") }]);
  p.mode = "lobby";
  let entered = null;
  p.enterMatch = (m) => (entered = m);
  p.retryTogo = () => {};
  p.onMembers = () => {};
  const doc = {
    started: true,
    match: { players: { A: [{ id: "m1" }], B: [{ id: "cpu:1", cpu: true }] } },
  };
  p.onState({ doc, match: { full: true, n: 1, seq: 0, h: "x", snap: "" } });
  assert.ok(entered);
  p.room.members = []; // m1 left
  assert.equal(p.faceOf("m1").card?.king, "beach-king");
});
