// The pitch server's Worker (docs/PITCH-SERVER.md, wire protocol PROTOCOL.md). It checks
// each request and hands it on; the pitches themselves are PitchDO, the open games list
// LobbyDO.
//
//   GET /health                  "ok <VERSION>"
//   GET /ws?pitch=<code>         WebSocket upgrade, to the pitch's PitchDO by name
//   GET /open                    the open games list (JSON, CORS for the site origins)
//   GET /live                    every pitch with someone on it, for the api alone (signed
//                                with CARD_KEY; PROTOCOL.md section 5 "live")
//   GET|POST /dev/pitch?pitch=   local only: a pitch's stats, or ?op=wipe (needs DEV_KEY,
//                                which only `wrangler dev`'s .dev.vars sets)
import { PITCH_CODE } from "../core.mjs";
import {
  allowed,
  corsHeaders,
  parseOrigins,
  sameKey,
  socketOriginOk,
} from "./http.mjs";
import { houseList, houseOn, playingNowOn } from "./house.mjs";
import { caught, say } from "./log.mjs";
import { sign } from "./push.mjs";

export { PitchDO } from "./pitch-do.mjs";
export { LobbyDO } from "./lobby-do.mjs";

const text = (body, status = 200, headers = {}) =>
  new Response(body, {
    status,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "no-store",
      ...headers,
    },
  });

// The open games list, kept for a few seconds in this isolate so a crowd of pages
// polling it costs one LobbyDO request per isolate per OPEN_CACHE_MS, not one each.
const OPEN_CACHE_MS = 5000;
let openCache = { at: 0, kind: "", body: null };

async function openGames(request, env, origin, allowed) {
  const cors = corsHeaders(origin, allowed);
  if (request.method === "OPTIONS")
    return new Response(null, { status: 204, headers: cors });
  if (request.method !== "GET") return text("method not allowed", 405, cors);
  const now = Date.now();
  // Playing now's sections (PROTOCOL.md section 5 "open"), each only while its switch
  // is on; with both off the answer is { now, games }, as it always was.
  const houses = houseOn(env) ? houseList(env) : null;
  const playingNow = playingNowOn(env);
  const kind = `${houses ? "h" : ""}${playingNow ? "p" : ""}`;
  if (
    !openCache.body ||
    openCache.kind !== kind ||
    now - openCache.at >= OPEN_CACHE_MS
  ) {
    const lobby = env.LOBBY.get(env.LOBBY.idFromName("open"));
    const body = kind
      ? { now, ...(await lobby.open(now, { houses, playingNow })) }
      : { now, games: await lobby.list(now) };
    openCache = { at: now, kind, body: JSON.stringify(body) };
  }
  return new Response(openCache.body, {
    headers: {
      "content-type": "application/json",
      "cache-control": `public, max-age=${OPEN_CACHE_MS / 1000}`,
      ...cors,
    },
  });
}

// GET /live (server 33; PROTOCOL.md section 5 "live"): every pitch with someone on it,
// for the api's ranked list of pitches. The api alone reads it: the request carries
// `x-live-at` (ms) and `x-live-signature: sha256=<hex HMAC-SHA256 of "throwing-wood live
// <at>", key CARD_KEY>` (server 34: the key the api's client function already holds to
// sign cards, so it never needs the push key), `at` within LIVE_SKEW_MS of now. A Worker
// with no key (the `pitch`
// address) answers 404, as does a bad or old signature: nothing says the path exists.
const LIVE_SKEW_MS = 5 * 60 * 1000;

export async function liveOk(request, secret, now = Date.now()) {
  if (!secret) return false;
  const at = request.headers.get("x-live-at") ?? "";
  if (!/^\d{1,15}$/.test(at) || Math.abs(now - Number(at)) > LIVE_SKEW_MS)
    return false;
  const want = `sha256=${await sign(secret, `throwing-wood live ${at}`)}`;
  return sameKey(request.headers.get("x-live-signature") ?? "", want);
}

async function livePitches(request, env) {
  if (request.method !== "GET") return text("not found", 404);
  const now = Date.now();
  if (!(await liveOk(request, env.CARD_KEY, now)))
    return text("not found", 404);
  const lobby = env.LOBBY.get(env.LOBBY.idFromName("open"));
  const pitches = await lobby.live(now);
  return new Response(JSON.stringify({ now, pitches }), {
    headers: {
      "content-type": "application/json",
      "cache-control": "no-store",
    },
  });
}

// Return a Response to refuse the connection, or null to let it through.
//
// New connections from one address: at most CONNECT_LIMIT's a minute (a Workers rate
// limiting binding keyed by CF-Connecting-IP; cloudflare.config.ts), refused 429 before
// they reach a pitch. The web and the iPhone app take a refused upgrade as a dropped
// socket and try again with backoff, so a player over it sees "reconnecting" for a
// moment. No binding, or no address (local, the tests): let through. (A new pitch has
// a limit of its own, PITCHES_LIMIT, checked by the pitch: only it knows it is new.)
//
// Still the seam for Turnstile (an open owner decision, docs/PITCH-SERVER.md section
// 11). Turnstile has no native iPhone path, so a check here would have to let the app
// in some other way.
export async function admit(request, url, env) {
  if (await allowed(env.CONNECT_LIMIT, request)) return null;
  say(env, "refused", { status: 429, why: "connections" });
  return text("too many connections", 429);
}

async function socket(request, url, env, origin, allowed) {
  // A refusal is logged by its reason alone: never the code or the origin that was sent.
  const refuse = (status, why, body) => {
    say(env, "refused", { status, why });
    return text(body, status);
  };
  if ((request.headers.get("Upgrade") ?? "").toLowerCase() !== "websocket")
    return refuse(426, "upgrade", "expected a websocket");
  const code = url.searchParams.get("pitch") ?? "";
  if (!PITCH_CODE.test(code)) return refuse(400, "code", "not a pitch code");
  if (!socketOriginOk(origin, allowed))
    return refuse(403, "origin", "origin not allowed");
  const refused = await admit(request, url, env);
  if (refused) return refused;
  return env.PITCH.get(env.PITCH.idFromName(code)).fetch(request);
}

async function devPitch(request, url, env) {
  const key = (request.headers.get("authorization") ?? "").replace(
    /^Bearer /,
    "",
  );
  if (!env.DEV_KEY || !sameKey(key, env.DEV_KEY)) return text("not found", 404);
  const code = url.searchParams.get("pitch") ?? "";
  if (!PITCH_CODE.test(code)) return text("not a pitch code", 400);
  const inner = new URL(request.url);
  inner.pathname = "/dev";
  return env.PITCH.get(env.PITCH.idFromName(code)).fetch(
    new Request(inner, { method: request.method }),
  );
}

export default {
  fetch(request, env) {
    return caught(env, "worker", {}, () => route(request, env));
  },
};

async function route(request, env) {
  const url = new URL(request.url);
  const origin = request.headers.get("Origin");
  const allowed = parseOrigins(env.ALLOWED_ORIGINS);
  switch (url.pathname) {
    case "/health":
      return text(`ok ${env.VERSION ?? "0"}`);
    case "/ws":
      return socket(request, url, env, origin, allowed);
    case "/open":
      return openGames(request, env, origin, allowed);
    case "/live":
      return livePitches(request, env);
    case "/dev/pitch":
      return devPitch(request, url, env);
    default:
      return text("not found", 404);
  }
}
