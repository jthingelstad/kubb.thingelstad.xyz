// /versions.json: the apps' one remote settings file (the owner, 2026-11-28: "we should
// make sure that Throwing Wood is able to push users to update so we can push old Kubb
// Engines out ASAP"; 2026-12-08: "one remote settings file for the apps", since the Apple
// apps take days through App Review and the web and the cloud ship any time). It says
// which versions are current on each Apple platform, where the pitch server is, which
// risky features are on, and one line the apps may show. The contract is
// docs/VERSIONS.md; the Apple apps read it (throwingwood-apple docs/ONLINE.md "Telling a
// player to update").
//
// Everything a person sets is in this first part of the file, and nowhere else: IOS,
// TVOS, VISIONOS, PITCH_SERVERS, FEATURES, SOCIAL and ANNOUNCEMENT. Each is changed by pull
// request; it is live once the merge has deployed, and an app sees it at its next ask.
// Nothing here is read from the repository's own versions: the App Store's version is
// what the App Store has, never what an app's main says (a build in review is not in
// the store). checkSettings holds all of it when the site is built (the build fails on
// a value an app could not trust), tests/site/versions.test.mjs holds today's values,
// and validate:site holds the built file to them.
//
// IOS, the iPhone and iPad app:
// - appStore: the newest version in the App Store. Set it the day Apple releases a
//   version, never before. An iPhone build older than it shows a quiet "A new version
//   is out" line on its first screen.
// - onlinePlay: the oldest version that may still play online. A build older than it
//   plays the computer and practice as before, but online play shows one card: update
//   to play online. Raise it when the web retires the last engine such a build carries
//   (docs/ENGINES.md: the web plays the newest engine and each live older one, until a
//   person retires it with `node tools/vendor.mjs retire <mm>`).
// - supported: the oldest version that may be played at all, or null (the default):
//   a build older than it shows one card on launch, update to keep playing, and nothing
//   else. Off unless the owner sets it: an app must not stop working arbitrarily (App
//   Review's guidelines), so set it only for a reason a player would accept,
//   such as a build that can no longer play anyone.
//
// Each is "major.minor.patch". supported is never newer than appStore (a test holds
// it), so a player is never shut out for a version they cannot get. onlinePlay may be
// newer than appStore only while the version that plays online with the web is in
// TestFlight and not yet in the App Store (the owner, 2026-12-02: web 1.25.0 is on
// engine 1.13 alone, the App Store's 1.4.0 carries engine 1.8, and the first iPhone
// version on 1.13 is 1.9.0, in TestFlight within the hour of this release). While it is, ONLINE_NOTE says so, plainly, where the web
// tells someone about the iPhone app: a pitch's update line and /ios/'s TestFlight
// section. The iPhone app's own reader (throwingwood-apple docs/ONLINE.md "Telling a
// player to update") takes a floor newer than the App Store's as a file it cannot read,
// so its builds change nothing and send nobody to a store that cannot help them. Set
// appStore to 1.9.0 (or later) the day Apple releases it, and the note goes. Apple
// released iPhone 1.9.0 on 2026-12-03 and 2.0.0 on 2026-12-07, so appStore is 2.0.0
// and ONLINE_NOTE is null. Web 3.2.0 plays engine 3.2 alone (Jamie, 2026-12-17:
// "We are REMOVING SUPPORT FOR ALL OTHER ENGINES which will temporarily break online
// play"), so the first version that plays online with it is 3.2.0, which carries
// engine 3.2: onlinePlay is 3.2.0. Apple released iPhone 3.2.0 on 2026-12-18, so
// appStore is 3.2.0 and ONLINE_NOTE is null again.
export const ANDROID = Object.freeze({
  appStore: null,
  onlinePlay: null,
  supported: null,
});
export const IOS = Object.freeze({
  appStore: "3.2.0",
  onlinePlay: "3.2.0",
  supported: null,
});

