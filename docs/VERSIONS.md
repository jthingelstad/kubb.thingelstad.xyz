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
  "tvos": { "appStore": "2.0.0", "onlinePlay": "1.9.0", "supported": null },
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
  "social": {
    "accounts": true,
    "pitches": true,
    "badges": true,
    "names": true,
    "bots": true,
    "typedNames": true,
    "chips": true,
    "emotes": true
  },
  "announcement": null,
  "web": { "version": "3.0.4", "engines": ["3.0.3", "2.1.2", "1.13.13"] }
}
```

The fields are a contract with the Apple apps (throwingwood-apple docs/ONLINE.md "Telling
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
| `social.<name>`    | A switch for one part of the social release (2.1), built dark: on only when exactly `true`. Anything else (false, absent, another value, no file) is off, the opposite of `features`. The names are below.                                                                        |
| `announcement`     | One line an app may show on its first screen, or null: plain text, 1 to 120 characters, no line break, no link, no markup.                                                                                                                                                        |
| `web.version`      | The web game's version (`package.json`): since 3.0.4 its major.minor is the App Store release's (AGENTS.md "The version and What's new"). For reading only: no app compares it; the `ios`, `tvos` and `visionos` floors are the apps' own versions.                               |
| `web.engines`      | Every engine the web carries, newest first, as full versions (`vendor/engine.json`): the live ones and any kept for replays alone.                                                                                                                                                |

The switches (`FEATURES`), each for a fault found in the field, until a fixed build is out:

| Switch         | Off means                                                                                                                     |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `reels`        | In the Apple apps, no highlight reel is asked for and SHARE is hidden. The web makes no reels (3.0.24); it stays `true`.      |
| `share`        | Sharing a match against the computer is not offered (the api's `share`).                                                      |
| `openGames`    | The open games list is hidden (the pitch server's `GET /open`); a pitch's link or code still joins and watches.               |
| `bestOf`       | A host's lobby offers one game, no best-of series; a series already on a pitch plays on, and a guest plays what the host set. |
| `holler`       | HOLLER is neither sent nor shown.                                                                                             |
| `errorReports` | The app sends no error reports (API.md "An error report from an app").                                                        |

The social release's switches (`SOCIAL`; Jamie, 2026-12-08: everything new is built dark
behind switches and goes on as a coordinated 2.1, though a web-only part such as accounts
may go on first, so long as nothing a 2.0 app sees changes). Each starts `false`, and the
pull request that releases a part sets it `true`. A part taken out goes from the list
(`kidMode` went in web 1.51.0, with Kid itself; Jamie, 2026-12-09): absent is off to
every reader, so `schema` stays. Accounts went on for everyone on the
web in web 1.45.0 (Jamie, 2026-12-09), and every other part in web 1.47.0 (Jamie,
2026-12-09: "turn on everything you can as long as it doesn't break the 2.0 games"), after
pitch server 18 and the pitches stack's `Badges` went on:

| Switch       | On means                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `accounts`   | Signing in with an email (the api's `account` routes), the player card, and the Account rows in Settings (docs/CLIENT.md "Accounts").                                                                                                                                                                                                                                                                                                            |
| `pitches`    | Finding a game (docs/MULTIPLAYER.md "Finding a game"): revision 3 joins with the player's card, the house pitches, Playing now's join and watch, pitches near me, a pitch's place and Watch a pitch.                                                                                                                                                                                                                                             |
| `badges`     | The badge moment at a match's end, the api's badge counts and claims (docs/CLIENT.md "Badges"). Needs `accounts`.                                                                                                                                                                                                                                                                                                                                |
| `names`      | The name builder's reels (the engine's themed words) and a pitch's own name, spun from its scene's words (docs/CLIENT.md). Needs `accounts`, and a pitch server deployed with the themed words.                                                                                                                                                                                                                                                  |
| `bots`       | "Bot" for "computer" in every word the game's pages show (`src/ui/bot-words.js`): PLAY A BOT, Bot level, a seat's " · bot". The engine's names, prefs and counts keep "computer".                                                                                                                                                                                                                                                                |
| `typedNames` | (3.0) A signed-in player types their own name and each lasting pitch's name, judged by the api (backend/api/API.md "Typed names", which sends the name to Claude Haiku). The api reads the same switch: off, it takes only names the game makes. Built dark, on since web 1.80.0 with /privacy/ saying so (Jamie, 2026-12-10).                                                                                                                   |
| `chips`      | (3.0) Chips on the profile: the balance, today's five baseline kubbs and the newest payments (backend/api/API.md "Chips"). The api pays chips whatever this says, from the day it went out (Jamie, 2026-12-13: no back-pay); this only shows them. Built dark (the api's `preview` showed them to the accounts `src/chips/chips.json` names), on for everyone since web 3.0.25 with `emotes` (Jamie, 2026-12-14). Needs `accounts` and `badges`. |
| `emotes`     | (3.0) Emotes (docs/EMOTES.md): the emote button in a match, replacing the Holler, for a signed-in player or watcher; the emote shop and favorites from the profile; Most used on a profile and a pitch card; emotes in a replay. The api and the pitch server keep emotes whatever this says; this only shows them. Built dark, on for everyone since web 3.0.25 with `chips` (Jamie, 2026-12-14). Needs `accounts`, `pitches` and `badges`.     |

The 2.0 apps ignore the block (a reader ignores fields it does not know). The web reads
`social` and nothing else here, once a page, through `socialOn(name)` in
`src/net/social.js`: one GET of the page's own `/versions.json` at start, and every part
is off on any failure (no answer, not JSON, another `schema`, a value that is not
`true`). On 127.0.0.1 and localhost alone, `?social=accounts,pitches` turns the named
parts on for a test. The web reads none of `tvos`, `visionos`, `pitch`, `features` or
`announcement`: it ships a change by deploying.

Every value is set by a person, in one place: `IOS`, `TVOS`, `VISIONOS`, `PITCH_SERVERS`,
`FEATURES`, `SOCIAL` and `ANNOUNCEMENT` at the top of `src/site/versions.mjs`; the `web` values are
read from the build. `checkSettings` fails the build on any value an app could not trust:
`supported` newer than `appStore` (no build is shut out for a version the store lacks), a
floor on a platform not in the store, an address that is not a throwingwood.workers.dev
`wss://`, a switch (in `FEATURES` or `SOCIAL`) that is not true or false or not on the list, an announcement that is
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
   hides its way in (above), never mid-action: a holler already on the screen may fade. Unknown names are ignored, and a build hides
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
7. **A part of the social release goes on**: set its switch in `SOCIAL` to `true`, in the
   pull request that releases it (for accounts, with the /privacy/ and /support/ changes).
