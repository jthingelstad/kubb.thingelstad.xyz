// The api function over plain HTTPS (backend/api/API.md): everything that is not live
// play. A report (src/net/report.js), a match played in this browser (src/net/record.js),
// a pitch's kept replay (src/replay/fetch.js) and a shared match (src/net/share.js). On the site the base is `/api` on its own origin, so
// the CSP's `connect-src 'self'` covers it (docs/CLIENT.md "Talking to the servers").
//
//   const answer = await apiCall({ base: config.apiUrl, call: "report", body: { r } });
//   const kept = await apiCall({ base, call: "replay", query: { pitch: code } });
//
// Resolves the answer's JSON. Rejects an ApiError whose code is the function's `error`
// (bad-message, bad-pitch, forbidden, not-found, method, too-big, failed, unavailable),
// too-many for a 429 without one (Lambda's throttle, when the function's 10 concurrent
// runs are all in use), or timeout, closed (no answer at all), unavailable (no base
// here).

const BACKSLASH = String.fromCharCode(92);

// The player's time zone, sent on every signed-in call to the page's own /api: the api
// keeps it for the day chips run in (backend/api/API.md "Chips"), and a shared pitch's
// match is paid without any call from this page. Only to a relative base, the page's
// own origin, where a header needs no CORS preflight.
export const ZONE_HEADER = "x-throwing-wood-tz";

// The browser's IANA zone ("America/Chicago"), or null where it cannot say.
export function localZone(intl = globalThis.Intl) {
  try {
    const z = intl?.DateTimeFormat?.().resolvedOptions?.().timeZone;
    return typeof z === "string" && z.length > 0 && z.length <= 64 ? z : null;
  } catch {
    return null;
  }
}

export function zoneHeaders(intl = globalThis.Intl) {
  const z = localZone(intl);
  return z ? { [ZONE_HEADER]: z } : {};
}

// Hears every write (any call but GET) the page sends with its sign-in cookie, once
// answered: { call, method, answer } (src/net/read-cache.js forgets its kept answers).
const writes = new Set();
export function onWrite(fn) {
  writes.add(fn);
  return () => writes.delete(fn);
}
function wrote(call, method, answer) {
  for (const fn of [...writes])
    try {
      fn({ call, method, answer });
    } catch {
      /* a listener's own trouble is not the call's */
    }
}

export class ApiError extends Error {
  // body: the refusal's other fields, as the api sent them ({} when none), such as a
  // typed name's `why`, `suggestions` and `picker` (backend/api/API.md "Typed names")
  constructor(code, message, status = null, body = {}) {
    super(message);
    this.code = code;
    this.status = status;
    this.body = body;
  }
}

// JSON with everything above "~" escaped: its length is its size in bytes, which is
// what the function's limits count.
export function asciiJson(value) {
  return JSON.stringify(value).replace(
    /[^\x00-\x7e]/g,
    (c) => BACKSLASH + "u" + c.charCodeAt(0).toString(16).padStart(4, "0"),
  );
}

// The call's URL: `base` is "/api" on the site, or a full http(s) URL (a test server).
export function apiUrlFor(base, call, query = null) {
  const root = String(base).replace(/\/+$/, "");
  const q = query
    ? `?${new URLSearchParams(
        Object.entries(query).filter(([, v]) => v != null),
      )}`
    : "";
  return `${root}/${call}${q}`;
}

export async function apiCall({
  base,
  call,
  method = null,
  body = undefined,
  query = null,
  fetch = globalThis.fetch,
  timeoutMs = 15000,
  // "omit" for every call but the account's, which carry the sign-in cookie on the
  // page's own origin (src/net/account.js: "same-origin")
  credentials = "omit",
  // more request headers
  headers = {},
}) {
  if (!base || !fetch)
    throw new ApiError("unavailable", "The server cannot be reached here.");
  const verb = method ?? (body === undefined ? "GET" : "POST");
  const ctl =
    typeof AbortController === "function" ? new AbortController() : null;
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    ctl?.abort();
  }, timeoutMs);
  let res;
  try {
    res = await fetch(apiUrlFor(base, call, query), {
      method: verb,
      headers: {
        ...(credentials === "same-origin" && String(base).startsWith("/")
          ? zoneHeaders()
          : {}),
        ...headers,
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      body: body === undefined ? undefined : asciiJson(body),
      signal: ctl?.signal,
      credentials,
      cache: "no-store",
    });
  } catch {
    clearTimeout(timer);
    throw timedOut
      ? new ApiError("timeout", "No answer from the server.")
      : new ApiError("closed", "Could not reach the server.");
  }
  // 204, no body (the account's sign out and delete): an empty answer
  const signedWrite = verb !== "GET" && credentials === "same-origin";
  if (res.status === 204) {
    clearTimeout(timer);
    if (signedWrite) wrote(call, verb, {});
    return {};
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  } finally {
    clearTimeout(timer);
  }
  // a write the api refused may still have changed something (a purchase that ran
  // out of chips has not, but a signed-out one has ended the session): heard either way
  if (signedWrite) wrote(call, verb, res.ok ? data : null);
  if (res.ok && data && typeof data === "object") return data;
  const code =
    typeof data?.error === "string"
      ? data.error
      : res.status === 429
        ? "too-many"
        : res.status >= 500
          ? "unavailable"
          : "failed";
  throw new ApiError(
    code,
    typeof data?.message === "string" ? data.message : `HTTP ${res.status}`,
    res.status,
    data && typeof data === "object" && !Array.isArray(data) ? data : {},
  );
}