// TVOS, the Apple TV app, and VISIONOS, the Apple Vision Pro app: the same three fields
// as IOS, for that platform's own App Store release (App Review releases each platform
// on its own, src/site/site.mjs APPLE_TV_IN_STORE and VISION_IN_STORE, which a test holds
// to these). appStore is null while the platform is not in the App Store; then both
// floors are null too, so no build is sent to a store that lacks it. Apple released
// Apple TV 2.0.0 on 2026-12-09 and 3.2.0 on 2026-12-18, so its appStore is "3.2.0"; its
// onlinePlay is "3.2.0", as the iPhone's. Vision Pro 2.0.0 is in the App Store and plays no online game yet,
// so its onlinePlay is null.
export const TVOS = Object.freeze({
  appStore: "3.2.0",
  onlinePlay: "3.2.0",
  supported: null,
});
export const VISIONOS = Object.freeze({
  appStore: "2.0.0",
  onlinePlay: null,
  supported: null,
});

// Where the apps play online, newest first: the pitch server's addresses
// (backend/pitch-server/README.md "Two addresses": one server behind both, so a pitch
// opened on one is the same pitch on the other). The first is where an app plays; the
// others still answer for builds that carry them. The first is the web's own PITCH_URL
// (src/site/site.mjs; validate:site and a test hold the two together, since the page's
// code may not read that file). Each is wss:// on throwingwood.workers.dev with no
// path, which is also all an app takes from here.
export const PITCH_SERVERS = Object.freeze([
  "wss://pitch.throwingwood.workers.dev",
  "wss://throwingwood-pitches.throwingwood.workers.dev",
]);

// The switches for the apps' riskier features, each true (on) or false (off). An app
// takes only false as off: a missing file, a missing switch or any other value is on,
// so the file can never turn a feature off by accident. Turning one off is for a fault
// found in the field, until a fixed build is out; put it back to true then. The web
// does not read these: it ships a fix by deploying.
// - reels: the iPhone's SHARE on a finished match, whose card asked for a highlight
//   reel (the api's `reel`). The reels are gone (web 3.0.24, docs/CHECKS.md): the api
//   answers every ask unavailable, and the card still shows the match's link, so this
//   stays on; off would hide every SHARE in those apps.
// - share: sharing a match against the computer (the api's `share`).
// - openGames: the open games list (the pitch server's `GET /open`); a pitch's link or
//   code still joins.
// - bestOf: a host offering a best-of series in the lobby; a series already on a pitch
//   plays on.
// - holler: HOLLER, the preset words and emoji: neither sent nor shown.
// - errorReports: the app's own error reports to the api's `report` (kind "error").
export const FEATURES = Object.freeze({
  reels: true,
  share: true,
  openGames: true,
  bestOf: true,
  holler: true,
  errorReports: true,
});

// The social release's switches (Throwing Wood 2.1; Jamie, 2026-12-08: everything new
// is built dark and switched on together, but a web-only part such as accounts may go
// on first, so long as nothing a 2.0 app sees changes). The opposite default from
// FEATURES: a value is on only when it is exactly true, and anything else (false,
// absent, another value, no file) is off, so a part still being built can never be
// turned on by accident. The web reads these (src/net/social.js socialOn); the Apple
// apps from 2.1 will too, and the 2.0 apps ignore the block.
// - accounts: signing in with an email, the player card, and the Account rows in
//   Settings (docs/CLIENT.md "Accounts"). On for everyone on the web (Jamie,
//   2026-12-09), with /privacy/ and /support/ saying so; the 2.0 apps ignore it.
// Every part on since web 1.47.0 (Jamie, 2026-12-09: "turn on everything you can as long
// as it doesn't break the 2.0 games"), after pitch server 18 and the pitches stack's
// Badges went on.
// - pitches: finding a game online (docs/MULTIPLAYER.md "Finding a game"): protocol
//   revision 3 with a signed-in player's card, the house pitches and Playing now's join
//   and watch sections, pitches near me, a pitch's place for its maker, and Watch a
//   pitch. Off, the web joins with revision 2 and shows the open games list as before.
// - badges: the badge moment at a match's end, the api's badge counts and claims
//   (docs/CLIENT.md "Badges"). Needs accounts.
// - names: the name builder's reels (the engine's themed words) and a pitch's own name
//   spun from its scene's words. Needs accounts, and a pitch server deployed with the
//   themed words (it checks names and cards with names-words.json).
// - bots: "bot" for "computer" in the words the game's pages show (src/ui/bot-words.js);
//   the engine's names, prefs and counts keep "computer".
// - typedNames (3.0): a signed-in player types their own name and the name of each pitch
//   they make, judged by the api (backend/api/API.md "Typed names", which sends the name
//   to Claude Haiku). The api reads this same switch: off, it takes only names the game
//   makes. Built dark, then on for 3.0 (Jamie, 2026-12-10), /privacy/ saying so.
export const SOCIAL = Object.freeze({
  accounts: true,
  pitches: true,
  badges: true,
  names: true,
  bots: true,
  typedNames: true,
  // Chips (3.0, Jamie 2026-12-13): earned from deploy, shown since web 3.0.25 (Jamie,
  // 2026-12-14: on for all players on 3.0, together with emotes)
  chips: true,
  // Emotes (3.0, Jamie 2026-12-14): the emote button, the shop and Most used; on since
  // web 3.0.25 with chips (docs/EMOTES.md)
  emotes: true,
});

