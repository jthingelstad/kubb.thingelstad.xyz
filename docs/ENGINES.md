# Engines the site carries

A match belongs to the engine it was started on: its `match.engine` major.minor, for its
whole life (the engine's `docs/VERSIONING.md`). A new minor can change how a throw goes,
so a match from an older minor only plays as it was played on that minor's engine.

## The rule

**The site carries its own engine and the engines of the iPhone builds people have, and
no others.** The owner, 2026-11-22, with every project at 1.0.0: "Web will support the
CURRENT App Store release and the CURRENT Test Flight Dev and Beta releases. At most the
web will support those three versions and whatever version it is running natively." And
of the Playdate: "Playdate is bundled so it is always with whatever it runs, it doesn't
matter."

So at most four engines: the newest (what the site plays on) and those of the three
current iPhone builds below. An engine is dropped when none of the three uses it, never
because a newer one exists. Before 1.0 the site carried the newest alone (the owner,
2026-11-21: "We should only support engines that we decide are worth supporting not just
ones that have published so that we can push players to the new engines." And: "We are
still in dev mode. Fine to push breaking changes."); support is still a decision, now with
this rule for it.

### The iPhone builds people have

The site cannot see App Store Connect, so this table is the record. Whoever uploads a
build or releases one changes its row in the same sitting (throwingwood-ios
docs/DISTRIBUTION.md says so), and a move to a new engine minor reads it first: `--keep`
for an engine a row still names, `--drop` only for one no row names.

| Build                             | App version       | Engine | As of      |
| --------------------------------- | ----------------- | ------ | ---------- |
| App Store                         | 1.4.0 (build 359) | 1.8.1  | 2026-11-30 |
| TestFlight Beta (outside testers) | 1.4.0 (build 359) | 1.8.1  | 2026-11-30 |
| TestFlight Dev (internal)         | 1.6.0 (build 410) | 1.9.1  | 2026-12-01 |

Read from App Store Connect on 2026-11-28. 1.1.0 (build 294), submitted for App Review on
2026-11-27, was approved: its review submission is complete and the version is ready for
sale, so it is the App Store's in place of 1.0.0 (build 260, the App Store's from
2026-11-24). Build 306, `1.2.0 (1.5.0)`, was uploaded for outside testers on 2026-11-28
(`scripts/testflight.sh --external`), and App Store Connect shows it valid; the Internal
group sees every build, so the Dev row moved to 306 at the time. It has not been submitted for App Review.
Whether outside testers have it yet was not read: the record names no Beta App Review
submission or pass for it, so the Beta row stays build 294 until someone sees 306 pass
for the Beta group and changes it. Build 306 carries 1.4 (1.4.2) and 1.0 beside 1.5, so
it still plays a pitch with someone on 1.1.0 or 1.0.0.

Build 359 of 1.4.0 replaced 356 in Internal on 2026-11-29. Both carry
1.8.1, 1.7.0, 1.5.0 and 1.4.2. Build 359 preserves solo replay history when
continuing a game from App Store build 294. App Store Connect marked 359
valid and App Store eligible. It was assigned to external Beta and submitted
for Beta App Review at 9:39 PM Central. On November 30, App Store Connect confirmed that outside testers had 359. The US App Store released 1.4.0 at 8:33 AM Central that morning.

Internal testers received build 371 of 1.5.0 on November 30. It adds Thrower’s View
for hand raises and uses the same four engines as build 359. App Store Connect marked
371 valid for internal testing and ready for external beta submission.

At 6:24 p.m. Central on November 30, App Store Connect listed 1.6.0 build 377 as valid and in testing with the Internal group. It carries 1.9.0 for new matches, along with 1.8.1, 1.7.0, 1.5.0 and 1.4.2 for earlier games. The App Store and external Beta both had 1.4.0 build 359.

On December 1, App Store Connect listed 1.6.0 build 380 in testing with the Internal
group. Clock and Linear now measure the swing from touch timestamps. Build 380 carries
the same engines as build 377.

Later on December 1, the Internal group received iPhone build 393 with engine 1.9.1.
It reuses Beach terrain ink during camera turns. The patch preserves the throw hashes
and shares 1.9 pitches with the web's 1.9.0.

Later on December 1, the Internal group received iPhone build 409.
It adds the opt-in Direct throw and keeps engine 1.9.1 for new matches.
It shares 1.9 pitches with the web's 1.9.0.

At 10:39 p.m. Central on December 1, build 410 of 1.6.0 was uploaded from `6249abf` with
`scripts/testflight.sh --external`, and App Store Connect listed it as valid. It is the
first 1.6.0 build that outside testers can be given: 377 through 409 were internal only.
It has not been assigned to the Beta group or submitted for Beta App Review, so the Beta
row stays build 359 until that happens. Its engines are those of build 409.

**No row names 1.0 any more, so the site dropped it** (web 1.9.0, 2026-11-28; the owner:
"now that 1.1 is in the App Store I would like to deprecate 1.0 out of the web side").
Anyone still on iPhone 1.0.0 (build 260) can no longer share a pitch with the web and is
told to update ("Playing together"), and a kept match made on 1.0 can no longer be
replayed here ("Looking back at a match").

| Web 1.20.0 engine | Used for                                                                      |
| ----------------- | ----------------------------------------------------------------------------- |
| 1.9.1             | New matches on the web and shared 1.9 pitches with iPhone builds 393 and 409. |
| 1.8.1             | Existing 1.8 matches and shared pitches with iPhone builds 359 and 371.       |

**No row names 1.7 or 1.5 any more, so the site dropped them** (web 1.20.0, 2026-12-01;
the owner: "drop 1.7 and 1.5 and move the web to 1.9.1 in one release"). Every row is
on 1.8.1 or 1.9.1. Anyone still on iPhone 1.3.0 (build 319, on 1.7) or 1.2.0 (build
306, on 1.5) can no longer share a pitch with the web and is told to update ("Playing
together"), and a kept match made on 1.7 or 1.5 can no longer be replayed here
("Looking back at a match"). The same release moved 1.9 to the patch 1.9.1, which the
iPhone's Dev builds 393 and 409 already carry: no hash changed (its golden corpus is
1.9.0's), and it adds `groundDelta`, which the web does not call yet.

Web 1.18.0 keeps 1.8.1 for the App Store and external TestFlight build.
It drops 1.4 from the web's four-engine set. An older client that shares only
1.4 must update to join a match. The web can still open a 1.4 score sheet when
it has the sheet, but can no longer replay the throws.

The site selects the newest minor all seated players carry. The chosen engine owns
the scene options, physics and replay for that match. A new 1.9 Beach match keeps the effect of impacts on the sand. The 1.8 release sync used
`vendor:sync -- --tag v1.8.0 --keep` to carry 1.7 beside the new engine, then
`vendor:sync -- --tag v1.8.1` to replace the 1.8 patch. The patch preserves every throw hash.

- 1.9 came with web 1.18.0 (2026-11-30) and moved to the patch 1.9.1 with web 1.20.0
  (2026-12-01; `vendor:sync -- --tag v1.9.1`, no `--keep` or `--drop`, since a patch
  replaces its minor). 1.9.1 adds `groundDelta`, the ground rectangles that changed since
  the last read, for a client that feature-detects it; the complete `ground` call is
  unchanged and no hash changed, so it shares every match with 1.9.0.
- 1.7 (1.7.0) and 1.5 (1.5.0) were dropped on 2026-12-01 with
  `node tools/vendor.mjs drop 1.7` and `node tools/vendor.mjs drop 1.5` (web 1.20.0),
  once no row named either (the owner: "drop 1.7 and 1.5 and move the web to 1.9.1 in
  one release"). A pitch with a player on iPhone
  1.3.0 or 1.2.0 now has no engine in common and START is off, and a kept or shared
  match made on 1.7 or 1.5 can no longer be replayed; a highlight reel already made of one
  still plays.
- 1.7 came with web 1.10.0 (2026-11-29). Its throws changed (`throws: "changed"`: the faithful pieces, a weighed tournament
  set, switched on by the pointer tune; the computer's tilt apart from its shake, so its
  batons rarely helicopter), so 1.7 shares no match with 1.5 and its golden corpus is its
  own (29 matches, 1,162 actions). On 1.7 every throw the page computes is computed in
  slices (the engine's `slices`; docs/CLIENT.md "Sliced throws"): whole, a hit into a
  pile costs up to about a second on a phone's browser. There is no 1.6: the engine went
  from 1.5.0 to 1.7.0.
- 1.5 came with web 1.8.0 (2026-11-28; `vendor:sync -- --tag v1.5.0 --keep`,
  1.4 moved to `vendor/engines/1.4/`). Its throws changed (`throws: "changed"`: the square
  arrival on a person's Easy, Standard and Hard throw and the club and pro computers',
  carried as the throw action's new `launch.tip`; the computer's king-safe baton,
  field.king, at every level; the computer's choices on a stream of their own), so 1.5
  shares no match with 1.4 and its golden corpus is its own (29 matches, 1173 hashes).
  Its snapshot names its engine (`engine: { name, match }`), and a 1.5 engine refuses
  another minor's snapshot: a match in progress, kept or replayed on 1.4 plays on the
  carried 1.4 (the solo match kept on the device too: `readSave` with every carried
  engine, resumed on its own). 1.5 is the engine that checks a shared match move by move
  (docs/MULTIPLAYER.md "Checked move by move"); a match on 1.4 or 1.0 is checked only
  for its senders ("On a mixed pitch" there).
- 1.4 came with web 1.5.0 (2026-11-26), vendored with `--keep`, and moved to the patch
  1.4.1 with web 1.5.2 (2026-11-27; `vendor:sync -- --tag v1.4.1`, no `--keep` or
  `--drop`, since a patch replaces its minor): the end camera is a person's eyes on the
  player's baseline that turn with the throw, and the held raise camera stands over the
  lying group, with no hash changed (its golden corpus is 1.4.0's), so it shares every
  match with 1.4.0 and with builds 284 and 291 alike. It moved to the patch 1.4.2 with
  web 1.6.1 (2026-11-28; `vendor:sync -- --tag v1.4.2`, again no `--keep` or `--drop`):
  a malformed action from another client (a bad `at`, a bad resignation side, a throw's
  numbers that are not finite, fields a baton to go should not have) is refused with
  `ok = false` and leaves the session as it was, where 1.4.1 could raise an error or
  leave the session unusable; the page resyncs on either (`drain` in `src/net/pitch.js`).
  No call, field or hash changed, so 1.4.2 shares every match with 1.4.1 and 1.4.0 and
  with the iPhone builds on 1.4. 1.4 brings the throw levels
  (1.3), the view from one side, the computer's turn fast or skipped, raising in any
  order and the throw to go (the engine's docs/CLIENTS.md, docs/SESSION.md).
- 1.0 (1.0.0) was dropped on 2026-11-28 with `node tools/vendor.mjs drop 1.0` (web 1.9.0),
  the day 1.1.0 replaced 1.0.0 in the App Store and no row named 1.0 any more (the owner:
  "now that 1.1 is in the App Store I would like to deprecate 1.0 out of the web side").
  It had been kept beside 1.4 since web 1.5.0 (2026-11-26) for the App Store's 1.0.0.
  1.0 and 1.4 share no match, so a pitch with a player on 1.0 alone now has no engine in
  common and START is off, and a kept or shared match made on 1.0 can no longer be
  replayed; a highlight reel already made of one still plays.
- 1.0 (1.0.0) replaced 0.18 (0.18.0) with
  `--drop` on 2026-11-22. 1.0.0 is the released engine, a major by declaration (the
  owner, 2026-11-22: "lets move all four projects to version 1.0.0 and tag those
  releases. We will use that version to submit to the App Store as well."): no format
  changes, but its physics differs (standing kubbs take their seat in the turf, a baton
  rocking in a groove from its first step), so it shares no match with 0.18 (the engine's
  docs/CLIENTS.md "1.0 on top" and docs/VERSIONING.md 1.0.0), and web and iPhone move
  together. Its `pitch.engineFor` leaves computer seats out itself. A kept match of 0.18
  can no longer be replayed. 0.18 had replaced 0.16 (0.16.0) the same day (the web never
  carried 0.17), 0.16 had replaced 0.15 (0.15.1), 0.15 had replaced 0.13 (0.13.4) (the
  web never carried 0.14), and 0.9 (0.9.0), 0.8 (0.8.2) and 0.7 (0.7.4) were carried
  until 2026-11-21 and were dropped then.
- The supported set is written in one place: `vendor/engine.json`, its top-level `tag`
  (the newest) and `older` (by major.minor; 1.8 today). The build, the registry and
  the reels' `REEL_ENGINES` read it; there is no other list. This page says why.
- Carrying an older minor again, or keeping one when a new minor arrives, is a decision
  made when the newer one is vendored, never an accident: `vendor:sync` stops on a new
  minor until it is told `--keep` (carry the old one in `vendor/engines/<mm>/`) or
  `--drop`. The default answer is `--drop`.
- One engine per major.minor. A patch replaces its minor's engine.

The version label a player sees names the newest: `1.20.0 (1.9.1)`, with "Also plays
1.8.1" under it in MENU while older engines are carried (docs/CLIENT.md
"Version and freshness"). A match names its own engine, never the app's version.

Engine 0.13 renamed the shared pitch's directory `room/` to `pitch/`; the bridge
(`roomCall` in `src/net/room-engine.js`) says `pitch.`, the engine's own spelling (the
file keeps its name). `tools/lua-bundle.mjs` (`DIRS`) and `tools/vendor.mjs`
(`ENGINE_DIRS`) still list `room/` too and skip a directory an engine does not have, so
an older minor could be carried again without a tool change.

## Vendoring

`vendor/engine/` is the newest engine. An older minor the site carries would be
`vendor/engines/<major.minor>/`, laid out the same way. None is ever edited by hand.

| Command                                       | What it does                                                                                                  |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `npm run vendor:sync -- --tag v0.13.4`        | A patch: moves the engine of that minor to the tag.                                                           |
| `npm run vendor:sync -- --tag v0.14.0 --drop` | A new minor that replaces the newest: matches of 0.13 can then no longer be replayed (below).                 |
| `npm run vendor:sync -- --tag v0.14.0 --keep` | A new minor with 0.13 carried on beside it: only when we decide 0.13 stays supported.                         |
| `npm run vendor:sync`                         | Writes every pinned engine again at its own tag, and `backend/pitch-server/names-words.json` from the newest. |
| `node tools/vendor.mjs drop 0.9`              | Stops carrying an older engine (how 0.9, 0.8 and 0.7 were dropped).                                           |
| `npm run vendor:check`                        | Every pinned engine against its own manifest and bundle hash, and nothing unpinned under `vendor/engines/`.   |

`tests/engine/vendor.test.mjs` runs all of these against a stand-in kubb-engine made at
test time (`tests/engine/engine-fixture.mjs`), so the machinery for several engines stays
tested while the site carries one.

## In the browser

`src/engine/registry.js` holds the set from the page config's `engines` (the build
writes one entry per carried engine; four in web 1.12.0). `src/main.js` loads the newest at boot.
`roomCall(name, args)` goes to the newest; `lobby.js`'s constants are its.

## Playing together

A pitch plays on the room's engine, the newest the host and every player carry
(`room.engineFor` on the newest; the engine's `docs/PITCH.md` "The room's engine"). With
1.9 and 1.8 carried, a pitch of current web pages plays 1.9. With an iPhone on 1.8, the
pitch plays 1.8. A pitch with a client on neither (the iPhone's 1.3.0 and 1.2.0, on 1.7
and 1.5, since 2026-12-01; its 1.1.0 and 1.0.0 before them) plays nothing:

- **What the page says.** It joins announcing what it carries,
  `me = { engine: "1.9+engines", engines: ["1.9", "1.8"] }` (`room.announce`).
- **A player on an older client** (the iPhone's 1.0.0, a build on 0.9, an old tab) leaves the players
  with no engine in common. The lobby says so kindly on both sides, naming nobody as at
  fault, and START is off (`Pitch.blockedText`, `src/net/pitch.js`, the words in
  `src/net/update-words.js`; docs/VERSIONS.md "What a pitch says"):
  - to the host, by the lobby's names: "Ola needs to update Throwing Wood before this
    pitch can start." ("Ola and Per need ..."), and the same if START is pressed anyway;
  - to everyone else: "A player here needs to update Throwing Wood before this pitch can
    start." ("Some players here need ...");
  - to the page that is the older one: "This pitch needs the newest version of the game.
    Reload the page to update." (the iPhone app shows its own words for the same answer);
  - a newer client than this page: "Ola has a newer version of the game than this page.
    Reload the page to update, or Ola can watch."
    A watcher does not count: a watcher on 0.9 never holds a pitch back. START pressed
    anyway starts nothing; the page never starts a match on an engine it does not carry.
- **A match on an engine the page does not carry** (one an older iPhone host started on
  0.9, or a newer build's) is never played here: its snapshot is drawn
  only if the newest engine can read it, and not at all when it cannot. The card says "This match is on an older version of Throwing Wood,
  which this page no longer plays. You can watch it, and play the next one once everyone
  has updated." (or, for a newer one, "This pitch is playing on a newer
  version of the game. Reload the page to update."), and no side or the computer is given
  to it. A page like that which becomes host mid-match says so with LEAVE THE PITCH,
  RELOAD and WATCH.
- **Tests:** `tests/net/room-engines.test.mjs` (the wrappers: one engine, a 0.9 client
  blocks START, a 0.9 match is not this page's), `tests/game/room-engines.test.mjs`
  (pages in a real browser: two current pages play the newest, a watcher on 0.9 does not
  hold it back, a 0.9 player is told on both sides and START stays off, a 0.9 match is
  watched from nowhere, a host that cannot play the match).

## Looking back at a match

A finished match is looked back at on its own engine. One made on an engine the site no
longer carries cannot be played again, so every place it can be opened fails kindly,
with one sentence and nothing broken around it (`OLD_REPLAY` in `src/replay/player.js`):

> This match was made on an older version of the game and can no longer be replayed.

| Where                                          | What it does now                                                                                                                                  |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| WATCH REPLAY on a winner card                  | (only offered for a match just played here, so on the newest)                                                                                     |
| WATCH THE LAST MATCH in the lobby              | Card "Cannot replay this match" with the sentence and OK; OK puts the lobby back (`Pitch.replayRefused`).                                         |
| A shared match's page, `/p/<code>` (sealed)    | Card "Cannot replay this match" with the sentence, HIGHLIGHT REEL (the reel card: its video needs no engine) and HOME.                            |
| An observer at a wiped pitch with a kept match | The same card as a shared match's page.                                                                                                           |
| The embed, `/e/<code>`                         | Its quiet card: the match's result as the title, the sentence, and OPEN THE PITCH; no engine is loaded.                                           |
| A highlight reel already made                  | Plays: it is a stored MP4 under `reels/`, served by the site; nothing runs the engine.                                                            |
| A new reel of an old match                     | The api answers `why: "engine"` (not in `REEL_ENGINES`), as before; the reel card says so.                                                        |
| Sharing an old match against the computer      | The share check refuses `why: "engine"` (an iPhone build on 0.9): "This match was played on another version of the game, so it cannot be shared." |
| A kept unfinished solo match                   | None on the web: the browser keeps no unfinished match (the iPhone app does; its port drops it).                                                  |

A kept match whose snapshot holds a name the game did not make is refused the same way,
with "This match has a name the game did not make, so it cannot be shown."
(`NAMES_REPLAY`; docs/MULTIPLAYER.md "Names").

- **Records and reports** (`src/net/record.js`, `report.js`) name the engine that played
  (`engine.version`) and the bundle it was loaded from (`luaFor` in `src/site/config.js`).
- **The tools** (`tools/engines.mjs`): `games:replay` and `reports:replay` play each
  match or report on its own engine where the checkout carries it, else on the newest
  with the throws that go differently listed (`--engine <mm>` plays all on one). Since
  1.5 a snapshot names its engine and another minor's restore refuses it: `games:replay`
  then starts the match afresh from its own options and only plays it ("unchecked", no
  hash compared), and `reports:replay` of a report from an engine the checkout does not
  carry says the engine refused its snapshot;
  `node tools/replay-fixture.mjs` writes the kept replay fixture,
  `tests/fixtures/replay-north-south.json` (its sides now generated names).
- **Tests**: the carried engine plays the kept replay on every check and its golden
  corpus when the engine or wasmoon changed, or when asked (`npm run golden`;
  `tests/engine/`); an old match's sentence in every place above is
  `tests/game/engines-client.test.mjs`; the machinery for several engines, with a second
  made at test time, is `tests/net/engines-replay.test.mjs` and `tests/reel/engines.test.mjs`.

Removed with 1.7 and 1.5 (2026-12-01): `vendor/engines/1.7` and `1.5`, their kept
replay fixtures `tests/fixtures/replay-north-south-1.7.json` and `-1.5.json`, the
browser tests of a throw to go on a pitch on 1.7 and on 1.5, the score sheet tests of a
shared 1.7 and 1.5 match (now one on 1.8), the test of a mixed lobby that could still
start Minnesota on 1.7, the reel test that a scene changed no throw on 1.7, and the
Beach test of an engine without terrain (every carried engine has terrain now).

Removed with 1.0 (2026-11-28): `vendor/engines/1.0`, its kept replay fixture
`tests/fixtures/replay-north-south-1.0.json`, and the browser test of a pitch on 1.0 (no
Throw to go row, no Throw row, no throw words).

Removed with the old engines (2026-11-21): `vendor/engines/0.9`, `0.8` and `0.7`, their
kept replay fixtures `tests/fixtures/replay-north-south-0.9.json`, `-0.8.json` and
`-0.7.json`, the browser tests that played 0.9, 0.8 and 0.7 matches with an iPhone
stand-in, and the Scene test for a pitch on 0.8.
