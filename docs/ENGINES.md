# Engines the site carries

A match belongs to the engine it was started on: its `match.engine` major.minor, for its
whole life (the engine's `docs/VERSIONING.md`). A new minor can change how a throw goes,
so a match from an older minor only plays as it was played on that minor's engine.

## The rule: play on the newest and the live, replays for 28 days

**A new engine minor does not cut anyone off: the engine it replaces stays live, so a
pitch still plays on it, until a person retires it; then it is carried 28 more days for
replays only.** The owner, 2026-12-08: "we need to bring back overlap for engine
versions. That was suspended in the 1.x release cycle to make it easier but that is now
a requirement with 2.0 and going forward... The web for sure needs to support multiple
versions." Engines are versioned by release since then (kubb-engine docs/VERSIONING.md
"Versions follow the release"): the App Store's iPhone 2.0.0 plays engine 1.13, and the
next minor, 2.1.0, comes with app 2.1.0. So when the web takes 2.1, 1.13 stays live, and
a pitch with a 2.0.0 iPhone on it plays 1.13 while a pitch of web tabs (or 2.1 iPhones)
plays 2.1. Since web 1.75.0 the newest is 3.0 (app 3.0), with 2.1 live for the 2.1.2
apps (TestFlight build 675) and 1.13 for the App Store's 2.0.

