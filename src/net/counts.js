// Anonymous counts of the web game's screens and actions, sent to Tinylytics App
// analytics: the same app, the same collector and the same names as the iPhone, iPad,
// Apple TV and Apple Vision Pro apps (throwingwood-ios AppCounts.swift), told apart by
// `platform`, "Web" here (the owner, 2026-12-04: play.throwingwood.com counts with
// the apps). docs/ANALYTICS.md is the one list and the rules; the collector's contract
// is https://tinylytics.app/docs/analytics/app-analytics.
//
// - Only names from the two fixed lists below can be counted: count() drops anything
//   else, so a pitch's code, a name, a member id, a score or a seed can never be sent.
//   The page's address is never read or sent (Tinylytics' own app.js sends the path
//   when a page has no screen tag; this module is used instead).
// - Counts add up in memory and go at most every three minutes, and when the page is
//   hidden or left: one POST of JSON by sendBeacon (fetch with keepalive and no
//   credentials where there is none), never retried. Counts not sent are dropped.
// - Each request says the platform and a random key made once per UTC day and held in
//   memory only (Tinylytics' daily active count), never kept or tied to a member id.
//   No app_version: the web's version would sit beside the apps' in one Versions list.
// - Only the deploy build on the game's own host sends (config.counts, set by
//   tools/build.mjs; enabled() checks the host too). A test sees the counts through
//   `onCount` and nothing goes on the network.

// Throwing Wood's App analytics site (a public site uid, not a secret).
export const COLLECTOR =
  "https://tinylytics.app/collector/app/kBzN1rZU3w1qyYHdjiFm";
export const PLATFORM = "Web";
export const FLUSH_EVERY = 180_000;
export const MAX_EVENTS = 100;
export const MAX_BYTES = 16 * 1024;
export const MAX_COUNT = 10_000;

// The screens the web counts (docs/ANALYTICS.md): the apps' names for the same places.
export const SCREENS = Object.freeze([
  "/home", // the launcher, play.throwingwood.com/
  "/practice",
  "/solo",
  "/watch", // the computer against itself (the web's alone)
  "/online/lobby",
  "/online/match",
  "/replay",
  "/settings",
]);

// The actions the web counts, each with the apps' meaning (docs/ANALYTICS.md).
export const ACTIONS = Object.freeze([
  "match_started_solo",
  "match_started_online",
  "match_started_kid",
  "practice_started",
  "match_finished_solo",
  "match_finished_online",
  "match_finished_kid",
  "match_resigned",
  "scene_day",
  "scene_beach",
  "scene_night",
  "scene_tournament",
  "scene_court",
  "scene_snow",
  "scene_bw",
  "scene_neon",
  "scene_mars",
  "opponent_beginner",
  "opponent_club",
  "opponent_pro",
  "pitch_created",
  "pitch_joined",
  "pitch_watched",
  "share_card_made",
  "reel_shared",
  "old_data_refused",
  "feedback_sent",
  "watch_started", // the computer against itself (the web's alone)
]);

const SCENES = [
  "day",
  "beach",
  "night",
  "tournament",
  "court",
  "snow",
  "bw",
  "neon",
  "mars",
];
// The action for a scene id of the engine's catalogue, or null (never sent as text).
export const sceneAction = (id) => (SCENES.includes(id) ? `scene_${id}` : null);
// The action for the computer's level, or null for Kid and anything else.
export const opponentAction = (level) =>
  ["beginner", "club", "pro"].includes(level) ? `opponent_${level}` : null;

// What a Kid match counts: its start and its end, nothing else (docs/ANALYTICS.md).
export const KID_ACTIONS = Object.freeze([
  "match_started_kid",
  "match_finished_kid",
]);

const SCREEN_SET = new Set(SCREENS);
const ACTION_SET = new Set(ACTIONS);
export const allowed = (kind, name) =>
  kind === "screen"
    ? SCREEN_SET.has(name)
    : kind === "action"
      ? ACTION_SET.has(name)
      : false;

export const utcDay = (ms) => new Date(ms).toISOString().slice(0, 10);

// The request bodies for `events` (at most MAX_EVENTS each; one over MAX_BYTES dropped).
export function bodies(events, key) {
  const out = [];
  for (let i = 0; i < events.length; i += MAX_EVENTS) {
    const body = JSON.stringify({
      platform: PLATFORM,
      client_key: key,
      events: events.slice(i, i + MAX_EVENTS),
    });
    if (body.length <= MAX_BYTES) out.push(body);
  }
  return out;
}