// One line an app may show on its first screen, or null (the default): plain text, at
// most ANNOUNCEMENT_CHARS characters, no line break, no link and no markup. Like every
// page of the site, it announces nothing that is not live (AGENTS.md "The site"): no
// dates, no features in progress. An app shows a given line until its player closes it,
// and a different line afresh.
export const ANNOUNCEMENT = null;

// ---------- the rest is code: nothing below is set by hand ----------

// The file's own version: raised only when a field changes meaning or goes. A reader
// ignores fields it does not know, and a file whose `schema` it does not know. A
// `social` part going is no such change: an absent part is off to every reader, which
// is what a part taken out means (`kidMode` went in web 1.51.0, with Kid itself).
export const VERSIONS_SCHEMA = 1;

export const FEATURE_NAMES = Object.freeze(Object.keys(FEATURES));
export const SOCIAL_NAMES = Object.freeze(Object.keys(SOCIAL));
export const ANNOUNCEMENT_CHARS = 120;
// A pitch server's address an app may take: wss:// on throwingwood.workers.dev, no path.
export const PITCH_SERVER =
  /^wss:\/\/[a-z0-9-]{1,63}\.throwingwood\.workers\.dev$/;

const SEMVER = /^\d+\.\d+\.\d+$/;

// Which of two "1.2.3" versions is newer: > 0 when a is.
export function compareVersion(a, b) {
  const x = String(a).split(".").map(Number);
  const y = String(b).split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    const d = (x[i] || 0) - (y[i] || 0);
    if (d) return d;
  }
  return 0;
}

// Throws when one platform's versions are not ones an app can trust. `inStore: true`
// (the iPhone's) needs an appStore version: the iPhone's reader since 1.2.0 takes a
// file without one as no file. Otherwise appStore may be null, and then so are both
// floors.
export function checkPlatform(label, app, { inStore = false } = {}) {
  if (!inStore && app.appStore === null) {
    for (const key of ["onlinePlay", "supported"])
      if (app[key] !== null)
        throw new Error(`${label}.${key} is set with no App Store version`);
    return app;
  }
  if (!SEMVER.test(app.appStore ?? ""))
    throw new Error(`${label}.appStore is not a version: ${app.appStore}`);
  for (const key of ["onlinePlay", "supported"]) {
    const v = app[key];
    if (v === null) continue;
    if (!SEMVER.test(v ?? ""))
      throw new Error(`${label}.${key} is not a version or null: ${v}`);
    // onlinePlay alone may be ahead of the store: ONLINE_NOTE then says where it is
    if (key === "supported" && compareVersion(v, app.appStore) > 0)
      throw new Error(
        `${label}.${key} ${v} is newer than the App Store's ${app.appStore}`,
      );
  }
  if (
    app.supported !== null &&
    app.onlinePlay !== null &&
    compareVersion(app.supported, app.onlinePlay) > 0
  )
    throw new Error(`${label}.supported is newer than ${label}.onlinePlay`);
  return app;
}

// Throws when IOS is not a file an app can trust.
export function checkIos(ios = IOS) {
  return checkPlatform("IOS", ios, { inStore: true });
}

// Throws when the pitch servers are not addresses an app may take.
export function checkPitchServers(servers = PITCH_SERVERS) {
  if (!Array.isArray(servers) || !servers.length)
    throw new Error("PITCH_SERVERS needs at least one address");
  for (const s of servers)
    if (typeof s !== "string" || !PITCH_SERVER.test(s))
      throw new Error(
        `PITCH_SERVERS has an address an app will not take: ${s}`,
      );
  if (new Set(servers).size !== servers.length)
    throw new Error("PITCH_SERVERS lists an address twice");
  return servers;
}