- **Sync** a new minor with `--keep` (`npm run vendor:sync -- --tag vX.Y.0 --keep --repo
../kubb-engine`). The engine it replaces moves to `vendor/engines/<mm>/`, pinned in
  `older` with `live: true`. The build marks it `live` in the page's engines map
  (`configEngines`, `src/site/config.js`). What follows in the same pull request (web
  1.45.0, 2.1 beside 1.13): the kept replay fixture moves to the old engine's name and the
  newest's is written afresh (`tools/replay-fixture.mjs`); the tests that name the carried
  engines (the registry, the room's engines, the reels' `REEL_ENGINES`, the tools' engines,
  the version label's "Also plays") name both; browser tests of a pitch play the newest by
  default and the live older one where a page announces only it; and the new minor's
  CHANGELOG and docs/CLIENTS.md section say what else the page must do (for 2.1, Kid:
  docs/CLIENT.md "Kid matches"; for 3.0, the pitch's fields: docs/MULTIPLAYER.md "Making
  a pitch"). A newest minor of 0 has no minor below it, so `tests/net/live-engines` uses
  the checkout's live older engine, and a match fixture played on the newest
  (`tests/fixtures/solo-3.0-seed2.json`, by `tools/reel/solo.mjs`) is written afresh.
- **Live** means the page announces it on a pitch beside the newest (`Pitch.carries` is
  `engines.live()`: the newest and each live older engine, newest first), so the room's
  engine (`pitch.engineFor`, "Playing together") is the newest every player and the host
  carry: the older one when a player's client carries nothing newer, the newest
  otherwise. Solo, practice and watch always start on the newest; a kept unfinished
  match against the computer on a live engine is continued on it (`keptSave` is given
  `engines.live()`). `vendor:check` names each live engine and when to retire it.
- **Retire** it (`node tools/vendor.mjs retire <mm>`) once `onlinePlay` in
  `src/site/versions.mjs` names no iPhone version on it, that is when the App Store has
  a version on a newer engine and `onlinePlay` has been raised to it (docs/VERSIONS.md).
  Retiring clears `live` and sets `replaysUntil`, 28 days on: no new match starts on it,
  and every match played on it can be watched again for its whole replay window
  (`src/replay/window.js`; backend/api/API.md "The replay window"). After that its link
  shows the result, for a year.
- **Drop** it (`node tools/vendor.mjs drop <mm>`) once `vendor:check` says its 28 days
  are over. A live engine is not dropped: it is retired first.
- An engine kept for replays alone is for looking back only: never announced, so a new
  match is never started on it, and a kept solo match on it is not continued. A match on
  it in play elsewhere can be watched.
- The first sync that keeps an engine live also changes `/engine/`'s "The site plays the
  newest version only." (`src/site/landing.mjs`, its site test): from then on the site
  plays the version before it too, on a pitch that needs it.

Before 2026-12-08 the rule was "play on the newest, replays for 28 days" (the owner,
2026-12-04): a replaced minor was kept for replays only, so an iPhone a minor behind
could not share a pitch with the web; and from 2026-12-01 to 12-04 the newest engine
alone, with no replays (engine 1.10.0: "Just drop backward compatibility and playing
saved games as a requirement until we get further along."). Before 2026-12-01 the site
carried the engines of the current App Store and TestFlight iPhone builds (the owner,
2026-11-22). Web 1.21.0 to 1.25.0 dropped engines 1.8 to 1.12 one by one; that history
is in this file's git log.

## Vendoring

`vendor/engine/` is the newest engine, kubb-engine at the tag in `vendor/engine.json`,
byte for byte, never edited by hand. The supported set is written in that one file (its
`tag`, and `older`: each older engine by major.minor, `live: true` or `replaysUntil`;
since web 1.75.0 the newest is 3.0 and `older` holds 2.1 and 1.13, both live, for the
2.1.2 and the App Store's 2.0 apps), read by the build, the registry and the reels'
`REEL_ENGINES`.

| Command                                      | What it does                                                                                                                                              |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run vendor:sync -- --tag v2.1.2`        | A patch: moves the engine of that minor to the tag (the newest or an older one; an older one stays as pinned).                                            |
| `npm run vendor:sync -- --tag v2.1.0 --keep` | A new minor, the old one carried beside it in `vendor/engines/<mm>/`, live.                                                                               |
| `npm run vendor:sync -- --tag v2.1.0 --drop` | A new minor that replaces the newest and drops it (not done while the rule above stands).                                                                 |
| `node tools/vendor.mjs retire 1.13`          | A live older engine stops playing new matches; kept for replays until its `replaysUntil`, 28 days on.                                                     |
| `node tools/vendor.mjs drop 1.13`            | Stops carrying a retired older engine (once `vendor:check` says its 28 days are over).                                                                    |
| `npm run vendor:sync`                        | Writes every pinned engine again at its own tag, and `backend/pitch-server/names-words.json` from the newest.                                             |
| `npm run vendor:check`                       | Every pinned engine against its own manifest and bundle hash, nothing unpinned under `vendor/engines/`; names each live engine, warns of one due to drop. |

How the page holds several engines: the registry (`src/engine/registry.js`) makes each
carried engine the first time it is asked for, one wasmoon state apiece; each one
loaded is registered with the room's logic too (`useOlderEngine`,
`src/net/room-engine.js` `addRoomEngine`), so a match on a live older engine is checked
move by move on its own engine (`roomMinor`). An engine kept for replays alone is loaded
only when one of its matches is looked back at (`engineFor` in `startReplay`,
`Pitch.showSealed`, the embed), and the Game draws and reads the score sheet from it
while that match is on screen. The menu has no "Also plays" line (since 2026-12-02).
`tests/engine/vendor.test.mjs` (keep, retire, drop), `tests/net/live-engines.test.mjs`
and `tests/game/live-engines.test.mjs` (a pitch on a live older engine, and one on the
newest), `tests/net/engines-replay.test.mjs` and `tests/reel/engines.test.mjs` keep
it tested against a second engine made at test time. `REEL_ENGINES` and
`/version.json`'s `also` and `detail` keep their shape: the api and reel functions and
the iPhone and TV apps read them.

## Playing together

A pitch plays on the room's engine, the newest the host and every player carry
(`pitch.engineFor`; the engine's `docs/PITCH.md` "The room's engine"). The page announces
the newest and each live older engine, `me = { engine: "3.0+engines", engines: ["3.0",
"2.1", "1.13"] }` today, with `engine` spoken down to the room's, `"1.13+engines"` on a
pitch that plays 1.13 (one with a 2.0 iPhone on it) or `"2.1+engines"` on one with a
2.1.2 iPhone. A player whose
client carries no engine in common (an iPhone build older than every live engine, an
old tab) leaves the pitch unable to start, and the lobby says so kindly, naming nobody as at fault (`Pitch.blockedText`,
`src/net/pitch.js`; the words in `src/net/update-words.js`; docs/VERSIONS.md "What a
pitch says"). A watcher never holds a pitch back. A match on an engine the page does not
carry is never played here: "This match is on an older version of Throwing Wood, which
this page no longer plays. You can watch it, and play the next one once everyone has
updated."

## Looking back at a match

A match made on an engine the site no longer carries cannot be played again, so every
place it can be opened fails kindly, with one sentence and nothing broken around it
(`OLD_REPLAY` in `src/replay/player.js`):

> This match was made on an older version of the game and can no longer be replayed.

| Where                                          | What it does                                                                                                             |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| WATCH THE LAST MATCH in the lobby              | Card "Cannot replay this match" with the sentence and OK; OK puts the lobby back (`Pitch.replayRefused`).                |
| A shared match's page, `/p/<code>` (sealed)    | Card "Cannot replay this match" with the sentence, HIGHLIGHT REEL (the reel card: its video needs no engine) and HOME.   |
| An observer at a wiped pitch with a kept match | The same card as a shared match's page.                                                                                  |
| The embed, `/e/<code>`                         | Its quiet card: the match's result as the title, the sentence, and OPEN THE PITCH; no engine is loaded.                  |
| A highlight reel already made                  | Plays: it is a stored MP4 under `reels/`; nothing runs the engine.                                                       |
| A new reel of an old match                     | The api answers `why: "engine"` (not in `REEL_ENGINES`); the reel card says so.                                          |
| Sharing an old match against the computer      | The share check refuses `why: "engine"`: "This match was played on another version of the game, so it cannot be shared." |
| A kept unfinished solo match                   | Card "Cannot continue this match", the sentence ending "continued"; OK, the normal start (`keptSave`).                   |

A match past its 28 days (`src/replay/window.js`) is not played either, whatever its
engine: the api answers its result instead of its replay (backend/api/API.md "The replay
window"), and each place says so in one sentence, `EXPIRED_REPLAY`: "This match is no
longer available for replay." (the owner, 2026-12-04: "We don't need all the details."):

| Where                                  | What it does                                                                                                                                                             |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A shared match's page, a wiped pitch's | Card with the winner as its title ("Lucky Larch won") and the sentence; HIGHLIGHT REEL when one was made, JOIN THIS PITCH for a wiped pitch, HOME (`Pitch.showExpired`). |
| A pitch's lobby                        | No WATCH THE LAST MATCH; "The last match is no longer available for replay." under the link (`Lobby.setLast`).                                                           |
| The embed, `/e/<code>`                 | Its quiet card: the result as the title and the sentence (the pages function's `expired`).                                                                               |
| The link's preview                     | The result, without "Watch the replay."; the reel's video while it lives.                                                                                                |
| A new reel                             | The api answers `why: "expired"`; a reel already made is answered as before.                                                                                             |

A kept match whose snapshot holds a name the game did not make is refused the same way,
with "This match has a name the game did not make, so it cannot be shown."
(`NAMES_REPLAY`; docs/MULTIPLAYER.md "Names").

- **Records and reports** (`src/net/record.js`, `report.js`) name the engine that played
  (`engine.version`) and the bundle it was loaded from (`luaFor` in `src/site/config.js`).
- **The tools** (`tools/engines.mjs`): `games:replay` and `reports:replay` play each
  match or report on its own engine where the checkout carries it, else on the newest
  (`--engine <mm>` plays all on one); a snapshot of another minor is refused by its
  engine tag, and the tools say so.
- **Tests**: each carried engine plays its own kept replay on every check, the newest
  `tests/fixtures/replay-north-south.json` (`node tools/replay-fixture.mjs`) and an older
  one `replay-north-south-<mm>.json` (`--engine <mm>`; a sync with `--keep` moves the
  old newest's fixture to its major.minor's name and the newest's is played afresh), and the newest its golden corpus when the engine or
  wasmoon changed (`npm run golden`); an old match's sentence in every place above is
  `tests/game/engines-client.test.mjs`.

Each dropped engine took its fixtures and the tests only it could exercise with it, and
the kept replay and snapshot fixtures were moved to the newest engine (the kept replay
played afresh, the snapshots retagged); what went with each, 1.8 to 1.12, and the
engines removed before them, is in this file's history.
