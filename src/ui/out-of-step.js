// The words and the card for a shared match that cannot go on as it is (engine 1.5.0,
// docs/MULTIPLAYER.md "Checked move by move"), and the host's TAKE OFF in the lobby.
// Every player-facing string of the two is here and nowhere else: the iPhone app shows
// the same words (its docs/ONLINE.md), so a change here is a change there.
//
// Out of step: an action from another member was refused by the engine (who sent it, or a
// throw the dial cannot make), or the match could not be made again from the pitch's log
// (a head that is not the rebuilt one). The card is calm and accuses nobody: the match
// stays where it last agreed, this browser sends nothing more for it, and the host may
// take a player off the pitch, start a new match, or leave.
import { h } from "./dom.js";

export const OUT_OF_STEP_WORDS = {
  title: "Out of step",
  text: "This match is out of step. Wait for the host, or leave the pitch.",
  host: "This match is out of step. You can take a player off this pitch, start a new match, or leave.",
  leave: "LEAVE THE PITCH",
  wait: "WAIT",
  newMatch: "NEW MATCH",
  // the host's button for the member whose action was refused
  takeOff: (name) => `TAKE OFF ${String(name).toUpperCase()}`,
  // the status line over the pitch while the card is closed
  line: "THIS MATCH IS OUT OF STEP.",
};

// The host's control on a member's row in the lobby, and its question.
export const KICK_WORDS = {
  button: "TAKE OFF",
  label: (name) => `Take ${name} off this pitch`,
  title: (name) => `Remove ${name}?`,
  text: (name) =>
    `${name} leaves this pitch and cannot join it again. Anyone else can still join with the link.`,
  // the act is plain, never marigold; Cancel is the quiet word on the left (the
  // Confirms board)
  yes: "REMOVE FROM PITCH",
  no: "CANCEL",
};

// The out-of-step card (cards.notice). host: whether this browser is the host; kick:
// { name, go } for the member whose action was refused, the host's only; newMatch and
// leave: what the buttons do. Returns the card's close.
export function outOfStepCard(
  cards,
  { code, host = false, kick = null, newMatch = null, leave },
) {
  const W = OUT_OF_STEP_WORDS;
  let close = () => {};
  const actions = host
    ? [
        ...(kick ? [[W.takeOff(kick.name), () => kick.go(), "go"]] : []),
        ...(newMatch ? [[W.newMatch, () => newMatch(), kick ? "" : "go"]] : []),
        [W.leave, leave, "quiet"],
      ]
    : [
        [W.wait, () => close(), "go"],
        [W.leave, leave, "quiet"],
      ];
  close = cards.notice({
    kicker: `PITCH ${code}`,
    title: W.title,
    text: host ? W.host : W.text,
    actions,
    test: "out-of-step",
  });
  return close;
}

// The host's question before a member is taken off (cards.notice); `done` after either
// answer (the lobby comes back).
export function kickCard(cards, { pitch, name, go, done = () => {} }) {
  const W = KICK_WORDS;
  let close = () => {};
  close = cards.notice({
    // the pitch by its name, else its tag (the Names board); never its code
    kicker: pitch ?? "",
    title: W.title(name),
    text: W.text(name),
    actions: [
      [
        W.no,
        () => {
          close();
          done();
        },
        "quiet",
      ],
      [
        W.yes,
        () => {
          close();
          go();
          done();
        },
        "",
      ],
    ],
    test: "kick-ask",
  });
  return close;
}

// The TAKE OFF button on a member's row (src/ui/lobby.js memberRow), the host's only.
export function kickButton(name, onclick) {
  return h(
    "button.btn.small.quiet.member-kick",
    {
      type: "button",
      onclick,
      "data-test": "member-kick",
      "aria-label": KICK_WORDS.label(name),
    },
    KICK_WORDS.button,
  );
}
