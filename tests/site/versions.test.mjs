// /versions.json (src/site/versions.mjs, docs/VERSIONS.md): its shape is a contract with
// the iPhone app, the App Store's version is the one set by hand and never the
// repository's, and it says nothing but versions.
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import {
  ANNOUNCEMENT,
  ANNOUNCEMENT_CHARS,
  FEATURES,
  FEATURE_NAMES,
  IOS,
  ONLINE_NOTE,
  PITCH_SERVERS,
  SOCIAL,
  SOCIAL_NAMES,
  TVOS,
  VERSIONS_SCHEMA,
  VISIONOS,
  checkAnnouncement,
  checkFeatures,
  checkIos,
  checkPitchServers,
  checkPlatform,
  checkSettings,
  checkSocial,
  compareVersion,
  onlineNote,
  versionsFile,
} from "../../src/site/versions.mjs";
import {
  APPLE_TV_IN_STORE,
  PITCH_URL,
  VISION_IN_STORE,
} from "../../src/site/site.mjs";
import { releaseOf } from "../../tools/build.mjs";
import { carriedEngines } from "../../tools/lua-bundle.mjs";
import { cacheControl } from "../../tools/delivery-plan.mjs";

const pkg = JSON.parse(
  fs.readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
);
const VERSION = /^\d+\.\d+\.\d+$/;
const release = releaseOf(pkg.version, "a".repeat(40), carriedEngines());

test("the file has exactly the contract's fields", () => {
  const f = versionsFile(release);
  assert.deepEqual(Object.keys(f), [
    "schema",
    "android",
    "ios",
    "tvos",
    "visionos",
    "pitch",
    "features",
    "social",
    "announcement",
    "web",
  ]);
  assert.equal(f.schema, VERSIONS_SCHEMA);
  // every field since the first file was added beside the old ones: builds from 1.2.0
  // read `schema` and `ios` alone, unchanged, so the schema stays 1
  assert.equal(f.schema, 1);
  for (const p of ["ios", "tvos", "visionos", "android"])
    assert.deepEqual(Object.keys(f[p]), [
      "appStore",
      "onlinePlay",
      "supported",
    ]);
  assert.deepEqual(Object.keys(f.pitch), ["servers"]);
  assert.deepEqual(Object.keys(f.features), [
    "reels",
    "share",
    "openGames",
    "bestOf",
    "holler",
    "errorReports",
  ]);
  for (const v of Object.values(f.features)) assert.equal(typeof v, "boolean");
  assert.deepEqual(Object.keys(f.social), [
    "accounts",
    "pitches",
    "badges",
    "names",
    "bots",
    "typedNames",
    "chips",
    "emotes",
  ]);
  for (const v of Object.values(f.social)) assert.equal(typeof v, "boolean");
  assert.ok(f.announcement === null || typeof f.announcement === "string");
  assert.deepEqual(Object.keys(f.web), ["version", "engines"]);
  assert.match(f.ios.appStore, VERSION);
  for (const k of ["onlinePlay", "supported"])
    assert.ok(f.ios[k] === null || VERSION.test(f.ios[k]), k);
  assert.equal(f.web.version, pkg.version);
  // every engine the web carries, newest first, as their full versions
  assert.deepEqual(
    f.web.engines,
    carriedEngines().map((e) => e.version),
  );
  for (const v of f.web.engines) assert.match(v, VERSION);
  // no commit, no time, nothing that changes from build to build but a release
  assert.deepEqual(
    versionsFile(releaseOf(pkg.version, "b".repeat(40), carriedEngines())),
    f,
  );
  assert.doesNotMatch(JSON.stringify(f), /[0-9a-f]{40}|T\d\d:\d\d/);
});

test("the App Store's version is the one set by hand, never the repository's", () => {
  for (const version of ["9.9.9", "0.0.1", pkg.version]) {
    const f = versionsFile(releaseOf(version, null, carriedEngines()));
    assert.equal(f.ios.appStore, IOS.appStore);
    assert.equal(f.web.version, version);
  }
  // the values set today: 2.0.0 has been in the App Store since 2026-12-07; the web
  // plays engine 3.2 alone, so online play waits on 3.2.0, the first iPhone version on
  // it, and the note says so; the hard block is off unless the owner sets it
  assert.equal(IOS.appStore, "2.0.0");
  assert.equal(IOS.onlinePlay, "3.2.0");
  assert.equal(IOS.supported, null);
  assert.match(ONLINE_NOTE, /TestFlight, not yet on the App Store/);
  assert.ok(Object.isFrozen(IOS));
  // Apple TV 2.0.0 has been in the App Store since 2026-12-09 and plays online as the
  // iPhone does, from 3.2.0; Vision Pro 2.0.0 is in the store and plays no online game yet
  assert.deepEqual(
    { ...TVOS },
    {
      appStore: "2.0.0",
      onlinePlay: "3.2.0",
      supported: null,
    },
  );
  assert.deepEqual(
    { ...VISIONOS },
    {
      appStore: "2.0.0",
      onlinePlay: null,
      supported: null,
    },
  );
  // every switch on, no line
  for (const k of FEATURE_NAMES) assert.equal(FEATURES[k], true, k);
  assert.equal(ANNOUNCEMENT, null);
  // the social release's parts are built dark (Jamie, 2026-12-08): each goes on in
  // the pull request that releases it. Accounts went on for everyone on the web
  // (Jamie, 2026-12-09), and the rest of 2.1 with web 1.47.0 ("turn on everything you
  // can as long as it doesn't break the 2.0 games").
  assert.deepEqual(
    { ...SOCIAL },
    {
      accounts: true,
      pitches: true,
      badges: true,
      names: true,
      bots: true,
      // typed names, on for 3.0 (Jamie, 2026-12-10), /privacy/ saying so
      typedNames: true,
      // Chips and emotes, on together for 3.0 (Jamie, 2026-12-14)
      chips: true,
      emotes: true,
    },
  );
  for (const x of [IOS, TVOS, VISIONOS, PITCH_SERVERS, FEATURES, SOCIAL])
    assert.ok(Object.isFrozen(x));
});

