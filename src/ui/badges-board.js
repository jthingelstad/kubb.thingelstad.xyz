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
//   openBadges(root, { list, mine, start })   the Badges sheet; `start` a badge's id
//                                opens on that badge
//   badgesRow({ list, mine, onAll })          the profile's BADGES row: the four newest
//                                coins, "8 of 63 levels", ALL BADGES
//
// The rules and the counts are the engine's and the api's; this only draws them. The
// words for what a badge counts ("doubles") are the web's until the engine carries them
// (BADGE_UNITS; docs/CLIENT.md "Badges"): a badge with none says its numbers alone.
import { h, button, clear } from "./dom.js";
import { badgeImg } from "./art.js";
import { LEVEL_NAMES, knownFrom } from "../net/badges.js";
import { levelAt, stepsOf } from "../badges/served.js";

const LEVELS = ["beginner", "club", "pro"];

export const BADGE_TEXT = {
  title: "Badges",
  done: "DONE",
  back: "BADGES",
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
  none: "No badges yet. Play a match to start one.",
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

function listRow(b, open) {
  const p = progress(b);
  return h(
    "li.badges-item",
    { "data-test": "badges-item", "data-badge": b.id },
    h(
      "button.badges-row",
      {
        type: "button",
        "aria-label": `${b.name}, ${levelWord(b.level, b.steps)}`,
        onclick: () => open(b.id),
      },
      coin(b.id, b.level, 52, b.steps),
      h(
        "span.badges-row-words",
        h(
          "span.badges-row-top",
          h("b", b.name),
          pips(b.level, 10, b.steps.length),
        ),
        b.steps.length > 1 ? bar(p.pct) : null,
        h("span.badges-row-next", p.toNext ?? doneWords(b)),
      ),
    ),
  );
}

function detail(b) {
  const p = progress(b);
  const one = b.steps.length === 1;
  return h(
    "div.badge-detail",
    { "data-test": "badge-detail", "data-badge": b.id },
    coin(b.id, b.level, 148, b.steps),
    h("h2.display", { id: "badges-title" }, b.name),
    h("p.badge-detail-words", b.words ?? ""),
    pips(b.level, 14, b.steps.length),
    h("p.badge-detail-level.display", levelWord(b.level, b.steps)),
    one
      ? h(
          "p.badge-detail-counts",
          h("span", b.level ? reachedOn(b.earned?.one) : T.notYet),
        )
      : h(
          "div.badge-detail-way",
          b.level < b.steps.length ? bar(p.pct, true) : null,
          h(
            "p.badge-detail-counts",
            h(
              "span",
              h("b", String(b.count)),
              countWords(b.id, b.count).replace(/^\d+/, ""),
            ),
            h("span.badge-detail-more", p.more ?? T.allThree),
          ),
        ),
    one
      ? null
      : h(
          "ol.badge-levels",
          b.steps.map((name, i) => {
            const got = b.level > i;
            const at = b.levels?.[name];
            return h(
              `li.badge-level${got ? "" : ".not-yet"}`,
              { "data-test": "badge-level", "data-level": name },
              h(
                "span",
                h("b", LEVEL_NAMES[name]),
                Number.isFinite(at) ? ` · ${countWords(b.id, at)}` : "",
              ),
              h("span", got ? reachedOn(b.earned?.[name]) : T.notYet),
            );
          }),
        ),
  );
}

export function openBadges(root, { list, mine, start = null } = {}) {
  const model = badgesModel(list, mine);
  const opener = document.activeElement;
  const body = h("div.card.badges-sheet", {
    role: "dialog",
    "aria-modal": "true",
    "aria-labelledby": "badges-title",
    "data-test": "badges-sheet",
  });
  const scrim = h("div.scrim.badges-scrim", body);
  const quieted = [...root.children].filter((el) => !el.inert);
  let shown = null;
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    scrim.remove();
    for (const el of quieted) el.inert = false;
    if (opener && opener !== document.body && opener.isConnected)
      opener.focus({ preventScroll: true });
  };
  const show = (id) => {
    shown = id;
    draw();
    requestAnimationFrame(() =>
      body.querySelector("[data-default]")?.focus({ preventScroll: true }),
    );
  };
  function draw() {
    clear(body);
    const b = shown && model.badges.find((x) => x.id === shown);
    if (b) {
      body.append(
        h(
          "div.badges-head",
          button(T.back, () => show(null), "quiet small", {
            "data-default": true,
            "data-test": "badges-back",
          }),
        ),
        detail(b),
      );
      return;
    }
    body.append(
      h(
        "div.badges-head",
        h("h2.display", { id: "badges-title" }, T.title),
        button(T.done, close, "quiet small", {
          "data-default": true,
          "data-test": "badges-done",
        }),
      ),
      h(
        "p.badges-sub",
        { "data-test": "badges-summary" },
        `${T.levels(model.levels, model.of)} · ${T.started(model.started, model.badges.length)}`,
      ),
      ...model.families.map((f) =>
        h(
          "section.badges-family",
          { "data-test": "badges-family", "data-family": f.id },
          h("p.opt-label", f.name),
          h(
            "ul.badges-items",
            f.badges.map((x) => listRow(x, show)),
          ),
        ),
      ),
    );
  }
  scrim.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    e.stopPropagation();
    if (shown) show(null);
    else close();
  });
  scrim.addEventListener("pointerdown", (e) => {
    if (e.target === scrim) close();
  });
  root.append(scrim);
  for (const el of quieted) el.inert = true;
  show(start && model.badges.some((x) => x.id === start) ? start : null);
  return { el: scrim, close, show };
}

// The profile's BADGES row: the four newest coins, then ALL BADGES.
export function badgesRow({ list, mine, onAll }) {
  const model = badgesModel(list, mine);
  const newest = newestBadges(model, 4);
  return h(
    "div.badges-profile",
    { "data-test": "badges-row" },
    h(
      "div.badges-profile-head",
      h("span.opt-label", T.row),
      h(
        "span.badges-profile-levels",
        { "data-test": "account-levels" },
        T.levels(model.levels, model.of),
      ),
    ),
    newest.length
      ? h(
          "ul.badges-newest",
          newest.map((b) =>
            h(
              "li",
              { "data-test": "badges-newest", "data-badge": b.id },
              h(
                "button.badges-newest-btn",
                {
                  type: "button",
                  "aria-label": `${b.name}, ${levelWord(b.level, b.steps)}`,
                  onclick: () => onAll?.(b.id),
                },
                coin(b.id, b.level, 62, b.steps),
                h("b", b.name),
                h("span", levelWord(b.level, b.steps)),
              ),
            ),
          ),
        )
      : h("p.opt-note", T.none),
    h(
      "div.row",
      button(T.all, () => onAll?.(null), "quiet small", {
        "data-test": "badges-all",
      }),
    ),
  );
}
