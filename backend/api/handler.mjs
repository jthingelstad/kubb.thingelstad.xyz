// The api on AWS. CloudFront sends https://throwingwood.com/api/* to the site api
// (API_ROUTES site): the Web Function throwing-wood-web-api, whose server is main.mjs,
// or, until the site stack is switched, the Lambda function URL of
// throwing-wood-site-api (payload format 2.0). The pitch server pushes to
// throwing-wood-api's URL itself (<url>/push). The logic is core.mjs; this file is the
// adapters, and `apiFromEnv` builds the api for both.
//
// Environment:
//   API_ROUTES       site or push for the two functions, absent for a combined deployment
//   TABLE            the pitches table (stack throwing-wood-pitches)
//   GAMES_BUCKET     the pitches stack's private games bucket: recorded pushes,
//                    one-device matches, reports, kept replays' backups
//   ALLOWED_ORIGINS  comma separated; an origin without a port allows any port
//   PUSH_PROD_SECRET_ARN  the production Worker's signing key (scope `production`, the
//                    only scope taken since the dev Worker and the shared key went); the
//                    push function checks pushes with it, the site function signs its read
//                    of the pitch server's GET /live with it (API.md "The list of
//                    pitches"); absent on the site function, the list has no live read
//   REELS_FUNCTION, REEL_ENGINES   the reel function's ARN and the engine major.minors
//                    it carries (it checks; the reels it once rendered are gone:
//                    docs/CHECKS.md); without both, shares and score sheets are
//                    unavailable, and the push function makes no verdicts on results
//   AWS_LAMBDA_FUNCTION_NAME   Lambda's own: the push function asks itself to verify a
//                    finished match's result (API.md "Verified results"), and to check
//                    a device match again while the reel function is busy
//   CHECK_FUNCTION   the push function's name, on the site functions: a device match
//                    that says how it ended is paid at once and checked there,
//                    asynchronously (API.md "Badges", "Paid at once, checked after");
//                    absent, every device match is played again in the request
//   ORIGIN_GATE      "on": every call but push must carry CloudFront's origin key
//                    (API.md "The origin gate"); anything else, or absent: no gate
//   ORIGIN_KEY_ARN   the Secrets Manager secret that key is, read at run time like the
//                    push secret, only while the gate is on
//   GAMES_PER_DAY, GAME_BYTES_PER_DAY, REPORTS_PER_DAY, REPORT_BYTES_PER_DAY
//                    the day's caps on stored matches and reports (capsFromEnv); absent
//                    or 0, none
//   ACCOUNTS_TABLE   the accounts table (throwing-wood-accounts); absent, the account
//                    routes answer 503 accounts-off (API.md "Accounts")
//   RUNTIME_SECRET   the Secrets Manager secret of hand-kept keys, throwing-wood/api-runtime
//                    (TURNSTILE_SECRET_KEY, BUTTONDOWN_API_KEY, ANTHROPIC_API_KEY), read
//                    when first needed
//   MAIL_FROM, MAIL_CONFIGURATION_SET   the sign-in mail's sender and SES configuration set
//   TURNSTILE_MODE   observe (the default: log Turnstile's answer, refuse nothing) or
//                    enforce
//   SIGNIN_ORIGIN    where the mailed link points (https://play.throwingwood.com)
//   CARD_KEY_ARN     the Secrets Manager secret player cards are signed with,
//                    throwing-wood/card-key (the pitches stack's; the pitch server checks
//                    them with it), read at run time and cached like the push secret;
//                    absent, `account/card-token` answers 503 unavailable
//   BADGES           "on": badges (API.md "Badges"), with ACCOUNTS_TABLE, REELS_FUNCTION and
//                    REEL_ENGINES; anything else, or absent: off (built dark)
//   On the push function, Watch a pitch (API.md "Watch a pitch"): ACCOUNTS_TABLE and
//   RUNTIME_SECRET as above (the watchers, their devices, the push key), and
//   APNS_TEAM_ID, APNS_TOPIC   the Apple team and the apps' bundle id; without both, a
//                    `lobby` push is taken and no Apple push is sent

import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { InvokeCommand, LambdaClient } from "@aws-sdk/client-lambda";
import { S3Client } from "@aws-sdk/client-s3";
import { LIMITS, capsFromEnv, parseOrigins } from "./checks.mjs";
import { ShareBusy, createApi } from "./core.mjs";
import { dynamoStore } from "./dynamo-store.mjs";
import { dynamoAccountsStore } from "./accounts-store.mjs";
import {
  apnsSender,
  buttondownList,
  openMeteoPlaces,
  sesMailer,
  turnstileVerifier,
} from "./accounts-services.mjs";
import { NAMES } from "../pitch-server/names.mjs";
import { anthropicClient, haikuJudge } from "./typed-names.mjs";
import { SOCIAL } from "../../src/site/versions.mjs";
import {
  s3GameReader,
  s3Games,
  s3Pushes,
  s3Replays,
  s3Errors,
  s3Reports,
} from "./records.mjs";
import { errorLine, logLine } from "../log.mjs";
import { liveReader } from "./pitch-list.mjs";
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
      logLine(errorLine(what, error));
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

