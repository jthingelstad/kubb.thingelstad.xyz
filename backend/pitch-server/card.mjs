// A player card as the pitch is shown it (PROTOCOL.md section 3b, revision 3): a short-
// lived token the api signs for a signed-in player (backend/api/API.md "The card token")
// and the pitch checks on `join`, the way the api checks the pitch's own pushes. Pure and
// synchronous, so the pitch core can check a card inside `step` as it checks a member's
// key: HMAC-SHA256 is written out here in JavaScript, because WebCrypto, the one HMAC the
// Workers runtime has without Node's, answers only with a promise. The node tests hold
// it to node:crypto's (tests/pitch-server/card.test.mjs).
//
//   tw1.<payload>.<mac>
//
// `payload` is the card's JSON, UTF-8, base64url without padding; `mac` the HMAC-SHA256,
// keyed by the card key (`throwing-wood/card-key`, the pitches stack's; CARD_KEY on the
// Worker), of the ASCII text `tw1.<payload>`, base64url without padding. The card:
//
//   { v: 1, acct, name, king, country, city: { name, region }, adorn?, b?, p?, t?, e?,
//     iat, exp }
//
// `acct` the account's id (16 of base64url), `name` its generated player name, `king` a
// scene id, `country` the country of its city, `city` the city's name and region (for
// later; no frame shows it yet), `iat` and `exp` seconds since the epoch. The api makes
// cards good for an hour (CARD.ttl). `adorn` (0 to 3) and `b` come with badges (API.md
// "Badges"; Throwing Wood 2.1): the king's adornment step and each badge the player has,
// `{ <badge id>: [count, level] }` (level 0 to 3, Beginner to Pro), so the others on the
// pitch can tell what a match made new for them. A card without them is a card as before.
// `p` (Throwing Wood 3.0) names the pitches the player plays on most, at most three, each
// a pitch name the game makes (checked as the pitch's own name is); a name that is not one
// is left off, and a card without `p` is a card as before.
// `t` (Throwing Wood 3.0, engine 3.0.2) is the player's tag, "#" and 8 of the tag
// alphabet (backend/api/API.md "Tags"): one that is not is left off. The member view's
// card shows it as `tag`.
// `e` (Throwing Wood 3.0, docs/EMOTES.md) is the emotes the account owns, a bit set over
// each emote's catalog number `n` in base64url without padding: byte `(n - 1) >> 3`, bit
// `(n - 1) & 7`, least significant first (emoteBits, ownsEmote). Never shown to anyone:
// the pitch reads it to let the card's emotes through (PROTOCOL.md section 5 "emote").
// One that is not that shape, or longer than CARD.emoteBytes, is left off, and the card
// stands with only the free emotes.

import { NAMES, typedOutline } from "./names.mjs";
import PITCH_NAME_LIST from "./pitch-names.json" with { type: "json" };

export const CARD = Object.freeze({
  version: 1,
  prefix: "tw1",
  ttl: 3600, // seconds a card is good for, from when the api made it
  skew: 300, // seconds a card's `iat` may be ahead of the pitch's clock
  maxChars: 1600, // a token longer than this is not a card (with badges: about 1000)
  badgesMax: 40, // badges one card names
  pitchesMax: 3, // pitches one card names (`p`)
  emoteBytes: 64, // the owned emotes' bit set (`e`): emotes 1 to 512
});

const ACCT = /^[A-Za-z0-9_-]{16}$/;
// a card's king: a scene id alone (a card from before the avatars), or one of the avatars,
// `<scene>-<piece>` with an optional `-b` (the api holds it to the exact list)
const KING = /^(?=.{1,24}$)[a-z]+(-[a-z]+){0,2}$/;
const BADGE_ID = /^[A-Za-z]{1,24}$/;

// A card's badges as the api signs them, checked, or null (left off the card).
function badgesOf(b) {
  if (b === null || typeof b !== "object" || Array.isArray(b)) return null;
  const ids = Object.keys(b);
  if (ids.length > CARD.badgesMax) return null;
  const out = {};
  for (const id of ids) {
    const v = b[id];
    if (
      !BADGE_ID.test(id) ||
      !Array.isArray(v) ||
      v.length !== 2 ||
      !Number.isSafeInteger(v[0]) ||
      v[0] < 0 ||
      v[0] > 1e6 ||
      !Number.isInteger(v[1]) ||
      v[1] < 0 ||
      v[1] > 3
    )
      return null;
    out[id] = [v[0], v[1]];
  }
  return out;
}
// A card's pitches (`p`), checked: each as the api names it (Jamie, 2026-12-10: a pitch
// goes by the name given to it or its tag, never a spun one): a typed name the api
// judged (the typed outline), its tag, or, on a card from before, a pitch name the game
// made (pitch-names.json, or a team name from before 2.1). Never anything shaped like a
// pitch code. At most CARD.pitchesMax, each once. Null when none pass (left off the
// card).
const PITCH_NAMES = new Set(PITCH_NAME_LIST.names ?? []);
const CODE_SHAPE = /^[2-9a-hjkmnp-z]{8,24}$/;
const pitchShown = (x, names) =>
  typeof x === "string" &&
  !CODE_SHAPE.test(x) &&
  (PITCH_NAMES.has(x) ||
    names.valid("team", x) ||
    TAG.test(x) ||
    typedOutline(x));
