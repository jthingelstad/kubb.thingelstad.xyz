// The 2.1.2 words (the canvas's Words and States boards; Jamie, 2026-12-09): a
// profile, never a card; Follow a pitch, never Watch it; the States board's lines on
// Playing now and a pitch's refusals. The iPhone says the same words.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ACCOUNT_TEXT } from "../../src/ui/account.js";
import { HOME_ACCOUNT_TEXT } from "../../src/ui/home-account.js";
import { FIND_WORDS } from "../../src/net/finding.js";
import { listState } from "../../src/ui/playing-now.js";

const words = (o) =>
  Object.values(o)
    .map((v) => (typeof v === "function" ? v("X") : v))
    .filter((v) => typeof v === "string");

test("a profile, never a card", () => {
  // the profile's own EDIT sits beside "What players see" (the Profile board)
  assert.equal(ACCOUNT_TEXT.editCard, "EDIT");
  assert.equal(ACCOUNT_TEXT.makeCard, "MAKE YOUR PROFILE");
  assert.equal(ACCOUNT_TEXT.cardTitle, "Your profile");
  assert.equal(HOME_ACCOUNT_TEXT.makeCard, "MAKE YOUR PROFILE");
  for (const w of [
    ...words(ACCOUNT_TEXT),
    ...words(HOME_ACCOUNT_TEXT),
    ...words(FIND_WORDS),
  ])
    assert.doesNotMatch(w, /\bcard\b|\bCARD\b/, w);
});

test("follow a pitch: FOLLOW, FOLLOWING, UNFOLLOW, never watch it", () => {
  assert.equal(FIND_WORDS.watchPitch, "FOLLOW");
  assert.equal(FIND_WORDS.watchingPitch, "FOLLOWING");
  assert.equal(FIND_WORDS.unwatch, "Unfollow");
  assert.equal(FIND_WORDS.watchingTitle, "Pitches you follow");
  for (const k of ["watchingNone", "watchingNote", "watchPitchNote"])
    assert.doesNotMatch(FIND_WORDS[k], /\bwatch(ed|ing)?\b|STOP|WATCHING/, k);
  // the web's own words (QA 2026-12-10): no alerts promised, no other device named
  for (const k of ["watchingNote", "watchPitchNote"])
    assert.doesNotMatch(FIND_WORDS[k], /iPhone|alert|tells you/i, k);
});

test("Playing now's states: loading, list, empty, offline, failed, stale", () => {
  assert.equal(listState(), "loading");
  const some = { house: [], join: [{ pitch: "x" }], watch: [] };
  assert.equal(listState({ open: some }), "list");
  assert.equal(
    listState({ open: { house: [{}], join: [], watch: [] } }),
    "empty",
  );
  // a section the server sent none of is not "nobody on"
  assert.equal(
    listState({ open: { house: [], join: null, watch: [] } }),
    "list",
  );
  assert.equal(listState({ failed: true, online: false }), "offline");
  assert.equal(listState({ failed: true }), "failed");
  assert.equal(listState({ open: some, failed: true }), "stale");
  assert.equal(FIND_WORDS.offline, "Couldn't load pitches.");
  assert.equal(
    FIND_WORDS.offlineNow,
    "You're offline. Practice and bots still work.",
  );
  assert.equal(
    FIND_WORDS.nobodyOn,
    "Nobody is on a pitch right now. The house pitches always have bots.",
  );
  assert.match(
    FIND_WORDS.staleSince(new Date(2026, 11, 9, 19, 42)),
    /^Couldn't load pitches\. This list is from /,
  );
  assert.equal(FIND_WORDS.staleSince(null), "Couldn't load pitches.");
});

test("a pitch's refusals say the States board's lines", () => {
  const src = readFileSync(
    new URL("../../src/net/pitch.js", import.meta.url),
    "utf8",
  );
  for (const line of [
    "No pitch with that code. It may have closed: a pitch closes 30 days after its last game.",
    "This pitch is full. Watch it: a watcher can take a seat when one opens.",
    "The host took you off this pitch.",
    "This pitch plays on a newer Throwing Wood. Reload to get it, then join again.",
    '"Update needed"',
  ])
    assert.ok(src.includes(line), line);
});

test("the rest of the Words board: SIT OUT, REPLAY, PLAY AGAIN, STOP THE BOTS, JOIN", () => {
  const src = (f) =>
    readFileSync(new URL(`../../src/${f}`, import.meta.url), "utf8");
  const lobby = src("ui/lobby.js") + src("ui/lobby-words.js");
  assert.ok(src("ui/lobby-words.js").includes('sitOut: "SIT OUT"'));
  assert.ok(!lobby.includes('"WATCH INSTEAD"'));
  assert.ok(!lobby.includes('"WATCH THE LAST MATCH"'));
  assert.ok(!src("ui/watching.js").includes('"WATCH THE LAST MATCH"'));
  const cards = src("ui/cards.js");
  assert.ok(cards.includes('again = "PLAY AGAIN"'));
  assert.ok(cards.includes('replayLabel = "REPLAY"'));
  assert.ok(cards.includes('"STOP THE BOTS"'));
  assert.equal(FIND_WORDS.joinTitle, "Join a pitch");
  assert.equal(FIND_WORDS.watchTitle, "Watch a pitch");
  assert.ok(
    src("ui/playing-now.js").includes("link(W.join, href(x.pitch), `house-"),
  );
});