8. **The pitch server moves**: change `PITCH_URL` in `src/site/site.mjs` and put the new
   address first in `PITCH_SERVERS`; keep the old one listed while builds carry it.

Builds before 1.2.0 (1.0.0 and 1.1.0) do not read the file: whatever they show today is
what they will show.

## /names-words.json

The newest engine's name words, for the apps' engines to check names with (the engine's
docs/NAMES.md "Words from the host", docs/SESSION.md "Names", docs/CLIENTS.md "1.13.11").
Adding words to the lists is an engine patch, so the web, on the newest patch, can make a
name from a word an App Store build's engine lacks, and that build refused the match ("This
match has a name the game did not make"). Since engine 1.13.11 a host can give its engine a
newer release's words as data, and the checks take names made from them.

Written by `tools/build.mjs` from the newest vendored engine's own `names.words` answer
(`engineWords` in `tools/names-words.mjs`), never by hand, and served at
`https://throwingwood.com/names-words.json`, and at the same path on play.throwingwood.com
(files are served on both hosts), with `Cache-Control: public, max-age=300, s-maxage=60`,
as versions.json. It is the same text as the pitch server's
`backend/pitch-server/names-words.json`, which `check` holds to the same engine, so the
words the pitch server checks with and the words the apps are given are one. `validate:site`
holds the built file to the engine's answer, hash included, to the pitch server's copy, and
to the engine's own `names.extend` taking it; `tools/deploy.mjs` checks the live bytes.
A plain static file, like versions.json: no cookie, nothing counted, nothing about whoever
asks. The web reads none of it: its engine bundles the newest words already.

