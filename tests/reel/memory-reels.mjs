// The reel function's store in memory, for the reel tests: a kept replay and its reel
// item, with the same rules as backend/reels/aws.mjs's reelStore (the renderer's side)
// and the api store's putReel (the side that starts a render), and the rule that an item
// past its `exp` (epoch seconds) is not there. Kept from the old rooms server's memory
// store when that server was retired (2026-11-21).

import { REEL_TRIES } from "../../backend/reels/tag.mjs";

export function memoryReels({ now = Date.now } = {}) {
  // Keyed by code, or `<code>#<n>` for one earlier game's own replay and reel item
  // (`game#<n>`, `reel#<n>`).
  const replays = new Map(); // code -> { v, t, data, exp }
  const reels = new Map(); // code -> { v, tag, job, state, at, tries, ..., exp }
  const at = (code, n) => (n ? `${code}#${n}` : code);

  const live = (item) => (item && item.exp * 1000 > now() ? item : null);
  const copy = (item) => (item ? structuredClone(item) : null);

  return {
    replays,
    reels,

    async putReplay(code, item, n = null) {
      if ((live(replays.get(at(code, n)))?.v ?? 0) >= item.v) return false;
      replays.set(at(code, n), copy(item));
      return true;
    },
    async getReplay(code, n = null) {
      return copy(live(replays.get(at(code, n))));
    },

    async getReel(code, { n = null } = {}) {
      return copy(live(reels.get(at(code, n))));
    },
    async putReel(
      code,
      { v, tag, job, at: t, exp, tries = 0 },
      { staleBefore, n = null },
    ) {
      const had = live(reels.get(at(code, n)));
      const may =
        !had ||
        had.v < v ||
        (had.v === v && had.tag !== tag) ||
        (had.job === job &&
          had.state === "rendering" &&
          had.at < staleBefore &&
          (had.tries ?? 0) === tries &&
          (had.tries ?? 0) < REEL_TRIES);
      if (!may) return false;
      reels.set(at(code, n), {
        v,
        tag,
        job,
        state: "rendering",
        at: t,
        tries,
        exp,
      });
      return true;
    },
    // The renderer's side: one more try of this very render, while it is rendering.
    async attemptReel(code, job, n = null) {
      const had = live(reels.get(at(code, n)));
      if (!had || had.job !== job || had.state !== "rendering") return null;
      had.tries = (had.tries ?? 0) + 1;
      return { tries: had.tries };
    },
    async finishReel(code, job, fields, n = null) {
      const had = live(reels.get(at(code, n)));
      if (!had || had.job !== job) return false;
      Object.assign(had, structuredClone(fields));
      return true;
    },
  };
}
