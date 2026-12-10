// The badge moment (Throwing Wood 2.1, behind socialOn("badges"); the plan's "The badge
// moment at the end of a match", Jamie, 2026-12-08): after the winner is shown, each
// player's card turns over in turn, yours first, and the badges this match made new flip
// in on it, "Triple, Club". Bots sit out. A guest's card shows what the match would have
// given them, faded; on your own, "Sign in to keep these" opens the sign-in sheet and
// keeps the match (src/net/badges.js claim). One tap skips; NEXT GAME is always one tap
// away; a match with nothing new never shows it.
//
//   const m = openBadgeMoment(root, { players, next, keep, autoMs })
//     players  badgeMoment's answer (src/net/badges.js)
//     next     { label, run } | null: NEXT GAME (or PLAY AGAIN), the winner card's own
//     keep()   -> Promise<string | null>: sign in and keep this match; the words to say
//              after ("Kept. These are yours."), null when nothing came of it
//   m is null when nothing is new, else { el, close, at() }
import { h, button } from "./dom.js";
import { AVATAR_ADORNMENT, avatarImg, badgeImg } from "./art.js";
import { changeWords } from "../net/badges.js";

export const MOMENT_TEXT = {
  kicker: "BADGES",
  yours: "Your badges",
  wouldHave: "This match would have given you",
  theyWouldHave: "A guest: this match would have given",
  signIn: "Sign in to keep these",
  skip: "SKIP",
  done: "DONE",
  more: "NEXT CARD",
  adornment: [null, "A band on the crown", "A cape", "A golden crown"],
};
const T = MOMENT_TEXT;

// Who has something new to show: a player with no change sits out too.
export const momentPlayers = (players) =>
  (players ?? []).filter(
    (p) =>
      p.changes?.length ||
      (AVATAR_ADORNMENT && p.adornment?.to > p.adornment?.from),
  );

export function openBadgeMoment(
  root,
  { players, next = null, keep = null, autoMs = 2600 } = {},
) {
  const list = momentPlayers(players);
  if (!list.length) return null;
  let i = 0;
  let timer = null;
  let closed = false;
  const face = h("div.badge-face", { "data-test": "badge-card" });
  const count = h("p.badge-count", { "data-test": "badge-count" });
  const step = h("div.card-foot");
  const el = h(
    "div.badge-moment",
    {
      "data-test": "badge-moment",
      role: "dialog",
      "aria-label": T.kicker,
    },
    h("div.card.badge-card", h("p.kicker", T.kicker), face, count, step),
  );
  const close = () => {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    el.remove();
  };
  const go = (n) => {
    clearTimeout(timer);
    if (n >= list.length) return close();
    i = n;
    draw();
  };

  function draw() {
    const p = list[i];
    const faded = p.guest;
    const king = avatarImg(p.king ?? "day", 96, {
      adorn: faded ? 0 : (p.adorn ?? 0),
    });
    king.classList.add("badge-king");
    king.dataset.test = "badge-king";
    const lines = p.changes.map((c) =>
      h(
        `li.badge-change.badge-${c.to}`,
        { "data-test": "badge-change", "data-badge": c.id },
        badgeImg(c.id, c.to, 52),
        h("span", changeWords(c)),
      ),
    );
    if (AVATAR_ADORNMENT && !faded && p.adornment?.to > p.adornment?.from)
      lines.push(
        h(
          "li.badge-change.badge-adorn",
          { "data-test": "badge-adorn" },
          T.adornment[p.adornment.to],
        ),
      );
    const keepBtn =
      p.me && p.guest && keep
        ? button(T.signIn, () => keepIt(), "go", {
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
          king,
          h("h2.display", { "data-test": "badge-name" }, p.name ?? ""),
          h(
            "p.opt-note",
            p.guest
              ? p.me
                ? T.wouldHave
                : T.theyWouldHave
              : p.me
                ? T.yours
                : "",
          ),
          h("ul.badge-list", lines),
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
    step.replaceChildren(
      ...present(
        button(T.skip, close, "quiet", { "data-test": "badge-skip" }),
        last
          ? null
          : button(T.more, () => go(i + 1), "", { "data-test": "badge-next" }),
        next
          ? button(
              next.label,
              () => {
                close();
                next.run();
              },
              "go",
              { "data-test": "badge-next-game", "data-default": true },
            )
          : last
            ? button(T.done, close, "go", { "data-test": "badge-done" })
            : null,
      ),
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
