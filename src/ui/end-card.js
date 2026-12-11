// The end of a game (the 3.0 polish's MatchEnd board, Jamie, 2026-12-11: "one card in
// place of three"): one card at the foot of the pitch, which stays undimmed above it.
// The head is the pitch's name (a Quick Pitch says "Quick Pitch · today only", the
// Backyard "Backyard") with a quiet FOLLOW for a signed-in player on a pitch they do not
// follow; then the result ("You win!", "Kai wins"), one sentence of how ("You toppled the
// king on turn 9. Club Bot had 2 kubbs left."), the two sides' faces and names with "vs"
// (yours first), the badge levels this game earned in one row (a guest sees one wood
// strip that asks them to sign in instead), and the foot: SHARE and REPLAY quiet, PLAY
// AGAIN the go. Every face and name opens that player's profile; a tap on a badge opens
// it. HOME and the score sheet are on MENU, which stays above the card.
//
//   const c = endCard({ need, me, sides, head, share, replay, again, extra, note,
//                       series, teams, onPlayer })
//     need     the engine's `over` need (winner, how, standing)
//     me       "A" | "B" | null: the side this device played (null: watching)
//     sides    { A: [who], B: [who] }, who { name, short?, face, open? }: face is
//              faceImg's ({ card } | { bot } | {}), short the headline's name ("Kai" for
//              an account's "Kai Halvorsen"; a made name or a bot's is whole)
//     head     { label, follow?: () => Promise } | null (setFollow adds FOLLOW later)
//     again    { label?, run } | null: the go button
//     extra    [[label, run, test]]: quiet buttons before the go (a pitch's LOBBY)
//   c.el; c.setBadges(changes, { open }); c.setGuest(keep); c.setFollow(run); c.title
import { h, button } from "./dom.js";
import { faceImg, badgeImg } from "./art.js";
import { LEVEL_NAMES } from "../net/badges.js";

export const END_TEXT = {
  youWin: "You win!",
  wins: (name) => `${name} wins`,
  vs: "vs",
  quick: "Quick Pitch · today only",
  backyard: "Backyard",
  follow: "FOLLOW",
  following: "FOLLOWING",
  newLevels: "New badge levels",
  guest: "Sign in and games like this earn badges.",
  signIn: "SIGN IN",
  share: "SHARE",
  replay: "REPLAY",
  again: "PLAY AGAIN",
  you: "You",
  onTurn: (t) => ` on turn ${t}.`,
  left: (who, n) => `${who} had ${n} ${n === 1 ? "kubb" : "kubbs"} left.`,
};
const T = END_TEXT;

// How a game ended, as the engine says it (match.howText): the side that did it and
// the words after its name, longest first ("toppled the king with a kubb" is the
// loser's, "toppled the king" the winner's).
const HOW = [
  [" toppled the king with a kubb", "loser"],
  [" hit the king too soon", "loser"],
  [" resigned", "loser"],
  [" toppled the king", "winner"],
];

// The sentence under the result: "You toppled the king on turn 9. Club Bot had 2 kubbs
// left." names: { A, B } as the card shows them; me: the side that reads "You".
export function endSentence(need, { names, me = null }) {
  const w = need?.winner ?? {};
  const win = w.winner === "A" || w.winner === "B" ? w.winner : null;
  const how = typeof need?.how === "string" ? need.how : "";
  if (!win) return how;
  const lose = win === "A" ? "B" : "A";
  const said = (s) => (s === me ? T.you : names[s]);
  const turn = Number.isInteger(w.turns) && w.turns > 0 ? w.turns : null;
  const hit = HOW.find(([end]) => how.endsWith(end));
  if (!hit) return how ? `${how}${turn ? T.onTurn(turn) : "."}` : "";
  const [end, who] = hit;
  let text = `${said(who === "winner" ? win : lose)}${end}${turn ? T.onTurn(turn) : "."}`;
  // the king toppled fairly: what the other side still had to clear (the kubbs
  // standing in the winner's half)
  const left = need?.standing?.[win];
  if (who === "winner" && end === " toppled the king" && left > 0)
    text += ` ${T.left(said(lose), left)}`;
  return text;
}

// The name in the headline: an account's first name, a made name or a bot's whole.
export const shortName = (who) => who?.short ?? who?.name ?? "";

export function endTitle(need, { sides, me, names }) {
  const win = need?.winner?.winner;
  if (win && win === me) return T.youWin;
  const ps = sides?.[win] ?? [];
  const name = ps.length === 1 ? shortName(ps[0]) : (names?.[win] ?? "");
  return T.wins(name);
}

function personEl(who, test) {
  const face = faceImg(who.face ?? {}, 40);
  const kids = [face, h("b.end-name", who.name)];
  if (!who.open) return h("span.end-person", { "data-test": test }, kids);
  return h(
    "button.end-person",
    { type: "button", onclick: () => who.open(), "data-test": test },
    kids,
  );
}

