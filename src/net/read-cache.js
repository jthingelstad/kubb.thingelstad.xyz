// What the page last heard from the api's read calls, kept so a tab or the home shows it
// at once and asks again in the background (stale while revalidate; web 3.1.11, the owner
// 2026-12-14: "there is noticable lag from when I open a page before the API responses
// fill in"). docs/CLIENT.md "Kept answers".
//
//   const c = reads()                       the page's one cache (createReadCache for tests)
//   await c.read(key, load, { freshMs, onFresh })
//       the kept answer at once when there is one (any age up to keepMs), else load()'s;
//       an answer older than freshMs, or kept from an earlier page, is asked for again
//       (one ask a key at a time), and
//       onFresh(value) hears a new answer that differs from the one shown
//       { wait: true }: the api's answer, never the kept one (and kept for the next)
//   c.peek(key)        the kept answer or undefined; c.signal(key) the same as a signal
//   c.put(key, value)  keep an answer (a write's own answer, say)
//   c.setScope(id)     the account these answers belong to (null signed out): a change
//                      forgets everything kept for another
//   c.clear()          forget everything, here and on the device (signing out)
//
// Only reads are kept, and only the calls whose callers ask for it. Every write the page
// sends to its own /api with the sign-in cookie forgets the kept answers (src/net/api.js
// onWrite): chips after a purchase, a pitch after it is followed, are asked for afresh.
// A signed-out answer (401) forgets everything. Answers are kept on the device
// (localStorage) under the account's id, at most keepMs, and gone on sign out; the
// account's own answer is the one with its email, which only this device's signed-in
// player could read anyway.
import { signal } from "@preact/signals";
import { onWrite } from "./api.js";

export const READ_PREFIX = "tw.read:";
export const SCOPE_KEY = "tw.read.scope";
export const READ_FRESH_MS = 20_000; // asked again after this
export const READ_KEEP_MS = 24 * 3600_000; // shown at most this old

function deviceStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

const same = (a, b) => {
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
};

