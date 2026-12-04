// The Worker's request checks, pure so the node tests can hold them.

// ALLOWED_ORIGINS: comma separated origins. An entry without a port matches any port
// ("http://localhost" allows http://localhost:5173), as the rooms server's filter does.
export function parseOrigins(text) {
  return String(text ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

export function originAllowed(origin, allowed) {
  let o;
  try {
    o = new URL(origin);
  } catch {
    return false;
  }
  return allowed.some((entry) => {
    let a;
    try {
      a = new URL(entry);
    } catch {
      return false;
    }
    return (
      a.protocol === o.protocol &&
      a.hostname === o.hostname &&
      (a.port === "" || a.port === o.port)
    );
  });
}

// The Origin filter for a WebSocket. A browser always sends Origin and cannot lie about
// it, so a listed one keeps other web sites' pages out. The native iPhone app sends none
// and is let in. This is a filter, not authentication: anything that is not a browser
// can send any header (docs/ROOMS.md, "By design").
export function socketOriginOk(origin, allowed) {
  if (origin === null || origin === undefined) return true;
  return originAllowed(origin, allowed);
}

// CORS headers for a GET from a site page: the origin echoed when it is listed.
export function corsHeaders(origin, allowed) {
  const h = { vary: "Origin" };
  if (origin && originAllowed(origin, allowed)) {
    h["access-control-allow-origin"] = origin;
    h["access-control-allow-methods"] = "GET, OPTIONS";
    h["access-control-max-age"] = "86400";
  }
  return h;
}

// Constant-time-ish comparison for the dev key.
export function sameKey(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || !b) return false;
  let d = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++)
    d |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return d === 0;
}

// A Workers rate limiting binding's answer for this request's address: true when there is
// no binding or no address (local, tests), or the binding fails (never lock players out
// on its account).
export async function allowed(limiter, request) {
  const ip = request.headers.get("CF-Connecting-IP");
  if (!limiter || !ip) return true;
  try {
    return (await limiter.limit({ key: ip })).success !== false;
  } catch {
    return true;
  }
}

// The part of a client's address that names one place: an IPv4 address whole, an IPv6
// address's /64 (one home or phone network is a /64; its low bits change at will), an
// IPv4 address mapped into IPv6 as the IPv4. Null for anything else, and for this
// machine (127.0.0.0/8, ::1): `wrangler dev` gives every local socket 127.0.0.1, and
// Cloudflare never does.
export function placeOf(ip) {
  if (typeof ip !== "string" || !ip || ip.length > 64) return null;
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
  const mapped = /^::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/i.exec(ip);
  const four = v4.test(ip) ? ip : mapped ? mapped[1] : null;
  if (four) return four.startsWith("127.") ? null : four;
  if (ip === "::1") return null;
  if (!/^[0-9a-f:]+$/i.test(ip) || !ip.includes(":")) return null;
  const halves = ip.toLowerCase().split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const fill = 8 - head.length - tail.length;
  if (fill < 0 || (halves.length === 1 && fill !== 0)) return null;
  const groups = [...head, ...Array(fill).fill("0"), ...tail];
  if (groups.some((g) => !/^[0-9a-f]{1,4}$/.test(g))) return null;
  return `${groups
    .slice(0, 4)
    .map((g) => g.replace(/^0+(?=.)/, ""))
    .join(":")}::/64`;
}

// A pitch's own name for the place a connection comes from (PROTOCOL.md section 3,
// "From one place"): HMAC-SHA256, keyed by the Worker's secret, of the pitch's code and
// placeOf(CF-Connecting-IP), 16 hex characters. Never the address itself; another pitch
// names the same place otherwise; nothing stored names it without the secret, and the
// same pitch names it the same after any sleep. Null with no address (local, the tests)
// or no secret.
export async function placeHash(request, secret, code) {
  const place = placeOf(request.headers.get("CF-Connecting-IP"));
  if (!place || typeof secret !== "string" || !secret) return null;
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = new Uint8Array(
    await crypto.subtle.sign(
      "HMAC",
      key,
      enc.encode(`throwingwood place\n${code}\n${place}`),
    ),
  );
  return Array.from(mac.slice(0, 8), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}