export function endCard({
  need,
  me = null,
  sides,
  head = null,
  share = null,
  replay = null,
  again = null,
  extra = [],
  note = null,
  series = null,
  teams = null,
  lead = "again",
}) {
  const win = need?.winner?.winner;
  const order = me === "B" ? ["B", "A"] : ["A", "B"];
  const names = {};
  for (const s of ["A", "B"]) {
    const ps = sides?.[s] ?? [];
    names[s] =
      ps.length === 1 ? ps[0].name : (sides?.names?.[s] ?? `Team ${s}`);
  }
  const title = endTitle(need, { sides, me, names });
  const followBtn = (run) => {
    const b = button(
      T.follow,
      async () => {
        b.disabled = true;
        try {
          await run();
          b.textContent = T.following;
        } catch {
          b.disabled = false;
        }
      },
      "quiet end-follow",
      { "data-test": "end-follow" },
    );
    return b;
  };
  const headEl = h(
    "p.end-head",
    { hidden: !head?.label },
    h("span.end-label", { "data-test": "end-head" }, head?.label ?? ""),
    head?.follow ? followBtn(head.follow) : null,
  );
  const sideEl = (s) => {
    const ps = sides?.[s] ?? [];
    return h(
      "span.end-side",
      { "data-side": s },
      ps.map((p, i) => personEl(p, `end-player-${s}${i + 1}`)),
    );
  };
  const badges = h("div.end-badges", {
    hidden: true,
    "data-test": "end-badges",
  });
  const foot = h(
    "div.end-foot",
    share
      ? button(T.share, share, "quiet", { "data-test": "winner-share" })
      : null,
    replay && lead !== "replay"
      ? button(T.replay, replay, "quiet", { "data-test": "watch-replay" })
      : null,
    extra.map(([label, run, test]) =>
      button(label, run, "quiet", { "data-test": test }),
    ),
    lead === "replay" && replay
      ? button(T.replay, replay, "go", {
          "data-default": true,
          "data-test": "watch-replay",
        })
      : again
        ? button(again.label ?? T.again, again.run, "go", {
            "data-default": true,
            "data-test": "rematch",
          })
        : null,
  );
  const el = h(
    "div.card.winner.end-card",
    {
      "data-test": "winner",
      role: "dialog",
      "aria-labelledby": "end-title",
      "data-winner": win ?? "",
    },
    h(
      "div.end-top",
      headEl,
      h("h2.end-title", { id: "end-title", "data-test": "end-title" }, title),
      series ? h("p.series", { "data-test": "winner-series" }, series) : null,
      h(
        "p.end-how",
        { "data-test": "end-how" },
        endSentence(need, { names, me }),
      ),
      h(
        "div.end-sides",
        { "data-test": "end-sides" },
        sideEl(order[0]),
        h("span.end-vs", T.vs),
        sideEl(order[1]),
      ),
      teams ? h("p.teams-line", { "data-test": "winner-teams" }, teams) : null,
      note ? h("p.end-note", { "data-test": "winner-note" }, note) : null,
    ),
    badges,
    foot,
  );

  return {
    el,
    title,
    // FOLLOW by the pitch's name: run() follows it (a signed-in player, a pitch they
    // do not follow yet)
    setFollow(run) {
      headEl.querySelector(".end-follow")?.remove();
      headEl.append(followBtn(run));
      headEl.hidden = false;
    },
    // the badge levels this game earned you, in one row: a coin, its name and level;
    // a tap opens the badge (open(id))
    setBadges(changes, { open = null } = {}) {
      const list = (changes ?? []).filter((c) => c && c.id);
      if (!list.length) return;
      badges.replaceChildren(
        h(
          "p.end-badges-head",
          h("span.end-label", T.newLevels),
          h("span.end-count", String(list.length)),
        ),
        h(
          "div.end-badge-row",
          { "data-test": "end-badge-row" },
          list.map((c) => {
            const img =
              badgeImg(c.id, c.to, 60) ?? h("span.coin-blank.end-coin");
            img.classList.add("end-coin");
            const kids = [
              img,
              h("span.end-badge-name", c.name ?? c.id),
              h("span.end-badge-level", LEVEL_NAMES[c.to] ?? c.to ?? ""),
            ];
            return open
              ? h(
                  "button.end-badge",
                  {
                    type: "button",
                    onclick: () => open(c.id),
                    "data-test": "end-badge",
                  },
                  kids,
                )
              : h("span.end-badge", { "data-test": "end-badge" }, kids);
          }),
        ),
      );
      badges.classList.remove("end-guest");
      badges.hidden = false;
    },
    // a guest: one wood strip, SIGN IN keeps this game (keep() -> words | null)
    setGuest(keep) {
      const said = h("p.end-guest-text", T.guest);
      const go = button(
        T.signIn,
        async () => {
          go.disabled = true;
          let words = null;
          try {
            words = await keep();
          } catch {
            words = null;
          }
          if (words) {
            said.textContent = words;
            go.remove();
          } else go.disabled = false;
        },
        "end-signin",
        { "data-test": "end-signin" },
      );
      badges.replaceChildren(said, go);
      badges.classList.add("end-guest");
      badges.hidden = false;
    },
  };
}
