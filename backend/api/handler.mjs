// The api functions on AWS: Lambda function URLs (payload format 2.0). CloudFront sends
// https://throwingwood.com/api/* to throwing-wood-site-api (API_ROUTES site); the pitch
// server pushes to throwing-wood-api's URL itself (<url>/push). The logic is core.mjs;
// this file is the adapters.
//
// Environment:
//   API_ROUTES       site or push for the two functions, absent for a combined deployment
//   TABLE            the pitches table (stack throwing-wood-pitches)
//   GAMES_BUCKET     the pitches stack's private games bucket: recorded pushes,
//                    one-device matches, reports, kept replays' backups
//   ALLOWED_ORIGINS  comma separated; an origin without a port allows any port
//   PUSH_PROD_SECRET_ARN  the production Worker's signing key (scope `production`, the
//                    only scope taken since the dev Worker and the shared key went)
//   REELS_FUNCTION, REEL_ENGINES   the highlight reel function's ARN and the engine
//                    major.minors it renders; without both, reels and shares are
//                    unavailable, and the push function makes no verdicts on results
//   AWS_LAMBDA_FUNCTION_NAME   Lambda's own: the push function asks itself to verify a
//                    finished match's result (API.md "Verified results")
//   ORIGIN_GATE      "on": every call but push must carry CloudFront's origin key
//                    (API.md "The origin gate"); anything else, or absent: no gate
//   ORIGIN_KEY_ARN   the Secrets Manager secret that key is, read at run time like the
//                    push secret, only while the gate is on
//   GAMES_PER_DAY, GAME_BYTES_PER_DAY, REPORTS_PER_DAY, REPORT_BYTES_PER_DAY
//                    the day's caps on stored matches and reports (capsFromEnv); absent
//                    or 0, none

import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { InvokeCommand, LambdaClient } from "@aws-sdk/client-lambda";
import { S3Client } from "@aws-sdk/client-s3";
import { LIMITS, capsFromEnv, parseOrigins } from "./checks.mjs";
import { ShareBusy, createApi } from "./core.mjs";
import { dynamoStore } from "./dynamo-store.mjs";
import { s3Games, s3Pushes, s3Replays, s3Reports } from "./records.mjs";
import { logLine } from "../log.mjs";
import { parseEngines } from "../reels/tag.mjs";

// The origin gate's key when the function is configured to hold to it, else null.
export function originGate(env, read = secretsManagerReader) {
  if (env.ORIGIN_GATE !== "on") return null;
  const secret = cachedSecret({
    read: read(env.ORIGIN_KEY_ARN),
    what: "origin key",
  });
  return { key: secret };
}

// A warm function must stop accepting a retired key even if every signature matches.
// Share one read across concurrent requests; a failed or empty read closes the gate
// and backs off before trying again, including on the very first read.
export function cachedSecret({
  read,
  now = Date.now,
  refreshMs = 5 * 60_000,
  retryMs = 30_000,
  what = "push secret",
}) {
  let value = null;
  let nextRead = -Infinity;
  let pending;
  async function refresh() {
    try {
      value = (await read()) || null;
    } catch (error) {
      value = null;
      logLine({ event: "error", error: what, name: error?.name });
    }
    nextRead = now() + (value === null ? retryMs : refreshMs);
    return value;
  }
  return async function secret() {
    if (pending) return pending;
    if (now() < nextRead) return value;
    pending = refresh().finally(() => {
      pending = undefined;
    });
    return pending;
  };
}

// The signing key for a push's scope. Only `production` has one: the dev Worker and
// the shared legacy key were retired on 2026-12-02 (docs/PITCH-SERVER.md "Signing
// keys"), so any other scope, or none, finds no key here and the receiver refuses it.
export function pushSecrets(env, read = secretsManagerReader) {
  const production = env.PUSH_PROD_SECRET_ARN
    ? cachedSecret({ read: read(env.PUSH_PROD_SECRET_ARN) })
    : null;
  return ({ scope }) =>
    scope === "production" && production ? production() : null;
}

export function secretsManagerReader(secretId) {
  if (!secretId) return async () => null;
  let client = null;
  return async () => {
    // the Node.js runtime carries the SDK; loaded only here, so the tests need none
    const sm = await import("@aws-sdk/client-secrets-manager");
    client ??= new sm.SecretsManagerClient({ maxAttempts: 2 });
    const out = await client.send(
      new sm.GetSecretValueCommand({ SecretId: secretId }),
    );
    return out.SecretString ?? null;
  };
}

// Asks the reel function for one render, asynchronously ("Event").
export function lambdaReelStarter({ client, functionName }) {
  return async function startReel({ room, v, tag }) {
    const out = await client.send(
      new InvokeCommand({
        FunctionName: functionName,
        InvocationType: "Event",
        Payload: Buffer.from(JSON.stringify({ room, v, tag })),
      }),
    );
    if (out.StatusCode !== 202)
      throw new Error(`reel invoke answered ${out.StatusCode}`);
  };
}

// Asks this function to verify a finished match's result, asynchronously ("Event"):
// the event { verify: { pitch, made, n } }, which `handler` hands to the api's verify.
export function lambdaVerifyStarter({ client, functionName }) {
  return async function startVerify(job) {
    const out = await client.send(
      new InvokeCommand({
        FunctionName: functionName,
        InvocationType: "Event",
        Payload: Buffer.from(JSON.stringify({ verify: job })),
      }),
    );
    if (out.StatusCode !== 202)
      throw new Error(`verify invoke answered ${out.StatusCode}`);
  };
}

