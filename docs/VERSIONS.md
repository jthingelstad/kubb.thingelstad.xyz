# Telling players to update, and the apps' remote settings

The owner, 2026-11-28: "do we have a good way to remove those old versions and give a nice
message to users to upgrade? If not we should make sure that Throwing Wood is able to push
users to update so we can push old Kubb Engines out ASAP."

A match belongs to the engine major.minor it started on, and a pitch plays on the newest
engine every member carries (docs/ENGINES.md). Since 2026-12-08 the web keeps the engine a
new minor replaces live until a person retires it, so the App Store's iPhone, a minor
behind, still plays online with it; an iPhone build older than every engine the web
plays cannot, and an iPhone build already in people's hands says only what it said the
day it shipped. So the site says, in one small public file,
which versions are current, and the iPhone app from 1.2.0 reads it and tells its player,
calmly, when to update. The web is current on every load; a tab left open is told by
freshness (docs/CLIENT.md "Version and freshness").

## /versions.json

The apps' one remote settings file (the owner, 2026-12-08: "one remote settings file for
the apps"). The Apple apps take days through App Review while the web and the cloud ship
any time, so what the apps must be able to follow without a new build is said here: which
versions are current on each Apple platform, where the pitch server is, on/off switches
for the riskier features, and one line to show.

Built by `tools/build.mjs` from `versionsFile` in `src/site/versions.mjs` and served at
`https://throwingwood.com/versions.json` with `Cache-Control: public, max-age=300,
s-maxage=60` (`cacheControl` in `tools/delivery-plan.mjs`). It is a plain static file: a
GET carries nothing but what any request for a file on the site carries, the site sets no
cookie on it and counts nothing about it, and it holds no commit, time or anything about
whoever asks. `/version.json` (no s) is a different file: the deployed web release, for a
browser tab's freshness, never cached.

```json
{
  "schema": 1,
  "ios": { "appStore": "2.0.0", "onlinePlay": "1.9.0", "supported": null },
  "tvos": { "appStore": null, "onlinePlay": null, "supported": null },
  "visionos": { "appStore": "2.0.0", "onlinePlay": null, "supported": null },
  "pitch": {
    "servers": [
      "wss://pitch.throwingwood.workers.dev",
      "wss://throwingwood-pitches.throwingwood.workers.dev"
    ]
  },
  "features": {
    "reels": true,
    "share": true,
    "openGames": true,
    "bestOf": true,
    "holler": true,
    "errorReports": true
  },
  "announcement": null,
  "web": { "version": "1.44.3", "engines": ["1.13.10"] }
}
```

