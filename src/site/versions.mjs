// /versions.json: which versions of Throwing Wood are current, so an app can tell its
// player to update (the owner, 2026-11-28: "we should make sure that Throwing Wood is
// able to push users to update so we can push old Kubb Engines out ASAP"). The contract
// is docs/VERSIONS.md; the iPhone app reads it (throwingwood-ios docs/ONLINE.md
// "Telling a player to update").
//
// IOS below is the one place these are set, by a person, on a release. Nothing in it is
// read from the repository's own versions: the App Store's version is what the App Store
// has, never what an app's main says (a build in review is not in the store).
//
// - appStore: the newest version in the App Store. Set it the day Apple releases a
//   version, never before. An iPhone build older than it shows a quiet "A new version
//   is out" line on its first screen.
// - onlinePlay: the oldest version that may still play online. A build older than it
//   plays the computer and practice as before, but online play shows one card: update
//   to play online. Raise it when the web drops the last engine such a build carries
//   (docs/ENGINES.md "The iPhone builds people have").
// - supported: the oldest version that may be played at all, or null (the default):
//   a build older than it shows one card on launch, update to keep playing, and nothing
//   else. Off unless the owner sets it: an app must not stop working arbitrarily (App
//   Review's guidelines), so set it only for a reason a player would accept,
//   such as a build that can no longer play anyone.
//
// Each is "major.minor.patch". onlinePlay and supported are never newer than appStore
// (a test holds it), so a player is never told to update to a version they cannot get.
export const IOS = Object.freeze({
  appStore: "1.1.0",
  onlinePlay: "1.1.0",
  supported: null,
});

// The file's own version: raised only when a field changes meaning or goes. A reader
// ignores fields it does not know, and a file whose `schema` it does not know.
export const VERSIONS_SCHEMA = 1;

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

// Throws when IOS is not a file an app can trust.
export function checkIos(ios = IOS) {
  if (!SEMVER.test(ios.appStore ?? ""))
    throw new Error(`IOS.appStore is not a version: ${ios.appStore}`);
  for (const key of ["onlinePlay", "supported"]) {
    const v = ios[key];
    if (v === null) continue;
    if (!SEMVER.test(v ?? ""))
      throw new Error(`IOS.${key} is not a version or null: ${v}`);
    if (compareVersion(v, ios.appStore) > 0)
      throw new Error(
        `IOS.${key} ${v} is newer than the App Store's ${ios.appStore}`,
      );
  }
  if (
    ios.supported !== null &&
    ios.onlinePlay !== null &&
    compareVersion(ios.supported, ios.onlinePlay) > 0
  )
    throw new Error("IOS.supported is newer than IOS.onlinePlay");
  return ios;
}

// The file: the iPhone app's three versions and what the web is, from this build's
// release (src/site/release.js: the web's version, its newest engine and the older ones
// it still plays). No commit, no time, nothing about a visitor.
export function versionsFile(release, ios = IOS) {
  checkIos(ios);
  return {
    schema: VERSIONS_SCHEMA,
    ios: {
      appStore: ios.appStore,
      onlinePlay: ios.onlinePlay,
      supported: ios.supported,
    },
    web: {
      version: release.version,
      engines: [release.engine, ...(release.also ?? [])].filter(Boolean),
    },
  };
}