function pitchesOf(p, names = NAMES) {
  if (!Array.isArray(p)) return null;
  const out = [];
  for (const x of p.slice(0, CARD.pitchesMax))
    if (pitchShown(x, names) && !out.includes(x)) out.push(x);
  return out.length ? out : null;
}
const TAG = /^#[2-9A-HJKMNP-TV-Z]{8}$/;
const tagOf = (t) => (typeof t === "string" && TAG.test(t) ? t : null);
// The build the card was made for (`ch`, server 37): "testflight" when the api made it
// for a call from a TestFlight app (backend/api/API.md "Chips", the beta bonus), else
// left off. Never shown to the others on the pitch; only the `keep` push's `beta` says
// it, to the api.
export const CARD_CHANNELS = ["testflight", "play-beta"];
const channelOf = (c) => (CARD_CHANNELS.includes(c) ? c : null);
// A card's owned emotes (`e`), checked: base64url of at most CARD.emoteBytes bytes (""
// owns none beyond the free ones), or null (left off the card).
const emotesOf = (e) => {
  if (typeof e !== "string") return null;
  const bytes = fromBase64url(e);
  return bytes && bytes.length <= CARD.emoteBytes ? e : null;
};
// The bit set `e` for a list of catalog numbers (the api's side): base64url, as short as
// the highest number needs.
export function emoteBits(ns) {
  const top = Math.max(0, ...ns);
  if (!Number.isInteger(top) || top > CARD.emoteBytes * 8)
    throw new RangeError("an emote number is 1 to 512");
  const bytes = new Uint8Array(Math.ceil(top / 8));
  for (const n of ns) {
    if (!Number.isInteger(n) || n < 1)
      throw new RangeError("an emote number is 1 to 512");
    bytes[(n - 1) >> 3] |= 1 << ((n - 1) & 7);
  }
  return toBase64url(bytes);
}
// Whether a card's `e` holds emote number `n`. False for a missing or bad `e`.
export function ownsEmote(e, n) {
  if (typeof e !== "string" || !Number.isInteger(n) || n < 1) return false;
  const bytes = fromBase64url(e);
  const i = n - 1;
  return Boolean(
    bytes && i >> 3 < bytes.length && (bytes[i >> 3] >> (i & 7)) & 1,
  );
}
const adornOf = (x) => (Number.isInteger(x) && x >= 0 && x <= 3 ? x : null);

// ---------- SHA-256 and HMAC ----------

const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1,
  0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
  0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
  0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
  0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
  0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
  0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);
const H0 = [
  0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c,
  0x1f83d9ab, 0x5be0cd19,
];

const rotr = (x, n) => (x >>> n) | (x << (32 - n));

// SHA-256 of bytes (a Uint8Array), as 32 bytes.
export function sha256(bytes) {
  const len = bytes.length;
  const padded = (((len + 9 + 63) / 64) | 0) * 64;
  const buf = new Uint8Array(padded);
  buf.set(bytes);
  buf[len] = 0x80;
  const dv = new DataView(buf.buffer);
  const bits = len * 8;
  dv.setUint32(padded - 8, Math.floor(bits / 0x100000000));
  dv.setUint32(padded - 4, bits >>> 0);
  const h = Uint32Array.from(H0);
  const w = new Uint32Array(64);
  for (let i = 0; i < padded; i += 64) {
    for (let t = 0; t < 16; t++) w[t] = dv.getUint32(i + 4 * t);
    for (let t = 16; t < 64; t++) {
      const a = w[t - 15];
      const b = w[t - 2];
      const s0 = rotr(a, 7) ^ rotr(a, 18) ^ (a >>> 3);
      const s1 = rotr(b, 17) ^ rotr(b, 19) ^ (b >>> 10);
      w[t] = w[t - 16] + s0 + w[t - 7] + s1;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let t = 0; t < 64; t++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (hh + S1 + ch + K[t] + w[t]) | 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) | 0;
      hh = g;
      g = f;
      f = e;
      e = (d + t1) | 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) | 0;
    }
    h[0] += a;
    h[1] += b;
    h[2] += c;
    h[3] += d;
    h[4] += e;
    h[5] += f;
    h[6] += g;
    h[7] += hh;
  }
  const out = new Uint8Array(32);
  const ov = new DataView(out.buffer);
  for (let i = 0; i < 8; i++) ov.setUint32(4 * i, h[i]);
  return out;
}

