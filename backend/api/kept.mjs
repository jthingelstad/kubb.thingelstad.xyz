// A kept replay's result, for an answer past the replay window and for a game looked up
// by its tag: the checked team names, the winner, the turn, how, the computer's side
// (backend/pages/pitch.mjs resultOf), the winner, turn and how only once the result is
// verified (API.md "Verified results"). Null when it cannot be read.

import { resultOf } from "../pages/pitch.mjs";

export function resultOfKept(item) {
  try {
    const r = JSON.parse(item.data);
    if (typeof r?.snap !== "string") return null;
    return resultOf({
      v: item.v,
      made: item.made,
      n: item.n,
      snap: r.snap,
      cpu: item.cpu ?? null,
      level: item.level ?? null,
      ...(item.sealed ? { sealed: true } : {}),
      checked: item.checked ?? null,
    });
  } catch {
    return null;
  }
}