The fields are a contract with the Apple apps (throwingwood-ios docs/ONLINE.md "Telling
a player to update"). A reader ignores fields it does not know, and treats a file it
cannot read, or whose `schema` is not one it knows, as no file at all: nothing changes.
Everything after `ios` was added on 2026-12-08 beside the first file's fields, so the
schema stayed 1: builds from 1.2.0 read `schema` and `ios` alone, as before.

| Field              | Meaning                                                                                                                                                                                                                                                                           |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `schema`           | The file's own version, 1. Raised only when a field changes meaning or goes.                                                                                                                                                                                                      |
| `ios.appStore`     | The newest iPhone and iPad version in the App Store, `major.minor.patch`. Never null. A build older than it shows a quiet line on its first screen: an update is available.                                                                                                       |
| `ios.onlinePlay`   | The oldest iPhone version that may play online, or null for no limit. A build older than it plays the computer and practices as before; online play shows one card instead: update to play online.                                                                                |
| `ios.supported`    | The oldest iPhone version that may be played at all, or null (the default). A build older than it shows one card on launch, update to keep playing, and nothing else.                                                                                                             |
| `tvos`, `visionos` | The same three fields for the Apple TV app and the Vision Pro app, each platform's own App Store release. `appStore` is null while the platform is not in the App Store, and then both floors are null too.                                                                       |
| `pitch.servers`    | The pitch server's addresses, newest first, at least one: each `wss://<name>.throwingwood.workers.dev`, no path. The first is where an app plays; the others reach the same pitches (backend/pitch-server/README.md "Two addresses") and still answer for builds that carry them. |
| `features.<name>`  | A switch for one of the apps' riskier features: `false` is off. Anything else (true, absent, another value, no file) is on. The names are below.                                                                                                                                  |
| `announcement`     | One line an app may show on its first screen, or null: plain text, 1 to 120 characters, no line break, no link, no markup.                                                                                                                                                        |
| `web.version`      | The web game's version (`package.json`).                                                                                                                                                                                                                                          |
| `web.engines`      | Every engine the web carries, newest first, as full versions (`vendor/engine.json`): the live ones and any kept for replays alone.                                                                                                                                                |

The switches (`FEATURES`), each for a fault found in the field, until a fixed build is out:

| Switch         | Off means                                                                                                                     |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `reels`        | No highlight reel is asked for (the api's `reel`); a match's reel card does not show.                                         |
| `share`        | Sharing a match against the computer is not offered (the api's `share`).                                                      |
| `openGames`    | The open games list is hidden (the pitch server's `GET /open`); a pitch's link or code still joins and watches.               |
| `bestOf`       | A host's lobby offers one game, no best-of series; a series already on a pitch plays on, and a guest plays what the host set. |
| `holler`       | HOLLER is neither sent nor shown.                                                                                             |
| `errorReports` | The app sends no error reports (API.md "An error report from an app").                                                        |

The web reads none of `tvos`, `visionos`, `pitch`, `features` or `announcement`: it ships a
change by deploying.

Every value is set by a person, in one place: `IOS`, `TVOS`, `VISIONOS`, `PITCH_SERVERS`,
`FEATURES` and `ANNOUNCEMENT` at the top of `src/site/versions.mjs`; the `web` values are
read from the build. `checkSettings` fails the build on any value an app could not trust:
`supported` newer than `appStore` (no build is shut out for a version the store lacks), a
floor on a platform not in the store, an address that is not a throwingwood.workers.dev
`wss://`, a switch that is not true or false or not on the list, an announcement that is
not one plain line. `tests/site/versions.test.mjs` holds the shape and today's values;
`validate:site` holds the built file to the source, the first pitch server to the web's own
`PITCH_URL`, each platform's `appStore` to `APPLE_TV_IN_STORE` and `VISION_IN_STORE`
(`src/site/site.mjs`), and the file under 2 KB (the apps read at most 16 KB).

`onlinePlay` may be newer than `appStore` while the version that plays online with the
web is in TestFlight and not yet in the App Store (the owner, 2026-12-02; web 1.25.0 is
on the newest engine alone: `appStore` 1.4.0, on engine 1.8, and `onlinePlay` 1.9.0, the
first iPhone version on 1.13, in TestFlight within the hour of this release). While it is, the web says so in plain words wherever it tells
someone about the iPhone app (`ONLINE_NOTE`): after a pitch's update line ("On iPhone,
the version that plays online with the web is in TestFlight, not yet on the App Store.")
and in /ios/'s "Test new versions". The iPhone app's reader takes a floor newer than the
App Store's as a file it cannot read, so its builds keep what they last read and send
nobody to a store that cannot help yet. Set `appStore` the day Apple releases 1.9.0 and
the note goes by itself: Apple released it on 2026-12-03, `appStore` is 1.9.0 and there
is no note.

### What the Apple apps mirror

A build that reads the whole file (the iPhone, iPad, Apple TV and Vision Pro apps from
the first build that takes this section) does this, and nothing else:

1. **Fetch** as today (`UpdateCheck`): a plain GET of
   `https://throwingwood.com/versions.json`, ephemeral session, no cookies, 10 s, 200
   only, at most 16 KB, at launch and on PLAY ONLINE, at most every 6 hours (30 minutes
   after a failed ask), the last good file kept on the device. A debug or simulator build
   reads this machine's preview as now.
2. **Schema**: `schema` must be 1; otherwise, or for a file that is not JSON, keep what was
   last read (none: the build's own defaults).
3. **Versions**: read your own platform's block: the iPhone and iPad `ios`, the Apple TV
   `tvos` (until now it read `ios`), Vision Pro `visionos` (until now it read nothing).
   The rules are `ios`'s, as `AppVersions.parse` has them, with one more: `appStore` may be
   null, and then the platform is in no store and the block says nothing (`current`). A
   block missing, or one that is not valid by those rules, says nothing, and the other
   parts of the file still count. A Vision Pro with `onlinePlay` set keeps its solo game
   and practice.
4. **Pitch server**: take the first of `pitch.servers` that is a `wss://` URL whose host
   ends in `.throwingwood.workers.dev`, with no user, port, path, query or fragment; none
   such, or no list, is the build's own `PitchEndpoints.productionServer`. A debug or
   simulator build keeps its local server and never takes one from the file. A pitch
   already joined keeps the address it was joined on until it ends. If the chosen address
   does not connect, the build may try its own built-in address once.
5. **Switches**: a feature is off only when `features.<name>` is exactly `false`. Off
   hides its way in (above), never mid-action: a reel already rendering may finish, a
   holler already on the screen may fade. Unknown names are ignored, and a build hides
   only what it has.
6. **Announcement**: a string of 1 to 120 characters with no control character, shown as
   plain text (no Markdown, no link detection) on the first screen, in the quiet place of
   the update line and never over it; closing it hides that exact text for good on the
   device, and a different text shows afresh. Anything else is no announcement.
7. **Error reports** go to the api's `report` while `errorReports` is on (API.md "An error
   report from an app").

### What the owner edits

Each is one line at the top of `src/site/versions.mjs`, by pull request. It is live once the
merge has deployed, and an app sees it at its next ask (at launch and on PLAY ONLINE, at
most every few hours).

1. **A new App Store version is out**: set `appStore` to it, the day Apple releases it,
   never before (a build in review is not in the store). Every older build from 1.2.0 on
   shows "A new version is out" with UPDATE.
2. **Old builds should update to play online**: set `onlinePlay` to the oldest version that
   still shares an engine with the web, typically once the App Store has a version on the
   web's newest engine; then retire the older engine those builds play (`node
tools/vendor.mjs retire <mm>`, docs/ENGINES.md), in the same pull request or after it,
   never before. Builds older than it, from 1.2.0 on, keep the computer and practice and
   get one card in place of online play, once the App Store has that version (above).
3. **Old builds should not be played at all**: set `supported`. Off (null) by default and
   meant to stay off: App Review's guidelines do not let an app stop working arbitrarily,
   so set it only for a reason a player would accept, and put it back to null when the
   reason has gone.

4. **Apple TV or Vision Pro is released**: set that platform's `appStore` (in `TVOS` or
   `VISIONOS`) the day Apple releases it, with `APPLE_TV_IN_STORE` or `VISION_IN_STORE` in
   `src/site/site.mjs` in the same pull request (validate:site holds them together), and
   its floors as the iPhone's where they apply.
5. **A feature misbehaves in the field**: set its switch in `FEATURES` to `false`; set it
   back to `true` once a build with the fix is out (and `onlinePlay` or `appStore` sends
   players to it).
6. **Something to tell app players**: set `ANNOUNCEMENT` to one plain line, and back to
   null when it has had its day. It announces nothing that is not live (AGENTS.md "The
   site").
7. **The pitch server moves**: change `PITCH_URL` in `src/site/site.mjs` and put the new
   address first in `PITCH_SERVERS`; keep the old one listed while builds carry it.

Builds before 1.2.0 (1.0.0 and 1.1.0) do not read the file: whatever they show today is
what they will show.

## What a pitch says

When a member's build is too old to share an engine with the rest, the pitch cannot start
(`blockedText` in `src/net/pitch.js`, the words in `src/net/update-words.js`), and nobody
is named as at fault:

- the host: "Lucky Larch needs to update Throwing Wood before this pitch can start." (the
  names the lobby shows, "Lucky Larch and Bold Birch need ..." for several), and the same
  if START is pressed anyway;
- everyone else: "A player here needs to update Throwing Wood before this pitch can
  start." ("Some players here need ..." for several);
- both of those followed by `ONLINE_NOTE` while it is set (above);
- the player whose page is the one behind: "This pitch needs the newest version of the
  game. Reload the page to update." (an iPhone from 1.2.0: "Update Throwing Wood to keep
  playing with friends." with UPDATE);
- a match already on a version this page no longer plays: "This match is on an older
  version of Throwing Wood, which this page no longer plays. You can watch it, and play the
  next one once everyone has updated."

A lobby whose players share no version also asks `/version.json` at once, in case this tab
is the one left open across a deploy. When the deploy it finds changed the engines the
site plays (`enginesChanged` in `src/site/release.js`), the notice says "A new version is
out: reload to keep playing with friends" with RELOAD (after the match on a pitch with one
on).
