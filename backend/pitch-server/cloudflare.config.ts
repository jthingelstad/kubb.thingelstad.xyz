import { bindings, defineConfig, exports } from "cf/config";

// The pitch server (docs/PITCH-SERVER.md). `cf deploy` reads this file only;
// `wrangler dev` and the tests read wrangler.jsonc: keep the two alike (but wrangler.jsonc
// has no PUSH_URL, so a local server never pushes to AWS).
//
// Two Workers, one pitch server (README.md "Two addresses"), both deployed by
// deploy.sh from the same commit:
//
// - `production`: the Worker `throwingwood-pitches`, which owns both Durable Object
//   classes (every live pitch and the open games list) and holds PUSH_SECRET and
//   CARD_KEY (player cards, PROTOCOL.md section 3b). Its
//   address, throwingwood-pitches.throwingwood.workers.dev, is the one the apps up to
//   1.11 carry, so it keeps answering until those builds are gone.
// - `pitch`: the Worker `pitch`, the address everything new uses,
//   pitch.throwingwood.workers.dev (the owner, 2026-12-04). The same code, with no
//   objects of its own: its PITCH and LOBBY bindings are the production Worker's
//   namespaces, so both addresses reach the same pitches, and a player on either
//   address plays with a player on the other. It never pushes (pushes are the
//   objects' work) and is given no secret.
//
// Both are on workers.dev only: no routes, no custom domains, no other bindings than
// the two objects and the two rate limiters, which share their counters (the same
// namespace ids), so the limits are per address whichever host is used. Any other mode
// is refused, so a typo never deploys a third Worker. (A dev Worker, the config's
// default until 2026-12-02, was removed then; local development is `wrangler dev`,
// which reads wrangler.jsonc.)
//
// Secrets come from a gitignored file: `cf deploy --secrets-file <file>` (README.md
// "Configuration"). It pushes to the AWS receiver, the pitches stack's function URL
// (its `ApiUrl` output) followed by `push` (docs/PITCH-SERVER.md section 12).
const PUSH_URL =
  "https://pdtv3isifdl64z7x52etbrqfci0qwlnv.lambda-url.us-east-1.on.aws/push";

// Per-address limits (src/worker.mjs admit, src/pitch-do.mjs makes): Workers rate
// limiting bindings keyed by CF-Connecting-IP, counted per Cloudflare location and
// approximately (README.md "Configuration"). A `namespace` is the counter's id in the
// account: bindings with the same id share counters, in any Worker, which is how the
// two Workers below count one address together. The period is 10 or 60 seconds. Honest use is far under both: a page connects once and again after a
// drop (backoff from 0.3 s up to 10 s), so even a room of players behind one address
// reconnecting after a deploy is one connection each.
const LIMITS = {
  connections: 120, // new sockets a minute from one address
  pitches: 30, // new pitches a minute from one address
};

// The Worker that owns the objects. Never renamed: the objects' storage is its.
const HOST = "throwingwood-pitches";

const WORKERS = {
  production: { name: HOST, owner: true },
  pitch: { name: "pitch", owner: false },
} as const;
// Bump with each deploy; both Workers carry the same code and the same number.
const VERSION = "19";
const ORIGINS = "https://throwingwood.com,https://play.throwingwood.com";
const NAMESPACES = { connections: "1001", pitches: "1002" };

export default defineConfig(({ mode }) => {
  if (mode !== "production" && mode !== "pitch")
    throw new Error(
      `unknown mode "${mode}": deploy with deploy.sh, which runs --mode production then --mode pitch`,
    );
  const w = WORKERS[mode];
  return {
    worker: {
      name: w.name,
      compatibilityDate: "2026-11-01",
      entrypoint: "src/worker.mjs",
      workersDev: true,
      previewUrls: false,
      // Workers Logs: the lines the code writes itself (src/log.mjs), and not the
      // automatic line for every request, which would be one per socket message and
      // would carry each pitch link's code in its URL (README.md "Operate").
      observability: {
        enabled: true,
        logs: {
          enabled: true,
          invocationLogs: false,
        },
      },
      // Only the owner defines the classes; `pitch` binds to its namespaces below.
      ...(w.owner
        ? {
            exports: {
              PitchDO: exports.durableObject({ storage: "sqlite" }),
              LobbyDO: exports.durableObject({ storage: "sqlite" }),
            },
          }
        : {}),
      env: {
        VERSION: bindings.text(VERSION),
        ALLOWED_ORIGINS: bindings.text(ORIGINS),
        // the objects push, and they run on the owner with the owner's env
        ...(w.owner ? { PUSH_URL: bindings.text(PUSH_URL) } : {}),
        // the lines that are not failures are written too (src/log.mjs)
        LOG: bindings.text("1"),
        // the three house pitches and Playing now's sections of GET /open (PROTOCOL.md
        // "House pitches", section 5 "open"): on since 18 (Jamie, 2026-12-09: "turn on
        // everything you can as long as it doesn't break the 2.0 games"). A 2.0 app reads
        // only /open's `games` and joins at revision 2, which a house copy never sends on
        HOUSE_PITCHES: bindings.text("on"),
        PLAYING_NOW: bindings.text("on"),
        // Watch a pitch's lobby pushes to the api (PROTOCOL.md "Watch a pitch"): on since
        // 18; the api takes the `lobby` topic. wrangler.jsonc keeps all three `off`: the
        // Durable Object tests (test/*.spec.js) are written to it and turn each on themselves
        WATCH_PUSH: bindings.text("on"),
        // Throwing Wood 2.1.2's switches, off until the web uses each (PROTOCOL.md):
        // a card's city in revision 3 member views (section 3b)
        CARD_CITY: bindings.text("off"),
        // the crowd hollers (section 5 "cast")
        CROWD_HOLLERS: bindings.text("off"),
        // the PIN (section 4c)
        PITCH_PIN: bindings.text("off"),
        CONNECT_LIMIT: bindings.rateLimit({
          namespace: NAMESPACES.connections,
          simple: { limit: LIMITS.connections, period: 60 },
        }),
        PITCHES_LIMIT: bindings.rateLimit({
          namespace: NAMESPACES.pitches,
          simple: { limit: LIMITS.pitches, period: 60 },
        }),
        PITCH: bindings.durableObject({
          worker: HOST,
          exportName: "PitchDO",
        }),
        LOBBY: bindings.durableObject({
          worker: HOST,
          exportName: "LobbyDO",
        }),
      },
    },
  };
});
