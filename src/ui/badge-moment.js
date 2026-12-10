// The badge moment (Throwing Wood 2.1, behind socialOn("badges"); the plan's "The badge
// moment at the end of a match", Jamie, 2026-12-08): after the winner is shown, each
// player's card turns over in turn, yours first, and the badges this match made new flip
// in on it, "Triple, Club". Bots sit out. A guest's card shows what the match would have
// given them, faded; on your own, "Sign in to keep these" opens the sign-in sheet and
// keeps the match (src/net/badges.js claim). It comes before the winner card and waits
// for a tap (the MatchEnd board): NEXT goes to the next card and then the winner card,
// SKIP straight to it; a match with nothing new never shows it.
//
// Each card is the Badges board's moment: the new level's coin, "Double · Club", how far
// to the next, and on your own card ALSO CLOSER (the two badges nearest their next level)
// and ALL BADGES (src/ui/badges-board.js).
//
//   const m = openBadgeMoment(root, { players, list, next, keep, autoMs, onClose })
//     players  badgeMoment's answer (src/net/badges.js)
//     list     the engine's badges.list (names, words, levels); without it the card
//              shows the changes alone
//     next     { label, run } | null: a go button for the last card in NEXT's place
//              (none at a match's end: the winner card follows)
//     onClose  () => void: the moment closed by NEXT, SKIP or Escape (the winner card)
//     autoMs   on to the next card by itself after this long (0, the default: never)
//     keep()   -> Promise<string | null>: sign in and keep this match; the words to say
//              after ("Kept. These are yours."), null when nothing came of it
//   m is null when nothing is new, else { el, close, at() }
import { h, button } from "./dom.js";
import { avatarImg, badgeImg } from "./art.js";
import { LEVEL_NAMES, changeWords } from "../net/badges.js";
import {
  BADGE_UNITS,
  badgesModel,
  bar,
  coin,
  openBadges,
  progress,
} from "./badges-board.js";

export const MOMENT_TEXT = {
  kicker: "BADGES",
  newLevel: "NEW LEVEL",
  newLevels: "NEW LEVELS",
  closer: "ALSO CLOSER",
  all: "ALL BADGES",
  yours: "Your badges",
  wouldHave: "This match would have given you",
  theyWouldHave: "A guest: this match would have given",
  title: (name, level) => `${name} · ${LEVEL_NAMES[level] ?? level}`,
  // "Your 20th double. The bar starts again toward Pro."
  nth: (n, unit) => `Your ${ordinal(n)} ${unit}.`,
  again: (level) => `The bar starts again toward ${LEVEL_NAMES[level]}.`,
  allThree: "All three levels.",
  signIn: "SIGN IN TO KEEP THESE",
  skip: "SKIP",
  next: "NEXT",
};
const T = MOMENT_TEXT;
const LEVELS = ["beginner", "club", "pro"];

export function ordinal(n) {
  const t = n % 100;
  const s =
    t >= 11 && t <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th");
  return `${n}${s}`;
}

// The change a card leads with: the highest level reached, the first of those.
export const topChange = (changes) =>
  [...(changes ?? [])].sort(
    (a, b) => LEVELS.indexOf(b.to) - LEVELS.indexOf(a.to),
  )[0] ?? null;

// ALSO CLOSER: the two badges (not changed by this match) nearest their next level.
export function alsoCloser(model, changes, n = 2) {
  const changed = new Set((changes ?? []).map((c) => c.id));
  return model.badges
    .filter(
      (b) => !changed.has(b.id) && b.level < b.steps.length && b.count > 0,
    )
    .map((b) => ({ b, p: progress(b) }))
    .filter((x) => x.p.toNext)
    .sort((x, y) => y.p.pct - x.p.pct)
    .slice(0, n);
}

// Who has something new to show: a player with no change sits out too.
export const momentPlayers = (players) =>
  (players ?? []).filter((p) => p.changes?.length);