// The hand-kept keys (throwing-wood/api-runtime, a JSON object of key and value), read
// when first needed and cached like the push secret: { TURNSTILE_SECRET_KEY,
// BUTTONDOWN_API_KEY, ... } or null. Never logged.
export function runtimeSecrets(env, read = secretsManagerReader) {
  const text = cachedSecret({
    read: read(env.RUNTIME_SECRET),
    what: "runtime secret",
  });
  return async () => {
    const raw = await text();
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  };
}

// The accounts' options for createApi (accounts.mjs) from the environment, or null
// (closed) without an accounts table or a sender.
export function accountsFromEnv(env, { client, read, fetch } = {}) {
  if (!env.ACCOUNTS_TABLE || !env.MAIL_FROM) return null;
  const keys = runtimeSecrets(env, read);
  const cardKey = env.CARD_KEY_ARN
    ? cachedSecret({
        read: (read ?? secretsManagerReader)(env.CARD_KEY_ARN),
        what: "card key",
      })
    : async () => null;
  return {
    store: dynamoAccountsStore({ client, table: env.ACCOUNTS_TABLE }),
    sendMail: sesMailer({
      from: env.MAIL_FROM,
      configurationSet: env.MAIL_CONFIGURATION_SET || null,
    }),
    turnstile: turnstileVerifier({ fetch, keys }),
    turnstileMode: env.TURNSTILE_MODE === "enforce" ? "enforce" : "observe",
    newsletter: buttondownList({ fetch, keys }),
    places: openMeteoPlaces({ fetch }),
    names: NAMES,
    // typed names (typed-names.mjs): Claude Haiku with the runtime secret's
    // ANTHROPIC_API_KEY, on only while /versions.json's social.typedNames is (one switch
    // for the api and every client, flipped by a merge, which deploys both)
    typedNames: {
      judge: haikuJudge({ keys, makeClient: (key) => anthropicClient(key) }),
      on: () => SOCIAL.typedNames === true,
    },
    cookie: { name: "__Host-tw_session", secure: true },
    signinOrigin: env.SIGNIN_ORIGIN || "https://play.throwingwood.com",
    cardKey,
    // who is on each pitch now, the pitch server's GET /live (pitch-list.mjs), signed
    // with the card key (pitch server 34), so this function never holds the push key
    live: env.CARD_KEY_ARN
      ? liveReader({ key: cardKey, fetch, log: logLine })
      : null,
  };
}

// Badges (core.mjs `badges`) from the environment, or null (off): BADGES "on" with the
// accounts table and the reel function, which carries the engines and runs the jobs.
export function badgesFromEnv(env, { client, lambda } = {}) {
  if (
    env.BADGES !== "on" ||
    !env.ACCOUNTS_TABLE ||
    !env.REELS_FUNCTION ||
    !parseEngines(env.REEL_ENGINES).length
  )
    return null;
  return {
    store: dynamoAccountsStore({ client, table: env.ACCOUNTS_TABLE }),
    runBadges: lambdaShareChecker({
      client: lambda,
      functionName: env.REELS_FUNCTION,
      key: "badges",
      waitMs: LIMITS.verifyWaitMs,
    }),
  };
}

// The push function's Watch a pitch (core.mjs `watch`) from the environment, or null
// (off) without an accounts table. Apple pushes need the team and the topic too.
import { fcmSender } from "./fcm.mjs";
export function watchFromEnv(env, { client, read, transport } = {}) {
  if (!env.ACCOUNTS_TABLE) return null;
  const apns =
    env.APNS_TEAM_ID && env.APNS_TOPIC
      ? apnsSender({
          keys: runtimeSecrets(env, read),
          teamId: env.APNS_TEAM_ID,
          topic: env.APNS_TOPIC,
          ...(transport ? { transport } : {}),
        })
      : null;
  return {
    store: dynamoAccountsStore({ client, table: env.ACCOUNTS_TABLE }),
    apns,
    fcm: fcmSender({ keys: runtimeSecrets(env, read) }),
  };
}

export function secretsManagerReader(secretId) {
  if (!secretId) return async () => null;
  let client = null;
  return async () => {
    // the Node.js runtime carries the SDK (the Web Function's bundle carries its own);
    // loaded only here, so the tests need none
    const sm = await import("@aws-sdk/client-secrets-manager");
    client ??= new sm.SecretsManagerClient({ maxAttempts: 2 });
    const out = await client.send(
      new sm.GetSecretValueCommand({ SecretId: secretId }),
    );
    return out.SecretString ?? null;
  };
}