const utf8 = (s) => new TextEncoder().encode(s);

// HMAC-SHA256 (RFC 2104) of text under a key, both strings taken as UTF-8: 32 bytes.
export function hmacSha256(key, text) {
  let k = utf8(key);
  if (k.length > 64) k = sha256(k);
  const ipad = new Uint8Array(64);
  const opad = new Uint8Array(64);
  for (let i = 0; i < 64; i++) {
    const b = i < k.length ? k[i] : 0;
    ipad[i] = b ^ 0x36;
    opad[i] = b ^ 0x5c;
  }
  const msg = utf8(text);
  const inner = new Uint8Array(64 + msg.length);
  inner.set(ipad);
  inner.set(msg, 64);
  const outer = new Uint8Array(64 + 32);
  outer.set(opad);
  outer.set(sha256(inner), 64);
  return sha256(outer);
}

// ---------- base64url ----------

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const B64_INDEX = new Map([...B64].map((c, i) => [c, i]));

export function toBase64url(bytes) {
  let out = "";
  let i = 0;
  for (; i + 2 < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
    out +=
      B64[n >>> 18] + B64[(n >>> 12) & 63] + B64[(n >>> 6) & 63] + B64[n & 63];
  }
  const rest = bytes.length - i;
  if (rest === 1) {
    const n = bytes[i] << 16;
    out += B64[n >>> 18] + B64[(n >>> 12) & 63];
  } else if (rest === 2) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8);
    out += B64[n >>> 18] + B64[(n >>> 12) & 63] + B64[(n >>> 6) & 63];
  }
  return out;
}

// Bytes from base64url without padding, or null when the text is not exactly that (the
// unused low bits of the last character must be zero, so one card has one spelling).
export function fromBase64url(s) {
  if (typeof s !== "string" || s.length % 4 === 1) return null;
  const vals = [];
  for (const c of s) {
    const v = B64_INDEX.get(c);
    if (v === undefined) return null;
    vals.push(v);
  }
  const out = new Uint8Array(Math.floor((s.length * 3) / 4));
  let o = 0;
  let i = 0;
  for (; i + 3 < vals.length; i += 4) {
    const n =
      (vals[i] << 18) | (vals[i + 1] << 12) | (vals[i + 2] << 6) | vals[i + 3];
    out[o++] = n >>> 16;
    out[o++] = (n >>> 8) & 255;
    out[o++] = n & 255;
  }
  const rest = vals.length - i;
  if (rest === 2) {
    if (vals[i + 1] & 15) return null;
    out[o++] = (vals[i] << 2) | (vals[i + 1] >>> 4);
  } else if (rest === 3) {
    if (vals[i + 2] & 3) return null;
    const n = (vals[i] << 18) | (vals[i + 1] << 12) | (vals[i + 2] << 6);
    out[o++] = n >>> 16;
    out[o++] = (n >>> 8) & 255;
  }
  return out;
}

// ---------- the card ----------

const text = (x, max, min = 0) =>
  typeof x === "string" &&
  [...x].length >= min &&
  [...x].length <= max &&
  !/[\u0000-\u001f\u007f]/.test(x);

// Two MACs compared in time that does not depend on where they differ.
function sameBytes(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  return d === 0;
}

// The card a token signs, its fields checked, or null.
function cardOf(json) {
  let c;
  try {
    c = JSON.parse(json);
  } catch {
    return null;
  }
  if (c === null || typeof c !== "object" || Array.isArray(c)) return null;
  if (c.v !== CARD.version) return null;
  if (typeof c.acct !== "string" || !ACCT.test(c.acct)) return null;
  if (typeof c.king !== "string" || !KING.test(c.king)) return null;
  // a card without a city (2.1.2) has no country either
  if (c.country !== undefined && !text(c.country, 60, 1)) return null;
  if (!Number.isSafeInteger(c.iat) || !Number.isSafeInteger(c.exp)) return null;
  if (typeof c.name !== "string") return null;
  const city =
    c.city && typeof c.city === "object" && !Array.isArray(c.city)
      ? c.city
      : null;
  if (city && (!text(city.name, 80, 1) || !text(city.region ?? "", 80)))
    return null;
  const adorn = adornOf(c.adorn);
  const b = badgesOf(c.b);
  const p = pitchesOf(c.p);
  const t = tagOf(c.t);
  const e = emotesOf(c.e);
  const ch = channelOf(c.ch);
  return {
    acct: c.acct,
    name: c.name,
    king: c.king,
    country: c.country ?? null,
    city: city ? { name: city.name, region: city.region ?? "" } : null,
    ...(adorn !== null ? { adorn } : {}),
    ...(b ? { b } : {}),
    ...(p ? { p } : {}),
    ...(t ? { t } : {}),
    ...(e !== null ? { e } : {}),
    ...(ch ? { ch } : {}),
    iat: c.iat,
    exp: c.exp,
  };
}

