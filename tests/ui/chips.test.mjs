// Chips on the web (src/net/chips.js, src/ui/chips.js): shown only while the switch is
// on or to a preview account, the five baseline kubbs fall one a paid match, the
// payments say what each was for, and the player's time zone goes with the calls.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeDom, byTest, allByTest } from "./fake-dom.mjs";
import {
  chipsApi,
  chipsShown,
  localZone,
  zoneHeaders,
  ZONE_HEADER,
} from "../../src/net/chips.js";
import {
  CHIPS_TEXT,
  KUBBS_FALL,
  chipsPartsLine,
  chipsSection,
  kubbsSeen,
  kubbsToFall,
  seeKubbs,
} from "../../src/ui/chips.js";

fakeDom();

const kubbs = (el) =>
  byTest(el, "chips-kubbs").children.map((k) =>
    k.classList.contains("down") ? "_" : "|",
  );

test("chips show while the switch is on, or to a preview account", () => {
  assert.equal(chipsShown(null, true), false);
  assert.equal(chipsShown({ balance: 0, preview: false }, false), false);
  assert.equal(chipsShown({ balance: 0, preview: false }, true), true);
  assert.equal(chipsShown({ balance: 0, preview: true }, false), true);
});

test("five kubbs: each paid match knocks one down", () => {
  const at = (paid) =>
    chipsSection({ balance: 0, today: { paid, of: 5 }, streak: 0, recent: [] });
  let el = at(0);
  assert.deepEqual(kubbs(el), ["|", "|", "|", "|", "|"]);
  assert.match(el.textContent, /5 matches today earn chips\./);
  assert.match(el.textContent, new RegExp(CHIPS_TEXT.empty));
  el = at(2);
  assert.deepEqual(kubbs(el), ["|", "|", "|", "_", "_"]);
  assert.match(el.textContent, /3 more matches earn chips today\./);
  el = at(4);
  assert.match(el.textContent, /1 more match earns chips today\./);
  el = at(5);
  assert.deepEqual(kubbs(el), ["_", "_", "_", "_", "_"]);
  assert.match(el.textContent, /All five down\. More at midnight\./);
  assert.equal(
    byTest(el, "chips-kubbs").getAttribute("aria-label"),
    "0 of 5 kubbs standing",
  );
});

test("a Shop purchase names the emote and takes the chips away", () => {
  const el = chipsSection(
    {
      balance: 740,
      today: { paid: 0, of: 5 },
      recent: [
        { kind: "emote", amount: -250, emote: "crying-baton" },
        { kind: "emote", amount: -1000, emote: "gone" },
        { kind: "badge", amount: 50, badge: "played", level: "club" },
      ],
    },
    {
      badgeName: (id) => (id === "played" ? "Matches" : null),
      emoteName: (id) => (id === "crying-baton" ? "Crying Baton" : null),
    },
  );
  const rows = allByTest(el, "chips-payment").map((r) => r.textContent);
  assert.equal(rows[0], "Bought Crying Baton\u2212250");
  assert.equal(rows[1], "Bought an emote\u22121,000");
  assert.doesNotMatch(rows.join(" "), /\+-|badge,\s*$/);
  assert.equal(rows[2], "Matches badge, Club+50");
});

test("a gift says it is a gift, and the emote that came with it", () => {
  const el = chipsSection(
    {
      balance: 1000,
      today: { paid: 0, of: 5 },
      recent: [
        {
          kind: "gift",
          amount: 1000,
          gift: "christmas-2026",
          emote: "crying-baton",
        },
        { kind: "gift", amount: 250, gift: "sorry-1", emote: null },
      ],
    },
    {
      badgeName: () => null,
      emoteName: (id) => (id === "crying-baton" ? "Crying Baton" : null),
    },
  );
  const rows = allByTest(el, "chips-payment").map((r) => r.textContent);
  assert.equal(rows[0], "A gift+1,000With Crying Baton");
  assert.equal(rows[1], "A gift+250");
  assert.doesNotMatch(rows.join(" "), /badge/);
});

test("the balance, the run and the payments with what each was for", () => {
  const el = chipsSection(
    {
      balance: 1240,
      today: { paid: 1, of: 5 },
      streak: 3,
      recent: [
        {
          kind: "match",
          amount: 46,
          won: true,
          opponent: "club",
          standing: 3,
          parts: { played: 10, won: 10, standing: 6, streak: 10 },
        },
        { kind: "badge", amount: 50, badge: "played", level: "club" },
        {
          kind: "match",
          amount: 10,
          won: false,
          opponent: "person",
          parts: { played: 10, won: 0, standing: 0, streak: 0 },
        },
      ],
    },
    { badgeName: (id) => (id === "played" ? "Matches" : null) },
  );
  assert.equal(byTest(el, "chips-balance").textContent, "1,240 chips");
  assert.match(el.textContent, /3 wins in a row/);
  const rows = allByTest(el, "chips-payment").map((r) => r.textContent);
  assert.equal(rows.length, 3);
  assert.match(rows[0], /Won against Club Bot/);
  assert.match(rows[0], /\+46/);
  assert.match(rows[0], /10 played \+ 10 win \+ 6 standing \+ 10 streak/);
  assert.match(rows[1], /Matches badge, Club/);
  assert.match(rows[1], /\+50/);
  assert.match(rows[2], /Played a player/);
  assert.equal(chipsPartsLine({ played: 10 }), "10 played");
  assert.equal(
    chipsPartsLine({ played: 10, won: 20, standing: 0, streak: 5, beta: 7 }),
    "10 played + 20 win + 5 streak + 7 beta bonus",
  );
  assert.equal(CHIPS_TEXT.balance(1), "1 chip");
});