// Throws when a switch is not one of the list, or not true or false.
export function checkFeatures(features = FEATURES) {
  const keys = Object.keys(features);
  if (keys.join() !== FEATURE_NAMES.join())
    throw new Error(`FEATURES must be exactly ${FEATURE_NAMES.join(", ")}`);
  for (const k of keys)
    if (typeof features[k] !== "boolean")
      throw new Error(`FEATURES.${k} is not true or false`);
  return features;
}

// Throws when a social switch is not one of the list, or not true or false.
export function checkSocial(social = SOCIAL) {
  const keys = Object.keys(social ?? {});
  if (keys.join() !== SOCIAL_NAMES.join())
    throw new Error(`SOCIAL must be exactly ${SOCIAL_NAMES.join(", ")}`);
  for (const k of keys)
    if (typeof social[k] !== "boolean")
      throw new Error(`SOCIAL.${k} is not true or false`);
  return social;
}

// Throws when the announcement is not one plain line (or null).
export function checkAnnouncement(text = ANNOUNCEMENT) {
  if (text === null) return text;
  if (typeof text !== "string" || !text.trim())
    throw new Error("ANNOUNCEMENT is not text or null");
  if (text !== text.trim())
    throw new Error("ANNOUNCEMENT starts or ends with a space");
  if ([...text].length > ANNOUNCEMENT_CHARS)
    throw new Error(`ANNOUNCEMENT is over ${ANNOUNCEMENT_CHARS} characters`);
  if (/[\u0000-\u001f\u007f\u2028\u2029]/.test(text))
    throw new Error("ANNOUNCEMENT is more than one line");
  if (/[<>]|:\/\/|\bwww\./i.test(text))
    throw new Error("ANNOUNCEMENT carries markup or a link");
  return text;
}

// Throws when anything set by hand above is not a file an app can trust.
export function checkSettings(settings = {}) {
  const s = {
    android: ANDROID,
    ios: IOS,
    tvos: TVOS,
    visionos: VISIONOS,
    pitchServers: PITCH_SERVERS,
    features: FEATURES,
    social: SOCIAL,
    announcement: ANNOUNCEMENT,
    ...settings,
  };
  checkPlatform("ANDROID", s.android);
  checkIos(s.ios);
  checkPlatform("TVOS", s.tvos);
  checkPlatform("VISIONOS", s.visionos);
  checkPitchServers(s.pitchServers);
  checkFeatures(s.features);
  checkSocial(s.social);
  checkAnnouncement(s.announcement);
  return s;
}

// What the web says about the iPhone app while the version that plays online with
// the web is in TestFlight and not yet in the App Store (onlinePlay newer than
// appStore), else null. One plain sentence, no version numbers.
export function onlineNote(ios = IOS) {
  return ios.onlinePlay !== null &&
    compareVersion(ios.onlinePlay, ios.appStore) > 0
    ? "On iPhone, the version that plays online with the web is in TestFlight, not yet on the App Store."
    : null;
}
export const ONLINE_NOTE = onlineNote();

const platform = (app) => ({
  appStore: app.appStore,
  onlinePlay: app.onlinePlay,
  supported: app.supported,
});

// The file: each Apple platform's three versions, the pitch server, the switches, the
// social release's switches and the line, as set above, and what the web is, from this build's release
// (src/site/release.js: the web's version, its newest engine and the older ones it
// still plays). No commit, no time, nothing about a visitor. `settings` overrides the
// values set above, for tests.
export function versionsFile(release, settings = {}) {
  const s = checkSettings(settings);
  return {
    schema: VERSIONS_SCHEMA,
    android: platform(s.android),
    ios: platform(s.ios),
    tvos: platform(s.tvos),
    visionos: platform(s.visionos),
    pitch: { servers: [...s.pitchServers] },
    features: { ...s.features },
    social: { ...s.social },
    announcement: s.announcement,
    web: {
      version: release.version,
      engines: [release.engine, ...(release.also ?? [])].filter(Boolean),
    },
  };
}