// Asks a function, asynchronously ("Event"), to do one job: { [key]: job }, which
// `handler` hands to the api. "verify": a finished match's result (the push function asks
// itself); "deviceCheck": a device match paid at once (the site functions ask the push
// function, and it asks itself again while the reel function is busy).
export function lambdaVerifyStarter({ client, functionName, key = "verify" }) {
  return async function startJob(job) {
    const out = await client.send(
      new InvokeCommand({
        FunctionName: functionName,
        InvocationType: "Event",
        Payload: Buffer.from(JSON.stringify({ [key]: job })),
      }),
    );
    if (out.StatusCode !== 202)
      throw new Error(`${key} invoke answered ${out.StatusCode}`);
  };
}

// Asks the reel function to check a shared match, synchronously, waiting at most
// `waitMs` and asking again every `retryMs` while it is throttled. Throttled or out of
// time is a ShareBusy; a function error is thrown. `key`: the event's one field,
// "check" (a share), "verify" (a kept pitch match, API.md "Verified results") or
// "sheet" (a game's score sheet, API.md "A game's score sheet").
export function lambdaShareChecker({
  client,
  functionName,
  key = "check",
  waitMs = LIMITS.shareWaitMs,
  retryMs = 2000,
  now = Date.now,
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
}) {
  return async function checkShare(g, { vouched = [], facts = null } = {}) {
    const deadline = now() + waitMs;
    const payload = Buffer.from(
      JSON.stringify({
        [key]: g,
        ...(key === "verify" && facts ? { facts } : {}),
        ...(vouched.length ? { vouched } : {}),
      }),
    );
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
  // payload 2.0 carries the request's cookies apart from its headers
  if (Array.isArray(event.cookies) && event.cookies.length)
    headers.cookie = event.cookies.join("; ");
  const body = event.body
    ? Buffer.from(event.body, event.isBase64Encoded ? "base64" : "utf8")
    : Buffer.alloc(0);
  return {
    method: event.requestContext?.http?.method ?? "GET",
    path: event.rawPath ?? "/",
    query: new URLSearchParams(event.rawQueryString ?? ""),
    headers,
    body,
    ip: viewerIp(headers, event.requestContext?.http?.sourceIp),
  };
}

// The address of the player's device, for the accounts' per-network limits only (never
// logged or kept: accounts.mjs keeps a hash of its network). Behind CloudFront the
// connection is CloudFront's (`sourceIp`); CloudFront names the viewer in
// CloudFront-Viewer-Address when the origin request policy passes it, and always adds it
// as the last X-Forwarded-For entry before any that are CloudFront's own. Entries before
// it are whatever the viewer sent and are not believed.
export function viewerIp(headers, sourceIp = null) {
  const viewer = headers["cloudfront-viewer-address"];
  if (typeof viewer === "string" && viewer.includes(":"))
    return viewer.slice(0, viewer.lastIndexOf(":")).replace(/^\[|\]$/g, "");
  const xff = headers["x-forwarded-for"];
  if (typeof xff === "string" && xff) {
    const list = xff
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean);
    while (list.length > 1 && list[list.length - 1] === sourceIp) list.pop();
    if (list.length) return list[list.length - 1];
  }
  return sourceIp ?? null;
}

// A function URL's answer: a cookie goes in `cookies` (payload 2.0), not the headers.
export const toResult = (res) => {
  const { "set-cookie": cookie, ...headers } = res.headers ?? {};
  return {
    statusCode: res.status,
    headers,
    body: res.body,
    ...(cookie ? { cookies: [cookie] } : {}),
  };
};

// A function URL's event, or (the push function's own, never from its URL, which
// sends only HTTP events) { verify: { pitch, made, n } }, answered by the api's verify,
// or { deviceCheck: { acct, record, beta, t, tries } }, by its deviceCheck. A job that
// throws writes its error line (no `verify` or `device-check` line says why) and throws
// again, so Lambda tries it again as an asynchronous call is tried.
export function makeHandler(api, log = logLine) {
  const job = async (where, run) => {
    try {
      return await run();
    } catch (error) {
      log(errorLine(where, error));
      throw error;
    }
  };
  return async (event) => {
    const own = event && typeof event === "object" && !event.requestContext;
    if (own && "verify" in event)
      return job("verify job", () => api.verify(event.verify));
    if (own && "deviceCheck" in event)
      return job("device-check job", () => api.deviceCheck(event.deviceCheck));
    return toResult(await api.handle(fromEvent(event)));
  };
}

