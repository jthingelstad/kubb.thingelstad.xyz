// A pitch's kept replay, by its code, without joining the pitch: GET /api/replay
// (backend/api/API.md). This is the seam the pitch page uses when it opens on a finished
// match, and the one an embed or a share image can use with nothing but the code.
//
//   const r = await fetchReplay({ url: config.apiUrl, code });
//   // { v, n, setup, h0, log, snap, hash, players, cpu, at, kept, sealed, tag } or null
//
// Null when the pitch keeps no replay (a match in progress, none finished yet, a pitch
// gone), when what came back is not one this build can play, or when the server cannot
// be reached. Never throws. The check is the engine's (room.isReplay), so it needs the
// page's engine; the embed, which loads the engine only once there is a replay, passes
// `check: null` and checks it after (src/embed/embed.js). `sealed`: a shared match
// against the computer, a pitch that is watched and never joined.
import { apiCall } from "../net/api.js";
import { isReplay } from "../net/lobby.js";
import { readTag } from "../net/tags.js";

// `n`: one game of the pitch (src/replay/games.js), else its last.
export async function fetchReplay({
  url,
  code,
  n = null,
  check = isReplay,
  fetch,
}) {
  return replayFrom(await askReplay({ url, code, n, fetch }), check);
}

export function replayFrom(a, check = isReplay) {
  const r = a?.replay;
  if (!r || typeof r !== "object" || (check && !check(r))) return null;
  return {
    ...r,
    at: a.at ?? null,
    kept: a.v ?? null,
    sealed: a.sealed === true,
    // the match's tag (3.0, "#K7QM3RXT"), or null: shown on the replay, and its link
    tag: readTag(a.tag),
    // the emotes sent during the match (3.0, API.md "replay"), beside the replay and
    // never given to the engine (src/replay/player.js plays them)
    ...(Array.isArray(a.emotes) && a.emotes.length ? { emotes: a.emotes } : {}),
  };
}

// The answer itself ({ pitch, v, at, sealed, games, replay }), or null when it could not be
// had. Never throws.
export async function askReplay({ url, code, n = null, fetch }) {
  return lookupReplay({ url, code, n, fetch }).catch(() => null);
}

// Pitch admission needs the refusal as well as a successful empty replay.
export function lookupReplay({ url, code, n = null, fetch }) {
  return apiCall({
    base: url,
    call: "replay",
    query: n ? { pitch: code, n: String(n) } : { pitch: code },
    ...(fetch ? { fetch } : {}),
  });
}
