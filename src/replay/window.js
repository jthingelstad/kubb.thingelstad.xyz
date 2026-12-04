// How long a finished match can be watched again, and how long its record lasts (the
// owner, 2026-12-04: "allow replays for 28 days ... and the history of the game
// (without a replay, just the stats and a valid link) can stay for 1 year").
//
// A replay plays for REPLAY_DAYS after its match ended (its `v`, the epoch ms it was
// kept). After that its link still opens: it shows the result and says the replay has
// expired. The record itself (the pitch's state and kept replay in the api's table, and
// the private backup in the games bucket) lives RECORD_DAYS. Every superseded engine is
// carried REPLAY_DAYS after the release that replaced it (docs/ENGINES.md), so any match
// inside the window still plays on its own engine.
//
// One rule for every place a replay is served or shown: the api (backend/api), the pitch
// pages function (backend/pages) and the page (src/net/pitch.js, src/embed/embed.js).
// Pure: nothing here reads the clock.
export const REPLAY_DAYS = 28;
export const RECORD_DAYS = 365;

const DAY_MS = 24 * 3600 * 1000;
export const REPLAY_MS = REPLAY_DAYS * DAY_MS;

// True while a match that ended at `at` (epoch ms) may be watched again at `now`. A
// replay with no end time to judge by is open (every kept replay has one).
export const replayOpen = (at, now) =>
  !(typeof at === "number" && Number.isFinite(at) && at > 0) ||
  now - at <= REPLAY_MS;

// The last day a match that ended at `at` can be watched, as epoch ms.
export const replayEnds = (at) => at + REPLAY_MS;
