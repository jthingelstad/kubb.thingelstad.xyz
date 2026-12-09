// The house pitches (PROTOCOL.md "House pitches"; the plan's "House pitches", Jamie,
// 2026-12-08): three pitches, Beginner, Club and Pro, always open with bots at that
// level, kept for good. Their codes are fixed here; their names are the engine's
// (`pitch.houseNames`), which the clients show (GET /open's `name` is null until then).
//
// Dark until release day: only while the Worker's HOUSE_PITCHES is exactly "on" is a
// house code a house pitch (src/pitch-do.mjs pitchOptions) and GET /open's `house`
// there. Off, these codes are pitches like any other, as they always were.
//
// Each code is 12 characters, as every client makes its codes since revision 2: a
// client takes a member id of its own for a code of 12 or more, and the device's id
// only for a shorter one (PROTOCOL.md section 3a), which a public pitch must not get.
import { PITCH_CODE } from "../core.mjs";

export const HOUSE_CODES = Object.freeze({
  beginner: "kubbhaus2beg",
  club: "kubbhaus2cub",
  pro: "kubbhaus2ace",
});

// The codes in force: HOUSE_CODES, or HOUSE_CODES_LOCAL (`beginner=<code>,club=<code>,
// pro=<code>`, for `wrangler dev` and the tests only; any level it leaves out keeps
// its fixed code). Never set on a deployed Worker.
export function houseCodes(env) {
  const out = { ...HOUSE_CODES };
  const local = env?.HOUSE_CODES_LOCAL;
  if (typeof local === "string" && local)
    for (const part of local.split(",")) {
      const [level, code] = part.split("=").map((x) => x.trim());
      if (level in out && PITCH_CODE.test(code ?? "") && code.length >= 12)
        out[level] = code;
    }
  return out;
}

export const houseOn = (env) => env?.HOUSE_PITCHES === "on";
export const playingNowOn = (env) => env?.PLAYING_NOW === "on";

// The house level of `code`, or null: always null while HOUSE_PITCHES is off.
export function houseLevel(env, code) {
  if (!houseOn(env)) return null;
  for (const [level, c] of Object.entries(houseCodes(env)))
    if (c === code) return level;
  return null;
}

// The house pitches for GET /open, in order: [{ pitch, level }].
export const houseList = (env) =>
  Object.entries(houseCodes(env)).map(([level, pitch]) => ({ pitch, level }));