// Whether this page sends: the deploy build's counts config, on the host it names.
export function enabled(counts, hostname) {
  return !!counts?.collector && !!counts.host && hostname === counts.host;
}

export class Counter {
  // { send?: (url, body) => void, now?: () => ms, key?: () => string,
  //   onCount?: (kind, name) => void, on?: boolean, collector? }
  constructor({
    on = false,
    collector = COLLECTOR,
    send = beacon,
    now = Date.now,
    key = randomKey,
    onCount = null,
  } = {}) {
    this.on = on;
    this.collector = collector;
    this.send = send;
    this.now = now;
    this.makeKey = key;
    this.onCount = onCount;
    this.counts = new Map();
    this.lastFlush = now();
    this.daily = null;
    this.lastScreen = null;
    // while a Kid match is on the page: only KID_ACTIONS are counted (setKid)
    this.kid = false;
    // Kid mode's page counts nothing at all (hush; Jamie, 2026-12-09)
    this.quiet = false;
  }

  // Kid mode, its own game (src/game/kid-mode.js): "Kid mode is just playing", so its
  // page counts nothing from here on, not even its matches' starts and ends.
  hush() {
    this.quiet = true;
  }

  // A Kid match on the page (true) or not (false): set as a match starts, is resumed or
  // is entered, and cleared back in a pitch's lobby or as another match starts.
  setKid(on) {
    this.kid = !!on;
  }

  // One more of a listed (kind, name); anything else is dropped.
  count(kind, name) {
    if (this.quiet || !allowed(kind, name)) return;
    if (this.kid && !(kind === "action" && KID_ACTIONS.includes(name))) return;
    this.onCount?.(kind, name);
    if (!this.on) return;
    const k = `${kind}\n${name}`;
    this.counts.set(k, (this.counts.get(k) ?? 0) + 1);
    if (this.now() - this.lastFlush >= FLUSH_EVERY) this.flush();
  }

  // A screen, counted when it is another than the last screen counted (a card or the
  // menu over a match and back is the same screen), as the apps do.
  screen(name) {
    if (!allowed("screen", name) || name === this.lastScreen) return;
    this.lastScreen = name;
    this.count("screen", name);
  }

  action(name) {
    this.count("action", name);
  }

  // What has added up, in a fixed order.
  pending() {
    return [...this.counts]
      .map(([k, count]) => {
        const [kind, name] = k.split("\n");
        return { kind, name, count: Math.min(count, MAX_COUNT) };
      })
      .sort((a, b) =>
        a.kind === b.kind
          ? a.name < b.name
            ? -1
            : 1
          : a.kind < b.kind
            ? -1
            : 1,
      );
  }

  // Sends what has added up and forgets it, arrived or not. Returns the bodies sent.
  flush() {
    this.lastFlush = this.now();
    const events = this.pending();
    this.counts.clear();
    if (!this.on || events.length === 0) return [];
    const out = bodies(events, this.key());
    for (const body of out) {
      try {
        this.send(this.collector, body);
      } catch {
        // fire and forget
      }
    }
    return out;
  }

  // A random key made once per UTC day, replaced at UTC midnight, in memory only.
  key() {
    const day = utcDay(this.now());
    if (this.daily?.day !== day) this.daily = { day, key: this.makeKey() };
    return this.daily.key;
  }

  // Sends when the page is hidden or left, and on a timer while it is open.
  listen(target = globalThis) {
    if (!this.on || !target?.addEventListener) return;
    const doc = target.document;
    target.addEventListener("pagehide", () => this.flush());
    doc?.addEventListener("visibilitychange", () => {
      if (doc.visibilityState === "hidden") this.flush();
    });
    target.setInterval?.(() => this.flush(), FLUSH_EVERY);
  }
}

function randomKey() {
  return globalThis.crypto?.randomUUID?.() ?? String(Math.random()).slice(2);
}

// sendBeacon's POST, or fetch's where there is none: no cookies, the answer never read.
function beacon(url, body) {
  const nav = globalThis.navigator;
  if (nav?.sendBeacon?.(url, body)) return;
  globalThis
    .fetch?.(url, {
      method: "POST",
      body,
      keepalive: true,
      credentials: "omit",
      headers: { "Content-Type": "application/json" },
    })
    .catch(() => {});
}

// The page's one counter (main.js makes it from config.counts).
let shared = new Counter();
export const counter = () => shared;
export function startCounts(counts, { onCount = null } = {}) {
  const on = enabled(counts, globalThis.location?.hostname);
  shared = new Counter({ on, collector: counts?.collector, onCount });
  shared.listen();
  return shared;
}
