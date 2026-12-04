# Engines the site carries

A match belongs to the engine it was started on: its `match.engine` major.minor, for its
whole life (the engine's `docs/VERSIONING.md`). A new minor can change how a throw goes,
so a match from an older minor only plays as it was played on that minor's engine.

## The rule: play on the newest, replays for 28 days

**Every match is played on the newest engine; an engine a newer release replaces is
carried 28 more days for replays only.** The owner, 2026-12-04: "I think we should allow
replays for 28 days, so we have to keep every released engine for 28 days… and the
history of the game (without a replay, just the stats and a valid link) can stay for 1
year". So a finished match can be watched again for 28 days after it ends
(`src/replay/window.js`; the api applies the window, backend/api/API.md "The replay
window"), on its own engine, which the site still carries; after that its link shows
the result, for a year.

- A new minor is vendored with `--keep` (`npm run vendor:sync -- --tag vX.Y.0 --keep
--repo ../kubb-engine`). The engine it replaces moves to `vendor/engines/<mm>/`, pinned
  in `older` with `replaysUntil`, 28 days from the sync. `npm run vendor:check` warns once
  that day has passed, and `node tools/vendor.mjs drop <mm>` then drops it.
- An older engine the site carries is for looking back only: the page announces the
  newest alone on a pitch (`Pitch.carries`), so a new match is never started on it, and a
  kept unfinished match against the computer from it is not continued (`keptSave` is
  given the newest). A match on it in play elsewhere (an iPhone that has not updated) can
  be watched.
- An iPhone build on an older minor still cannot share a pitch with the web ("Playing
  together").

Before 2026-12-04 the rule was the newest engine only, the owner, 2026-12-01, with
engine 1.10.0: "No person other than me has played any of these. Just drop backward
compatibility and playing saved games as a requirement until we get further along."

This suspends the rule of 2026-11-22 (the site carried its own engine and those of the
current App Store, TestFlight Beta and TestFlight Dev builds of the iPhone app: "Web
will support the CURRENT App Store release and the CURRENT Test Flight Dev and Beta
releases."). The table of the iPhone builds people have is no longer kept here; App
Store Connect is the record of what each build carries. When the owner puts the rule
back, the table comes back with it.

So, until 2026-12-04, with each new minor:

- vendor it with `--drop` (`npm run vendor:sync -- --tag vX.Y.0 --drop --repo
../kubb-engine`), and drop any older minor still carried (`node tools/vendor.mjs drop
<major.minor>`), so `older` in `vendor/engine.json` is empty;
- a saved game, kept replay, shared link or reel made on an older engine need not work.
  Each fails cleanly with one plain sentence and never crashes ("Looking back at a
  match"); a reel already made is a video and still plays;
- an iPhone build on another minor cannot share a pitch with the web: the lobby says who
  needs to update ("Playing together"), and `onlinePlay` in `src/site/versions.mjs` names
  the first iPhone version on the web's engine (docs/VERSIONS.md).

Web 1.25.0 (2026-12-02) carries 1.13.0 alone (a person's default aims keep the king out of
the line, and "The king is in the way" while the line as aimed meets it). It dropped 1.12.0,
which web 1.23.0 and 1.24.0 carried alone (the inkast's signed aim tables, the computer's
baton to go with its current hand); 1.23.0 dropped 1.11.0, which web 1.22.0 carried alone
(every pitch flat); 1.22.0 dropped 1.10.0, which web 1.21.0 had carried alone for the same
night; 1.21.0 dropped 1.9 (1.9.1) and 1.8 (1.8.1),
which the App Store's 1.4.0 and the TestFlight builds up to 1.6.0 carry: those builds can
no longer play online with the web. The iPhone's 1.7.0 is on 1.11 and its 1.8.0 on 1.12,
so neither shares a pitch with web 1.25.0; `onlinePlay` names 1.9.0, the first iPhone
version on 1.13, which goes to TestFlight within the hour of this release so that the two
never disagree for long (1.13 shares no match with 1.12).

## Vendoring

`vendor/engine/` is the newest engine, kubb-engine at the tag in `vendor/engine.json`,
byte for byte, never edited by hand. The supported set is written in that one file (its
`tag`, and `older`, empty while the rule above stands), read by the build, the registry
and the reels' `REEL_ENGINES`.

| Command                                       | What it does                                                                                                  |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `npm run vendor:sync -- --tag v1.13.1`        | A patch: moves the engine of that minor to the tag.                                                           |
| `npm run vendor:sync -- --tag v1.14.0 --drop` | A new minor that replaces the newest and drops it (not done while the 28 days of replays stand).              |
| `npm run vendor:sync -- --tag v1.14.0 --keep` | A new minor, the old one carried beside it in `vendor/engines/<mm>/` for replays until its `replaysUntil`.    |
| `npm run vendor:sync`                         | Writes every pinned engine again at its own tag, and `backend/pitch-server/names-words.json` from the newest. |
| `node tools/vendor.mjs drop 1.9`              | Stops carrying an older engine (once `vendor:check` says its 28 days are over).                               |
| `npm run vendor:check`                        | Every pinned engine against its own manifest and bundle hash, and nothing unpinned under `vendor/engines/`.   |

The page plays on the newest alone. Since 2026-12-02 it registers no second room engine
(`useOlderEngine` is gone) and its menu has no "Also plays" line; an older engine kept
for its 28 days of replays is loaded through the registry only when one of its matches
is looked back at (`engineFor` in `startReplay`, `Pitch.showSealed`, the embed), and the
Game draws and reads the score sheet from it while that match is on screen. The rest of the machinery for several engines (the
registry's map, `--keep`, the per-engine Lua bundles, `REEL_ENGINES` lists, the lobby's
negotiation) still works with an empty `older`, and `tests/engine/vendor.test.mjs`,
`tests/net/engines-replay.test.mjs` and `tests/reel/engines.test.mjs` keep it tested
against a second engine made at test time. `REEL_ENGINES` and `/version.json`'s `also`
and `detail` keep their shape: the api and reel functions and the iPhone and TV apps read
them.

## Playing together

A pitch plays on the room's engine, the newest the host and every player carry
(`pitch.engineFor`; the engine's `docs/PITCH.md` "The room's engine"). The page announces
`me = { engine: "1.13+engines", engines: ["1.13"] }`. A player whose client carries no
engine in common (an iPhone build on 1.9 or 1.8, an old tab) leaves the pitch unable to
start, and the lobby says so kindly, naming nobody as at fault (`Pitch.blockedText`,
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
window"), and each place says how it ended with `EXPIRED_REPLAY` ("A match can be
watched again for 28 days after it ends. This one's replay has expired."):

| Where                                  | What it does                                                                                                                                                                              |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A shared match's page, a wiped pitch's | Card with the winner as its title ("Lucky Larch won"), the result line and the sentence; HIGHLIGHT REEL when one was made, JOIN THIS PITCH for a wiped pitch, HOME (`Pitch.showExpired`). |
| A pitch's lobby                        | No WATCH THE LAST MATCH; the result line and the sentence under the link (`Lobby.setLast`).                                                                                               |
| The embed, `/e/<code>`                 | Its quiet card: the result as the title and the sentence (the pages function's `expired`).                                                                                                |
| The link's preview                     | The result, without "Watch the replay."; the reel's video while it lives.                                                                                                                 |
| A new reel                             | The api answers `why: "expired"`; a reel already made is answered as before.                                                                                                              |

A kept match whose snapshot holds a name the game did not make is refused the same way,
with "This match has a name the game did not make, so it cannot be shown."
(`NAMES_REPLAY`; docs/MULTIPLAYER.md "Names").

- **Records and reports** (`src/net/record.js`, `report.js`) name the engine that played
  (`engine.version`) and the bundle it was loaded from (`luaFor` in `src/site/config.js`).
- **The tools** (`tools/engines.mjs`): `games:replay` and `reports:replay` play each
  match or report on its own engine where the checkout carries it, else on the newest
  (`--engine <mm>` plays all on one); a snapshot of another minor is refused by its
  engine tag, and the tools say so.
- **Tests**: the newest engine plays the kept replay (`tests/fixtures/replay-north-south.json`,
  `node tools/replay-fixture.mjs`) on every check and its golden corpus when the engine or
  wasmoon changed (`npm run golden`); an old match's sentence in every place above is
  `tests/game/engines-client.test.mjs`.

Removed with 1.9 and 1.8 (web 1.21.0, 2026-12-02): `vendor/engine` at 1.9.1 and
`vendor/engines/1.8`, the kept replay fixtures `replay-north-south-1.8.json` and the
unused `-1.4.json`, and the tests that only a carried 1.8 could exercise: the throw to go
on a 1.8 pitch (the 1.10 pitch keeps it), a spectator replaying a shared 1.8 score, a
pitch negotiating 1.8 with the App Store's build, a raise watched on 1.8. With the
changing ground went `src/render/terrain-detail.js`, its contour tests and the Beach
test that the sand a throw left was drawn. The snapshot fixtures
(`tests/fixtures/snap-*.json`) were moved to 1.10's form: the engine tag and no `wear`.
With 1.10 (web 1.22.0) went `vendor/engine` at 1.10.0; the fixtures were moved to 1.11
again (the kept replay played afresh, the snapshots retagged). With 1.11 (web 1.23.0) went
`vendor/engine` at 1.11.0; the fixtures were moved to 1.12 the same way (the kept replay
played afresh on seed 12, where Lucky Larch still takes the king; seed 8 now ended in a
resignation; the snapshots retagged). With 1.12 (web 1.25.0) went `vendor/engine` at
1.12.0; the fixtures were moved to 1.13 the same way (the kept replay played afresh on seed
12, unchanged but for the engine its hashes name: 1.13 changed only a person's default aims,
and the kept match is the computer's against itself; the snapshots retagged).
The older engines removed before (1.7, 1.5, 1.4, 1.0, 0.18 and earlier) are in this
file's history.
