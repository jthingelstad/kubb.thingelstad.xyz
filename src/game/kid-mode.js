// What is left of Kid on the web. Kid mode is gone from Throwing Wood (Jamie,
// 2026-12-09: "remove kid mode from throwing wood entirely"): the web offers no Kid
// anywhere, no KID MODE on the home menu, no Kid on a Computer level row, and engine
// 2.1.1 has none.
//
// The App Store's iPhone app (2.0, engine 1.13) still plays Kid, and the web keeps
// playing with it (Jamie's rule: never break 2.0). So the web still:
//
// - takes Kid out of the Computer row of an engine that lists it (1.13's rows do, 2.1's
//   do not): the solo card, watch and a pitch's lobby offer Beginner, Club and Pro;
// - shows a kept Kid level (a pref from before) as Beginner, and a host's kept Kid goes
//   into a new pitch as Beginner;
// - joins and plays a pitch on 1.13 whose 2.0 host chose Kid, draws its Kid line and
//   words (the engine's, src/ui/handoff-words.js, src/game/rulings.js), and replays it,
//   as ever (docs/MULTIPLAYER.md "Kid matches");
// - knows a kept unfinished Kid match on this device by its first snapshot (`kidStart`)
//   and lets it go rather than offer it for RESUME (src/main.js).
export const KID = "kid";
// what a kept Kid level becomes on a card that no longer offers it
export const KID_FALLBACK = "beginner";

// An options card's rows (pitch.optionRows' `rows`) without Kid on the Computer row.
export function withoutKid(rows) {
  if (!Array.isArray(rows)) return rows;
  return rows.map((row) =>
    row[0] === "computer" && Array.isArray(row[2])
      ? [row[0], row[1], row[2].filter(([v]) => v !== KID), ...row.slice(3)]
      : row,
  );
}

// A computer level a card may show or a new pitch may take: a kept "kid" is Beginner.
export const levelShown = (level) => (level === KID ? KID_FALLBACK : level);

// Whether a match's first snapshot (a trail's `start`, JSON text or the parsed object)
// is a Kid match: the session keeps `opts.rules = "kid"` in it only then.
export function kidStart(start) {
  try {
    const s = typeof start === "string" ? JSON.parse(start) : start;
    return s?.opts?.rules === KID;
  } catch {
    return false;
  }
}