// Asks the reel function to check a shared match, synchronously, waiting at most
// `waitMs` and asking again every `retryMs` while it is throttled. Throttled or out of
// time is a ShareBusy; a function error is thrown. `key`: the event's one field,
// "check" (a share) or "verify" (a kept pitch match, API.md "Verified results").
export function lambdaShareChecker({
  client,
  functionName,
  key = "check",
  waitMs = LIMITS.shareWaitMs,
  retryMs = 2000,
  now = Date.now,
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
}) {
  return async function checkShare(g) {
    const deadline = now() + waitMs;
    const payload = Buffer.from(JSON.stringify({ [key]: g }));
    for (;;) {
      const left = deadline - now();
      if (left <= 0) throw new ShareBusy("no time left");
      const abort = new AbortController();
      const timer = setTimeout(() => abort.abort(), left);
      try {
        const out = await client.send(
          new InvokeCommand({
            FunctionName: functionName,
            InvocationType: "RequestResponse",
            Payload: payload,
          }),
          { abortSignal: abort.signal },
        );
        if (out.FunctionError || out.StatusCode !== 200)
          throw new Error(
            `check answered ${out.FunctionError ?? out.StatusCode}`,
          );
        return JSON.parse(Buffer.from(out.Payload).toString());
      } catch (error) {
        if (abort.signal.aborted || error?.name === "AbortError")
          throw new ShareBusy("the check took too long");
        if (error?.name !== "TooManyRequestsException") throw error;
        if (deadline - now() <= retryMs) throw new ShareBusy("throttled");
        await sleep(retryMs);
      } finally {
        clearTimeout(timer);
      }
    }
  };
}

// A function URL event as core.mjs's request, and its answer as the URL's response.
export function fromEvent(event) {
  const headers = {};
  for (const [k, v] of Object.entries(event.headers ?? {}))
    headers[k.toLowerCase()] = v;
  const body = event.body
    ? Buffer.from(event.body, event.isBase64Encoded ? "base64" : "utf8")
    : Buffer.alloc(0);
  return {
    method: event.requestContext?.http?.method ?? "GET",
    path: event.rawPath ?? "/",
    query: new URLSearchParams(event.rawQueryString ?? ""),
    headers,
    body,
  };
}

export const toResult = (res) => ({
  statusCode: res.status,
  headers: res.headers,
  body: res.body,
});

// A function URL's event, or (the push function's own, never from its URL, which
// sends only HTTP events) { verify: { pitch, made, n } }, answered by the api's verify.
export function makeHandler(api) {
  return async (event) => {
    if (
      event &&
      typeof event === "object" &&
      !event.requestContext &&
      "verify" in event
    )
      return api.verify(event.verify);
    return toResult(await api.handle(fromEvent(event)));
  };
}

let ready;
export function handler(event) {
  if (!ready) {
    const routes = process.env.API_ROUTES ?? "all";
    const site = routes !== "push",
      push = routes !== "site";
    if (
      routes === "site" &&
      (process.env.ORIGIN_GATE !== "on" || !process.env.ORIGIN_KEY_ARN)
    )
      throw new Error("The site function requires its CloudFront origin gate");
    const bucket = process.env.GAMES_BUCKET;
    const s3 = bucket ? new S3Client({ maxAttempts: 2 }) : null;
    const reelEngines = parseEngines(process.env.REEL_ENGINES);
    const reels = site && process.env.REELS_FUNCTION && reelEngines.length;
    // the push function verifies finished matches' results (API.md "Verified results")
    const verifies =
      push &&
      process.env.REELS_FUNCTION &&
      reelEngines.length &&
      process.env.AWS_LAMBDA_FUNCTION_NAME;
    ready = makeHandler(
      createApi({
        routes,
        store: dynamoStore({
          client: DynamoDBDocumentClient.from(new DynamoDBClient({})),
          table: process.env.TABLE,
        }),
        recordPush: push && s3 ? s3Pushes({ client: s3, bucket }) : null,
        keepReport: site && s3 ? s3Reports({ client: s3, bucket }) : null,
        recordGame: site && s3 ? s3Games({ client: s3, bucket }) : null,
        backupReplay: s3 ? s3Replays({ client: s3, bucket }) : null,
        startReel: reels
          ? lambdaReelStarter({
              client: new LambdaClient({ maxAttempts: 2 }),
              functionName: process.env.REELS_FUNCTION,
            })
          : null,
        checkShare: reels
          ? lambdaShareChecker({
              client: new LambdaClient({ maxAttempts: 1 }),
              functionName: process.env.REELS_FUNCTION,
            })
          : null,
        startVerify: verifies
          ? lambdaVerifyStarter({
              client: new LambdaClient({ maxAttempts: 2 }),
              functionName: process.env.AWS_LAMBDA_FUNCTION_NAME,
            })
          : null,
        verifyMatch: verifies
          ? lambdaShareChecker({
              client: new LambdaClient({ maxAttempts: 1 }),
              functionName: process.env.REELS_FUNCTION,
              key: "verify",
              waitMs: LIMITS.verifyWaitMs,
            })
          : null,
        reelEngines,
        secret: push ? pushSecrets(process.env) : undefined,
        origins: parseOrigins(process.env.ALLOWED_ORIGINS),
        originKey: site ? originGate(process.env) : null,
        limits: { ...LIMITS, ...capsFromEnv(process.env) },
      }),
    );
  }
  return ready(event);
}
