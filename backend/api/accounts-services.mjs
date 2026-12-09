// The services accounts.mjs talks to, each behind a small function so the tests and the
// local stand-in pass their own and nothing here is ever called from them: the sign-in
// mail (SES), the Turnstile check (Cloudflare), the newsletter (Buttondown) and the city
// search (Open-Meteo's geocoding). Every outside call goes through an injected `fetch`.
// The two keys come from the Secrets Manager secret throwing-wood/api-runtime, read when
// first needed and cached (handler.mjs runtimeSecrets); a value is never logged.

export const TURNSTILE_VERIFY =
  "https://challenges.cloudflare.com/turnstile/v0/siteverify";
export const BUTTONDOWN_API = "https://api.buttondown.com/v1/subscribers";
export const GEOCODING_API = "https://geocoding-api.open-meteo.com/v1/search";
const TIMEOUT_MS = 5000;

// Cloudflare's answer on a Turnstile token: "pass" or "fail". Throws when it could not
// be asked (no key, the network): accounts.mjs counts that as `error`.
export function turnstileVerifier({ fetch = globalThis.fetch, keys }) {
  return async function verify(token, ip) {
    const secret = (await keys())?.TURNSTILE_SECRET_KEY;
    if (!secret) throw new Error("no Turnstile key");
    const body = new URLSearchParams({ secret, response: token });
    if (ip) body.set("remoteip", ip);
    const res = await fetch(TURNSTILE_VERIFY, {
      method: "POST",
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`Turnstile answered ${res.status}`);
    const out = await res.json();
    return out?.success === true ? "pass" : "fail";
  };
}

// The Throwing Wood list on Buttondown: add an address (only once its owner has used a
// sign-in link or code), mark it unsubscribed, or remove it (an account deleted).
// Each throws when Buttondown did not take it. `subscribe` answers { created }: true
// when this call put the address on the list, false when it was there already (the
// website's own form, or this account earlier) and was subscribed again.
export function buttondownList({ fetch = globalThis.fetch, keys }) {
  async function call(method, url, body) {
    const key = (await keys())?.BUTTONDOWN_API_KEY;
    if (!key) throw new Error("no Buttondown key");
    const res = await fetch(url, {
      method,
      headers: {
        authorization: `Token ${key}`,
        ...(body ? { "content-type": "application/json" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    return res;
  }
  const one = (email) => `${BUTTONDOWN_API}/${encodeURIComponent(email)}`;
  return {
    async subscribe(email) {
      const res = await call("POST", BUTTONDOWN_API, { email_address: email });
      // already on the list: subscribe it again rather than fail
      if (res.status === 400 || res.status === 409) {
        const again = await call("PATCH", one(email), { type: "regular" });
        if (!again.ok) throw new Error(`Buttondown answered ${again.status}`);
        return { created: false };
      }
      if (!res.ok) throw new Error(`Buttondown answered ${res.status}`);
      return { created: true };
    },
    async unsubscribe(email) {
      const res = await call("PATCH", one(email), { type: "unsubscribed" });
      if (!res.ok && res.status !== 404)
        throw new Error(`Buttondown answered ${res.status}`);
    },
    async remove(email) {
      const res = await call("DELETE", one(email));
      if (!res.ok && res.status !== 404)
        throw new Error(`Buttondown answered ${res.status}`);
    },
  };
}

// Cities for a search, from Open-Meteo's geocoding (no key): { name, region, country,
// lat, lon } each, at most `count`. accounts.mjs rounds the coordinates.
export function openMeteoPlaces({ fetch = globalThis.fetch } = {}) {
  return async function search(q, count = 8) {
    const url = new URL(GEOCODING_API);
    url.searchParams.set("name", q);
    url.searchParams.set("count", String(count));
    url.searchParams.set("language", "en");
    url.searchParams.set("format", "json");
    const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) throw new Error(`geocoding answered ${res.status}`);
    const out = await res.json();
    return (Array.isArray(out?.results) ? out.results : []).map((r) => ({
      name: r.name,
      region: r.admin1 ?? "",
      country: r.country,
      lat: r.latitude,
      lon: r.longitude,
    }));
  };
}

// A fixed list of cities for the tests and the local stand-in: a search finds the ones
// whose name starts with it (any case).
export const FAKE_PLACES = Object.freeze([
  {
    name: "Minneapolis",
    region: "Minnesota",
    country: "United States",
    lat: 44.97997,
    lon: -93.26384,
  },
  {
    name: "Minnetonka",
    region: "Minnesota",
    country: "United States",
    lat: 44.9133,
    lon: -93.50329,
  },
  {
    name: "Eau Claire",
    region: "Wisconsin",
    country: "United States",
    lat: 44.81135,
    lon: -91.49849,
  },
  {
    name: "Visby",
    region: "Gotland",
    country: "Sweden",
    lat: 57.64089,
    lon: 18.29602,
  },
  {
    name: "Stockholm",
    region: "Stockholm",
    country: "Sweden",
    lat: 59.32938,
    lon: 18.06871,
  },
]);
export function fakePlaces(list = FAKE_PLACES) {
  return async (q, count = 8) =>
    list
      .filter((p) => p.name.toLowerCase().startsWith(q.toLowerCase()))
      .slice(0, count)
      .map((p) => ({ ...p }));
}

// The sign-in mail through SES (v2), from `from` with the configuration set that keeps
// bounced and complaining addresses from being sent to again. No open or click tracking:
// the configuration set has no event destination that adds it.
export function sesMailer({ from, configurationSet, region }) {
  let client = null;
  return async function send({ to, subject, text, html }) {
    // the Node.js runtime carries the SDK; loaded only here, so the tests need none
    const ses = await import("@aws-sdk/client-sesv2");
    client ??= new ses.SESv2Client({
      maxAttempts: 2,
      ...(region ? { region } : {}),
    });
    await client.send(
      new ses.SendEmailCommand({
        FromEmailAddress: from,
        Destination: { ToAddresses: [to] },
        ...(configurationSet ? { ConfigurationSetName: configurationSet } : {}),
        Content: {
          Simple: {
            Subject: { Data: subject, Charset: "UTF-8" },
            Body: {
              Text: { Data: text, Charset: "UTF-8" },
              Html: { Data: html, Charset: "UTF-8" },
            },
          },
        },
      }),
    );
  };
}

// ---------- Apple push (Watch a pitch) ----------
//
// Token-based: a JWT signed ES256 with the push key (APNS_KEY_P8 and APNS_KEY_ID in
// throwing-wood/api-runtime, made by Jamie in the developer account; never read by a
// session) for the Team ID (APNS_TEAM_ID, from the stack, not a secret), made again
// every 50 minutes (Apple takes one from 20 to 60 minutes old). One alert to one device
// token over HTTP/2, through an injected `transport`, so the tests never call Apple.
//
//   send({ token, sandbox, text, pitch }) -> { ok, gone, status, reason }
//   `gone`: Apple says the token is no good (410, or 400 BadDeviceToken / Unregistered
//   / DeviceTokenNotForTopic): the caller drops it.

export const APNS_HOSTS = Object.freeze({
  production: "https://api.push.apple.com",
  sandbox: "https://api.sandbox.push.apple.com",
});
const JWT_LIFE_MS = 50 * 60 * 1000;
const GONE_REASONS = [
  "BadDeviceToken",
  "Unregistered",
  "DeviceTokenNotForTopic",
];

const b64url = (x) => Buffer.from(x).toString("base64url");

// The provider token: { alg: ES256, kid } . { iss: team, iat }, signed with the key.
export async function apnsJwt({ p8, keyId, teamId, now = Date.now }) {
  const { createPrivateKey, sign } = await import("node:crypto");
  const head = b64url(JSON.stringify({ alg: "ES256", kid: keyId }));
  const claims = b64url(
    JSON.stringify({ iss: teamId, iat: Math.floor(now() / 1000) }),
  );
  const data = `${head}.${claims}`;
  const sig = sign("sha256", Buffer.from(data), {
    key: createPrivateKey(p8),
    dsaEncoding: "ieee-p1363",
  });
  return `${data}.${b64url(sig)}`;
}

// The alert: the text, a sound, grouped and collapsed by pitch, and the pitch's code
// for the app to open. Good for ten minutes: a join an hour late is no news.
export function apnsRequest({
  token,
  text,
  pitch,
  topic,
  jwt,
  now = Date.now,
}) {
  return {
    path: `/3/device/${token}`,
    headers: {
      authorization: `bearer ${jwt}`,
      "apns-topic": topic,
      "apns-push-type": "alert",
      "apns-priority": "10",
      "apns-expiration": String(Math.floor(now() / 1000) + 600),
      "apns-collapse-id": pitch,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      aps: { alert: { body: text }, sound: "default", "thread-id": pitch },
      pitch,
    }),
  };
}

export function apnsSender({
  keys, // () -> { APNS_KEY_P8, APNS_KEY_ID } | null (handler.mjs runtimeSecrets)
  teamId,
  topic,
  transport = http2Transport(),
  now = Date.now,
}) {
  let jwt = null;
  let made = -Infinity;
  async function token() {
    if (jwt && now() - made < JWT_LIFE_MS) return jwt;
    const k = await keys();
    if (!k?.APNS_KEY_P8 || !k?.APNS_KEY_ID) throw new Error("no APNs key");
    jwt = await apnsJwt({
      p8: k.APNS_KEY_P8,
      keyId: k.APNS_KEY_ID,
      teamId,
      now,
    });
    made = now();
    return jwt;
  }
  return {
    async send({ token: device, sandbox = false, text, pitch }) {
      const req = apnsRequest({
        token: device,
        text,
        pitch,
        topic,
        jwt: await token(),
        now,
      });
      const host = sandbox ? APNS_HOSTS.sandbox : APNS_HOSTS.production;
      const res = await transport(host, req);
      let reason = null;
      if (res.status !== 200) {
        try {
          reason = JSON.parse(res.body || "{}").reason ?? null;
        } catch {}
        // Apple refuses a token made more than an hour ago: make a new one next time
        if (reason === "ExpiredProviderToken") jwt = null;
      }
      return {
        ok: res.status === 200,
        gone:
          res.status === 410 ||
          (res.status === 400 && GONE_REASONS.includes(reason)),
        status: res.status,
        reason,
      };
    },
  };
}

// HTTP/2 to Apple, one session a host kept open while the function is warm.
// transport(host, { path, headers, body }) -> { status, body }
export function http2Transport({ timeoutMs = TIMEOUT_MS } = {}) {
  const sessions = new Map();
  return async function send(host, { path, headers, body }) {
    const http2 = await import("node:http2");
    let s = sessions.get(host);
    if (!s || s.closed || s.destroyed) {
      s = http2.connect(host);
      s.on("error", () => sessions.delete(host));
      s.on("close", () => sessions.delete(host));
      s.unref();
      sessions.set(host, s);
    }
    return new Promise((resolve, reject) => {
      const req = s.request({ ":method": "POST", ":path": path, ...headers });
      const timer = setTimeout(() => {
        req.close(http2.constants.NGHTTP2_CANCEL);
        reject(new Error("APNs took too long"));
      }, timeoutMs);
      let status = 0;
      const chunks = [];
      req.on("response", (h) => {
        status = h[":status"];
      });
      req.on("data", (c) => chunks.push(c));
      req.on("end", () => {
        clearTimeout(timer);
        resolve({ status, body: Buffer.concat(chunks).toString("utf8") });
      });
      req.on("error", (e) => {
        clearTimeout(timer);
        reject(e);
      });
      req.end(body);
    });
  };
}
