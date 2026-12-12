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
//   sendGuestGames({ url, claim, forAccount })    signed in: retry until kept today;
//                                     resolves how many were kept
//
// A line: { kind: "device" | "pitch", at (ms, its end), won (true | false | null),
// vs: [name], with: [name], pitch: { name, tag, scene } | null, code?, n?, proof?,
// message? }. At most MOST_KEPT a day; a record over MESSAGE_MOST bytes is shown but
// not kept to send.
import { prefs } from "../game/prefs.js";
import { sendGame } from "./record.js";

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
  if (typeof g.owner === "string" && g.owner) out.owner = g.owner;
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

function current(now, store) {
  const today = dayOf(now);
  return all(store)
    .filter((g) => dayOf(g.at) === today)
    .sort((a, b) => b.at - a.at);
}

export function guestGamesToday(now = Date.now(), store = prefs) {
  return current(now, store).filter((g) => !g.owner);
}

const same = (x, g) =>
  x.kind === g.kind &&
  (g.kind === "pitch" ? x.code === g.code && x.n === g.n : x.at === g.at);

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
  const games = current(now, store);
  if (games.some((x) => x.owner && same(x, g))) return;
  store.set(KEY, [g, ...games.filter((x) => !same(x, g))].slice(0, MOST_KEPT));
}

export function forgetGuestGames(store = prefs) {
  store.set(KEY, []);
}

// Reserve before sending. A later login can only resume its own unfinished games.
// Re-read after each request so a game added while waiting is never erased.
function reserve(store, now, owner) {
  const list = current(now, store).filter((g) => g.message || g.proof);
  for (const g of list) g.owner ??= owner;
  store.set(KEY, list);
  return current(now, store).filter((g) => g.owner === owner);
}

const sending = new Map();
export function sendGuestGames({
  url,
  claim,
  forAccount,
  now = Date.now(),
  store = prefs,
  resend = sendGame,
}) {
  if (!url || !forAccount) return Promise.resolve(0);
  if (sending.has(forAccount)) return sending.get(forAccount);
  const work = (async () => {
    const bind = () => reserve(store, now, forAccount);
    const list = globalThis.navigator?.locks
      ? await globalThis.navigator.locks.request("kubb:guestGames", bind)
      : bind();
    let kept = 0;
    for (const g of list) {
      try {
        if (g.kind === "device") {
          if (
            !(await resend({
              url,
              message: g.message,
              credentials: "same-origin",
              forAccount,
            }))
          )
            continue;
        } else {
          if (!claim) continue;
          await claim({ pitch: g.code, n: g.n, proof: g.proof, forAccount });
        }
        kept++;
      } catch (err) {
        // A claimed seat might belong to someone else. Never count it as a new save.
        if (
          ![
            "claimed",
            "expired",
            "bad-proof",
            "not-yours",
            "bad-message",
            "too-big",
          ].includes(err?.code)
        )
          continue;
      }
      store.set(
        KEY,
        all(store).filter((x) => x.owner !== forAccount || !same(x, g)),
      );
    }
    return kept;
  })().finally(() => sending.delete(forAccount));
  sending.set(forAccount, work);
  return work;
}
