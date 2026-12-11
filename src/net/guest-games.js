// A guest's games of today (the 3.0 polish's Games board, Jamie, 2026-12-11: "games
// played as this guest move to the new account"): each game this browser played signed
// out today, kept on this device only (prefs "guestGames"), shown on Your games as the
// guest's list, and sent again once someone signs in so the api keeps them for the
// account (backend/api/API.md "Your games"):
//
//   a game on this device   its record (src/net/record.js), sent again with the sign-in
//                           cookie: the api writes the account's `device` row, the same
//                           row however often it is sent
//   a seat on a pitch       claimed with the seat's proof (POST account/claim, API.md
//                           "Claiming a match"), worked out when the game ended from
//                           the member key; the key itself is never kept here
//
//   keepGuestGame(game, now)          after a guest's game ends
//   guestGamesToday(now)              newest first, today's (this device's day)
//   sendGuestGames({ url, claim })    signed in: each sent once, then forgotten;
//                                     resolves how many were kept
//
// A line: { kind: "device" | "pitch", at (ms, its end), won (true | false | null),
// vs: [name], with: [name], pitch: { name, tag, scene } | null, code?, n?, proof?,
// message? }. At most MOST_KEPT a day; a record over MESSAGE_MOST bytes is shown but
// not kept to send.
import { prefs } from "../game/prefs.js";
import { resendGame } from "./record.js";

export const MOST_KEPT = 8;
export const MESSAGE_MOST = 300 * 1024;
const KEY = "guestGames";

const dayOf = (t) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
};
const names = (xs) =>
  (Array.isArray(xs) ? xs : [])
    .filter((x) => typeof x === "string" && x.trim())
    .map((x) => x.trim().slice(0, 40))
    .slice(0, 6);

function clean(g) {
  if (!g || typeof g !== "object") return null;
  if (g.kind !== "device" && g.kind !== "pitch") return null;
  if (!Number.isSafeInteger(g.at) || g.at < 0) return null;
  const out = {
    kind: g.kind,
    at: g.at,
    won: g.won === true ? true : g.won === false ? false : null,
    vs: names(g.vs),
    with: names(g.with),
    pitch:
      g.pitch && typeof g.pitch === "object"
        ? {
            name: typeof g.pitch.name === "string" ? g.pitch.name : null,
            tag: typeof g.pitch.tag === "string" ? g.pitch.tag : null,
            scene: typeof g.pitch.scene === "string" ? g.pitch.scene : null,
          }
        : null,
  };
  if (g.kind === "pitch") {
    if (typeof g.code !== "string" || !Number.isInteger(g.n)) return null;
    out.code = g.code;
    out.n = g.n;
    if (typeof g.proof === "string" && /^[0-9a-f]{64}$/.test(g.proof))
      out.proof = g.proof;
  } else {
    if (typeof g.scene === "string") out.scene = g.scene;
    if (g.message && typeof g.message === "object") out.message = g.message;
  }
  return out;
}

function all(store) {
  const list = store.get(KEY, []);
  return (Array.isArray(list) ? list : []).map(clean).filter(Boolean);
}

export function guestGamesToday(now = Date.now(), store = prefs) {
  const today = dayOf(now);
  return all(store)
    .filter((g) => dayOf(g.at) === today)
    .sort((a, b) => b.at - a.at);
}

export function keepGuestGame(game, now = Date.now(), store = prefs) {
  const g = clean({ ...game, at: game?.at ?? now });
  if (!g) return;
  if (
    g.message &&
    (() => {
      try {
        return JSON.stringify(g.message).length > MESSAGE_MOST;
      } catch {
        return true;
      }
    })()
  )
    delete g.message;
  const same = (x) =>
    x.kind === g.kind &&
    (g.kind === "pitch" ? x.code === g.code && x.n === g.n : x.at === g.at);
  const list = [g, ...guestGamesToday(now, store).filter((x) => !same(x))];
  store.set(KEY, list.slice(0, MOST_KEPT));
}

export function forgetGuestGames(store = prefs) {
  store.set(KEY, []);
}

// Signed in now: each of today's guest games sent once for the account. claim({ pitch,
// n, proof }) is the badges api's (src/net/badges.js); a game that fails is dropped all
// the same (the api refuses a claim after 7 days, and a game it has not kept whole is
// rare): the list is forgotten either way, so nothing is sent twice from here.
let sending = null;
export function sendGuestGames({
  url,
  claim,
  now = Date.now(),
  store = prefs,
  resend = resendGame,
}) {
  if (sending) return sending;
  const list = guestGamesToday(now, store);
  if (!list.length || !url) return Promise.resolve(0);
  forgetGuestGames(store);
  sending = (async () => {
    let kept = 0;
    for (const g of list) {
      try {
        if (g.kind === "device" && g.message) {
          if (
            await resend({
              url,
              message: g.message,
              credentials: "same-origin",
            })
          )
            kept++;
        } else if (g.kind === "pitch" && g.proof && claim) {
          await claim({ pitch: g.code, n: g.n, proof: g.proof });
          kept++;
        }
      } catch (err) {
        // claimed already (the badge strip's SIGN IN kept it) counts as kept
        if (err?.code === "claimed") kept++;
      }
    }
    return kept;
  })().finally(() => {
    sending = null;
  });
  return sending;
}
