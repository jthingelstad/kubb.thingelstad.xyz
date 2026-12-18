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
//     keep      () -> Promise<words | null>: sign in and keep the match (a guest's)
//     facts     optional: factsAhead's promise, the facts begun before the moment
//   -> the moment ({ el, close }) or null when nothing is new (or anything failed)
//
//   const facts = factsAhead({ call, inputs, where })
//     the match's facts begun now, on its own engine (the match played again: seconds on
//     a long match), so they are worked out while the api keeps the match rather than
//     after it answers; resolves to the facts' answer, or null when the call failed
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

export function factsAhead({ call, inputs, where, now = Date.now }) {
  return Promise.resolve()
    .then(() =>
      call("badges.facts", { ...inputs, where, date: todayUtc(now()) }),
    )
    .catch(() => null);
}

export async function runBadgeMoment({
  root,
  call,
  inputs,
  where,
  players = [],
  next = null,
  keep = null,
  facts = null,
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
      facts,
    });
    // every badge (the coins, the bars and ALL BADGES): the served list when it is in
    defs = badgeList(await call("badges.list", {}));
  } catch (err) {
    console.warn("No badge moment:", err?.message ?? err);
    return null;
  }
  return open(root, { players: list, list: defs, next, keep });
}

// The end of a match since the 3.0 polish (the MatchEnd board: "one card in place of
// three"): the end card shows at once, and the badge levels this game earned fill its
// row when the facts are in (no moment over it). `start({ open })` runs the moment's
// facts (runBadgeMoment) with this `open`, which hands your own seat to
// `onMine(changes, list, me)` (me.guest: a guest's, whose strip is the caller's) and
// shows nothing else.
export function badgesOnCard(start, onMine) {
  return Promise.resolve()
    .then(() =>
      start({
        open: (_root, o) => {
          const me = (o?.players ?? []).find((p) => p.me);
          if (me) onMine(me.changes ?? [], o.list ?? null, me);
          return { close() {}, el: null };
        },
      }),
    )
    .catch((err) => console.warn("No badge levels:", err?.message ?? err));
}