export function openBadgeMoment(
  root,
  {
    players,
    list: defs = null,
    next = null,
    keep = null,
    autoMs = 0,
    onClose = null,
  } = {},
) {
  const list = momentPlayers(players);
  if (!list.length) return null;
  let i = 0;
  let timer = null;
  let closed = false;
  const face = h("div.badge-face", { "data-test": "badge-card" });
  const kicker = h("p.kicker", { "data-test": "badge-kicker" }, T.kicker);
  const count = h("p.badge-count", { "data-test": "badge-count" });
  const step = h("div.card-foot");
  const el = h(
    "div.badge-moment",
    {
      "data-test": "badge-moment",
      role: "dialog",
      "aria-label": T.kicker,
    },
    h("div.card.badge-card", kicker, face, count, step),
  );
  // quiet: the match moved on under it (a new match, the lobby): no winner card after
  const close = (quiet = false) => {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    el.remove();
    if (!quiet) onClose?.();
  };
  const go = (n) => {
    clearTimeout(timer);
    if (n >= list.length) return close();
    i = n;
    draw();
  };

  function draw() {
    const p = list[i];
    // another player's guest card is faded; your own is drawn plain, with the way to
    // keep it (the MatchEnd board)
    const faded = p.guest && !p.me;
    const king = avatarImg(p.king ?? "day", 32);
    king.classList.add("badge-king");
    king.dataset.test = "badge-king";
    const model = defs ? badgesModel(defs, p.after ?? {}) : null;
    const of = (id) => model?.badges.find((b) => b.id === id) ?? null;
    const top = topChange(p.changes);
    const lead = top && of(top.id);
    kicker.textContent = p.guest
      ? T.kicker
      : p.changes.length > 1
        ? T.newLevels
        : T.newLevel;
    // the rest of this match's changes, under the lead
    const rest = p.changes.filter((c) => c !== top || !lead);
    const lines = rest.map((c) =>
      h(
        `li.badge-change.badge-${c.to}`,
        { "data-test": "badge-change", "data-badge": c.id },
        badgeImg(c.id, c.to, 52),
        h("span", changeWords(c)),
      ),
    );
    let leadEl = null;
    if (lead) {
      const way = progress(lead);
      const unit = BADGE_UNITS[lead.id]?.[0];
      const line =
        p.me && !p.guest
          ? [
              unit && unit !== "in a row" ? T.nth(lead.count, unit) : null,
              way.next ? T.again(way.next) : T.allThree,
            ]
              .filter(Boolean)
              .join(" ")
          : (lead.words ?? "");
      leadEl = h(
        "div.badge-lead",
        coin(lead.id, LEVELS.indexOf(top.to) + 1, 120),
        h(
          "h3.display",
          { "data-test": "badge-title", "data-badge": lead.id },
          T.title(lead.name, top.to),
        ),
        h("p.badge-said", line),
        way.toNext
          ? h(
              "div.badge-way",
              bar(way.pct),
              h("span", { "data-test": "badge-way" }, way.toNext),
            )
          : null,
      );
    }
    const closer =
      p.me && model
        ? alsoCloser(model, p.changes).map(({ b, p: w }) =>
            h(
              "div.badge-closer-row",
              { "data-test": "badge-closer", "data-badge": b.id },
              h("span.badge-closer-top", h("b", b.name), h("span", w.toNext)),
              bar(w.pct),
            ),
          )
        : [];
    const keepBtn =
      p.me && p.guest && keep
        ? button(T.signIn, () => keepIt(), "", {
            "data-test": "badge-signin",
          })
        : null;
    const said = h("p.account-status", {
      role: "status",
      "data-test": "badge-status",
    });
    async function keepIt() {
      clearTimeout(timer);
      keepBtn.disabled = true;
      let words = null;
      try {
        words = await keep();
      } catch {
        words = null;
      }
      if (closed) return;
      if (words) {
        p.guest = false;
        draw();
        face.querySelector("[data-test=badge-status]").textContent = words;
      } else keepBtn.disabled = false;
    }
    // a null child would be the text "null" (the DOM's replaceChildren, unlike h())
    const present = (...nodes) => nodes.filter(Boolean);
    face.replaceChildren(
      ...present(
        h(
          "div.badge-flip",
          { class: faded ? "badge-faded" : "" },
          h(
            "div.badge-who",
            king,
            h("span", { "data-test": "badge-name" }, p.name ?? ""),
          ),
          p.guest
            ? h("p.opt-note", p.me ? T.wouldHave : T.theyWouldHave)
            : null,
          leadEl,
          lines.length ? h("ul.badge-list", lines) : null,
          closer.length
            ? h("div.badge-closer", h("span.opt-label", T.closer), ...closer)
            : null,
        ),
        keepBtn ? h("div.badge-keep", keepBtn) : null,
        said,
      ),
    );
    // the card turns over (the class restarts the animation)
    face.classList.remove("badge-turn");
    void face.offsetWidth;
    face.classList.add("badge-turn");
    count.textContent = list.length > 1 ? `${i + 1} of ${list.length}` : "";
    const last = i === list.length - 1;
    const allBtn =
      p.me && !p.guest && defs
        ? button(
            T.all,
            () => {
              clearTimeout(timer);
              openBadges(root, {
                list: defs,
                mine: p.after ?? {},
                start: topChange(p.changes)?.id ?? null,
              });
            },
            "quiet",
            { "data-test": "badge-all" },
          )
        : null;
    step.replaceChildren(
      ...present(
        allBtn,
        button(T.skip, () => close(), "quiet", { "data-test": "badge-skip" }),
        // NEXT: the next card, then the winner card (the MatchEnd board); the one go
        // button. A caller's own `next` (NEXT GAME) takes the last card's place.
        last && next
          ? button(
              next.label,
              () => {
                close(true);
                next.run();
              },
              "go",
              { "data-test": "badge-next-game", "data-default": true },
            )
          : button(T.next, () => go(i + 1), "go", {
              "data-test": "badge-next",
              "data-default": true,
            }),
      ),
    );
    requestAnimationFrame(() =>
      step.querySelector("[data-default]")?.focus({ preventScroll: true }),
    );
    // on to the next card by itself, but never past your own sign-in
    if (!last && !keepBtn && autoMs > 0)
      timer = setTimeout(() => go(i + 1), autoMs);
  }

  face.addEventListener("click", (e) => {
    if (e.target.closest("button")) return;
    if (i < list.length - 1) go(i + 1);
  });
  el.addEventListener("keydown", (e) => {
    if (e.key === "Escape") close();
  });
  root.append(el);
  draw();
  return { el, close, at: () => i };
}