test("a platform has an App Store version exactly when the site says it is in the store", () => {
  assert.equal(TVOS.appStore !== null, APPLE_TV_IN_STORE);
  assert.equal(VISION_IN_STORE, VISIONOS.appStore !== null);
  // the iPhone's is never null: builds from 1.2.0 take a file without it as no file
  assert.throws(() => checkIos({ ...IOS, appStore: null }), /not a version/);
  // a platform not in the store asks nothing of its builds
  const tv = (o) => () =>
    checkPlatform("TVOS", {
      appStore: null,
      onlinePlay: null,
      supported: null,
      ...o,
    });
  assert.doesNotThrow(tv({}));
  assert.throws(tv({ onlinePlay: "1.9.0" }), /no App Store version/);
  assert.throws(tv({ supported: "1.9.0" }), /no App Store version/);
  // in the store, the iPhone's rules
  assert.doesNotThrow(tv({ appStore: "2.0.0", onlinePlay: "1.9.0" }));
  assert.throws(tv({ appStore: "2.0.0", supported: "2.1.0" }), /newer/);
  assert.throws(tv({ appStore: "2.0" }), /not a version/);
});

test("the apps play where the web plays, on addresses an app will take", () => {
  assert.equal(PITCH_SERVERS[0], PITCH_URL);
  assert.deepEqual(
    [...PITCH_SERVERS],
    [
      "wss://pitch.throwingwood.workers.dev",
      "wss://throwingwood-pitches.throwingwood.workers.dev",
    ],
  );
  const f = versionsFile(release);
  assert.deepEqual(f.pitch.servers, [...PITCH_SERVERS]);
  assert.doesNotThrow(() => checkPitchServers());
  for (const bad of [
    [],
    ["ws://pitch.throwingwood.workers.dev"],
    ["https://pitch.throwingwood.workers.dev"],
    ["wss://pitch.throwingwood.workers.dev/ws"],
    ["wss://pitch.elsewhere.workers.dev"],
    ["wss://throwingwood.workers.dev.example.com"],
    [
      "wss://pitch.throwingwood.workers.dev",
      "wss://pitch.throwingwood.workers.dev",
    ],
    [null],
  ])
    assert.throws(() => checkPitchServers(bad), JSON.stringify(bad));
});

test("a switch is true or false, and the list is fixed", () => {
  assert.doesNotThrow(() => checkFeatures());
  assert.doesNotThrow(() => checkFeatures({ ...FEATURES, reels: false }));
  assert.throws(
    () => checkFeatures({ ...FEATURES, reels: "off" }),
    /true or false/,
  );
  assert.throws(
    () => checkFeatures({ ...FEATURES, newThing: true }),
    /exactly/,
  );
  const { holler, ...fewer } = FEATURES;
  assert.equal(holler, true);
  assert.throws(() => checkFeatures(fewer), /exactly/);
  // a switch set off reaches the file as false
  const f = versionsFile(release, { features: { ...FEATURES, holler: false } });
  assert.equal(f.features.holler, false);
  assert.equal(f.features.reels, true);
});

test("the announcement is one plain line or nothing", () => {
  assert.equal(checkAnnouncement(null), null);
  const ok = "Apple TV is in the App Store.";
  assert.equal(checkAnnouncement(ok), ok);
  assert.equal(versionsFile(release, { announcement: ok }).announcement, ok);
  assert.equal(checkAnnouncement("x".repeat(ANNOUNCEMENT_CHARS)).length, 120);
  for (const bad of [
    "",
    "   ",
    " padded",
    "x".repeat(ANNOUNCEMENT_CHARS + 1),
    "two\nlines",
    "a\u2028b",
    "<b>bold</b>",
    "See https://throwingwood.com",
    "See www.throwingwood.com",
    7,
  ])
    assert.throws(() => checkAnnouncement(bad), JSON.stringify(bad));
});

