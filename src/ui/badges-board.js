// The Badges board (Throwing Wood 2.1.2, behind socialOn("badges"); the design's Badges
// board): every badge with its coin, its pips and the way to its next level.
//
//   badgesModel(list, mine)      the board from the badge list (src/net/badge-list.js:
//                                the served /badges.json, or the engine's badges.list)
//                                and the api's badges (account/badges) or a
//                                { id: [count, level] } map; a badge has three levels
//                                or one (`steps`), and any id or kind the list names
//                                shows
//   progress(badge)              { pct, toNext, more } for one of the model's badges
//   newestBadges(model, n)       the badges whose newest level came last, newest first
//   coin(id, level, px, steps)   the badge's picture at its level (src/ui/art.js), the
//                                first level's in grey with a dashed ring while not yet
//   pips(level, px, n)           a mark per level (three, or one), one inked per level
//   bar(pct)                     the way from this level to the next
//   openBadges(root, { list, mine, start })   the Badges sheet (another player's, the
//                                badge moment's); `start` a badge's id opens on that
//                                badge. Your own are the Badges tab (src/ui/look/badges.jsx)
//   (the profile's shelf of the newest coins is src/ui/you.js badgeShelf)
//
// The rules and the counts are the engine's and the api's; this only draws them. The
// words for what a badge counts ("doubles") are the web's until the engine carries them
// (BADGE_UNITS; docs/CLIENT.md "Badges"): a badge with none says its numbers alone.
import { h, button, clear } from "./dom.js";
import { segBar } from "./seg.js";
import { newestFirst, youSheet } from "./you.js";
import { badgeImg } from "./art.js";
import { LEVEL_NAMES, knownFrom } from "../net/badges.js";
import { levelAt, stepsOf } from "../badges/served.js";

const LEVELS = ["beginner", "club", "pro"];

export const BADGE_TEXT = {
  title: "Badges",
  done: "DONE",
  back: "BACK",
  all: "ALL BADGES",
  row: "BADGES",
  notYet: "Not yet",
  reached: "Reached",
  levels: (n, of) => `${n} of ${of} levels`,
  started: (n, of) => `${n} of ${of} badges started`,
  toNext: (n, at, level) => `${n} of ${at} to ${LEVEL_NAMES[level]}`,
  more: (n, level) => `${n} more to ${LEVEL_NAMES[level]}`,
  allThree: "All three levels",
  gotIt: "Got it",
  none: "No badges yet. Win a game to earn your first one.",
  noneTheirs: "No badges yet. Every game counts toward one.",
  badge: "Badge",
  nextUp: "Next up",
  earned: "Earned",
  allN: (n) => `All ${n}`,
  nextLead: "Nearest the next level first.",
  summary: (n, of, levels, levelsOf) =>
    `${n} of ${of} badges · ${levels} of ${levelsOf} levels`,
  theirCount: (n, of) => `${n} of ${of} badges`,
};
const T = BADGE_TEXT;

// What each badge counts, [one, many]; the Badges board's own words where it has them.
export const BADGE_UNITS = {
  double: ["double", "doubles"],
  triple: ["triple", "triples"],
  firstBase: ["match", "matches"],
  eightMetres: ["kubb", "kubbs"],
  kingsEnd: ["win", "wins"],
  cleanTurn: ["turn", "turns"],
  tightDrill: ["drill", "drills"],
  played: ["match", "matches"],
  winner: ["win", "wins"],
  comeback: ["comeback", "comebacks"],
  winStreak: ["in a row", "in a row"],
  beatPro: ["win", "wins"],
  fullPitch: ["game", "games"],
  regular: ["game", "games"],
  threeCountries: ["match", "matches"],
  host: ["game", "games"],
  rivals: ["game", "games"],
  kubbNight: ["night", "nights"],
  allScenes: ["scene", "scenes"],
  everySurface: ["surface", "surfaces"],
  yearOfKubb: ["season", "seasons"],
};

// "25 doubles", "1 double", or the number alone for a badge with no words
export function countWords(id, n) {
  const u = BADGE_UNITS[id];
  return u ? `${n} ${n === 1 ? u[0] : u[1]}` : String(n);
}

