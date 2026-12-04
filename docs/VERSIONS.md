# Telling players to update

The owner, 2026-11-28: "do we have a good way to remove those old versions and give a nice
message to users to upgrade? If not we should make sure that Throwing Wood is able to push
users to update so we can push old Kubb Engines out ASAP."

A match belongs to the engine major.minor it started on, and a pitch plays on the newest
engine every member carries (docs/ENGINES.md). Since 2026-12-01 the web carries the newest
engine alone, so an iPhone build on an older engine cannot play online with it, and an
iPhone build already in people's hands says only what it said the day it shipped. So the site says, in one small public file,
which versions are current, and the iPhone app from 1.2.0 reads it and tells its player,
calmly, when to update. The web is current on every load; a tab left open is told by
freshness (docs/CLIENT.md "Version and freshness").

## /versions.json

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
  "ios": { "appStore": "1.9.0", "onlinePlay": "1.9.0", "supported": null },
  "web": { "version": "1.25.0", "engines": ["1.13.0"] }
}
```

The fields are a contract with the iPhone app (throwingwood-ios docs/ONLINE.md "Telling
a player to update"). A reader ignores fields it does not know, and treats a file it
cannot read, or whose `schema` is not one it knows, as no file at all: nothing changes.

| Field            | Meaning                                                                                                                                                                                            |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `schema`         | The file's own version, 1. Raised only when a field changes meaning or goes.                                                                                                                       |
| `ios.appStore`   | The newest iPhone version in the App Store, `major.minor.patch`. A build older than it shows a quiet line on its first screen: an update is available.                                             |
| `ios.onlinePlay` | The oldest iPhone version that may play online, or null for no limit. A build older than it plays the computer and practices as before; online play shows one card instead: update to play online. |
| `ios.supported`  | The oldest iPhone version that may be played at all, or null (the default). A build older than it shows one card on launch, update to keep playing, and nothing else.                              |
| `web.version`    | The web game's version (`package.json`).                                                                                                                                                           |
| `web.engines`    | Every engine the web carries, newest first, as full versions (`vendor/engine.json`).                                                                                                               |

The `ios` values are set by a person, in `IOS` in `src/site/versions.mjs`, and nowhere
else; the `web` values are read from the build. `supported` may not be newer than
`appStore` (`checkIos`; the build fails otherwise), so no build is shut out for a version
the store lacks. `tests/site/versions.test.mjs` holds the shape, and `validate:site` holds
the built file to the source.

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

### What the owner edits

Each is one line in `IOS` in `src/site/versions.mjs`, by pull request. It is live once the
merge has deployed, and an app sees it at its next ask (at launch and on PLAY ONLINE, at
most every few hours).

1. **A new App Store version is out**: set `appStore` to it, the day Apple releases it,
   never before (a build in review is not in the store). Every older build from 1.2.0 on
   shows "A new version is out" with UPDATE.
2. **Old builds should update to play online**: set `onlinePlay` to the oldest version that
   still shares an engine with the web, typically when an engine is dropped (since
   2026-12-01 the web carries the newest engine alone: docs/ENGINES.md). Builds older than
   it, from 1.2.0 on, keep the computer and practice and get one card in place of online
   play, once the App Store has that version (above).
3. **Old builds should not be played at all**: set `supported`. Off (null) by default and
   meant to stay off: App Review's guidelines do not let an app stop working arbitrarily,
   so set it only for a reason a player would accept, and put it back to null when the
   reason has gone.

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
