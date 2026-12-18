// Accounts (Throwing Wood 2.1, the social release; Jamie, 2026-12-08): an email address
// that no other player sees, and a player card (a generated name, one of the nine scene
// kings, a city) that the players on a pitch with you will see. Optional: every mode
// works without one. Signing in is a link or a six-digit code by mail, both good for 15
// minutes; a session is a cookie, 14 days from last use and 90 at most. The contract is
// backend/api/API.md "Accounts"; the rows are "The accounts table".
//
// Everything outside runs through what createAccounts is given, so the tests and the
// local stand-in never send mail or call out:
//
//   store            accounts-store.mjs (memory or DynamoDB)
//   sendMail({ to, subject, text, html })                    the sign-in mail (SES)
//   turnstile(token, ip) -> "pass" | "fail"                  Cloudflare's check; throws
//                                                            when it could not be asked
//   turnstileMode    "observe" (log the answer, refuse nothing) or "enforce"
//   newsletter       { subscribe(email) -> { created }, unsubscribe(email), remove(email) }
//                    (Buttondown; `created` false when the address was on the list already)
//   places(q, count) -> [{ name, region, country, lat, lon }] (Open-Meteo's geocoding)
//   names            backend/pitch-server/names.mjs's check over the engine's words
//   cookie           { name, secure }: "__Host-tw_session" and Secure on https, the
//                    stand-in's "tw_session" without Secure on http://127.0.0.1
//   signinOrigin     where the mailed link points: https://play.throwingwood.com
//   cardKey() -> string | null   the key player cards are signed with (the pitches
//                    stack's throwing-wood/card-key, cached), or null: no cards made
//   pitches          the pitches table's store (core.mjs's), for a pitch's `open` item
//                    (its maker's commitment) and state (its level); social.mjs
//   badges           badges.mjs's createBadges, or null: account/badges and
//                    account/claim answer 503 badges-off, and cards carry no badges
//
// Codes, tokens and addresses are kept only as hashes where they are keys; nothing here
// logs an address, a token, a code or an account id. The `product` lines it writes
// (account-start, account-verify, account-delete) carry only how it went.