// When a level came, as the board says it: "21 Nov" (the api's seconds)
export function reachedOn(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return T.reached;
  // a row the api kept in ms before 2026-12-10
  const d = new Date(seconds > 1e11 ? seconds : seconds * 1000);
  return `${T.reached} ${d.getDate()} ${d.toLocaleString("en-GB", { month: "short" })}`;
}

export function badgesModel(list, mine) {
  const defs = Array.isArray(list?.badges) ? list.badges : [];
  const known = knownFrom(mine);
  const earned = new Map(
    (Array.isArray(mine?.badges) ? mine.badges : []).map((b) => [
      b.id,
      b.earned && typeof b.earned === "object" ? b.earned : {},
    ]),
  );
  const badges = defs.map((d) => {
    const steps = stepsOf(d).length ? stepsOf(d) : LEVELS;
    const [count, had] = known[d.id] ?? [0, 0];
    // a level once shown never goes (the api's rule): the higher of the two
    const level = Math.min(
      steps.length,
      Math.max(had, levelAt({ levels: d.levels }, count)),
    );
    return {
      id: d.id,
      kind: d.kind ?? "play",
      family: d.family,
      name: d.name,
      words: d.words,
      levels: d.levels,
      steps,
      count,
      level,
      earned: earned.get(d.id) ?? {},
    };
  });
  const names = list?.familyNames ?? {};
  const order = Array.isArray(list?.families)
    ? list.families
    : [...new Set(badges.map((b) => b.family))];
  return {
    badges,
    levels: badges.reduce((n, b) => n + b.level, 0),
    of: badges.reduce((n, b) => n + b.steps.length, 0),
    started: badges.filter((b) => b.count > 0 || b.level > 0).length,
    families: order
      .map((f) => ({
        id: f,
        name: String(names[f] ?? f).toUpperCase(),
        title: String(names[f] ?? f),
        badges: badges.filter((b) => b.family === f),
      }))
      .filter((f) => f.badges.length),
  };
}

// The way from this level to the next ("12 of 20 to Club"); a Pro badge has none.
// A one-level badge has no way to show: it is had or not.
export function progress(b) {
  const steps = b.steps ?? LEVELS;
  if (b.level >= steps.length)
    return { pct: 100, toNext: null, more: null, next: null };
  const next = steps[b.level];
  const at = b.levels?.[next];
  if (steps.length === 1) return { pct: 0, toNext: null, more: null, next };
  const from = b.level === 0 ? 0 : (b.levels?.[steps[b.level - 1]] ?? 0);
  if (!Number.isFinite(at)) return { pct: 0, toNext: null, more: null, next };
  const span = Math.max(1, at - from);
  const pct = Math.max(
    0,
    Math.min(100, Math.round((100 * (b.count - from)) / span)),
  );
  return {
    pct,
    next,
    toNext: T.toNext(b.count, at, next),
    more: T.more(Math.max(0, at - b.count), next),
  };
}

// Newest level first: the latest `earned` time of each badge with a level.
export function newestBadges(model, n = 4) {
  const sec = (v) => (v > 1e11 ? v / 1000 : v);
  const last = (b) =>
    Math.max(0, ...Object.values(b.earned).filter(Number.isFinite).map(sec));
  return model.badges
    .filter((b) => b.level > 0)
    .map((b, i) => ({ b, t: last(b), i }))
    .sort((x, y) => y.t - x.t || y.b.level - x.b.level || x.i - y.i)
    .slice(0, n)
    .map((x) => x.b);
}

export function coin(id, level, px, steps = LEVELS) {
  const at = level > 0 ? steps[level - 1] : steps[0];
  const img = badgeImg(id, at, px);
  const el = img ?? h("span.coin-blank");
  el.classList.add("coin");
  if (level === 0) el.classList.add("coin-not-yet");
  el.style.width = `${px}px`;
  el.style.height = `${px}px`;
  el.dataset.level = steps[level - 1] ?? "none";
  return el;
}