// The token for a card (the api's side; `mac(key, text)` may be node:crypto's, which
// must give the same 32 bytes as hmacSha256). `card` is { acct, name, king, country,
// city: { name, region } | null, adorn?, b?, p?, t?, e?, ch?, iat, exp }, times in seconds.
export function signCard(card, key, mac = hmacSha256) {
  const body = {
    v: CARD.version,
    acct: card.acct,
    name: card.name,
    king: card.king,
    ...(card.country ? { country: card.country } : {}),
    ...(card.city
      ? { city: { name: card.city.name, region: card.city.region ?? "" } }
      : {}),
    ...(adornOf(card.adorn) !== null ? { adorn: card.adorn } : {}),
    ...(badgesOf(card.b) ? { b: badgesOf(card.b) } : {}),
    ...(pitchesOf(card.p) ? { p: pitchesOf(card.p) } : {}),
    ...(tagOf(card.t) ? { t: card.t } : {}),
    ...(emotesOf(card.e) !== null ? { e: card.e } : {}),
    ...(channelOf(card.ch) ? { ch: card.ch } : {}),
    iat: card.iat,
    exp: card.exp,
  };
  const head = `${CARD.prefix}.${toBase64url(utf8(JSON.stringify(body)))}`;
  return `${head}.${toBase64url(mac(key, head))}`;
}

// A token checked at time `now` (ms): { card } with the card's fields, or { why }:
//   "off"      no key to check it with (this pitch server checks no cards)
//   "invalid"  not a card, or not signed with the key
//   "expired"  signed, and past its `exp` (or made in the future)
//   "name"     signed, and its name is neither one the game makes (names.mjs) nor a
//              typed name's outline (Throwing Wood 3.0: the api judged it, typedOutline)
export function readCard(token, key, now, names = NAMES) {
  if (typeof key !== "string" || !key) return { why: "off" };
  if (typeof token !== "string" || token.length > CARD.maxChars)
    return { why: "invalid" };
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== CARD.prefix) return { why: "invalid" };
  const mac = fromBase64url(parts[2]);
  const want = hmacSha256(key, `${parts[0]}.${parts[1]}`);
  if (!sameBytes(mac, want)) return { why: "invalid" };
  const raw = fromBase64url(parts[1]);
  if (!raw) return { why: "invalid" };
  let json;
  try {
    json = new TextDecoder("utf-8", { fatal: true }).decode(raw);
  } catch {
    return { why: "invalid" };
  }
  const card = cardOf(json);
  if (!card) return { why: "invalid" };
  const t = Math.floor(now / 1000);
  if (card.exp <= t || card.iat > t + CARD.skew || card.exp <= card.iat)
    return { why: "expired" };
  // a typed name is never one of the engine's names for no name ("Player 1")
  if (
    !names.valid("player", card.name) &&
    (!typedOutline(card.name) || names.isDefault(card.name))
  )
    return { why: "name" };
  return { card };
}

// What the pitch shows other members of a card (PROTOCOL.md section 3b): never the
// account's id. With badges, the king's adornment and the badges; with `city` (the
// Worker's CARD_CITY, revision 3 only), the card's city when it has one.
const cityOf = (c) =>
  c && typeof c === "object" && typeof c.name === "string" && c.name
    ? { name: c.name, region: typeof c.region === "string" ? c.region : "" }
    : null;
export const publicCard = (card, { city = false } = {}) => ({
  name: card.name,
  king: card.king,
  // absent for a card without a city (2.1.2)
  ...(card.country ? { country: card.country } : {}),
  ...(city && cityOf(card.city) ? { city: cityOf(card.city) } : {}),
  ...(adornOf(card.adorn) !== null ? { adorn: card.adorn } : {}),
  ...(badgesOf(card.b) ? { badges: card.b } : {}),
  ...(pitchesOf(card.p) ? { pitches: pitchesOf(card.p) } : {}),
  ...(tagOf(card.t) ? { tag: card.t } : {}),
  signedIn: true,
});
