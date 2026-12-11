// Arriving (src/ui/welcome.js; 2.1.2, the Arriving board): Join with a code takes the
// whole code as the host read it out, or the whole link pasted.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  readCode,
  JOIN_WORDS,
  WELCOME_WORDS,
  arrivingLine,
} from "../../src/ui/welcome.js";
import { makePitchCode, PITCH_CODE } from "../../src/net/pitch-client.js";

test("the whole code, however it was read out", () => {
  assert.equal(readCode("k7q2 xbm4 9hft"), "k7q2xbm49hft");
  assert.equal(readCode("  K7Q2-XBM4-9HFT "), "k7q2xbm49hft");
  assert.equal(readCode("k7q2xbm49hft"), "k7q2xbm49hft");
  const code = makePitchCode();
  assert.ok(code.length >= 12, code);
  assert.equal(readCode(code.toUpperCase()), code);
});

test("a pasted link: the code after /p/, whatever comes with it", () => {
  assert.equal(
    readCode("https://play.throwingwood.com/p/k7q2xbm49hft"),
    "k7q2xbm49hft",
  );
  assert.equal(
    readCode(
      "Join me! https://play.throwingwood.com/p/k7q2xbm49hft?observe=1#3",
    ),
    "k7q2xbm49hft",
  );
  assert.equal(readCode("throwingwood.com/p/k7q2xbm49hft/"), "k7q2xbm49hft");
});

test("anything else is no code", () => {
  for (const t of [
    "",
    "   ",
    "k7q2", // too short
    "hello there", // letters a code never has (l, o)
    "k7q2 xbm4 9hf0", // a zero
    "https://play.throwingwood.com/",
    "https://play.throwingwood.com/p/",
    null,
  ])
    assert.equal(readCode(t), null, String(t));
  assert.ok(PITCH_CODE.test("k7q2xbm49hft"));
});

test("the words", () => {
  assert.equal(JOIN_WORDS.title, "Join with a code");
  assert.equal(JOIN_WORDS.found("k7q2xbm49hft"), "Pitch K7Q2XBM49HFT");
  // the Join board's guest card
  assert.equal(WELCOME_WORDS.title, "Jump in as a guest?");
  assert.equal(WELCOME_WORDS.picked, "A name we picked for you.");
  assert.equal(WELCOME_WORDS.join, "PLAY AS GUEST");
  assert.equal(
    WELCOME_WORDS.why("Kelp Cove"),
    "Sign in to keep this game, earn badges and follow Kelp Cove.",
  );
  assert.equal(
    arrivingLine({
      sceneName: "Beach",
      pin: true,
      people: [{ name: "Sam", side: "A" }],
    }),
    "Beach · PIN · Sam playing",
  );
  assert.equal(
    arrivingLine({ sceneName: "Beach", people: [], host: "Sam" }),
    "Beach · Sam's pitch",
  );
  assert.equal(
    arrivingLine({
      sceneName: "Park",
      people: [{ name: "Ana" }, { name: "Jo" }, { name: "Kai" }],
    }),
    "Park · Ana and 2 more playing",
  );
});