test("the zone goes with account/chips, and a signed-out answer is null", async () => {
  assert.equal(
    localZone({
      DateTimeFormat: () => ({
        resolvedOptions: () => ({ timeZone: "Europe/Stockholm" }),
      }),
    }),
    "Europe/Stockholm",
  );
  assert.equal(localZone({}), null);
  assert.deepEqual(zoneHeaders({}), {});
  const seen = [];
  const fetch = async (url, init) => {
    seen.push({ url, init });
    return new Response(JSON.stringify({ balance: 5 }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };
  const answer = await chipsApi({ base: "/api", fetch }).mine();
  assert.equal(answer.balance, 5);
  assert.equal(seen[0].url, "/api/account/chips");
  assert.equal(seen[0].init.credentials, "same-origin");
  assert.equal(typeof seen[0].init.headers[ZONE_HEADER], "string");
  const out = await chipsApi({
    base: "/api",
    fetch: async () =>
      new Response(JSON.stringify({ error: "signed-out" }), { status: 401 }),
  }).mine();
  assert.equal(out, null);
});

// Today's kubbs fall as they are shown (web 3.1.29): each match paid since the device
// last showed the five, once, in the order they were paid
test("the kubbs a match paid fall once, as the five are next shown", () => {
  const day = 1_765_900_000_000;
  const today = (paid) => ({ paid, of: 5, until: day });
  // nothing kept: every match paid today falls, the first paid first
  assert.deepEqual(kubbsToFall(today(2), null), [4, 3]);
  assert.deepEqual(kubbsToFall(today(0), null), []);
  // one more paid since the device showed 2
  assert.deepEqual(kubbsToFall(today(3), { until: day, paid: 2 }), [2]);
  // already shown: nothing falls again
  assert.deepEqual(kubbsToFall(today(3), { until: day, paid: 3 }), []);
  // a new day counts from none
  assert.deepEqual(
    kubbsToFall(today(1), { until: day - 86_400_000, paid: 5 }),
    [4],
  );
  // all five down
  assert.deepEqual(kubbsToFall(today(5), { until: day, paid: 4 }), [0]);
  // an answer without the day's end: nothing falls
  assert.deepEqual(kubbsToFall({ paid: 2, of: 5 }, null), []);
});

test("the count shown is kept on the device", () => {
  const kept = new Map();
  const store = {
    get: (k, f) => (kept.has(k) ? kept.get(k) : f),
    set: (k, v) => kept.set(k, v),
  };
  assert.equal(kubbsSeen(store), null);
  seeKubbs({ paid: 2, of: 5, until: 77 }, store);
  assert.deepEqual(kubbsSeen(store), { until: 77, paid: 2 });
  assert.deepEqual(
    kubbsToFall({ paid: 2, of: 5, until: 77 }, kubbsSeen(store)),
    [],
  );
});

test("a falling kubb is drawn down, with its delay; Reduce Motion: simply down", () => {
  const answer = {
    balance: 0,
    today: { paid: 2, of: 5, until: 1 },
    streak: 0,
    recent: [],
  };
  let el = chipsSection(answer, { fall: [4, 3] });
  assert.deepEqual(kubbs(el), ["|", "|", "|", "_", "_"]);
  const falling = allByTest(el, "chips-kubb-falling");
  assert.equal(falling.length, 2);
  assert.ok(falling.every((k) => k.classList.contains("falling")));
  const kids = byTest(el, "chips-kubbs").children;
  assert.equal(kids[4].style.animationDelay, `${KUBBS_FALL.wait}ms`);
  assert.equal(
    kids[3].style.animationDelay,
    `${KUBBS_FALL.wait + KUBBS_FALL.each}ms`,
  );
  const before = globalThis.matchMedia;
  globalThis.matchMedia = () => ({ matches: true });
  try {
    el = chipsSection(answer, { fall: [4, 3] });
    assert.deepEqual(kubbs(el), ["|", "|", "|", "_", "_"]);
    assert.equal(allByTest(el, "chips-kubb-falling").length, 0);
  } finally {
    globalThis.matchMedia = before;
  }
});

test("the fall waits until the five are on the screen, and only then are they seen", () => {
  let seen = null;
  let told = 0;
  const before = globalThis.IntersectionObserver;
  globalThis.IntersectionObserver = class {
    constructor(fn) {
      seen = fn;
    }
    observe() {}
    disconnect() {
      seen = null;
    }
  };
  try {
    const el = chipsSection(
      { balance: 0, today: { paid: 1, of: 5, until: 1 }, recent: [] },
      { fall: [4], onSeen: () => (told += 1) },
    );
    const row = byTest(el, "chips-kubbs");
    assert.ok(row.classList.contains("waiting"));
    seen([{ isIntersecting: false }]);
    assert.ok(row.classList.contains("waiting"));
    assert.equal(told, 0, "not seen while off the screen");
    seen([{ isIntersecting: true }]);
    assert.equal(row.classList.contains("waiting"), false);
    assert.equal(told, 1, "seen once on the screen");
    assert.equal(seen, null, "it stops watching");
  } finally {
    globalThis.IntersectionObserver = before;
  }
});

test("where the screen cannot be watched, the five are seen at once", () => {
  let told = 0;
  chipsSection(
    { balance: 0, today: { paid: 1, of: 5, until: 1 }, recent: [] },
    { fall: [4], onSeen: () => (told += 1) },
  );
  assert.equal(told, 1);
});