The object is exactly `names.words`: `lists`, `shapes`, `max`, `never`, `defaults`,
`version`, `rules` and `hash` (FNV-1a of the rest, as the engine makes it). About 5 KB; the
engine takes at most 256 KB.

### What the Apple apps mirror

The iPhone, iPad, Apple TV and Vision Pro apps, from the first build on engine 1.13.11:

1. **Feature-detect**: only an engine whose `engineVersion().features` holds
   `"servedNames"` is given the words. An older engine is left as it is.
2. **Fetch** over HTTPS a plain GET of `https://throwingwood.com/names-words.json`
   (never from a pitch, a peer or a match), as versions.json is fetched: ephemeral
   session, no cookies, 10 s, 200 only, at most 256 KB, at launch and when the app comes
   back to the front when the words last read are more than 6 hours old (30 minutes after
   a failed ask), the last good text kept on the device and given at launch before the
   fetch answers. A debug
   or simulator build reads this machine's preview.
3. **Give** the file's text, as it came, to each engine state before a lobby, a resync or a
   replay is checked: `kubbCall("names.extend", { words: <text> })`. A new Lua state needs
   it again; a build that carries several engines gives each its own call.
4. **Failure means the bundled words**: a failed fetch, a file that is not JSON, or an
   answer of `ok: false` changes nothing, and the engine keeps the words it had (its bundled
   words when there were none). Show nothing to the player either way, and never block a
   match on it.
5. **Generation does not change**: names are still rolled and picked with `names.roll` and
   the pickers, which offer the bundled words only. `names.words` still answers the bundled
   words; `names.extend`'s answer (`version`, `hash`, `served`, `added`) says which words
   the checks now use.

## /look.json

