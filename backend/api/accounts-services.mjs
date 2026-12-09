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
