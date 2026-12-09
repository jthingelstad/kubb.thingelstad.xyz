// The house pitches (PROTOCOL.md "House pitches"; the plan's "House pitches", Jamie,
// 2026-12-08): three houses, Beginner, Club and Pro, each a set of copies (below), always
// open with bots at that level, kept for good. Their codes are fixed here; their names
// are the engine's (`pitch.houseNames`), which the clients show (GET /open's `name` is
// null until then).
//
// Dark until release day: only while the Worker's HOUSE_PITCHES is exactly "on" is a
// house code a house pitch (src/pitch-do.mjs pitchOptions) and GET /open's `house`
// there. Off, these codes are pitches like any other, as they always were.
//
// Each fixed code is 12 characters (a copy's 14), as every client makes its codes since revision 2: a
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

// Nobody waits (Jamie, 2026-12-08): each level is a bounded set of copies of its house
// pitch, all with the same house rules. Copy 1 is the fixed code itself; copy k, 2 to
// HOUSE_COPIES (50; the Worker's HOUSE_COPIES may set fewer, for the tests), is the
// fixed code and two characters more, k written in the codes' own 31 characters, so
// `kubbhaus2beg24` is the Beginner house's copy 2. A copy nobody has used costs nothing.
export const HOUSE_COPIES = 50;
const ALPHA = "23456789abcdefghjkmnpqrstuvwxyz";

export function houseCopies(env) {
  const n = Number(env?.HOUSE_COPIES);
  return Number.isInteger(n) && n >= 1 && n <= HOUSE_COPIES ? n : HOUSE_COPIES;
}

// Copy k of the house whose fixed code is `base`.
export const houseCopy = (base, k) =>
  k === 1 ? base : `${base}${ALPHA[Math.floor(k / 31)]}${ALPHA[k % 31]}`;

// { level, k } when `code` is one of the house pitches' copies in force, else null:
// always null while HOUSE_PITCHES is off.
export function houseOf(env, code) {
  if (!houseOn(env) || typeof code !== "string") return null;
  const max = houseCopies(env);
  for (const [level, base] of Object.entries(houseCodes(env))) {
    if (code === base) return { level, k: 1 };
    if (code.length !== base.length + 2 || !code.startsWith(base)) continue;
    const hi = ALPHA.indexOf(code[base.length]);
    const lo = ALPHA.indexOf(code[base.length + 1]);
    const k = hi * 31 + lo;
    if (hi >= 0 && lo >= 0 && k >= 2 && k <= max) return { level, k };
  }
  return null;
}

// The house level of `code` (any of its copies), or null.
export const houseLevel = (env, code) => houseOf(env, code)?.level ?? null;

// The copy a newcomer turned away from `code` (its match is under way, or its lobby is
// full) tries next: the next copy of the same house, or null from the last one.
export function houseNext(env, code) {
  const h = houseOf(env, code);
  if (!h || h.k >= houseCopies(env)) return null;
  return houseCopy(houseCodes(env)[h.level], h.k + 1);
}

// The house pitches for GET /open, in order, each level with its copies in order:
// [{ level, pitches: [code, ...] }].
export function houseList(env) {
  const max = houseCopies(env);
  return Object.entries(houseCodes(env)).map(([level, base]) => ({
    level,
    pitches: Array.from({ length: max }, (_, i) => houseCopy(base, i + 1)),
  }));
}