// Who checks a device match paid at once (API.md "Badges", "Paid at once, checked
// after"): the push function, asked by the site functions (CHECK_FUNCTION) and by itself
// while the reel function is busy; null where neither is configured.
export function checkStarter(env, { push, site, client } = {}) {
  const functionName =
    site && env.CHECK_FUNCTION
      ? env.CHECK_FUNCTION
      : push && env.AWS_LAMBDA_FUNCTION_NAME
        ? env.AWS_LAMBDA_FUNCTION_NAME
        : null;
  if (!functionName || env.BADGES !== "on") return null;
  return lambdaVerifyStarter({
    client: client ?? new LambdaClient({ maxAttempts: 2 }),
    functionName,
    key: "deviceCheck",
  });
}

// Starts each key's first read now (cachedSecret keeps the answer and shares a read
// in flight); a failure here is the key's own to log and retry when it is needed.
export function warmKeys(keys) {
  for (const key of keys)
    if (typeof key === "function")
      Promise.resolve()
        .then(() => key())
        .catch(() => {});
}

// The api from the environment (the header above): one place that builds it, for the
// Lambda function's `handler` and the Web Function's server (main.mjs) alike.
export function apiFromEnv(env = process.env) {
  const routes = env.API_ROUTES ?? "all";
  const site = routes !== "push",
    push = routes !== "site";
  if (routes === "site" && (env.ORIGIN_GATE !== "on" || !env.ORIGIN_KEY_ARN))
    throw new Error("The site function requires its CloudFront origin gate");
  const bucket = env.GAMES_BUCKET;
  const s3 = bucket ? new S3Client({ maxAttempts: 2 }) : null;
  const reelEngines = parseEngines(env.REEL_ENGINES);
  const reels = site && env.REELS_FUNCTION && reelEngines.length;
  // the push function verifies finished matches' results (API.md "Verified results")
  // the two keys a site call may need, read side by side as the function starts
  // rather than one after the other inside its first call (web 3.1.7): the origin
  // gate's before anything, the card key before the list's live read
  const originKey = site ? originGate(env) : null;
  const accounts = site
    ? accountsFromEnv(env, {
        client: DynamoDBDocumentClient.from(new DynamoDBClient({})),
      })
    : null;
  warmKeys([originKey?.key, accounts?.cardKey]);
  const verifies =
    push &&
    env.REELS_FUNCTION &&
    reelEngines.length &&
    env.AWS_LAMBDA_FUNCTION_NAME;
  return createApi({
    routes,
    store: dynamoStore({
      client: DynamoDBDocumentClient.from(new DynamoDBClient({})),
      table: env.TABLE,
    }),
    recordPush: push && s3 ? s3Pushes({ client: s3, bucket }) : null,
    keepReport: site && s3 ? s3Reports({ client: s3, bucket }) : null,
    keepError: site && s3 ? s3Errors({ client: s3, bucket }) : null,
    recordGame: site && s3 ? s3Games({ client: s3, bucket }) : null,
    // a game's score sheet (API.md "A game's score sheet"); the push function's device
    // checks read the recording back (API.md "Paid at once, checked after")
    readGame: s3 ? s3GameReader({ client: s3, bucket }) : null,
    renderSheet: reels
      ? lambdaShareChecker({
          client: new LambdaClient({ maxAttempts: 1 }),
          functionName: env.REELS_FUNCTION,
          key: "sheet",
        })
      : null,
    backupReplay: s3 ? s3Replays({ client: s3, bucket }) : null,
    checkShare: reels
      ? lambdaShareChecker({
          client: new LambdaClient({ maxAttempts: 1 }),
          functionName: env.REELS_FUNCTION,
        })
      : null,
    startVerify: verifies
      ? lambdaVerifyStarter({
          client: new LambdaClient({ maxAttempts: 2 }),
          functionName: env.AWS_LAMBDA_FUNCTION_NAME,
        })
      : null,
    // a device match paid at once is checked by the push function (API.md "Badges")
    startDeviceCheck: checkStarter(env, { push, site }),
    verifyMatch: verifies
      ? lambdaShareChecker({
          client: new LambdaClient({ maxAttempts: 1 }),
          functionName: env.REELS_FUNCTION,
          key: "verify",
          waitMs: LIMITS.verifyWaitMs,
        })
      : null,
    reelEngines,
    secret: push ? pushSecrets(env) : undefined,
    origins: parseOrigins(env.ALLOWED_ORIGINS),
    originKey,
    accounts,
    badges: badgesFromEnv(env, {
      client: DynamoDBDocumentClient.from(new DynamoDBClient({})),
      lambda: new LambdaClient({ maxAttempts: 1 }),
    }),
    watch: push
      ? watchFromEnv(env, {
          client: DynamoDBDocumentClient.from(new DynamoDBClient({})),
        })
      : null,
    limits: { ...LIMITS, ...capsFromEnv(env) },
  });
}

let ready;
export function handler(event) {
  ready ??= makeHandler(apiFromEnv(process.env));
  return ready(event);
}
