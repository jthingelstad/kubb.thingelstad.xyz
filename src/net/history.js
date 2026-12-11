// Your online games (Jamie, 2026-12-04: "somewhere the player can go and see the log
// of games they've played online and get the URL"): every game this browser played a
// side in on a shared pitch, kept on this device only (prefs "onlineGames"), never
// sent. Each game is a line with its own link, /p/<code>#<n> (src/replay/games.js).
//
//   gameStarted({ code, n, side, names, of, game }, now)   a game this device plays in
//   gameEnded({ code, n, winner }, now)              its result, once it is over
//   onlineGames()                                    newest first
//   forgetOnlineGames()                              CLEAR
//
// A line: { code, n, at (ms, the start), side ("A" | "B"), names: { A, B }, of (a
// series' length, 1 for one game), game? (its place in the series), winner? ("A" | "B"), end? (ms) }. The names are
// the ones the game showed, already judged by the engine; they are judged again when
// shown (until web 1.93.0, src/ui/online-games.js; Your games lists the api's log now).
import { prefs } from "../game/prefs.js";
import { PITCH_CODE } from "./pitch-client.js";

export const MOST_KEPT = 200;
const KEY = "onlineGames";

const side = (s) => (s === "A" || s === "B" ? s : null);
const text = (s) =>
  typeof s === "string" && s.trim() ? s.trim().slice(0, 40) : null;

function clean(g) {
  if (!g || typeof g !== "object") return null;
  if (typeof g.code !== "string" || !PITCH_CODE.test(g.code)) return null;
  if (!Number.isInteger(g.n) || g.n < 1 || g.n > 9999) return null;
  if (!Number.isSafeInteger(g.at) || g.at < 0) return null;
  const out = {
    code: g.code,
    n: g.n,
    at: g.at,
    side: side(g.side),
    names: { A: text(g.names?.A), B: text(g.names?.B) },
    of: Number.isInteger(g.of) && g.of >= 1 && g.of <= 9 ? g.of : 1,
  };
  if (out.of > 1 && Number.isInteger(g.game) && g.game >= 1 && g.game <= out.of)
    out.game = g.game;
  if (side(g.winner)) out.winner = g.winner;
  if (Number.isSafeInteger(g.end) && g.end >= g.at) out.end = g.end;
  return out;
}

export function onlineGames(store = prefs) {
  const list = store.get(KEY, []);
  return (Array.isArray(list) ? list : [])
    .map(clean)
    .filter(Boolean)
    .sort((a, b) => b.at - a.at || b.n - a.n);
}

function keep(list, store) {
  store.set(KEY, list.slice(0, MOST_KEPT));
}

const same = (g, code, n) => g.code === code && g.n === n;

export function gameStarted(
  { code, n, side: s, names, of = 1, game = null },
  now = Date.now(),
  store = prefs,
) {
  const list = onlineGames(store);
  const had = list.find((g) => same(g, code, n));
  const line = clean({
    ...had,
    code,
    n,
    at: had?.at ?? now,
    side: s,
    names,
    of,
    game,
  });
  if (!line) return;
  keep([line, ...list.filter((g) => !same(g, code, n))], store);
}

export function gameEnded(
  { code, n, winner },
  now = Date.now(),
  store = prefs,
) {
  const list = onlineGames(store);
  const i = list.findIndex((g) => same(g, code, n));
  if (i < 0 || list[i].winner) return;
  const line = clean({ ...list[i], winner, end: now });
  if (!line) return;
  list[i] = line;
  keep(list, store);
}

export function forgetOnlineGames(store = prefs) {
  store.set(KEY, []);
}
