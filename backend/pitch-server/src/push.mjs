// Pushes from a pitch to the AWS receiver (the api function, backend/api/): the request's
// shape, its signature and the retry schedule. Pure apart from WebCrypto, which both
// workerd and Node have, so the node tests and the receiver can share the contract.
//
// The contract (PROTOCOL.md "On the wire to AWS" says it in full; the receiver's side is
// backend/api/API.md "Pushes"):
//
//   POST <PUSH_URL>
//   content-type: application/json
//   x-pitch-signature: sha256=<hex HMAC-SHA256 of the raw body, key PUSH_SECRET>
//   idempotency-key: <pitch>:<made>:<k>
//   body: { v: 1, pitch, made, k, topic, sent, body }
//
// Any 2xx means "taken" (a duplicate it already holds included). A 4xx other than 401,
// 408 and 429 is refused for good and given up at once; anything else, or no answer, is
// retried with backoff, `triesMax` times in all, then given up (PROTOCOL.md "On the
// wire to AWS").

export const PUSH = Object.freeze({
  version: 1,
  firstRetryMs: 1000, // the first retry, doubled each time ...
  maxRetryMs: 5 * 60 * 1000, // ... up to this
  timeoutMs: 10_000, // one attempt gives up after this
  // Attempts before a push is given up: 1 s doubling to 5 minutes, so 40 is about 2 h
  // 45 min of a receiver that does not take it (env PUSH_TRIES_MAX).
  triesMax: 40,
});

// A 429 that says when to come back (`retry-after` in seconds; the api's day's cap on a
// match's end, backend/api/API.md "The day's caps"): the wait in ms, at most a day and
// a quarter, or null. Such a wait is not a try.
export function retryAfterMs(status, header) {
  if (status !== 429 || typeof header !== "string") return null;
  const s = Number(header.trim());
  if (!Number.isInteger(s) || s < 1 || s > 30 * 3600) return null;
  return s * 1000;
}

// A refusal that trying again cannot change: a 4xx, except 401 (the signature: the
// receiver may be part way through a secret rotation), 408 and 429 (try later).
export const refusedForGood = (status) =>
  status >= 400 && status < 500 && ![401, 408, 429].includes(status);

// The text that is sent and signed. `sent` is when this attempt went (the receiver may
// refuse one far from its own clock: it is inside the signature, so it cannot be moved).
// (Until 2026-12-02 a dev Worker also marked its pushes `dev: true`; it is gone, and the
// receiver refuses the mark.)
export function envelope({ pitch, made, k, topic, body, sent }) {
  return JSON.stringify({
    v: PUSH.version,
    pitch,
    made,
    k,
    topic,
    sent,
    body,
  });
}

export const idempotencyKey = (pitch, made, k) => `${pitch}:${made}:${k}`;

const hex = (buf) =>
  [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

// HMAC-SHA256 of the UTF-8 body, as lower-case hex.
export async function sign(secret, text) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return hex(await crypto.subtle.sign("HMAC", key, enc.encode(text)));
}

// How long to wait after the `tries`-th failure (1, 2, ...): doubling, capped, with up
// to a fifth of jitter so many pitches retrying after one outage spread out.
export function retryDelay(tries, rand = Math.random) {
  const base = Math.min(
    PUSH.maxRetryMs,
    PUSH.firstRetryMs * 2 ** Math.max(0, tries - 1),
  );
  return Math.round(base * (1 - 0.2 * rand()));
}

// The request a push makes, ready for fetch().
export async function pushRequest({
  url,
  secret,
  pitch,
  made,
  k,
  topic,
  body,
  sent,
}) {
  const text = envelope({ pitch, made, k, topic, body, sent });
  return {
    url,
    init: {
      method: "POST",
      headers: {
        "content-type": "application/json",
        // the receiver takes this scope only (backend/api/API.md "Pushes")
        "x-pitch-scope": "production",
        "x-pitch-signature": `sha256=${await sign(secret, text)}`,
        "idempotency-key": idempotencyKey(pitch, made, k),
      },
      body: text,
    },
  };
}

const sha256hex = async (text) =>
  hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));

// The commitment of the member who made a pitch (backend/api/API.md "Pitch places"):
// sha256 of the proof the maker's device can make from the key it holds, itself
// sha256 of "throwing-wood maker <code> <key>". The api keeps the commitment; the
// device sends the proof; neither the key nor the member id goes to the api.
export async function makerCommitment(code, key) {
  return sha256hex(await sha256hex(`throwing-wood maker ${code} ${key}`));
}

// The commitment of the member on one seat of match `n` (backend/api/API.md "Claiming
// a match"): sha256 of the proof that member's device can make from its key, itself
// sha256 of "throwing-wood seat <code> <n> <key>". A guest who signs in at the badge
// moment proves the seat with it, and the api keeps the match for their account.
export async function seatCommitment(code, n, key) {
  return sha256hex(await sha256hex(`throwing-wood seat ${code} ${n} ${key}`));
}

// A push's body as it goes on the wire. An `open` from the outbox names its maker by
// member id (`by`), for the object alone: here the id goes, and `maker`, the commitment
// of that member's key (`keyOf(id)`), takes its place when the key is known. A `keep`
// names each person seat's member (`seatIds`) the same way: the ids go, and `seats`,
// each key's commitment (null for a computer seat or a key not known), takes their place.
export async function sealPush(topic, body, code, keyOf) {
  if (topic === "keep" && body && "seatIds" in body) {
    const { seatIds, ...rest } = body;
    const seats = {};
    let any = false;
    for (const side of ["A", "B"]) {
      const list = Array.isArray(seatIds?.[side]) ? seatIds[side] : [];
      seats[side] = [];
      for (const id of list) {
        const key = typeof id === "string" ? keyOf(id) : null;
        if (key) any = true;
        seats[side].push(key ? await seatCommitment(code, body.n, key) : null);
      }
    }
    return any ? { ...rest, seats } : rest;
  }
  if (topic !== "open" || !body || !("by" in body)) return body;
  const { by, ...rest } = body;
  const key = typeof by === "string" ? keyOf(by) : null;
  return key ? { ...rest, maker: await makerCommitment(code, key) } : rest;
}