export function pips(level, px = 10, n = 3) {
  const el = h(
    "span.pips",
    { "aria-hidden": "true" },
    Array.from({ length: n }, (_, i) => h(`span.pip${i < level ? ".on" : ""}`)),
  );
  el.style.setProperty("--pip", `${px}px`);
  return el;
}

export function bar(pct, big = false) {
  return h(
    `span.badge-bar${big ? ".big" : ""}`,
    { "aria-hidden": "true" },
    h("span.badge-fill", { style: { width: `${pct}%` } }),
  );
}

export const levelWord = (level, steps = LEVELS) =>
  level > 0 ? (LEVEL_NAMES[steps[level - 1]] ?? steps[level - 1]) : T.notYet;

// what a row says under a badge with no way left to show
const doneWords = (b) =>
  b.steps.length === 1
    ? b.level
      ? T.gotIt
      : b.words
    : `${countWords(b.id, b.count)} · ${T.allThree.toLowerCase()}`;

// One badge in the board's list: the coin, the name and its level boxes, the way to
// its next level and what it says (your own); another player's shows no way and no
// numbers. A one-level badge has no boxes: it reads "Got it" or what earns it.
function listRow(b, open, theirs = false) {
  const p = progress(b);
  const one = b.steps.length === 1;
  const said = one
    ? b.level
      ? T.gotIt
      : b.words
    : theirs
      ? levelWord(b.level, b.steps)
      : b.level >= b.steps.length
        ? doneWords(b)
        : b.count > 0
          ? p.toNext
          : (b.words ?? p.toNext);
  return h(
    `li.badges-item${one && !b.level ? ".not-yet" : ""}`,
    { "data-test": "badges-item", "data-badge": b.id },
    h(
      "button.badges-row",
      {
        type: "button",
        "aria-label": `${b.name}, ${levelWord(b.level, b.steps)}`,
        onclick: () => open(b.id),
      },
      coin(b.id, b.level, 48, b.steps),
      h(
        "span.badges-row-words",
        h(
          "span.badges-row-top",
          h("b.display", b.name),
          one ? null : pips(b.level, 12, b.steps.length),
        ),
        one || theirs || b.level >= b.steps.length ? null : bar(p.pct),
        h("span.badges-row-next", said ?? ""),
      ),
    ),
  );
}

// "Got it 2 Dec" (the api's seconds, or ms for a row kept before 2026-12-10)
export function gotItOn(at) {
  if (!Number.isFinite(at) || at <= 0) return T.gotIt;
  const d = new Date(at > 1e11 ? at : at * 1000);
  return `${T.gotIt} ${d.getDate()} ${d.toLocaleString("en-GB", { month: "short" })}`;
}

// One badge, tapped (here and in the Badges tab's card, src/ui/look/badges.jsx)
export const badgeDetail = (b, theirs = false) => detail(b, theirs);

// One badge, tapped: the coin, name and words, then a row a level, ink when had ("Got
// it 2 Dec"), else the way to it ("25 of 75") on your own and "Not yet" on another's.
function detail(b, theirs = false) {
  const one = b.steps.length === 1;
  const c = coin(b.id, b.level, 88, b.steps);
  return h(
    "div.badge-detail",
    { "data-test": "badge-detail", "data-badge": b.id },
    h(
      "div.badge-detail-top",
      c,
      h(
        "span.badge-detail-words",
        h("h2.display", { id: "badge-title" }, b.name),
        h("span.you-muted", b.words ?? ""),
      ),
    ),
    h(
      "ol.badge-levels",
      b.steps.map((name, i) => {
        const got = b.level > i;
        const at = b.levels?.[name];
        const from = i === 0 ? 0 : (b.levels?.[b.steps[i - 1]] ?? 0);
        const way =
          !theirs && !one && Number.isFinite(at)
            ? `${Math.max(from, Math.min(b.count, at))} of ${at}`
            : T.notYet;
        return h(
          `li.badge-level${got ? ".got" : ""}`,
          { "data-test": "badge-level", "data-level": name },
          h("b", one ? b.name : (LEVEL_NAMES[name] ?? name)),
          h(
            "span",
            got
              ? gotItOn(b.earned?.[name] ?? b.earned?.at)
              : i === b.level
                ? way
                : T.notYet,
          ),
        );
      }),
    ),
  );
}

