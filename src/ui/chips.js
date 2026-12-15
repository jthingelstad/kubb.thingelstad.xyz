// Chips on your profile (3.0; Jamie, 2026-12-13), under the badges' shelf, while they
// are shown (src/net/chips.js chipsShown): the balance, today's five baseline kubbs
// (each match that earns knocks one down; all five down, the rest of the day's matches
// earn nothing until midnight in the player's zone), the run of wins, and the newest
// payments with what each was for.
//
//   chipsSection(answer, { badgeName, emoteName })
//                                         the section, from account/chips's answer
//   chipsPartsLine(parts)                 "10 played + 10 win + 6 standing + 5 streak",
//                                         "+ 7 beta bonus" for a TestFlight build's match
import { h } from "./dom.js";
import { LEVEL_NAMES } from "../net/badges.js";

// how many payments the profile lists
export const CHIPS_RECENT = 5;

const OPPONENT = {
  beginner: "Beginner Bot",
  club: "Club Bot",
  pro: "Pro Bot",
  person: "a player",
};

const count = (n) => Number(n || 0).toLocaleString("en-US");

// The words, in one place (docs/SYSTEM.md "Words", Chips).
export const CHIPS_TEXT = {
  title: "Chips",
  balance: (n) => `${count(n)} ${n === 1 ? "chip" : "chips"}`,
  // the five kubbs: left is how many of today's matches still earn
  fresh: (of) => `Your next ${of} matches today earn chips.`,
  left: (n) =>
    n === 1
      ? "1 more match earns chips today."
      : `${n} more matches earn chips today.`,
  down: (of) =>
    of === 5
      ? "All five down. More at midnight."
      : "All down. More at midnight.",
  streak: (n) => `${n} wins in a row`,
  won: (who) => `Won against ${who}`,
  lost: (who) => `Played ${who}`,
  badge: (name, level) => `${name} badge, ${level}`,
  bought: (name) => `Bought ${name}`,
  earned: (n) => `+${count(n)}`,
  spent: (n) => `\u2212${count(n)}`,
  empty: "Play a match to earn your first chips.",
  kubbs: (left, of) => `${left} of ${of} kubbs standing`,
};
const T = CHIPS_TEXT;

export function chipsPartsLine(parts) {
  if (!parts || typeof parts !== "object") return "";
  const bits = [];
  if (parts.played) bits.push(`${parts.played} played`);
  if (parts.won) bits.push(`${parts.won} win`);
  if (parts.standing) bits.push(`${parts.standing} standing`);
  if (parts.streak) bits.push(`${parts.streak} streak`);
  // a match played on a TestFlight build (backend/api/API.md "Chips")
  if (parts.beta) bits.push(`${parts.beta} beta bonus`);
  return bits.join(" + ");
}

function paymentRow(p, badgeName, emoteName) {
  let name;
  let line = "";
  if (p.kind === "match") {
    const who = OPPONENT[p.opponent] ?? OPPONENT.beginner;
    name = p.won ? T.won(who) : T.lost(who);
    line = chipsPartsLine(p.parts);
  } else if (p.kind === "emote") {
    // a purchase in the Shop: the amount is negative (backend/api/API.md "Chips")
    name = T.bought(emoteName(p.emote) ?? "an emote");
  } else {
    const level = LEVEL_NAMES[p.level] ?? String(p.level ?? "");
    name = T.badge(badgeName(p.badge) ?? String(p.badge ?? ""), level);
  }
  return h(
    "li.you-row-item",
    h(
      "div.you-row",
      { "data-test": "chips-payment" },
      h(
        "span.you-row-words",
        h(
          "span.you-row-top",
          h("span.you-person-name", name),
          (p.amount ?? 0) < 0
            ? h("span.chips-plus.chips-minus", T.spent(-p.amount))
            : h("span.chips-plus", T.earned(p.amount)),
        ),
        line ? h("span.you-row-line", line) : null,
      ),
    ),
  );
}

export function chipsSection(
  answer,
  { badgeName = () => null, emoteName = () => null } = {},
) {
  const of = Number.isInteger(answer?.today?.of) ? answer.today.of : 5;
  const paid = Math.min(of, Math.max(0, answer?.today?.paid ?? 0));
  const left = of - paid;
  const recent = (Array.isArray(answer?.recent) ? answer.recent : []).slice(
    0,
    CHIPS_RECENT,
  );
  const kubbs = [];
  for (let i = 0; i < of; i++)
    kubbs.push(h(i < left ? "span.chips-kubb" : "span.chips-kubb.down"));
  const streak = answer?.streak ?? 0;
  return h(
    "section.you-section.chips",
    { "data-test": "account-chips" },
    h(
      "p.you-section-head",
      h("span.you-label", T.title),
      streak >= 2 ? h("span.you-muted", T.streak(streak)) : null,
    ),
    h(
      "p.chips-balance",
      { "data-test": "chips-balance" },
      T.balance(answer?.balance ?? 0),
    ),
    h(
      "div.chips-today",
      h(
        "span.chips-kubbs",
        {
          role: "img",
          "aria-label": T.kubbs(left, of),
          "data-test": "chips-kubbs",
        },
        kubbs,
      ),
      h(
        "span.you-muted",
        paid === 0 ? T.fresh(of) : left > 0 ? T.left(left) : T.down(of),
      ),
    ),
    recent.length
      ? h(
          "ul.you-rows",
          recent.map((p) => paymentRow(p, badgeName, emoteName)),
        )
      : h("p.you-empty", T.empty),
  );
}
