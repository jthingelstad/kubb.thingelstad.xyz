// The served badge list (docs/VERSIONS.md "/badges.json"): src/badges/badges-over.json keeps its rules
// (letters-only ids the card takes, no engine id, at most 40 in all, a known kind,
// family and scene, count levels that rise, one-level badges at {one: 1}), and the list
// the site serves is the engine's with the over file's badges after them, each with its
// icon; a level's rank and a count's level work for three levels and for one.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  BADGES_MAX,
  checkOver,
  iconFile,
  levelAt,
  rankOf,
  servedList,
  stepsOf,
} from "../../src/badges/served.js";
import { badgesOver, engineBadges } from "../../tools/badges-list.mjs";

const { list, scenes } = await engineBadges();
const over = badgesOver();

test("the over file keeps every rule", () => {
  assert.deepEqual(checkOver(over, list, { scenes }), []);
});

test("the served list is the engine's, then the over file's", () => {
  const served = servedList(list, over);
  assert.equal(served.v, 1);
  assert.equal(served.badges.length, list.badges.length + over.badges.length);
  assert.ok(served.badges.length <= BADGES_MAX);
  assert.deepEqual(
    served.badges.slice(0, list.badges.length).map((b) => b.id),
    list.badges.map((b) => b.id),
  );
  for (const b of served.badges.slice(0, list.badges.length))
    assert.equal(b.kind, "play");
  assert.ok(served.families.includes("special"));
  assert.equal(served.familyNames.special, "Special");
  assert.equal(served.levelNames.one, "Got it");
  for (const b of served.badges) {
    assert.ok(served.families.includes(b.family), b.id);
    assert.equal(b.icon, `/art/badges/${b.id}-{level}-{size}.png`);
    // the over file's own engine-only fields stay out
    assert.equal("count" in b || "first" in b || "event" in b, false);
  }
  assert.equal(
    iconFile(served.badges.at(-1), "one", 64),
    `/art/badges/${served.badges.at(-1).id}-one-64.png`,
  );
});

test("levels: three steps or one", () => {
  const three = { levels: { beginner: 1, club: 5, pro: 20 } };
  assert.deepEqual(stepsOf(three), ["beginner", "club", "pro"]);
  assert.equal(rankOf(three, "club"), 2);
  assert.equal(levelAt(three, 0), 0);
  assert.equal(levelAt(three, 5), 2);
  assert.equal(levelAt(three, 99), 3);
  const one = { levels: { one: 1 } };
  assert.deepEqual(stepsOf(one), ["one"]);
  assert.equal(rankOf(one, "one"), 1);
  assert.equal(rankOf(one, "pro"), 0);
  assert.equal(levelAt(one, 1), 1);
});

test("an over file that breaks a rule is refused", () => {
  const bad = (b) =>
    checkOver({ ...over, badges: [...over.badges, b] }, list, { scenes });
  const ok = {
    id: "newOne",
    kind: "first",
    family: "special",
    name: "New one",
    words: "Something new.",
    levels: { one: 1 },
    first: { of: "accounts", n: 10 },
  };
  assert.deepEqual(bad(ok), []);
  assert.notDeepEqual(bad({ ...ok, id: "new-one" }), []);
  assert.notDeepEqual(bad({ ...ok, id: list.badges[0].id }), []);
  assert.notDeepEqual(bad({ ...ok, id: over.badges[0].id }), []);
  assert.notDeepEqual(bad({ ...ok, kind: "play" }), []);
  assert.notDeepEqual(bad({ ...ok, kind: "someday" }), []);
  assert.notDeepEqual(bad({ ...ok, family: "nope" }), []);
  assert.notDeepEqual(bad({ ...ok, levels: { beginner: 1 } }), []);
  assert.notDeepEqual(bad({ ...ok, first: { of: "everyone", n: 10 } }), []);
  assert.notDeepEqual(
    bad({
      ...ok,
      kind: "count",
      count: "pitchesMade",
      levels: { beginner: 5, club: 3, pro: 9 },
    }),
    [],
  );
  assert.notDeepEqual(
    bad({
      ...ok,
      kind: "event",
      event: { scene: "moon", from: "2027-01-01", to: "2027-01-02" },
    }),
    [],
  );
  const many = Array.from({ length: BADGES_MAX }, (_, i) => ({
    ...ok,
    id: `many${"abcdefghijklmnopqrstuvwxyz"[i % 26]}${"abcdefghijklmnopqrstuvwxyz"[Math.floor(i / 26)]}`,
  }));
  assert.notDeepEqual(
    checkOver({ ...over, badges: many }, list, { scenes }),
    [],
  );
});