// "Nearest the next level first": how far along the way to the next level, most first;
// a badge with no way left (every level had) is not next up
export function nextUp(model) {
  return model.badges
    .map((b, i) => ({ b, i, p: progress(b) }))
    .filter(({ b }) => b.level < b.steps.length)
    .sort(
      (x, y) =>
        (y.b.steps.length > 1) - (x.b.steps.length > 1) ||
        y.p.pct - x.p.pct ||
        x.i - y.i,
    )
    .map((x) => x.b);
}

// The Badges board (the canvas's Badges board): a fixed head (the title, "8 of 27
// badges · 11 of 73 levels", the filter Next up / Earned / All 27), the list, a fixed
// foot with DONE. Yours opens on Next up; another player's (`theirs`) on Earned, with no
// Next up and no progress. `start` a badge's id opens that badge over the board.
export function openBadges(
  root,
  { list, mine, start = null, theirs = false, onClose = null } = {},
) {
  const model = badgesModel(list, mine);
  const earned = model.badges.filter((b) => b.level > 0);
  let filter = theirs ? "earned" : "next";
  const listEl = h("div.badges-list", { "data-test": "badges-list" });
  const open = (id) => {
    const b = model.badges.find((x) => x.id === id);
    if (!b) return;
    const one = youSheet(root, {
      kicker: T.badge,
      close: [T.back, "badges-back"],
      test: "badge-sheet",
      labelledBy: "badge-title",
      body: [detail(b, theirs)],
    });
    one.sheet.classList.add("badge-sheet");
  };
  function draw() {
    clear(listEl);
    if (filter === "next") {
      const rows = nextUp(model);
      listEl.append(
        h("p.you-muted.badges-lead", T.nextLead),
        h(
          "ul.badges-items",
          rows.map((b) => listRow(b, open)),
        ),
      );
    } else if (filter === "earned") {
      listEl.append(
        earned.length
          ? h(
              "ul.badges-items",
              newestFirst(earned).map((b) => listRow(b, open, theirs)),
            )
          : h("p.you-empty", theirs ? T.noneTheirs : T.none),
      );
    } else
      listEl.append(
        ...model.families.map((f) =>
          h(
            "section.badges-family",
            { "data-test": "badges-family", "data-family": f.id },
            h("p.you-label.badges-family-name", f.title),
            h(
              "ul.badges-items",
              f.badges.map((x) => listRow(x, open, theirs)),
            ),
          ),
        ),
      );
  }
  const choices = [
    ...(theirs ? [] : [["next", T.nextUp]]),
    ["earned", T.earned],
    ["all", T.allN(model.badges.length)],
  ];
  const sheet = youSheet(root, {
    kicker: "",
    close: [null, null],
    test: "badges-sheet",
    labelledBy: "badges-title",
    head: [
      h("h2.display.you-title", { id: "badges-title" }, T.title),
      h(
        "p.you-muted",
        { "data-test": "badges-summary" },
        theirs
          ? T.theirCount(earned.length, model.badges.length)
          : T.summary(
              earned.length,
              model.badges.length,
              model.levels,
              model.of,
            ),
      ),
      segBar({
        choices,
        value: filter,
        key: "badges-filter",
        label: T.title,
        onPick: (v) => {
          if (v === filter) return;
          filter = v;
          draw();
          sheet.body.scrollTop = 0;
        },
      }).el,
    ],
    body: [listEl],
    onClose,
    foot: [
      button(T.done, () => sheet.close(), "quiet", {
        "data-test": "badges-done",
        "data-default": true,
      }),
    ],
  });
  sheet.sheet.classList.add("badges-sheet", "you-tall");
  sheet.head.querySelector(".you-sheet-bar")?.remove();
  draw();
  if (start) open(start);
  return { el: sheet.el, close: () => sheet.close(), show: open };
}