How the game looks, served (the owner, 2026-12-08: "judiciously move those static
definition items into data that we serve"; the engine's docs/SESSION.md "Look",
docs/CLIENTS.md "1.13.12"). Since engine 1.13.12 a scene's colours, the kubb sets' paint
and the pieces' bare wood, crown and Night and Techno colours are one document, and a host
can give its engine a served one with `look.apply`: `wood.palette`, `wood.sets` and
`wood.piece` then answer with it. It is paint only: no physics, rule, hash or replay reads
it (the engine's tests play golden matches under a recoloured look).

Written by `tools/build.mjs` as the newest vendored engine's `look.make` of the web's
recolouring, `src/render/look-over.json` (`{}`: the engine's bundled look), never by hand
(`engineLook` in `tools/look.mjs`), and served at `https://throwingwood.com/look.json` and
the same path on play.throwingwood.com, with `Cache-Control: public, max-age=300,
s-maxage=60`, as versions.json. `validate:site` holds the built file to the engine's
answer and to the engine's own `look.apply` taking it; `tools/deploy.mjs` checks the live
bytes. The renderer's painted sets and scene colours (`src/render/painted-sets.json`,
`scene-paints.json`: since engine 1.13.13 every scene's ground and piece paint, its sky,
cone and scenery, and Night's and Techno's lights) are made from the same look at vendor sync
(`tools/render-paints.mjs`), so what the web bundles is what it serves.

**Recolouring without an app release**: edit `src/render/look-over.json` (only scenes, sets
and pieces the engine has, only keys it has; colours as integers 0 to 0xffffff, alphas 0
to 1), run `node tools/render-paints.mjs`, and merge. The engine refuses anything else, and
the build fails. What a look cannot change: shapes, line and ring widths, which sets a
scene offers, a scene's surface, new scenes or sets, a detail or emblem kind no renderer
draws, field lines that read under 3:1 on their pitch (engine 1.13.13 refuses that look
whole), and the renderer's own colours outside the engine: the controls' skins
(`NIGHT_SKIN`, `NEON_SKIN`, Black & White's), sand and snow on the day minimap, and the
colours written into the drawing code (Court's and Mars's details, cabins, tents, rocks).

The object is the engine's `look.doc`: `format` (1), `scenes`, `sets`, `pieces` and `hash`
(FNV-1a of the rest, as the engine makes it). About 15 KB; the engine takes at most 64 KB.

The web page gives it to its newest engine as the apps do (`takeServedLook` in
`src/render/look.js`) and, when the engine takes it, lays it over the renderer's tables;
anything else keeps the build's.

### What the Apple apps mirror

The iPhone, iPad, Apple TV and Vision Pro apps, from the first build on engine 1.13.12:

1. **Feature-detect**: only an engine whose `engineVersion().features` holds
   `"servedLook"` is given the look. An older engine is left as it is.
2. **Fetch** over HTTPS a plain GET of `https://throwingwood.com/look.json`, as
   names-words.json is fetched: ephemeral session, no cookies, 10 s, 200 only, at most
   64 KB, at launch and back at the front when last read more than 6 hours ago (30 minutes
   after a failed ask); the last good text is kept on the device.
3. **Give** the kept text, as it came, to the engine that answers `wood.*` before anything
   reads the colours: `kubbCall("look.apply", { look: <text> })`. Check a fetched text with
   `look.check` before keeping it.
4. **Failure means the bundled look**: a failed fetch, a file that is not JSON, or an
   answer of `ok: false` changes nothing; the engine keeps the look it had, whole, never
   part of one. Show nothing either way.
5. **A look from a newer engine** (a scene, set or key the app's engine does not have) is
   refused whole, and that app draws its bundled look until it updates.

## /hollers.json

The hollers' list as the web plays it (2.1.2, the Hollers board): `src/net/hollers.json`,
copied by `tools/build.mjs` and served at `https://throwingwood.com/hollers.json` and the
same path on play.throwingwood.com, with `Cache-Control: public, max-age=300,
s-maxage=60`, as versions.json. `validate:site` holds the built file to the source and
`tools/deploy.mjs` checks the live bytes. A new word reaches an app without an update.

The object: `groups` (each `id`, `name`, `phrases`, in the sheet's order), `emoji`,
`lobby` (between games), `moments` (`kubb`, `double`, `miss`, `king`, `tight`: three
each for the moment row) and `retired` (shown when received, never offered). An app
fetches it as it fetches look.json, keeps the last good text, and keeps its bundled list
on any failure; it shows a received holler only when it is on the list it holds
(docs/MULTIPLAYER.md, "What the iPhone app mirrors").

## /badges.json

Every badge, served (the owner, 2026-12-10: "I would like to have badges be server focused
so that we can add new badges WITHOUT an App Store release cycle"). The engine's badges
(`badges.list`, kind `play`: what a match's facts add up) with the server's own laid over
them, `src/badges/badges-over.json`: badges the api counts from what it keeps, which no
engine needs to know. Written by `tools/build.mjs` (`engineServed` in
`tools/badges-list.mjs`, from `src/badges/served.js`), never by hand, and served at
`https://throwingwood.com/badges.json` and the same path on play.throwingwood.com with
`Cache-Control: public, max-age=300, s-maxage=60`. `validate:site` holds the built file
to the newest engine's list and the over file, and every icon it names to a file;
`tools/deploy.mjs` checks the live bytes; `tests/badges/served.test.mjs` holds the over
file to its rules.

The object:

- `v` (1), `families` (the engine's four, then `special`), `familyNames`, `levels`
  (`beginner`, `club`, `pro`, `one`), `levelNames` (`one` is "Got it"), `adornments`
  (the king's steps, 10, 30 and 60 levels) and `icons.sizes` (64, 128, 256, 512).
- `badges`, the engine's first in its order, then the over file's: `{ id, kind, family,
name, words, levels, icon }`. `kind` is `play` (the engine's), `count`, `event`,
  `first` or `build` (the api's: API.md "Badges"). `levels` is `{ beginner, club, pro }`
  (the count each level needs) or, for a badge had or not, `{ one: 1 }`. `icon` is a
  path template, `/art/badges/<id>-{level}-{size}.png`, on the list's own host.

**Adding a badge without an app release**: an entry in `src/badges/badges-over.json` of a
kind the api already counts (an id of letters only, at most 24, the pitch server's card
rule; at most 40 badges in all, what a card holds), its picture in `tools/art/art.json`
and `npm run art`, and a pull request. Merged, the site serves it, the api counts it and
every client that reads this list shows it. A new kind (something the api does not count
yet) is an api change first, in the same pull request; still no app release.

### What the Apple apps mirror

The iPhone, iPad, Apple TV and Vision Pro apps, from the first 3.0 build:

1. **Fetch** over HTTPS a plain GET of `https://throwingwood.com/badges.json`, as
   look.json is fetched: ephemeral session, no cookies, 10 s, 200 only, at most 64 KB,
   at launch and back at the front when last read more than 6 hours ago (30 minutes after
   a failed ask); the last good text is kept on the device.
2. **Check** it before keeping it: `v` is 1 and `badges` a list of at most 40. Keep each
   badge whose `id` is 1 to 24 letters, `name` 1 to 32 characters, `words` at most 140,
   and `levels` at least one of `beginner`, `club`, `pro`, `one` as a whole number; drop
   the others, and a badge listed twice after its first. A family not in `families` is
   added after them.
3. **Draw any badge the list names**, whatever its `kind`, including kinds the app has
   never heard of: name, words, family, its levels, its icon. A badge's levels are the
   ones its `levels` names, in the order `beginner`, `club`, `pro`, `one`: three pips or
   one. A one-level badge shows no bar and no counts: "Got it" (`levelNames.one`) and the
   day it came, or "Not yet". "N of M levels" sums every badge's own levels.
4. **Icons**: a badge the app bundles art for draws its bundled art; any other draws
   `icon` with `{level}` and `{size}` filled in (the smallest of `icons.sizes` that covers
   the pixels drawn), from the list's host, cached like any image. The ring is in the
   picture.
5. **Levels from the api**: `GET account/badges` and a card's `badges` may name any id in
   the list. `level` `"one"` is rank 1 (a card's `b` already carries 1). A level the app
   cannot place (an id the list it holds lacks) is not drawn, never a crash.
6. **Failure means the engine's list**: offline, a failed fetch, a file that is not JSON
   or not version 1: use the kept text, else the engine's `badges.list` (all `play`, three
   levels). Show nothing either way.
7. **The badge moment stays the engine's**: what a match just added is worked out from
   the engine's own badges at a match's end, as now. The api's kinds show on the board
   from the next `account/badges`.
8. **Tester**: a TestFlight build sends the header `x-throwing-wood-channel: testflight`
   on every signed-in api call (`Bundle.main.appStoreReceiptURL` ending in
   `sandboxReceipt`, or the app's own build flag); an App Store build sends none. The api
   keeps it once (API.md "Badges").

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

## Android

The `android` block follows the same three version rules as the Apple platforms.
All three values stay null until the Google Play listing is live. The release
workflow takes the Play app signing certificate SHA-256 fingerprint from the
`ANDROID_CERT_SHA256` repository variable and publishes the association for
`com.throwingwood.app` on both hosts. The GitHub Preview APK
(`com.throwingwood.app.preview`) is listed always, with its signing certificate
in `tools/build.mjs` (`ANDROID_PREVIEW_CERT`), so its pitch and tag links open the
app. Without the Play fingerprint the Play app's links still open in the browser.
