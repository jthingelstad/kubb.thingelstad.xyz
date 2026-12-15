// Accounts (Throwing Wood 2.1, behind socialOn("accounts"): src/net/social.js): the
// api's account routes, on the page's own origin, carrying the sign-in cookie
// (`__Host-tw_session` on play.throwingwood.com, `tw_session` on the local stand-in;
// HttpOnly, so this page never reads it). backend/api/API.md "Accounts" is the
// contract; nothing here decides anything the api does not decide again.
//
// An account is an email address no other player ever sees, and a player card everyone
// on a pitch with you sees: a generated name, one of the nine scene kings and a city
// picked from a search (Jamie, 2026-12-08). Nothing on the card is typed.
//
//   const acc = accountApi({ base: config.apiUrl })
//   await acc.start({ email, turnstile, newsletter })   { sent: true }
//   await acc.link(token)                  { email }      (404 expired)
//   await acc.verify({ token }) | verify({ email, code })  { account }
//   await acc.me()                         account, or null when signed out
//   await acc.saveCard({ name, king, city })  { account }
//   await acc.places(q)                    [city, ...]
//   await acc.setNewsletter(on)            { account }
//   await acc.signOut(everywhere)          {}
//   await acc.exportData()                 everything kept about the account
//   await acc.games(cursor)                { games, next }: Your games, 20 a page
//   await acc.remove()                     {}
//   await acc.confirmDevice(code)          { confirmed: true }  (404 expired; the TV's)
//
// Each rejects an ApiError (src/net/api.js) whose code is the api's: bad-email,
// turnstile, slow-down, expired, bad-code, signed-out, bad-name, bad-king, bad-city,
// accounts-off, or the network's own (timeout, closed, unavailable).
import { apiCall, ApiError } from "./api.js";
import { counter } from "./counts.js";
import { reads } from "./read-cache.js";

// An account this sign-in made: the api's verify answer says so in `made` (the first
// verify of an address makes the account; backend/api/API.md). An answer without it
// counts nothing.
export const madeNow = (answer) => answer?.made === true;

// An address worth sending a code to: a name, an at sign, a domain with a dot, no spaces, at most
// 254 characters. The api checks again; this only keeps SEND off until it could work.
const EMAIL = /^[^\s@]{1,64}@[^\s@]+\.[^\s@.]{2,}$/;
export const validEmail = (text) =>
  typeof text === "string" &&
  text.trim().length <= 254 &&
  EMAIL.test(text.trim());

// SEND is on only when the address looks right and the Turnstile check has given its
// token. There is no age question (Jamie, 2026-12-11).
export const canSend = ({ email, turnstile }) =>
  validEmail(email) && !!turnstile;

// Six digits, as the mail shows them; spaces and dashes typed between are dropped.
export const cleanCode = (text) => String(text ?? "").replace(/[\s-]/g, "");
export const validCode = (text) => /^\d{6}$/.test(cleanCode(text));

// The api's error codes, in the game's words (docs/SYSTEM.md "Words", Accounts).
export const ACCOUNT_WORDS = {
  "bad-email": "That does not look like an email address.",
  turnstile: "The check did not go through. Try again.",
  "slow-down": "Too many tries. Wait a few minutes and try again.",
  expired:
    "That code or link has run out. Send a new one, or start again on the TV.",
  "bad-code": "That code is not right. Check the mail and try again.",
  "signed-out": "You are signed out.",
  "bad-name": "That name cannot be used. Shuffle for another.",
  "bad-king": "Pick one of the kings.",
  "bad-city": "Pick a city from the list.",
  "accounts-off": "Accounts are not open yet.",
};
export const accountWords = (err) =>
  ACCOUNT_WORDS[err?.code] ??
  "Could not reach the server. Check the connection and try again.";

export function accountApi({ base, fetch = globalThis.fetch }) {
  const call = (call, opts = {}) =>
    apiCall({ base, call, fetch, credentials: "same-origin", ...opts });
  // A link, code or TV code that has run out is the api's 404 expired, and through
  // CloudFront a 404 arrives as the site's HTML /404.html (src/net/tags.js), so on these
  // calls the status decides, never the body.
  const expiring = (answer) =>
    answer.catch((err) => {
      if (
        err instanceof ApiError &&
        err.status === 404 &&
        err.code !== "expired"
      )
        throw new ApiError("expired", err.message, 404, err.body);
      throw err;
    });
  return {
    start({ email, turnstile, newsletter }) {
      return call("account/start", {
        body: {
          email: String(email ?? "").trim(),
          turnstile,
          newsletter: newsletter === true,
        },
      });
    },
    link(token) {
      return expiring(call("account/link", { query: { t: token } }));
    },
    verify(args) {
      const body = args.token
        ? { token: args.token }
        : {
            email: String(args.email ?? "").trim(),
            code: cleanCode(args.code),
          };
      return expiring(call("account/verify", { body })).then((answer) => {
        // the first sign-in of an address makes its account: counted, never whose
        // (docs/ANALYTICS.md account_created)
        if (madeNow(answer)) counter().action("account_created");
        return answer;
      });
    },
    // { cached: true }: the kept answer at once, asked again in the background, and
    // onFresh(account|null) hears a different one (src/net/read-cache.js)
    async me({ cached = false, onFresh = null, cache = reads() } = {}) {
      const ask = async () => {
        try {
          return (await call("account")).account ?? null;
        } catch (err) {
          if (err instanceof ApiError && err.code === "signed-out") return null;
          throw err;
        }
      };
      return cache.read("account", ask, {
        scopeOf: (a) => a?.id ?? null,
        onFresh,
        wait: !cached,
      });
    },
    saveCard({ name, king, city }) {
      return call("account/card", {
        method: "PUT",
        body: { name, king, city },
      });
    },
    async places(q) {
      const text = String(q ?? "").trim();
      if (text.length < 2) return [];
      const r = await call("places", { query: { q: text.slice(0, 80) } });
      return Array.isArray(r.places) ? r.places.slice(0, 8) : [];
    },
    setNewsletter(on) {
      return call("account/newsletter", {
        method: "PUT",
        body: { on: on === true },
      });
    },
    signOut(everywhere = false) {
      return call("account/signout", {
        body: everywhere ? { everywhere: true } : {},
      });
    },
    exportData() {
      return call("account/export");
    },
    // (3.0 polish) GET account/games: the account's games log, 20 a page, newest
    // first (API.md "Your games") -> { games, next }
    games(cursor = null) {
      return call("account/games", cursor ? { query: { cursor } } : {});
    },
    // (3.0) a TV's code, confirmed by this signed-in phone (API.md "Signing in a TV")
    confirmDevice(code) {
      return expiring(call("account/tv/confirm", { body: { code } }));
    },
    remove() {
      return call("account", { method: "DELETE" });
    },
  };
}

// The sign-in link's token, from the /signin/ page's address (#t=<token>), or null.
export function linkToken(hash = globalThis.location?.hash ?? "") {
  const t = new URLSearchParams(String(hash).replace(/^#/, "")).get("t");
  return t && /^[A-Za-z0-9._~-]{16,512}$/.test(t) ? t : null;
}

// A city as the card shows it: "Saint Paul, Minnesota, United States".
export const cityText = (city) =>
  city
    ? [city.name, city.region, city.country]
        .filter((p) => typeof p === "string" && p)
        .join(", ")
    : "";
