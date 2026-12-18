// What the page's game adds to an error report (src/net/crumbs.js setDetail; API.md "An
// error report", version 2): the moment in the match or practice, and the game itself
// with every name a placeholder (src/net/error-detail.js placeholderGame), so the report
// alone replays it to where it failed (`npm run errors:replay`). Reads the Game; never
// changes it, and never throws.

import { LEVELS, placeholderGame } from "../net/error-detail.js";

const LOWER = /^[a-z0-9_.-]{1,24}$/;
const parse = (text) => {
  try {
    return typeof text === "string" ? JSON.parse(text) : null;
  } catch {
    return null;
  }
};

// tags: the match's tags from where they are known (main.js): `pitchTag` and `gameTag`
// on a pitch (src/net/pitch.js); a solo match's own `gameTag` is its trail's, once the
// api kept it (src/net/record.js). Never a player's tag.
export function errorDetailOf(game, tags = {}) {
  const context = {};
  const trail = game?.trail ?? null;
  try {
    if (LOWER.test(String(game?.phase ?? ""))) context.phase = game.phase;
    const need = game?.need;
    if (LOWER.test(String(need?.kind ?? ""))) context.need = need.kind;
    if (need?.side === "A" || need?.side === "B") context.side = need.side;
    const snap = trail?.kind === "match" ? parse(trail.now) : null;
    const opts = trail?.kind === "practice" ? trail.opts : snap?.opts;
    if (Array.isArray(trail?.actions)) context.actions = trail.actions.length;
    const turn = snap?.save?.turn;
    if (Number.isInteger(turn) && turn >= 0 && turn <= 9999)
      context.turn = turn;
    if (typeof opts?.scene === "string" && LOWER.test(opts.scene))
      context.scene = opts.scene;
    if (LEVELS.includes(opts?.level)) context.level = opts.level;
    const settings = {};
    const put = (k, v) => {
      if (
        typeof v === "boolean" ||
        Number.isFinite(v) ||
        (typeof v === "string" && LOWER.test(v))
      )
        settings[k] = v;
    };
    if (game?.mode === "match") put("raising", game.matchRaising);
    put("cpuSpeed", game?.cpuSpeed);
    put("fastCpu", game?.fastCpu);
    if (typeof game?.throwLevel === "string")
      put("throwLevel", game.throwLevel);
    if (opts && typeof opts === "object")
      for (const k of ["wind", "surface", "set", "opening", "maxTurns"])
        if (opts[k] !== undefined) put(k, opts[k]);
    if (Object.keys(settings).length) context.settings = settings;
    const gameTag =
      tags.gameTag ?? (trail?.kind === "match" ? trail.tag : null);
    if (typeof tags.pitchTag === "string") context.pitchTag = tags.pitchTag;
    if (typeof gameTag === "string") context.gameTag = gameTag;
  } catch {
    // a game that will not say is a smaller context
  }
  let out = null;
  try {
    out = placeholderGame({ trail, engine: game?.engine?.version ?? null });
  } catch {
    out = null;
  }
  return out ? { context, game: out } : { context };
}
