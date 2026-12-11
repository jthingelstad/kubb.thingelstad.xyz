// Who played a match on this device, as the end card shows them (src/ui/end-card.js):
// the sides from the match's start (the trail's first snapshot, its `opts.teams` and
// `opts.cpu`), the person (the Backyard is you and bots alone) by the name they played
// under, each bot as "<Level> Bot" with its level's face.
//
//   soloSides(start, { name, face, open })
//     -> { A: [who], B: [who], names: { A, B }, me: "A" | "B" | null }
import { botName, saysBot, sideNamesOf } from "../ui/bot-words.js";

const LEVELS = new Set(["beginner", "club", "pro"]);

export function soloSides(
  start,
  { name, short = null, face = {}, open = null },
) {
  let s = start;
  if (typeof s === "string")
    try {
      s = JSON.parse(s);
    } catch {
      s = null;
    }
  const o = s?.opts && typeof s.opts === "object" ? s.opts : (s ?? {});
  const cpu = new Set(Array.isArray(o.cpu) ? o.cpu : []);
  const out = { A: [], B: [], names: {}, me: null };
  for (const side of ["A", "B"]) {
    const t = o.teams?.[side] ?? {};
    const ps = Array.isArray(t.players) ? t.players : [];
    for (const p of ps) {
      const bot =
        cpu.has(side) ||
        p?.cpu === true ||
        p?.name === "Computer" ||
        saysBot(p?.name);
      if (bot) {
        const level = LEVELS.has(p?.level) ? p.level : "club";
        const n = saysBot(p?.name) ? p.name : botName(level);
        out[side].push({
          name: n,
          face: { bot: level },
          bot: level,
          open: open ? () => open({ kind: "bot", level }) : null,
        });
      } else {
        out.me ??= side;
        out[side].push({
          name,
          short,
          face,
          open: open ? () => open({ kind: "me", name }) : null,
        });
      }
    }
    out.names[side] =
      t.name === "Computer"
        ? botName(ps[0]?.level)
        : typeof t.name === "string" && t.name
          ? t.name
          : `Team ${side}`;
  }
  // a Backyard side of several under the engine's default name goes by its players,
  // "Marta & Club Bot" (sideNamesOf, as the match's header names it)
  const joined = sideNamesOf(s);
  for (const side of ["A", "B"])
    if (out.names[side] === `Team ${side}` && joined?.[`Team ${side}`])
      out.names[side] = joined[`Team ${side}`];
  return out;
}

// The scene a match was played in, from its start ("day" when it names none).
export function startScene(start) {
  try {
    const s = typeof start === "string" ? JSON.parse(start) : start;
    const o = s?.opts && typeof s.opts === "object" ? s.opts : s;
    return typeof o?.scene === "string" && o.scene ? o.scene : "day";
  } catch {
    return "day";
  }
}
