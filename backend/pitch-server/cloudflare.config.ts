import { bindings, defineConfig, exports } from "cf/config";

// The pitch server (docs/PITCH-SERVER.md). `cf deploy` reads this file only;
// `wrangler dev` and the tests read wrangler.jsonc: keep the two alike (but wrangler.jsonc
// has no PUSH_URL, so a local server never pushes to AWS).
//
// One Worker, `throwingwood-pitches`, deployed with `cf deploy --mode production`
// (README.md "Deploy with nobody there" and "Deploy by hand, from 1Password"): the
// site's origins only, and a secrets file with `PUSH_SECRET` alone (never a `DEV_KEY`).
// It is on workers.dev only: no routes, no custom domains, no other bindings than the
// two objects and the two rate limiters. No mode, or any other, is refused, so a typo
// never deploys a second Worker. (A dev Worker, the config's default until 2026-12-02,
// was removed then; local development is `wrangler dev`, which reads wrangler.jsonc.)
//
// Secrets come from a gitignored file: `cf deploy --secrets-file <file>` (README.md
// "Configuration"). It pushes to the AWS receiver, the pitches stack's function URL
// (its `ApiUrl` output) followed by `push` (docs/PITCH-SERVER.md section 12).
const PUSH_URL =
  "https://pdtv3isifdl64z7x52etbrqfci0qwlnv.lambda-url.us-east-1.on.aws/push";

// Per-address limits (src/worker.mjs admit, src/pitch-do.mjs makes): Workers rate
// limiting bindings keyed by CF-Connecting-IP, counted per Cloudflare location and
// approximately (README.md "Configuration"). A `namespace` is the counter's id in the
// account and must be unique in it. The period is 10 or
// 60 seconds. Honest use is far under both: a page connects once and again after a
// drop (backoff from 0.3 s up to 10 s), so even a room of players behind one address
// reconnecting after a deploy is one connection each.
const LIMITS = {
  connections: 120, // new sockets a minute from one address
  pitches: 30, // new pitches a minute from one address
};

const WORKERS = {
  production: {
    name: "throwingwood-pitches",
    version: "12",
    origins:
      "https://throwingwood.com,https://play.throwingwood.com,https://app.throwingwood.com",
    namespaces: { connections: "1001", pitches: "1002" },
  },
} as const;

export default defineConfig(({ mode }) => {
  if (mode !== "production")
    throw new Error(
      `unknown mode "${mode}": deploy with --mode production (the dev Worker is gone)`,
    );
  const w = WORKERS.production;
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
      exports: {
        PitchDO: exports.durableObject({ storage: "sqlite" }),
        LobbyDO: exports.durableObject({ storage: "sqlite" }),
      },
      env: {
        VERSION: bindings.text(w.version),
        ALLOWED_ORIGINS: bindings.text(w.origins),
        PUSH_URL: bindings.text(PUSH_URL),
        // the lines that are not failures are written too (src/log.mjs)
        LOG: bindings.text("1"),
        CONNECT_LIMIT: bindings.rateLimit({
          namespace: w.namespaces.connections,
          simple: { limit: LIMITS.connections, period: 60 },
        }),
        PITCHES_LIMIT: bindings.rateLimit({
          namespace: w.namespaces.pitches,
          simple: { limit: LIMITS.pitches, period: 60 },
        }),
        PITCH: bindings.durableObject({
          worker: w.name,
          exportName: "PitchDO",
        }),
        LOBBY: bindings.durableObject({
          worker: w.name,
          exportName: "LobbyDO",
        }),
      },
    },
  };
});