export function createReadCache({
  storage = deviceStorage(),
  now = Date.now,
  freshMs = READ_FRESH_MS,
  keepMs = READ_KEEP_MS,
} = {}) {
  const kept = new Map(); // key -> { value, at, sig, pending }
  const store = {
    get(k) {
      try {
        return storage?.getItem(k) ?? null;
      } catch {
        return null;
      }
    },
    set(k, v) {
      try {
        storage?.setItem(k, v);
      } catch {
        /* full or blocked: kept in memory only */
      }
    },
    drop(k) {
      try {
        storage?.removeItem(k);
      } catch {
        /* blocked */
      }
    },
    keys() {
      try {
        const out = [];
        for (let i = 0; i < (storage?.length ?? 0); i++) {
          const k = storage.key(i);
          if (typeof k === "string" && k.startsWith(READ_PREFIX)) out.push(k);
        }
        return out;
      } catch {
        return [];
      }
    },
  };
  let scope = store.get(SCOPE_KEY); // the account id, or null

  function entry(key) {
    let e = kept.get(key);
    if (e) return e;
    // seen: asked for on this page; a kept answer from the device is asked for again
    // once whatever its age (another tab may have signed in or changed it)
    e = {
      value: undefined,
      at: 0,
      seen: false,
      gen: 0, // moves on every put and forget: an ask from before it is dropped
      sig: signal(undefined),
      pending: null,
    };
    // from the device, when it is this scope's and young enough
    const raw = store.get(READ_PREFIX + key);
    if (raw) {
      try {
        const o = JSON.parse(raw);
        if (
          o &&
          (o.s ?? null) === scope &&
          Number.isFinite(o.at) &&
          now() - o.at < keepMs &&
          o.v !== undefined
        ) {
          e.value = o.v;
          e.at = o.at;
          e.sig.value = o.v;
        } else store.drop(READ_PREFIX + key);
      } catch {
        store.drop(READ_PREFIX + key);
      }
    }
    kept.set(key, e);
    return e;
  }

  function put(key, value) {
    const e = entry(key);
    e.value = value;
    e.at = now();
    e.seen = true;
    e.gen++;
    e.sig.value = value;
    store.set(
      READ_PREFIX + key,
      JSON.stringify({ v: value, at: e.at, s: scope }),
    );
  }

  function clear() {
    for (const e of kept.values()) {
      e.value = undefined;
      e.at = 0;
      e.gen++;
      e.pending = null;
      e.sig.value = undefined;
    }
    kept.clear();
    for (const k of store.keys()) store.drop(k);
  }

  // forget the kept answers (all but `keep`'s), here and on the device
  function forget(keep = []) {
    for (const [key, e] of kept) {
      if (keep.includes(key)) continue;
      e.value = undefined;
      e.at = 0;
      e.gen++;
      e.pending = null;
      e.sig.value = undefined;
      kept.delete(key);
    }
    for (const k of store.keys())
      if (!keep.includes(k.slice(READ_PREFIX.length))) store.drop(k);
  }

  function setScope(id) {
    const next = id ?? null;
    if (next === scope) return;
    clear();
    scope = next;
    if (next === null) store.drop(SCOPE_KEY);
    else store.set(SCOPE_KEY, next);
  }

  // own: a caller that waits for the api asks for itself, never sharing an ask in flight;
  // a caller that joins an ask in flight hears its answer too
  function ask(key, e, load, onFresh, scopeOf, own = false) {
    if (e.pending && !own) {
      if (onFresh) e.pending.told.push(onFresh);
      return e.pending;
    }
    const had = e.value;
    const asked = scope;
    const gen = e.gen;
    const told = onFresh ? [onFresh] : [];
    const tell = (value) => {
      for (const fn of told) fn(value);
    };
    const p = Promise.resolve()
      .then(load)
      .then(
        (value) => {
          if (e.pending === p) e.pending = null;
          // forgotten or replaced since it was asked (a write, a sign out, another
          // account, a newer answer): the caller gets it, nothing keeps or hears it
          if (kept.get(key) !== e || e.gen !== gen || asked !== scope)
            return value;
          // the account's own answer says whose the kept answers are
          if (scopeOf) {
            const was = scope;
            setScope(scopeOf(value));
            put(key, value);
            if (had !== undefined && (was !== scope || !same(had, value)))
              tell(value);
            return value;
          }
          const changed = !same(had, value);
          put(key, value);
          if (changed && had !== undefined) tell(value);
          return value;
        },
        (err) => {
          if (e.pending === p) e.pending = null;
          if (err?.code === "signed-out" || err?.status === 401) clear();
          throw err;
        },
      );
    p.told = told;
    e.pending = p;
    return p;
  }

  return {
    // scopeOf(value): for the account's own answer, the id it names (null: signed out)
    read(
      key,
      load,
      {
        freshMs: fresh = freshMs,
        onFresh = null,
        scopeOf = null,
        // wait for the api's answer whatever is kept (and keep it)
        wait = false,
      } = {},
    ) {
      const e = entry(key);
      if (wait || e.value === undefined)
        return ask(key, e, load, onFresh, scopeOf, wait);
      if (!e.seen || now() - e.at >= fresh)
        ask(key, e, load, onFresh, scopeOf).catch(() => {});
      return Promise.resolve(e.value);
    },
    peek: (key) => entry(key).value,
    signal: (key) => entry(key).sig,
    put,
    forget,
    clear,
    setScope,
    get scope() {
      return scope;
    },
  };
}

// What a write to the page's /api with the cookie does to the kept answers: signing
// out or deleting the account forgets them all; any other write forgets all but the
// account's own, which a write that answers with the account (a sign-in, a saved
// profile) replaces.
export function afterWrite(cache, { call, method, answer }) {
  if (
    call === "account/signout" ||
    (call === "account" && method === "DELETE")
  ) {
    cache.setScope(null);
    cache.clear();
    return;
  }
  const acct =
    answer && typeof answer === "object" && answer.account?.id
      ? answer.account
      : null;
  if (acct) cache.setScope(acct.id);
  cache.forget(["account"]);
  if (acct) cache.put("account", acct);
}

// The page's one cache.
let shared = null;
export function reads() {
  if (shared) return shared;
  shared = createReadCache();
  onWrite((w) => afterWrite(shared, w));
  return shared;
}
