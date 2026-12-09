// Kid mode, its own game (2.1, the social release; Jamie, 2026-12-08: "Kid mode is not a
// level. It is a specific game mode. And online play should not even be an option in kid
// mode"). Behind the switch `kidMode` (src/net/social.js, /versions.json's `social`).
// With it on:
//
// - the computer's level is Beginner, Club or Pro: Kid leaves the solo card's row and
//   the lobby (the vendored engine still lists it, so it is taken out here);
// - KID MODE on the home menu (/p/<code>?kid=1) plays the engine's Kid match on this
//   device: the computer "kid", which makes it a Kid match (the engine's
//   docs/notes/kid-mode.md);
// - a Kid match is never recorded (src/net/record.js), never offers SHARE or a reel,
//   and asks nobody to sign in.
//
// With it off the game is as it was: Kid is the first computer level, and a Kid match is
// recorded and shared like any other. Practice is the same either way.
import { socialOn } from "../net/social.js";

export const KID = "kid";
// what a kept Kid level becomes on a card that no longer offers it
export const KID_FALLBACK = "beginner";

export const kidModeOn = () => socialOn("kidMode");

// An options card's rows (pitch.optionRows' `rows`) without Kid on the Computer row,
// while the switch is on; the rows as they are otherwise.
export function withoutKid(rows, on = kidModeOn()) {
  if (!on || !Array.isArray(rows)) return rows;
  return rows.map((row) =>
    row[0] === "computer" && Array.isArray(row[2])
      ? [row[0], row[1], row[2].filter(([v]) => v !== KID), ...row.slice(3)]
      : row,
  );
}

// A computer level a card may show: a kept "kid" is Beginner while the switch is on.
export const levelShown = (level, on = kidModeOn()) =>
  on && level === KID ? KID_FALLBACK : level;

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

// The kept match (solo-save.js keptSave's `save`) if the mode being opened may offer it
// for RESUME, else null: while the switch is on, KID MODE offers only a Kid match and the
// solo card only a match that is not one, so RESUME never carries a player into the other
// game (Codex on #306). The other mode's save is left as it is, for that mode to offer.
// With the switch off every kept match is offered, as before.
export function saveForMode(save, kid, on = kidModeOn()) {
  if (!save || !on) return save ?? null;
  return kidStart(save.start) === !!kid ? save : null;
}

// The match KID MODE starts: the computer is the Kid computer, on the scene the solo
// card last kept, with the card's defaults for the rest (raising by hand, 2-4-6, no
// wind). The throw to go plays no part in a Kid match (the engine skips it).
export function kidOptions(saved, defaults) {
  return {
    ...defaults,
    scene: saved?.scene ?? defaults.scene,
    surface: saved?.surface ?? defaults.surface,
    set: saved?.set ?? defaults.set,
    computer: KID,
  };
}
