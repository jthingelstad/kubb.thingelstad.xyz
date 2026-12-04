// The throw's coach chip, over the meter's prompt. It once taught the clock's and the
// linear meter's stroke (PULL BACK TO THE STRIPES, a SLOW flick); since web 1.26.0 the
// timed release teaches itself on its display, and the chip is only the king in the
// line (below).
//
// Pure: no DOM, no engine. Drawing only: never fed to the engine, sent or recorded.
// Tested in tests/game/coach.test.mjs.

// Where the stroke is, from the meter's state (the session's dial state,
// the engine's `dial`): "rest" before a backswing, "winding" while drawing back
// short of the power band, "band" once the band is reached and through the
// flick.
export function stageOf(dial = {}) {
  const phase = dial.phase ?? "idle";
  if (phase === "swinging") return "band";
  if (phase !== "winding") return "rest";
  const lo = Number.isFinite(dial.powerLo) ? dial.powerLo : Infinity;
  return (dial.back || 0) >= lo ? "band" : "winding";
}

// The king in the line (engine 1.13.0, the engine's docs/SESSION.md "The king out
// of the line"): while the line from this player's stance to the circle passes within
// the king's reach on its way to a field kubb (aim.kingInLine; also true from the start
// of a turn whose offered aim could not avoid it, need.setup.kingInLine), the coach's
// chip leads with these words, for every player: the chip with the words alone. alone:
// only the words, no stroke line (a held slider's caption is speaking: hud.js).
// Words only: nothing is changed, sent or recorded.
export const KING_LINE = "The king is in the way";

export function withKing(
  coach,
  { king = false, dial = {}, alone = false } = {},
) {
  if (!king) return coach;
  return {
    stage: coach?.stage ?? stageOf(dial),
    lead: KING_LINE,
    line: alone ? "" : (coach?.line ?? ""),
    king: true,
  };
}
