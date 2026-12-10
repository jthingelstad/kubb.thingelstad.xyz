// The Badges board (src/ui/badges-board.js; 2.1.2, the design's Badges board): the model
// from the engine's list and the api's counts, the way to the next level ("12 of 20 to
// Club"), the four newest, when a level came, and what each badge counts in words; the
// moment's lead and ALSO CLOSER (src/ui/badge-moment.js).
import assert from "node:assert/strict";
import { test } from "node:test";
import { Engine } from "../../src/engine/index.js";
import { bundleLua } from "../../tools/lua-bundle.mjs";
import {
  BADGE_UNITS,
  badgesModel,
  countWords,
  newestBadges,
  progress,
  reachedOn,
} from "../../src/ui/badges-board.js";
import {
  MOMENT_TEXT,
  alsoCloser,
  ordinal,
  topChange,
} from "../../src/ui/badge-moment.js";

let list = null;
const badgeList = async () => {
  if (!list) {
    const engine = await Engine.create({ sources: bundleLua() });
    list = engine.call("badges.list", {});
  }
  return list;
};

// The board's example player: 25 doubles (Club), 3 triples, 9 played, 4 wins, a best run of 2
const MINE = {
  badges: [
    {
      id: "double",
      count: 25,
      level: "club",
      earned: { beginner: 1763683200, club: 1765000000 },
    },
    {
      id: "triple",
      count: 3,
      level: "beginner",
      earned: { beginner: 1764000000 },
    },
    {
      id: "played",
      count: 9,
      level: "beginner",
      earned: { beginner: 1763000000 },
    },
    {
      id: "winner",
      count: 4,
      level: "beginner",
      earned: { beginner: 1764500000 },
    },
    { id: "winStreak", count: 2, level: null, earned: {} },
  ],
  levels: 5,
  adornment: 0,
};

test("every badge the engine lists has words for what it counts", async () => {
  const l = await badgeList();
  for (const b of l.badges)
    assert.ok(BADGE_UNITS[b.id], `no words for ${b.id}`);
  assert.equal(countWords("double", 25), "25 doubles");
  assert.equal(countWords("double", 1), "1 double");
  assert.equal(countWords("someNewBadge", 3), "3");
  // a badge counted in matches says matches (Three countries: matches with three)
  assert.equal(countWords("threeCountries", 5), "5 matches");
});

test("the model: levels of 63, badges started, families in the engine's order", async () => {
  const m = badgesModel(await badgeList(), MINE);
  assert.equal(m.of, m.badges.length * 3);
  assert.equal(m.levels, 5);
  assert.equal(m.started, 5);
  assert.deepEqual(
    m.families.map((f) => f.id),
    (await badgeList()).families,
  );
  assert.equal(m.families[0].name, "THROWS");
  const double = m.badges.find((b) => b.id === "double");
  assert.equal(double.level, 2);
  assert.equal(double.count, 25);
  // a { id: [count, level] } map (a card's badges, the moment's after) reads the same
  const fromMap = badgesModel(await badgeList(), { double: [25, 2] });
  assert.equal(fromMap.badges.find((b) => b.id === "double").level, 2);
  // signed out, nothing yet: every badge at 0
  const none = badgesModel(await badgeList(), null);
  assert.equal(none.levels, 0);
  assert.equal(none.started, 0);
});

test("the way to the next level: from this level to the next, none at Pro", async () => {
  const m = badgesModel(await badgeList(), MINE);
  const double = m.badges.find((b) => b.id === "double");
  const p = progress(double);
  assert.equal(p.next, "pro");
  assert.equal(p.toNext, `25 of ${double.levels.pro} to Pro`);
  assert.equal(p.more, `${double.levels.pro - 25} more to Pro`);
  // measured from Club's threshold, not from zero
  const club = double.levels.club;
  assert.equal(
    p.pct,
    Math.round((100 * (25 - club)) / (double.levels.pro - club)),
  );
  const streak = m.badges.find((b) => b.id === "winStreak");
  assert.equal(progress(streak).toNext, "2 of 3 to Beginner");
  const pro = { ...double, count: 999, level: 3 };
  assert.deepEqual(progress(pro), {
    pct: 100,
    toNext: null,
    more: null,
    next: null,
  });
});

test("the four newest: the latest level first", async () => {
  const m = badgesModel(await badgeList(), MINE);
  assert.deepEqual(
    newestBadges(m, 4).map((b) => b.id),
    ["double", "winner", "triple", "played"],
  );
  assert.equal(newestBadges(m, 2).length, 2);
});

test("when a level came: 'Reached 21 Nov', or 'Reached' with no date", () => {
  assert.match(reachedOn(1763683200), /^Reached 2[01] Nov$/);
  assert.equal(reachedOn(undefined), "Reached");
});

test("the moment: the lead is the highest level, ordinals, and ALSO CLOSER", async () => {
  assert.deepEqual(
    topChange([
      { id: "played", to: "beginner" },
      { id: "double", to: "club" },
    ]),
    { id: "double", to: "club" },
  );
  assert.equal(topChange([]), null);
  for (const [n, s] of [
    [1, "1st"],
    [2, "2nd"],
    [3, "3rd"],
    [4, "4th"],
    [11, "11th"],
    [12, "12th"],
    [13, "13th"],
    [20, "20th"],
    [21, "21st"],
    [102, "102nd"],
  ])
    assert.equal(ordinal(n), s);
  assert.equal(
    `${MOMENT_TEXT.nth(20, "double")} ${MOMENT_TEXT.again("pro")}`,
    "Your 20th double. The bar starts again toward Pro.",
  );
  const m = badgesModel(await badgeList(), MINE);
  const closer = alsoCloser(m, [{ id: "double", to: "club" }]);
  assert.equal(closer.length, 2);
  // never the badge just reached, never one at nothing, nearest first
  assert.ok(closer.every((x) => x.b.id !== "double" && x.b.count > 0));
  assert.ok(closer[0].p.pct >= closer[1].p.pct);
});