import { closed, closeGate, openGate } from "./social-writes.mjs";
import {
  createHash,
  createHmac,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from "node:crypto";
import { ApiError, asciiJson, isObject } from "./checks.mjs";
import { CARD, CARD_CHANNELS, signCard } from "../pitch-server/card.mjs";
import { SOCIAL_LIMITS, createSocial, socialRoute } from "./social.mjs";
import { signinMail } from "./signin-mail.mjs";
import {
  TAG_ALPHABET,
  TAG_LENGTH,
  createTags,
  newTag,
  playerTarget,
} from "./tags.mjs";
import { TYPED_LIMITS, createTypedNames } from "./typed-names.mjs";
import { createSheets } from "./sheets.mjs";
import { createEmotes, withCardBits } from "./emotes.mjs";

// The sign-in mail (signin-mail.mjs), exported here as before.
export { signinMail };

// The build channel a request's app says it is (API.md "Badges", the Tester badge, and
// "Chips", the beta bonus): `x-throwing-wood-channel`, one the api knows
// ("testflight"), or null. A browser (it sends Origin) is never a test build. A claim,
// not a proof.
export function buildChannel(req) {
  const channel = req?.headers?.["x-throwing-wood-channel"];
  if (typeof channel !== "string") return null;
  if (typeof req.headers?.origin === "string" && req.headers.origin !== "")
    return null;
  const said = channel.trim().toLowerCase();
  return CARD_CHANNELS.includes(said) ? said : null;
}
export const isBetaBuild = (req) =>
  ["testflight", "play-beta"].includes(buildChannel(req));

export const ACCOUNT_LIMITS = Object.freeze({
  bodyBytes: 4 * 1024, // a whole request body to an account route
  loginTtl: 15 * 60, // seconds a sign-in link and its code are good for
  codeTries: 5, // wrong codes that end a login
  sessionIdle: 14 * 24 * 3600, // a session lasts this long from its last use
  sessionMax: 90 * 24 * 3600, // and never longer than this from its making
  sessionTouch: 3600, // its last use is written at most this often
  linksPerAddressHour: 5, // sign-in mails to one address an hour
  linksPerNetworkHour: 20, // sign-in mails asked for from one network an hour
  mailsPerDay: 2000, // sign-in mails a UTC day, every address together
  verifiesPerNetworkHour: 60, // links and codes tried from one network an hour
  placesPerNetworkHour: 120, // city searches from one network an hour
  changesPerAccountHour: 60, // card and newsletter changes to one account an hour
  // a typed name for the card at most this often a day (API.md "Typed names")
  renamesPerAccountDay: TYPED_LIMITS.renamesPerAccountDay,
  cardTokensPerAccountHour: 120, // player cards made for one account an hour
  // signing in a TV (API.md "Signing in a TV")
  deviceTtl: 10 * 60, // seconds a TV's code is good for
  devicePollSeconds: 5, // how often the TV asks whether it was confirmed
  devicesPerNetworkHour: 10, // TV codes asked for from one network an hour
  deviceConfirmsPerAccountHour: 10, // TV codes one account confirms (or tries) an hour
  devicePollsPerNetworkHour: 1500, // TV asks from one network an hour (two TVs at 5 s)
  placesMax: 8, // cities a search answers
  sheetsPerAccountHour: 120, // score sheets one account reads an hour (account/sheet)
  newsPerAccountHour: 120, // account/news reads and seens one account makes an hour
});

// The nine scene kings: the engine's scene catalogue (core/scenes, its `id`s; held to
// the vendored engine by tests/api/accounts.test.mjs). day is Park, night Camping, neon
// Techno.
export const KINGS = Object.freeze([
  "day",
  "beach",
  "night",
  "tournament",
  "court",
  "snow",
  "bw",
  "neon",
  "mars",
]);

// The avatars a card may show (Throwing Wood 2.1.2; Jamie, 2026-12-09: any of the 28):
// engine renders shipped as static files, `<scene>-<piece>` with an optional `-b`, exactly
// public/art/manifest.json's `avatars[].id` (held to it by tests/api/accounts.test.mjs).
// Never free text, an upload or a URL.
export const AVATARS = Object.freeze(
  KINGS.flatMap((scene) => [
    `${scene}-king`,
    `${scene}-kubb`,
    ...(scene === "neon" ? ["neon-kubb-b"] : []),
    `${scene}-baton`,
  ]),
);
// A card's `king`: one of the 28 avatars, or, as a card saved before them still says, a
// scene id alone (its king: "mars" is "mars-king").
export const cardKing = (v) =>
  typeof v === "string" && (AVATARS.includes(v) || KINGS.includes(v));

// The routes, by path below /api, and the methods each takes.
export const ACCOUNT_ROUTES = Object.freeze({
  "/account/start": ["POST"],
  "/account/link": ["GET"],
  "/account/verify": ["POST"],
  "/account": ["GET", "DELETE"],
  "/account/card": ["PUT"],
  "/account/card-token": ["POST"],
  "/account/newsletter": ["PUT"],
  "/account/signout": ["POST"],
  "/account/tv": ["POST"],
  "/account/tv/confirm": ["POST"],
  "/account/tv/poll": ["POST"],
  "/account/export": ["GET"],
  "/account/badges": ["GET"],
  "/account/chips": ["GET"],
  "/account/news": ["GET"],
  "/account/news/seen": ["POST"],
  "/account/emotes": ["GET"],
  "/account/emotes/buy": ["POST"],
  "/account/emotes/fav": ["PUT"],
  "/account/claim": ["POST"],
  "/account/sheet": ["GET"],
  "/places": ["GET"],
});

// Every account call (ACCOUNT_ROUTES, and social.mjs's places, near me, watch list and
// devices): its name in the request log, never a pitch code, and the methods it takes;
// null when the path is none of them.
export function accountRoute(path) {
  if (Object.hasOwn(ACCOUNT_ROUTES, path))
    return { name: path.slice(1), methods: ACCOUNT_ROUTES[path] };
  return socialRoute(path);
}

const EMAIL_MAX = 254;
// one plain address: printable ASCII with no space, quote, comma, angle bracket or
// backslash (nothing that could read as a second address or a header), one @, a dot in
// the domain
const EMAIL =
  /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+$/;
const CODE = /^[0-9]{6}$/;
const TOKEN = /^[A-Za-z0-9_-]{43}$/; // 32 random bytes, base64url
const ID = /^[A-Za-z0-9_-]{16}$/; // 12 random bytes, base64url

// A TV's code (API.md "Signing in a TV"): a tag's 8 characters, typed or scanned with
// spaces, dashes, a "#" or in lower case; null when it is not one.
export function deviceCode(text) {
  if (typeof text !== "string" || text.length > 20) return null;
  const c = text.replace(/[\s#-]/g, "").toUpperCase();
  return c.length === TAG_LENGTH &&
    [...c].every((ch) => TAG_ALPHABET.includes(ch))
    ? c
    : null;
}

export const hash = (kind, value) =>
  createHash("sha256").update(`${kind}:${value}`).digest("hex");

// Two hex hashes, compared in constant time.
export function sameHash(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length)
    return false;
  return timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

// An address as it is kept and compared: trimmed, lower case. Null when it is not one.
export function emailOf(x) {
  if (typeof x !== "string") return null;
  const e = x.trim().toLowerCase();
  return e.length <= EMAIL_MAX && EMAIL.test(e) ? e : null;
}

// The network a request came from, for the per-network limits: an IPv4 address's /24,
// an IPv6 address's /64. Null when there is none.
export function networkOf(ip) {
  if (typeof ip !== "string" || !ip) return null;
  let a = ip.trim().replace(/^\[|\]$/g, "");
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(a);
  if (mapped) a = mapped[1];
  if (/^\d+\.\d+\.\d+\.\d+$/.test(a)) return a.split(".").slice(0, 3).join(".");
  if (!a.includes(":")) return null;
  const [head, tail = ""] = a.split("::");
  const h = head ? head.split(":") : [];
  const t = a.includes("::") && tail ? tail.split(":") : [];
  const groups = a.includes("::")
    ? [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill("0"), ...t]
    : h;
  return groups
    .slice(0, 4)
    .map((g) => g.toLowerCase().replace(/^0+(?=.)/, ""))
    .join(":");
}

// Coordinates to 0.1 degree (about 10 km): enough for "near me", not enough to find
// anyone.
export const round1 = (x) => Math.round(x * 10) / 10;

const text = (x, max, min = 0) =>
  typeof x === "string" &&
  [...x].length >= min &&
  [...x].length <= max &&
  !/[\u0000-\u001f\u007f]/.test(x);

// A city as the api answers it, or null when `c` is not one.
export function cityOf(c) {
  if (!isObject(c)) return null;
  const { name, region = "", country, lat, lon } = c;
  if (!text(name, 80, 1) || !text(region, 80) || !text(country, 60, 1))
    return null;
  if (typeof lat !== "number" || typeof lon !== "number") return null;
  if (!(Math.abs(lat) <= 90) || !(Math.abs(lon) <= 180)) return null;
  return { name, region, country, lat: round1(lat), lon: round1(lon) };
}

const sameCity = (a, b) =>
  a.name === b.name &&
  a.region === b.region &&
  a.country === b.country &&
  a.lat === b.lat &&
  a.lon === b.lon;

const fail = (code, message) => {
  throw new ApiError(code, message);
};

// The session slots (API.md "The session"), each one sign-in at a time: the phone's or
// browser's, the Apple TV's and Kubb: Pitchside's. A session row says which.
export const SLOTS = Object.freeze(["primary", "tv", "pitchside"]);
const slotOf = (row) =>
  row.pitchside ? "pitchside" : row.tv ? "tv" : "primary";

export function createAccounts({
  store,
  sendMail,
  turnstile = null,
  turnstileMode = "observe",
  newsletter = null,
  places,
  names,
  cookie = { name: "__Host-tw_session", secure: true },
  signinOrigin = "https://play.throwingwood.com",
  cardKey = async () => null,
  // who is on each pitch now (pitch-list.mjs liveReader), or null: no live read
  live = null,
  pitches = null,
  badges = null,
  // typed names (typed-names.mjs): { judge, on }, or null: only made names
  typedNames = null,
  // a game's score sheet (sheets.mjs): { readGame, renderSheet, engines }; without
  // them a sheet that has to be made answers 503 unavailable
  sheets = null,
  // emotes (emotes.mjs, API.md "Emotes"): createEmotes's options (the tests' `chipsOn`);
  // emotes are open wherever chips are (badges with chips)
  emotes: emoteOptions = {},
  limits = ACCOUNT_LIMITS,
  socialLimits = SOCIAL_LIMITS,
  now = Date.now,
  random = (n) => randomBytes(n),
  code6 = () => String(randomInt(0, 1_000_000)).padStart(6, "0"),
  log = () => {},
  did = () => {},
}) {
  if (!["observe", "enforce"].includes(turnstileMode))
    throw new Error("TURNSTILE_MODE is observe or enforce");
  const seconds = () => Math.floor(now() / 1000);
  const failed = (where, error) =>
    log({
      event: "error",
      error: where,
      name: error?.name,
      message: error?.message,
    });
  // tags (tags.mjs, API.md "Tags"): an account's, a lasting pitch's, a kept game's
  const tags = createTags({ store, now });
  // emotes (emotes.mjs, API.md "Emotes"): bought with chips, so only where chips are
  const emotes = badges?.chips
    ? createEmotes({ store, now, log, did, ...emoteOptions })
    : null;

  // ---------- limits ----------

  // One more on an hour's (or a day's) counter for `what` of `key` (a hash, never the
  // thing itself); over the cap: 429 slow-down. A counter that cannot be written lets
  // the request in: the other limits still hold.
  async function within(what, key, cap, span = 3600) {
    if (key == null) return;
    const t = seconds();
    const window = Math.floor(t / span);
    let ok = true;
    try {
      ok = await store.count(
        `limit#${what}#${key}`,
        String(window),
        cap,
        (window + 1) * span + 3600,
      );
    } catch (error) {
      failed(`${what} limit`, error);
    }
    if (!ok)
      fail("slow-down", "That is a lot of tries. Wait a while and try again.");
  }
  const netKey = (req) => {
    const n = networkOf(req.ip);
    return n ? hash("net", n) : null;
  };

  // ---------- sessions ----------

  function readCookie(req) {
    const header = req.headers.cookie;
    if (typeof header !== "string") return null;
    for (const part of header.split(";")) {
      const at = part.indexOf("=");
      if (at < 0) continue;
      if (part.slice(0, at).trim() !== cookie.name) continue;
      const value = part.slice(at + 1).trim();
      const dot = value.indexOf(".");
      const id = value.slice(0, dot);
      const token = value.slice(dot + 1);
      if (dot > 0 && ID.test(id) && TOKEN.test(token)) return { id, token };
    }
    return null;
  }

  const cookieLine = (value, maxAge) =>
    [
      `${cookie.name}=${value}`,
      "Path=/",
      "HttpOnly",
      "SameSite=Lax",
      `Max-Age=${maxAge}`,
      ...(cookie.secure ? ["Secure"] : []),
    ].join("; ");
  const clearCookie = () => ({ "set-cookie": cookieLine("", 0) });

  // Older sessions are valid until the first replacement of their class.
  // An unpublished new session is never valid, even if its write was interrupted.
  function activeSession(row, active) {
    const current = active?.[slotOf(row)];
    return current === undefined ? !row.slotted : current === row.sk;
  }

  // The session a request carries, refreshed when its last use is an hour old, or null.
  // The refresh writes only over a row still there, so a session that SIGN OUT
  // EVERYWHERE, a sign-out or a deleted account took away between the read and the
  // write stays gone, and the request is signed out (Codex on #306).
  //
  // The session, the account's active sessions and its closed flag are read side by
  // side (one round trip, not three; web 3.1.7), and signedIn reads the account with
  // them: reads only, judged in the same order as before.
  async function sessionOf(req, deleting = false, also = null) {
    const c = readCookie(req);
    if (!c) return null;
    const pk = `acct#${c.id}`;
    const sk = `session#${hash("session", c.token)}`;
    const [s, active, gone] = await Promise.all([
      store.get(pk, sk),
      store.get(pk, "active"),
      deleting ? false : closed(store, c.id),
      also?.(c.id),
    ]);
    if (!s || !activeSession(s, active)) return null;
    if (!deleting && gone) return null;
    const t = seconds();
    if (t >= s.made + limits.sessionMax) return null;
    if (
      t - s.used >= limits.sessionTouch &&
      !(await store.put(
        {
          ...s,
          used: t,
          exp: Math.min(t + limits.sessionIdle, s.made + limits.sessionMax),
        },
        { ifPresent: true },
      ))
    )
      return null;
    return { id: c.id, sk };
  }

  async function signedIn(req, deleting = false) {
    let read = null;
    const s = await sessionOf(req, deleting, (id) => {
      read = accountOf(id);
      return read.catch(() => null);
    });
    if (!s)
      throw new ApiError("signed-out", "Sign in first.", 401, clearCookie());
    const acct = await read;
    if (!acct)
      throw new ApiError("signed-out", "Sign in first.", 401, clearCookie());
    if (!deleting)
      await Promise.all([noteChannel(req, s.id), noteZone(req, s.id)]);
    return { ...s, acct };
  }

  // The player's time zone (API.md "Chips"): every client sends its IANA zone as
  // `x-throwing-wood-tz` on its signed-in calls, sending a match included, so a day's
  // paid matches end at the player's own midnight. A failure is logged, never refused.
  async function noteZone(req, id) {
    const zone = req.headers?.["x-throwing-wood-tz"];
    if (!badges?.chips || typeof zone !== "string") return;
    try {
      await badges.chips.noteZone(id, zone.trim());
    } catch (error) {
      failed("zone", error);
    }
  }

  // The app's build channel (API.md "Badges", the Tester badge): an app from TestFlight
  // sends `x-throwing-wood-channel: testflight` on its signed-in calls (sending a match included), kept once. A
  // browser (it sends Origin) is never a test build. A claim, not a proof.
  async function noteChannel(req, id) {
    const channel = req.headers?.["x-throwing-wood-channel"];
    if (!badges || typeof channel !== "string") return;
    if (typeof req.headers?.origin === "string" && req.headers.origin !== "")
      return;
    try {
      await badges.noteChannel(id, channel.trim().toLowerCase());
    } catch (error) {
      failed("channel", error);
    }
  }

  // One sign-in at a time (the owner, 2026-12-10, "D2"): a new session ends every other
  // session of the account, so signing in on one device signs the others out. An Apple
  // TV's (signed in from a phone, `tv`) is apart: it ends only an earlier TV's, and a
  // phone's or browser's sign-in leaves it. So is Kubb: Pitchside's (`pitchside`, a
  // verify that says `app: "pitchside"`; Jamie, 2026-12-12): it ends only an earlier
  // Pitchside sign-in, and the others leave it.
  async function newSession(id, { tv = false, pitchside = false } = {}) {
    const token = random(32).toString("base64url");
    const t = seconds();
    const sk = `session#${hash("session", token)}`;
    const row = {
      pk: `acct#${id}`,
      sk,
      made: t,
      used: t,
      exp: t + limits.sessionIdle,
      ...(tv ? { tv: true } : {}),
      ...(pitchside ? { pitchside: true } : {}),
    };
    // Publish the session and its slot together. Only the active slot can
    // authenticate. Cleanup removes the predecessor seen before publication.
    const slot = tv ? "tv" : pitchside ? "pitchside" : "primary";
    const old = await store.get(row.pk, "active");
    if (
      !(await store.atomic([
        openGate(id),
        { put: { ...row, slotted: true } },
        { pk: row.pk, sk: "active", set: { [slot]: sk } },
      ]))
    )
      throw new ApiError("signed-out", "Sign in first.", 401);
    if (old?.[slot]) {
      try {
        await store.del(row.pk, old[slot]);
      } catch (error) {
        failed("session cleanup", error); // already invalid, expires by TTL
      }
    }
    return { "set-cookie": cookieLine(`${id}.${token}`, limits.sessionMax) };
  }

  // ---------- the account ----------

  // The account as the api answers it, from its email and card rows, or null.
  async function accountOf(id) {
    const [mail, card, tagRow] = await Promise.all([
      store.get(`acct#${id}`, "email"),
      store.get(`acct#${id}`, "card"),
      store.get(`acct#${id}`, "tag"),
    ]);
    if (!mail) return null;
    return {
      id,
      // the account's tag (API.md "Tags"): null only for an account the backfill has
      // not reached yet
      tag: tagRow?.tag ?? null,
      email: mail.email,
      newsletter: mail.newsletter === true,
      card: card ? { name: card.name, king: card.king, city: card.city } : null,
      created: mail.created,
      // kept beside it, never answered
      _listed: mail.listed === true,
    };
  }
  const answer = ({ _listed, ...account }) => ({ account });

  // The account an address signs in to, made the first time.
  async function accountFor(email) {
    const eh = hash("email", email);
    const had = await store.get(`email#${eh}`, "acct");
    if (had) {
      if (!(await closed(store, had.id))) return { id: had.id, made: false };
      // Verification consumed the sign-in token. A previous DELETE already
      // closed this account. Finish it even when the original cookie expired.
      const old = await accountOf(had.id);
      if (!old || old.email !== email)
        throw new Error("account changed during sign-in");
      await finishRemoval(had.id, old);
    }
    const id = random(12).toString("base64url");
    // the address row first, so two sign-ins at once make one account
    if (
      !(await store.put(
        { pk: `email#${eh}`, sk: "acct", id },
        { ifAbsent: true },
      ))
    ) {
      const won = await store.get(`email#${eh}`, "acct");
      if (!won) throw new Error("the account row went missing");
      return { id: won.id, made: false };
    }
    await store.put({
      pk: `acct#${id}`,
      sk: "email",
      email,
      newsletter: false,
      listed: false,
      created: now(),
    });
    // its tag, at its making; one that fails is given by the backfill (API.md "Tags")
    try {
      await tags.assign(playerTarget(id));
    } catch (error) {
      failed("tag", error);
    }
    return { id, made: true };
  }

  // `listed` marks an address this account put on the list, so deleting the account
  // takes it off; one that was there already (the website's own form) is not the
  // account's to remove (Codex on #306). Once set it stays through off and on again.
  async function setNewsletter(id, on, created = false) {
    const row = await store.get(`acct#${id}`, "email");
    if (!row) return;
    await store.put(
      {
        ...row,
        newsletter: on,
        ...(on && created ? { listed: true } : {}),
      },
      { guard: openGate(id), ifPresent: true },
    );
  }

  // A city the search gives (the same name, region, country and rounded point), so
  // nothing typed reaches another player. A search that does not answer is 503.
  async function searched(city) {
    let found;
    try {
      found = (await places(city.name, 20)).map(cityOf).filter(Boolean);
    } catch (error) {
      failed("places", error);
      throw new ApiError(
        "unavailable",
        "The city could not be checked. Try again later.",
      );
    }
    return found.some((c) => sameCity(c, city));
  }

  // A name a person sent (API.md "Typed names"): a name the game makes (`made`) as it
  // is; a typed one, from a signed-in account, judged by typed-names.mjs and kept in its
  // clean form. Refused: 400 bad-name with `why`, `suggestions` and `picker`.
  const typed = typedNames
    ? createTypedNames({ store, now, log, ...typedNames })
    : null;
  async function nameOf(kind, text, id, made) {
    if (typeof text === "string" && made(text)) return text;
    if (!typed || typeof text !== "string" || id == null)
      fail("bad-name", "That is not a name the game makes.");
    const r = await typed.check(kind, text, {
      within: (what, cap, span) => within(what, hash("acct", id), cap, span),
    });
    if (r.ok) return r.text;
    throw new ApiError(
      "bad-name",
      r.message,
      400,
      {},
      { why: r.why, suggestions: r.suggestions, picker: r.picker },
    );
  }

  // pitch places, near me, the watch list and devices (social.mjs)
  const social = createSocial({
    store,
    pitches,
    names,
    scenes: KINGS,
    limits: socialLimits,
    ...(live ? { live } : {}),
    now,
    did,
    made: async (id) => {
      if (!badges) return;
      try {
        await badges.settle(id);
      } catch (error) {
        failed("badges settle", error);
      }
    },
    kit: {
      signedIn,
      within,
      netKey,
      searched,
      cityOf,
      hash,
      tags,
      failed,
      nameOf,
      changesPerHour: limits.changesPerAccountHour,
    },
  });

  // a game's score sheet (sheets.mjs, API.md "A game's score sheet")
  const sheeter = createSheets({
    store,
    tags,
    pitches,
    readGame: sheets?.readGame ?? null,
    renderSheet: sheets?.renderSheet ?? null,
    engines: sheets?.engines ?? [],
    now,
    failed,
  });

  async function sheetRoute(req) {
    const { id } = await signedIn(req);
    await within("sheet", hash("acct", id), limits.sheetsPerAccountHour);
    return json(200, await sheeter.sheet(id, req.query.get("game")));
  }

  // ---------- the routes ----------

  async function start(req, msg) {
    const email = emailOf(msg.email);
    if (!email) fail("bad-email", "That is not an email address.");
    // No age question (Jamie, 2026-12-11: the 13+ box came only with kid mode, gone since
    // 12-09): an `over13` older clients still send (App Store 3.0.0) is ignored.
    // Turnstile first, so a bot's tries spend no one's limits. It is the website's alone
    // (Jamie, 2026-12-09: "We don't need bot check for iPhone sign in. Only web."): a
    // browser always sends Origin with a POST, the apps send none, so a request without
    // one is an app's, logged as `app` and never refused for want of a token. Its
    // limits below are its guard (API.md "Signing in").
    const fromBrowser =
      typeof req.headers?.origin === "string" && req.headers.origin !== "";
    let checked = fromBrowser ? "missing" : "app";
    if (
      fromBrowser &&
      typeof msg.turnstile === "string" &&
      msg.turnstile &&
      msg.turnstile.length <= 4096
    ) {
      try {
        checked = turnstile
          ? await turnstile(msg.turnstile, req.ip ?? null)
          : "error";
      } catch (error) {
        failed("turnstile", error);
        checked = "error";
      }
    }
    if (turnstileMode === "enforce" && fromBrowser && checked !== "pass") {
      did("account-start", { turnstile: checked, outcome: "turnstile" });
      fail("turnstile", "The check did not pass. Try again.");
    }
    const eh = hash("email", email);
    try {
      await within("start-net", netKey(req), limits.linksPerNetworkHour);
      await within("start-email", eh, limits.linksPerAddressHour);
      await within("mail", "day", limits.mailsPerDay, 24 * 3600);
    } catch (error) {
      if (error instanceof ApiError)
        did("account-start", { turnstile: checked, outcome: error.code });
      throw error;
    }
    const token = random(32).toString("base64url");
    const code = code6();
    const th = hash("token", token);
    const exp = seconds() + limits.loginTtl;
    // one login an address at a time: a new one replaces the last, and the last link's
    // token row then points at a login that is not its own
    await store.put({
      pk: `login#${eh}`,
      sk: "link",
      email,
      th,
      ch: hash("code", `${th}:${code}`),
      newsletter: msg.newsletter === true,
      tries: 0,
      exp,
    });
    await store.put({ pk: `login#${th}`, sk: "token", eh, exp });
    const mail = signinMail({
      link: `${signinOrigin}/signin/#t=${token}`,
      code,
    });
    try {
      await sendMail({ to: email, ...mail });
    } catch (error) {
      failed("signin mail", error);
      did("account-start", { turnstile: checked, outcome: "failed" });
      throw new ApiError(
        "unavailable",
        "The mail could not be sent. Try again later.",
      );
    }
    did("account-start", { turnstile: checked, outcome: "sent" });
    return json(202, { sent: true });
  }

  // The login a link's token belongs to, while it is the address's latest and alive.
  async function loginOfToken(token) {
    if (typeof token !== "string" || !TOKEN.test(token)) return null;
    const th = hash("token", token);
    const pointer = await store.get(`login#${th}`, "token");
    if (!pointer) return null;
    const login = await store.get(`login#${pointer.eh}`, "link");
    if (!login || !sameHash(login.th, th)) return null;
    return { login, eh: pointer.eh, th };
  }

  async function link(req) {
    await within("verify-net", netKey(req), limits.verifiesPerNetworkHour);
    const found = await loginOfToken(req.query.get("t"));
    if (!found)
      fail("expired", "That sign-in link has expired. Ask for a new one.");
    return json(200, { email: found.login.email });
  }

  async function verify(req, msg) {
    // the app a session is for (API.md "The session"): none, or Kubb: Pitchside's own
    // slot. Checked before anything is tried or spent.
    if (msg.app !== undefined && msg.app !== "pitchside")
      fail("bad-message", '`app` is "pitchside" or left out.');
    await within("verify-net", netKey(req), limits.verifiesPerNetworkHour);
    const via = msg.token !== undefined ? "link" : "code";
    const said = (outcome, extra = {}) =>
      did("account-verify", { via, outcome, ...extra });
    let eh, login;
    if (via === "link") {
      const found = await loginOfToken(msg.token);
      if (!found) {
        said("expired");
        fail("expired", "That sign-in link has expired. Ask for a new one.");
      }
      ({ eh, login } = found);
    } else {
      const email = emailOf(msg.email);
      if (!email) fail("bad-email", "That is not an email address.");
      if (typeof msg.code !== "string" || !CODE.test(msg.code)) {
        said("bad-code");
        fail("bad-code", "That code is not right.");
      }
      eh = hash("email", email);
      login = await store.get(`login#${eh}`, "link");
      if (!login || (login.tries ?? 0) >= limits.codeTries) {
        said("expired");
        fail("expired", "That code has expired. Ask for a new one.");
      }
      if (!sameHash(login.ch, hash("code", `${login.th}:${msg.code}`))) {
        const tries = await store.addTry(
          `login#${eh}`,
          "link",
          limits.codeTries,
        );
        if (tries === null || tries >= limits.codeTries) {
          // five wrong: the login is over, the link with it
          await store.del(`login#${eh}`, "link");
          await store.del(`login#${login.th}`, "token");
          said("killed");
        } else said("bad-code");
        fail("bad-code", "That code is not right.");
      }
    }
    // once: of two tries at the same moment, one signs in
    const taken = await store.take(`login#${eh}`, "link");
    if (!taken || !sameHash(taken.th, login.th)) {
      said("expired");
      fail("expired", "That sign-in has been used. Ask for a new one.");
    }
    await store.del(`login#${taken.th}`, "token");
    const { id, made } = await accountFor(taken.email);
    let acct = await accountOf(id);
    // the newsletter only now, so nobody can sign up an address that is not theirs
    if (taken.newsletter === true && !acct.newsletter && newsletter) {
      try {
        const sub = await newsletter.subscribe(taken.email);
        await setNewsletter(id, true, sub?.created === true);
        acct = await accountOf(id);
      } catch (error) {
        failed("newsletter", error);
      }
    }
    // a new account may take a place in a first-N line (API.md "Badges")
    if (made && badges) {
      try {
        await badges.settle(id);
      } catch (error) {
        failed("badges settle", error);
      }
    }
    const headers = await newSession(id, {
      pitchside: msg.app === "pitchside",
    });
    said("ok", { created: made });
    // `made`: this sign-in made the account (its first), for the clients' anonymous
    // account_created count; a key the 2.0 apps never read
    return withHeaders(json(200, { ...answer(acct), made }), headers);
  }

  // ---------- signing in a TV (API.md "Signing in a TV") ----------

  // The TV asks for a code (no session: a TV has no keyboard for mail). It shows the code
  // and a QR code of play.throwingwood.com/tv/#<code>; a signed-in phone confirms it; the
  // TV, polling with the secret only it holds, then takes a session of its own.
  async function deviceStart(req) {
    await within("device-net", netKey(req), limits.devicesPerNetworkHour);
    const code = newTag().slice(1);
    const poll = random(32).toString("base64url");
    const exp = seconds() + limits.deviceTtl;
    await store.put({
      pk: `device#${hash("device", code)}`,
      sk: "pair",
      ph: hash("poll", poll),
      exp,
    });
    did("account-device", { step: "start", outcome: "ok" });
    return json(201, {
      code,
      poll,
      expires: exp * 1000,
      every: limits.devicePollSeconds,
    });
  }

  // The phone, signed in, confirms the code its TV shows: the TV is then signed in as
  // this account. Only a code still waiting; one account tries at most ten an hour.
  async function deviceConfirm(req, msg) {
    const { id } = await signedIn(req);
    await within(
      "device-confirm",
      hash("acct", id),
      limits.deviceConfirmsPerAccountHour,
    );
    const code = deviceCode(msg.code);
    const pk = code ? `device#${hash("device", code)}` : null;
    const pair = pk ? await store.get(pk, "pair") : null;
    if (!pair || pair.acct) {
      did("account-device", { step: "confirm", outcome: "expired" });
      fail("expired", "That TV code has run out. Start again on the TV.");
    }
    if (
      !(await store.edit(
        pk,
        "pair",
        { set: { acct: id } },
        {
          ifPresent: true,
          equals: { ph: pair.ph },
          missing: ["acct"],
        },
      ))
    ) {
      did("account-device", { step: "confirm", outcome: "expired" });
      fail("expired", "That TV code has run out. Start again on the TV.");
    }
    did("account-device", { step: "confirm", outcome: "ok" });
    return json(200, { confirmed: true });
  }

  // The TV asks, with its code and secret: still waiting, or (once) its session.
  async function devicePoll(req, msg) {
    await within("device-poll", netKey(req), limits.devicePollsPerNetworkHour);
    const code = deviceCode(msg.code);
    const poll =
      typeof msg.poll === "string" && TOKEN.test(msg.poll) ? msg.poll : null;
    const pk = code && poll ? `device#${hash("device", code)}` : null;
    const pair = pk ? await store.get(pk, "pair") : null;
    if (!pair || !sameHash(pair.ph, hash("poll", poll)))
      fail("expired", "That TV code has run out. Start again on the TV.");
    if (!pair.acct) return json(200, { waiting: true });
    // once: of two polls at the same moment, one signs in
    const taken = await store.take(pk, "pair");
    if (!taken?.acct || !sameHash(taken.ph, pair.ph))
      fail("expired", "That TV code has run out. Start again on the TV.");
    const acct = await accountOf(taken.acct);
    if (!acct)
      fail("expired", "That TV code has run out. Start again on the TV.");
    const headers = await newSession(taken.acct, { tv: true });
    did("account-device", { step: "signed-in", outcome: "ok" });
    return withHeaders(json(200, { ...answer(acct), made: false }), headers);
  }

  async function get(req) {
    const { id, acct } = await signedIn(req);
    const out = answer(acct);
    // the player's three most used emotes, for their own profile (API.md "Emotes")
    if (emotes) out.account.emotes = await emotes.top(`acct#${id}`);
    return json(200, out);
  }

  async function card(req, msg) {
    const { id, acct } = await signedIn(req);
    await within("change", hash("acct", id), limits.changesPerAccountHour);
    if (!cardKing(msg.king))
      fail("bad-king", "That is not one of the avatars.");
    // the city is optional (Throwing Wood 2.1.2, the profile's "city optional"): left
    // out, null or "" saves a card without one, and so without a country or a point
    const none = msg.city === undefined || msg.city === null || msg.city === "";
    const city = none ? null : cityOf(msg.city);
    if (!none && !city) fail("bad-city", "Pick a city from the search.");
    if (city && !(await searched(city)))
      fail("bad-city", "Pick a city from the search.");
    // the name last, once the rest is fine: a typed one may ask Claude Haiku
    const made = (t) => names.valid("player", t);
    const name = await nameOf("player", msg.name, id, made);
    // a typed name that is new to the card counts against the day's renames
    if (!made(name) && acct.card?.name !== name)
      await within(
        "rename",
        hash("acct", id),
        limits.renamesPerAccountDay,
        24 * 3600,
      );
    if (
      !(await store.put(
        {
          pk: `acct#${id}`,
          sk: "card",
          name,
          king: msg.king,
          city,
          country: city ? city.country : null,
          point: city ? [city.lat, city.lon] : null,
          changed: now(),
        },
        { guard: openGate(id) },
      ))
    )
      throw new ApiError("signed-out", "Sign in first.", 401);
    return json(200, answer(await accountOf(id)));
  }

  // A player card for the pitch (PROTOCOL.md section 3b, API.md "The card token"): the
  // account's card signed with the key the pitch server shares, good for CARD.ttl. The
  // pitch shows its name, king and country; the account id in it reaches only the pitch.
  async function cardToken(req) {
    const { id, acct } = await signedIn(req);
    if (!acct.card) fail("no-card", "Make your player card first.");
    await within(
      "card-token",
      hash("acct", id),
      limits.cardTokensPerAccountHour,
    );
    let key = null;
    try {
      key = await cardKey();
    } catch (error) {
      failed("card key", error);
    }
    if (!key)
      throw new ApiError(
        "unavailable",
        "Player cards cannot be made now. Try again later.",
      );
    const iat = seconds();
    const exp = iat + CARD.ttl;
    const { name, king, city } = acct.card;
    // the king's adornment and the badges' counts (API.md "Badges"), for the others on
    // the pitch to tell what is new for this player at a match's end
    let shown = null;
    if (badges) {
      try {
        shown = await badges.cardBadges(id);
      } catch (error) {
        failed("card badges", error);
      }
    }
    // the pitches the player plays on most, by name (social.mjs playedMost): a card
    // that cannot read them goes without
    let pitchNames = [];
    try {
      pitchNames = await social.playedMost(id);
    } catch (error) {
      failed("card pitches", error);
    }
    // the emotes the player owns (API.md "Emotes"), the free eight included: a card
    // that cannot read them goes with the free eight
    let owned = null;
    if (emotes) {
      try {
        owned = await emotes.cardBits(id);
      } catch (error) {
        failed("card emotes", error);
        owned = emotes.freeBits;
      }
    }
    const signed = signCard(
      {
        acct: id,
        name,
        king,
        // a card without a city carries neither country nor city
        ...(city
          ? {
              country: city.country,
              city: { name: city.name, region: city.region },
            }
          : {}),
        ...(shown ? { adorn: shown.adorn, b: shown.b } : {}),
        ...(pitchNames.length ? { p: pitchNames } : {}),
        // the player's tag (API.md "Tags")
        ...(acct.tag ? { t: acct.tag } : {}),
        ...(owned ? { e: owned } : {}),
        // the build the card is made for (card.mjs `ch`): the pitch says which seats
        // played from TestFlight in its keep push, for the beta bonus (API.md "Chips")
        ...(buildChannel(req) ? { ch: buildChannel(req) } : {}),
        iat,
        exp,
      },
      key,
      (k, text) => createHmac("sha256", k).update(text).digest(),
    );
    // signCard keeps only the fields it knows: `e` is added after it
    const card = owned ? withCardBits(signed, owned, key) : signed;
    return json(200, { card, expires: exp * 1000 });
  }

  async function placesRoute(req) {
    await within("places-net", netKey(req), limits.placesPerNetworkHour);
    const q = (req.query.get("q") ?? "").trim();
    if (!text(q, 60, 2)) return json(200, { places: [] });
    let found;
    try {
      found = await places(q, limits.placesMax);
    } catch (error) {
      failed("places", error);
      throw new ApiError(
        "unavailable",
        "The search could not be made. Try again later.",
      );
    }
    const out = [];
    for (const c of found.map(cityOf).filter(Boolean))
      if (!out.some((x) => sameCity(x, c))) out.push(c);
    return json(200, { places: out.slice(0, limits.placesMax) });
  }

  async function setNews(req, msg) {
    const { id, acct } = await signedIn(req);
    if (typeof msg.on !== "boolean")
      fail("bad-message", "`on` must be true or false.");
    await within("change", hash("acct", id), limits.changesPerAccountHour);
    if (msg.on !== acct.newsletter) {
      if (!newsletter)
        throw new ApiError(
          "unavailable",
          "The newsletter cannot be changed now.",
        );
      let created = false;
      try {
        if (msg.on)
          created = (await newsletter.subscribe(acct.email))?.created === true;
        else await newsletter.unsubscribe(acct.email);
      } catch (error) {
        failed("newsletter", error);
        throw new ApiError(
          "unavailable",
          "The newsletter cannot be changed now. Try again later.",
        );
      }
      await setNewsletter(id, msg.on, created);
    }
    return json(200, answer(await accountOf(id)));
  }

  async function signout(req, msg) {
    const s = await sessionOf(req);
    if (s) {
      if (msg.everywhere === true) {
        const pk = `acct#${s.id}`;
        const { old } = await store.edit(pk, "active", {
          set: Object.fromEntries(SLOTS.map((slot) => [slot, null])),
        });
        for (const sk of [...SLOTS.map((slot) => old?.[slot]), s.sk])
          if (sk) await store.del(pk, sk);
      } else await store.del(`acct#${s.id}`, s.sk);
    }
    return withHeaders(empty(204), clearCookie());
  }

  async function exportRoute(req) {
    const { id, acct } = await signedIn(req);
    const rows = await store.query(`acct#${id}`);
    const active = rows.find((r) => r.sk === "active");
    const sessions = rows
      .filter((r) => r.sk.startsWith("session#") && activeSession(r, active))
      .map((r) => ({
        made: r.made * 1000,
        used: r.used * 1000,
        until: r.exp * 1000,
      }));
    const res = json(200, {
      exported: now(),
      ...answer(acct),
      sessions,
      ...(await social.exportOf(id, rows)),
      // the facts kept from each match, and the badges (API.md "Badges")
      matches: await Promise.all(
        rows
          .filter((r) => r.sk.startsWith("match#"))
          // the other players' accounts as a count: their ids are not this account's;
          // the game's tag where it has one (API.md "Tags")
          .map(async (r) => ({
            ...r.rec,
            opponents: r.rec?.opponents?.length ?? 0,
            tag: await matchTag(r.sk, rows),
          })),
      ),
      ...(badges ? { badges: await badges.mine(id) } : {}),
      // the balance and every payment (API.md "Chips")
      ...(badges?.chips ? { chips: await badges.chips.exportOf(id) } : {}),
      // the gifts received, and the account's own not yet paid (API.md "Gifts")
      ...(badges?.gifts ? { gifts: await badges.gifts.exportOf(id) } : {}),
      // the emotes owned, the favorites and the counts (API.md "Emotes")
      ...(emotes ? { emotes: await emotes.exportOf(id) } : {}),
    });
    return withHeaders(res, {
      "content-disposition":
        'attachment; filename="throwing-wood-account.json"',
    });
  }

  // A kept match's tag, from its row's key: a match on one device (`match#device#<mk>`,
  // its tag on the account's `gtag#<mk>`) or a game on a pitch
  // (`match#<code>#<made>#<n>`, its tag on the pitch). Null when it has none.
  async function matchTag(sk, rows) {
    const device = /^match#device#(.+)$/.exec(sk);
    if (device)
      return rows.find((r) => r.sk === `gtag#${device[1]}`)?.tag ?? null;
    const m = /^match#([^#]+)#([0-9]+)#([0-9]+)$/.exec(sk);
    if (!m) return null;
    try {
      return (
        (await store.get(`pitch#${m[1]}`, `gtag#${m[2]}#${m[3]}`))?.tag ?? null
      );
    } catch (error) {
      failed("tag", error);
      return null;
    }
  }

  async function remove(req) {
    const { id, acct, sk } = await signedIn(req, true);
    await closeGate(store, id);
    await finishRemoval(id, acct, sk);
    return withHeaders(empty(204), clearCookie());
  }

  async function finishRemoval(id, acct, sessionKey = null) {
    const eh = hash("email", acct.email);
    const rows = await store.query(`acct#${id}`);
    // the rows elsewhere that name it first: watchers, devices, places, regulars
    await social.removeAccount(id, rows);
    // its tags stay drawn, naming nobody (API.md "Tags")
    for (const row of rows)
      if ((row.sk === "tag" || row.sk.startsWith("gtag#")) && row.tag)
        await tags.retire(row.tag, row.sk === "tag" ? "player" : "game");
    // Leave authentication intact for a retry until cleanup is complete.
    const last = ["email", "active", ...(sessionKey ? [sessionKey] : [])];
    const remaining = rows.filter((row) => !last.includes(row.sk));
    for (let i = 0; i < remaining.length; i += 50) {
      await store.atomic(
        remaining
          .slice(i, i + 50)
          .map(({ pk, sk }) => ({ pk, sk, remove: true })),
      );
    }
    const login = await store.get(`login#${eh}`, "link");
    if (login) {
      await store.atomic([
        {
          pk: `login#${eh}`,
          sk: "link",
          remove: true,
          equals: { th: login.th },
        },
        { pk: `login#${login.th}`, sk: "token", remove: true },
      ]);
    }
    if (
      !(await store.atomic([
        ...last.map((sk) => ({ pk: `acct#${id}`, sk, remove: true })),
        { pk: `email#${eh}`, sk: "acct", equals: { id }, remove: true },
      ]))
    )
      throw new Error("account changed during removal");
    // off the list only when this account put the address on it: one that signed up
    // on the website's own form stays
    if (acct._listed && newsletter) {
      try {
        await newsletter.remove(acct.email);
      } catch (error) {
        failed("newsletter", error);
      }
    }
    did("account-delete", {});
  }

  // ---------- badges (badges.mjs, API.md "Badges") ----------

  const badgesOn = () => {
    if (!badges) throw new ApiError("badges-off", "Badges are not open yet.");
  };

  async function badgesRoute(req) {
    badgesOn();
    const { id } = await signedIn(req);
    return json(200, await badges.mine(id));
  }

  // GET account/chips (API.md "Chips"): the balance, today's matches paid and the
  // newest payments. Badge levels reached and not yet paid are paid first.
  async function chipsRoute(req) {
    badgesOn();
    const { id } = await signedIn(req);
    try {
      await badges.chips.payBadges(id);
    } catch (error) {
      failed("chips badges", error);
    }
    // the gifts due, and the ones not yet seen (API.md "Gifts"): a client that reads
    // its chips needs no other call to show them
    await badges.gifts.pay(id);
    const mine = await badges.chips.mine(id);
    return json(200, { ...mine, news: await newsOf(id) });
  }

  // ---------- gifts (gifts.mjs, API.md "Gifts") ----------

  // the news, or [] when it cannot be read (the chips answer never fails for it)
  async function newsOf(id) {
    try {
      return await badges.gifts.news(id);
    } catch (error) {
      failed("chips news", error);
      return [];
    }
  }

  // GET account/news: the gifts due paid, then those received and not yet seen
  async function newsRoute(req) {
    badgesOn();
    const { id } = await signedIn(req);
    await within("news", hash("acct", id), limits.newsPerAccountHour);
    await badges.gifts.pay(id);
    const balance = (await store.get(`acct#${id}`, "chips"))?.balance ?? 0;
    return json(200, { news: await badges.gifts.news(id), balance });
  }

  // POST account/news/seen { ids }: those gifts seen, on every device
  async function seenRoute(req, msg) {
    badgesOn();
    const { id } = await signedIn(req);
    await within("news", hash("acct", id), limits.newsPerAccountHour);
    await badges.gifts.seen(id, msg.ids);
    const balance = (await store.get(`acct#${id}`, "chips"))?.balance ?? 0;
    return json(200, { news: await badges.gifts.news(id), balance });
  }

  // ---------- emotes (emotes.mjs, API.md "Emotes") ----------

  const emotesOn = () => {
    if (!emotes) throw new ApiError("badges-off", "Badges are not open yet.");
  };

  // GET account/emotes: what the player owns, the favorites, the prices, the balance and
  // the counts
  async function emotesRoute(req) {
    emotesOn();
    const { id } = await signedIn(req);
    return json(200, await emotes.mine(id));
  }

  // POST account/emotes/buy { id }
  async function buyRoute(req, msg) {
    emotesOn();
    const { id } = await signedIn(req);
    return json(200, await emotes.buy(id, msg.id));
  }

  // PUT account/emotes/fav { fav: [<id>] }
  async function favRoute(req, msg) {
    emotesOn();
    const { id } = await signedIn(req);
    return json(200, await emotes.setFav(id, msg.fav));
  }

  async function claimRoute(req, msg) {
    badgesOn();
    const { id } = await signedIn(req);
    if (msg.forAccount !== undefined && msg.forAccount !== id)
      throw new ApiError("account-changed", "The signed-in player changed.");
    // a claim from a TestFlight build earns the beta bonus on a seat with no build of
    // its own (API.md "Chips")
    const out = await badges.claim(id, msg, { beta: isBetaBuild(req) });
    // a seat claimed is a game played: it goes in the account's log, with its friends
    // (API.md "Your games"; following a pitch is a tap since the 3.0 polish)
    if ((out.status === 200 || out.status === 202) && out.seat) {
      await social.claimed(id, out.seat);
      await badges.finishClaim?.(id, out.seat);
    }
    return json(out.status, out.body);
  }

  // The account a request's session is for, or null (signed out, or a session that
  // ended): the `game` call's, which earns a signed-in player badges and never refuses
  // a match for want of a session.
  async function sessionAccount(req) {
    const s = await sessionOf(req);
    if (!s) return null;
    if (!(await accountOf(s.id))) return null;
    // before the match it sends is kept, so a TestFlight build's first call counts
    // (Codex on #381), and its chips fall in the player's own day
    await noteChannel(req, s.id);
    await noteZone(req, s.id);
    return s.id;
  }

  // The signed-in account's card name, or null (signed out, a session that ended, no
  // card): what a share vouches for (API.md "Sharing a match"), so a typed name goes on
  // a shared match only as its own account's, never on the client's word.
  async function sessionCardName(req) {
    const s = await sessionOf(req);
    if (!s) return null;
    const acct = await accountOf(s.id);
    const n = acct?.card?.name;
    return typeof n === "string" && n ? n : null;
  }

  // ---------- HTTP ----------

  // `path` below /api, one of ACCOUNT_ROUTES with a method it takes. `body` already
  // checked to be at most `limits.bodyBytes`.
  async function handle(req, path) {
    if (req.method === "GET") {
      if (path === "/account/link") return link(req);
      if (path === "/account") return get(req);
      if (path === "/account/export") return exportRoute(req);
      if (path === "/account/badges") return badgesRoute(req);
      if (path === "/account/chips") return chipsRoute(req);
      if (path === "/account/news") return newsRoute(req);
      if (path === "/account/emotes") return emotesRoute(req);
      if (path === "/account/sheet") return sheetRoute(req);
      if (path === "/places") return placesRoute(req);
    }
    if (req.method === "DELETE" && path === "/account") return remove(req);
    const own = Object.hasOwn(ACCOUNT_ROUTES, path);
    if (!own && req.method === "GET") return social.handle(req, path, null);
    if (req.body.length > limits.bodyBytes)
      fail("too-big", "That request is too big.");
    let msg = {};
    if (req.body.length) {
      try {
        msg = JSON.parse(req.body.toString("utf8"));
      } catch {
        fail("bad-message", "Send JSON.");
      }
    }
    if (!isObject(msg)) fail("bad-message", "Send an object.");
    if (!own) return social.handle(req, path, msg);
    switch (path) {
      case "/account/start":
        return start(req, msg);
      case "/account/verify":
        return verify(req, msg);
      case "/account/card":
        return card(req, msg);
      case "/account/card-token":
        return cardToken(req);
      case "/account/newsletter":
        return setNews(req, msg);
      case "/account/signout":
        return signout(req, msg);
      case "/account/tv":
        return deviceStart(req);
      case "/account/tv/confirm":
        return deviceConfirm(req, msg);
      case "/account/tv/poll":
        return devicePoll(req, msg);
      case "/account/claim":
        return claimRoute(req, msg);
      case "/account/emotes/buy":
        return buyRoute(req, msg);
      case "/account/emotes/fav":
        return favRoute(req, msg);
      case "/account/news/seen":
        return seenRoute(req, msg);
    }
    fail("not-found", "There is nothing here.");
  }

  // a signed-in match on one device in the account's games log (core.mjs game), with
  // where its recording is kept in the games bucket (`record`, for its score sheet)
  const deviceLogged = (acct, mk, level, record = null) =>
    social.deviceLogged(acct, mk, level, record);

  return { handle, sessionAccount, sessionCardName, tags, deviceLogged };
}

const HEADERS = {
  "content-type": "application/json",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
};
const json = (status, value) => ({
  status,
  headers: { ...HEADERS },
  body: asciiJson(value),
});
const empty = (status) => ({
  status,
  headers: { "cache-control": "no-store" },
  body: "",
});
const withHeaders = (res, extra) => ({
  ...res,
  headers: { ...res.headers, ...extra },
});