test("a value set by hand that an app could not trust fails the build", () => {
  assert.doesNotThrow(() => checkSettings());
  assert.throws(() =>
    versionsFile(release, {
      tvos: { appStore: null, onlinePlay: "1.0.0", supported: null },
    }),
  );
  assert.throws(() =>
    versionsFile(release, { pitchServers: ["wss://x.example"] }),
  );
  assert.throws(() => versionsFile(release, { announcement: "a\nb" }));
  assert.throws(() =>
    versionsFile(release, { ios: { ...IOS, supported: "9.0.0" } }),
  );
});

test("no build is shut out for a version the store lacks; online play may wait on TestFlight, and says so", () => {
  assert.doesNotThrow(() => checkIos());
  const at = (o) => () => checkIos({ ...IOS, ...o });
  // onlinePlay ahead of the store: allowed, with the note
  assert.doesNotThrow(at({ onlinePlay: "1.2.0", appStore: "1.1.0" }));
  assert.match(
    onlineNote({ appStore: "1.1.0", onlinePlay: "1.2.0", supported: null }),
    /TestFlight, not yet on the App Store/,
  );
  // once the store has it, or with no floor, no note
  for (const onlinePlay of ["1.1.0", "1.0.0", null])
    assert.equal(
      onlineNote({ appStore: "1.1.0", onlinePlay, supported: null }),
      null,
    );
  assert.throws(at({ supported: "1.2.0", appStore: "1.1.0" }), /newer/);
  assert.throws(at({ supported: "1.1.0", onlinePlay: "1.0.0" }), /supported/);
  assert.throws(at({ appStore: "1.1" }), /not a version/);
  assert.throws(at({ appStore: null }), /not a version/);
  assert.throws(at({ onlinePlay: "soon" }), /not a version/);
  assert.doesNotThrow(at({ onlinePlay: null, supported: null }));
  assert.doesNotThrow(at({ onlinePlay: "1.1.0", supported: "1.0.0" }));
  assert.ok(compareVersion("1.10.0", "1.9.0") > 0);
  assert.ok(compareVersion("1.0.0", "1.0.0") === 0);
  assert.ok(compareVersion("0.9.9", "1.0.0") < 0);
});

test("it stays tiny", () => {
  // the apps read at most 16 KB (throwingwood-ios AppVersions.maxBytes)
  const text = JSON.stringify(versionsFile(release)) + "\n";
  assert.ok(text.length < 2048, `${text.length} bytes`);
});

test("it is cached briefly, never for long", () => {
  // names-words.json, the newest engine's name words for the apps, the same
  // and look.json, the served look, and hollers.json, the hollers' list
  for (const key of [
    "versions.json",
    "names-words.json",
    "look.json",
    "hollers.json",
  ]) {
    const c = cacheControl(key);
    assert.equal(c, "public, max-age=300, s-maxage=60", key);
    assert.doesNotMatch(c, /immutable/, key);
  }
});

test("the social switches: exactly the list, each true or false", () => {
  assert.deepEqual(SOCIAL_NAMES, [
    "accounts",
    "pitches",
    "badges",
    "names",
    "bots",
    "typedNames",
    "chips",
    "emotes",
  ]);
  assert.equal(checkSocial(), SOCIAL);
  assert.doesNotThrow(() =>
    checkSocial({
      accounts: true,
      pitches: false,
      badges: false,
      names: false,
      bots: false,
      typedNames: false,
      chips: false,
      emotes: false,
    }),
  );
  assert.throws(() => checkSocial({ accounts: false }), /exactly/);
  assert.throws(
    () =>
      checkSocial({
        accounts: false,
        pitches: false,
        badges: true,
        names: false,
        bots: false,
        typedNames: false,
        chips: false,
        emotes: false,
        x: true,
      }),
    /exactly/,
  );
  assert.throws(
    () =>
      checkSocial({
        pitches: false,
        accounts: false,
        badges: false,
        names: false,
        bots: false,
        typedNames: false,
        chips: false,
        emotes: false,
      }),
    /exactly/,
  );
  assert.throws(
    () =>
      checkSocial({
        accounts: "yes",
        pitches: false,
        badges: false,
        names: false,
        bots: false,
        typedNames: false,
        chips: false,
        emotes: false,
      }),
    /true or false/,
  );
  assert.throws(() => checkSocial(null), /exactly/);
  assert.throws(
    () =>
      checkSettings({
        social: {
          accounts: 1,
          pitches: false,
          badges: false,
          names: false,
          bots: false,
          typedNames: false,
          chips: false,
          emotes: false,
        },
      }),
    /true or false/,
  );
  const f = versionsFile(release, {
    social: {
      accounts: true,
      pitches: false,
      badges: false,
      names: false,
      bots: false,
      typedNames: false,
      chips: false,
      emotes: false,
    },
  });
  assert.deepEqual(f.social, {
    accounts: true,
    pitches: false,
    badges: false,
    names: false,
    bots: false,
    typedNames: false,
    chips: false,
    emotes: false,
  });
});
