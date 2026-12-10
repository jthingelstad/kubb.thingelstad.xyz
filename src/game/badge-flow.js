// The badge moment's flow at a match's end (behind socialOn("badges"); docs/CLIENT.md
// "Badges"): who sat where and what each is known to have, the facts worked out on the
// match's own engine (off the page: src/engine/badges-host.js), then the cards
// (src/ui/badge-moment.js). Never for a Kid match, a match on an engine before badges
// (1.13), an observer or a replay: the callers hold those, and this holds the engine.
//
//   await runBadgeMoment({ root, call, inputs, where, players, next, keep, mine })
//     call      badgesCaller's call (src/engine/badges-host.js)
//     inputs    the replay's: { setup | start, h0?, log, players? }
//     where     "pitch" | "device"
//     players   [{ side?, seat?, name, king, me, guest, known }]: a pitch's seats
//               (a seat with no `side` stands for the one person on a device)
//     next      { label, run }: the winner card's NEXT GAME
//     keep      () -> Promise<words | null>: sign in and keep the match (a guest's)
//   -> the moment ({ el, close }) or null when nothing is new (or anything failed)
import { badgeMoment, todayUtc } from "../net/badges.js";
import { badgeList } from "../net/badge-list.js";
import { openBadgeMoment } from "../ui/badge-moment.js";

// Whether an engine version ("2.1.0" or "2.1") has badges: 2.1 and later.
export function engineHasBadges(version) {
  const m = /^(\d+)\.(\d+)/.exec(String(version ?? ""));
  if (!m) return false;
  const a = Number(m[1]);
  const b = Number(m[2]);
  return a > 2 || (a === 2 && b >= 1);
}

export async function runBadgeMoment({
  root,
  call,
  inputs,
  where,
  players = [],
  next = null,
  keep = null,
  now = Date.now,
  open = openBadgeMoment,
}) {
  let list = [];
  let defs = null;
  try {
    list = await badgeMoment({
      call,
      inputs,
      where,
      date: todayUtc(now()),
      players,
    });
    // every badge (the coins, the bars and ALL BADGES): the served list when it is in
    defs = badgeList(await call("badges.list", {}));
  } catch (err) {
    console.warn("No badge moment:", err?.message ?? err);
    return null;
  }
  return open(root, { players: list, list: defs, next, keep });
}

// The end of a match (the MatchEnd board, 2.1.2): the badge moment first, then the winner
// card. `start({ open })` runs the moment (runBadgeMoment) with this `open`; the winner
// card shows when the moment closes, at once when nothing is new or anything failed,
// and after `waitMs` if the facts are slow (a moment ready after that is not shown, so
// it never comes over the winner card). onOpen: just before the moment opens (the
// caller's status cue goes). Returns { winner } to show it early.
export const MOMENT_WAIT_MS = 8000;
export function momentThenWinner(
  start,
  winner,
  { waitMs = MOMENT_WAIT_MS, open = openBadgeMoment, onOpen = null } = {},
) {
  let shown = false;
  const show = () => {
    if (shown) return;
    shown = true;
    clearTimeout(timer);
    winner();
  };
  const timer = setTimeout(show, waitMs);
  Promise.resolve()
    .then(() =>
      start({
        open: (root, o) => {
          if (shown) return null;
          // the status cue ("Your turn") goes, as it does for a card
          onOpen?.();
          return open(root, { ...o, onClose: show });
        },
      }),
    )
    .then((m) => {
      if (!m) show();
      else clearTimeout(timer);
    })
    .catch(() => show());
  return { winner: show };
}
