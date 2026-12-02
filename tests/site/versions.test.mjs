// /versions.json (src/site/versions.mjs, docs/VERSIONS.md): its shape is a contract with
// the iPhone app, the App Store's version is the one set by hand and never the
// repository's, and it says nothing but versions.
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import {
  IOS,
  ONLINE_NOTE,
  VERSIONS_SCHEMA,
  checkIos,
  compareVersion,
  onlineNote,
  versionsFile,
} from "../../src/site/versions.mjs";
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
  assert.deepEqual(Object.keys(f), ["schema", "ios", "web"]);
  assert.equal(f.schema, VERSIONS_SCHEMA);
  assert.equal(f.schema, 1);
  assert.deepEqual(Object.keys(f.ios), ["appStore", "onlinePlay", "supported"]);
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
  // the values set today: 1.4.0 has been in the App Store since 2026-11-30; the
  // hard block is off unless the owner sets it
  assert.equal(IOS.appStore, "1.4.0");
  // web 1.25.0 carries engine 1.13 alone (the owner, 2026-12-02): the first iPhone
  // version on it is 1.9.0, in TestFlight, not yet in the App Store
  assert.equal(IOS.onlinePlay, "1.9.0");
  assert.equal(IOS.supported, null);
  assert.equal(
    ONLINE_NOTE,
    "On iPhone, the version that plays online with the web is in TestFlight, not yet on the App Store.",
  );
  assert.ok(Object.isFrozen(IOS));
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

test("it is cached briefly, never for long", () => {
  const c = cacheControl("versions.json");
  assert.equal(c, "public, max-age=300, s-maxage=60");
  assert.doesNotMatch(c, /immutable/);
});
