// A pitch's name as everyone sees it (Throwing Wood 3.0; Jamie, 2026-12-10: "the
// pitches should either be known by their tag, or a name given to them. Never the name
// generator."): the name its maker typed, which the api judged before keeping it, or
// null, and the pitch goes by its tag. A name the game made (a scene's words, from
// pitch-names.json, or a team name a page before 2.1 took) is a spun name: never shown,
// so the pitches made with one before go by their tags with no migration.
import PITCH_NAME_LIST from "./pitch-server/pitch-names.json" with { type: "json" };
import { NAMES } from "./pitch-server/names.mjs";

const MADE = new Set(PITCH_NAME_LIST.names ?? []);

// A name the game makes for a pitch.
export const madePitchName = (text) =>
  typeof text === "string" && (MADE.has(text) || NAMES.valid("team", text));

// The name to show, or null: the pitch goes by its tag.
export const shownPitchName = (text) =>
  typeof text === "string" && text !== "" && !madePitchName(text) ? text : null;
