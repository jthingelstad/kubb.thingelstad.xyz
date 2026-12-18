# The reel function: checks on the match's own engine

`kubb-xyz-site-reels`, in the site stack (`backend/reels/`, packaged by
`tools/reels-bundle.mjs`), carries every engine the site carries and answers the api
function, which waits for each answer. It is named for the highlight reels it once
rendered. Those went on 2026-12-14 (Jamie: "We are going to remove reels entirely and
just focus on replay on the web. No more making videos."), in web 3.0.24. Its other jobs
stay, under the old names, because a live resource is never renamed (AGENTS.md "Rules"):
`ReelsFunction`, `ReelsRole`, `ReelsLogs`, the parameters `ReelsCodeKey` and
`ReelEngines`, the output `ReelsFunctionArn`, the environment value `REEL_ENGINES`, the
`"reelRenderer"` switch in `infra/deployment.json` and `npm run reels:bundle`.

| Job (the event)               | What it answers                                                                                | The contract                                 |
| ----------------------------- | ---------------------------------------------------------------------------------------------- | -------------------------------------------- |
| `{ check: g }`                | a shared match against the computer, played again: its replay and document to keep, or why not | "Sharing a match against the computer" below |
| `{ verify: <kept replay> }`   | a finished pitch match played again to its final snapshot: who won, for the link's preview     | `backend/api/API.md` "Verified results"      |
| `{ badges: job }`             | a match's facts, or players' badges counted, on the engine                                     | `backend/api/API.md` "Badges"                |
| `{ sheet: <replay or file> }` | one game's score sheet                                                                         | `backend/api/API.md` "A game's score sheet"  |

It reads and writes nothing: it answers. Its role may only write its own logs. Anything
else sent to it is refused ("not a job this function does").

## What went with the reels

- The renderer (`backend/reels/` render, cameras, overlays, audio, the QR end card),
  the ffmpeg layer, `@napi-rs/canvas`, the render tools in `tools/reel/`, the reel card
  in the web game and its buttons (HIGHLIGHT REEL, WATCH THE REEL, MAKE A HIGHLIGHT
  REEL), the `og:video` tags on `/p/<code>`, the `reels/` files in the site bucket and
  the `reels#<day>` cap.
- The api's `reel` call stays, for the apps already in people's hands, and answers every
  request `200 { pitch, v: 0, reel: null, why: "unavailable" }` (a bad code is still
  400): nothing is read, started or counted (`backend/api/API.md` "reel"). The iPhone,
  Apple TV and Vision Pro apps read that as "Reels cannot be made right now." and still
  show the match's link with COPY LINK.
- `/versions.json`'s `features.reels` stays `true` (`src/site/versions.mjs`): in those
  apps the switch hides every SHARE, the link along with the reel.
- Old DynamoDB items (`reel`, `reel#<n>` on a pitch, `reels#<day>` counters) are read by
  nothing and expire with their pitch, or after three days.
- The landing page's clips (`public/landing/video/`) are fixed files, made by the
  renderer before it went; nothing makes new ones.

## Sharing a match against the computer

A match against the computer is played on one device and has no pitch. The web sends it
once, privately, when it ends (`src/net/record.js`); that record is never published. To
give it a link, the player **shares** it: the device sends its replay once, when the
player asks, and the api keeps it under a fresh code as a **sealed** pitch, exactly as a
pitch keeps a finished match. From then on `/p/<code>` (or the game's tag page,
`/t/<TAG>`) shows the result and the replay, as for any finished pitch.

**The message** is one `POST /api/share` with `{ "g": ... }` (`backend/api/API.md`
"share"):

```
{ "client": "ios", "engine": "3.0.5",
  "start": "<the match's first snapshot, with the shared name>",
  "log": [ { "a": <action> }, ... ],
  "end": { "winner": "A", "throws": 37 } }
```

`start` and `log` are what the web's trail and the iPhone's report trail hold. Before
sending, the device writes the name from the share card into the start (an engine
call), so a typed name never leaves it. The device claims only the winner and the number
of throws, and sends no hashes: the reel function works them out and keeps them.

**What the api checks** (it knows no Kubb): the shape; the size (at most 256 KB as ASCII
JSON, 1000 actions, `start` at most 16 KB, else `too-long`); the engine's major.minor is
one the reel function carries (`REEL_ENGINES`, else `engine`); a match shared before
(`share#<sha256 of start and log>` names its code, answered again, free); and the day's
cap of 200 shares (`shares#<yyyy-mm-dd>`, then `busy`).

**What the reel function checks** (`backend/reels/check.mjs`), on the engine release of
the match's major.minor, invoked with `RequestResponse` and waited for up to 20 s:

1. the start is a new match of a person (side A) against the computer (side B, named
   Computer): exactly what `newMatch` makes of its options. Side A's name is a generated
   player name or one of the engine's defaults, or (3.0) the signed-in sharer's own
   typed name, vouched by the api, in the engine's `names.typed` shape; the engine's
   `names.check` judges the whole start and log first. Else `why: "name"`;
2. every action is taken, none refused, and the match ends `over` with the winner and
   the number of throws the device claims;
3. each of the computer's throws is made again by the engine from the snapshot before
   it, and must be the same action;
4. each of the person's throws is one the controls could make (`checkThrows`).

A document past the log budget, or a document or replay over 256 KB, is `too-long`.
Anything else that fails is `does-not-replay`, and nothing is kept; the function logs the
step that failed and the engine, never a name. A match that passes comes back with the
replay to keep (the start, the log, the hash after each action) and the finished
document. The api writes the pitch record (`sealed: true`), its document, its replay and
the `share#` key in one transaction, all kept a year, conditional on the code being new.
A sealed pitch refuses `join`, `set` and `keep`; its page goes straight to the finished
match.

What this cannot prove: that a person made the throws (a program inside the bounds
passes), or anything about the computer's moves other than its throws. A match that
passes went through this engine's physics, with the computer's own play, and every throw
one a person could make. That is the bar.

**Busy.** The function's reserved concurrency is 2. A synchronous invoke is not queued:
while two jobs run, the api tries again every 2 s until its 20 s are up, then answers
`busy`, and the match stays on the device to share again.

### The share card

`SHARE_WORDS` in `src/net/share.js`; the browser's card is `src/ui/share.js`
(docs/CLIENT.md "Sharing a match"). Once shared, the link card (`openShareCard` in
`src/ui/cards.js`) takes over, with the link and COPY LINK, and SHARE on the winner card
opens it again.

| Where                       | Words                                                                                                                                                          |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Button on the winner card   | SHARE                                                                                                                                                          |
| Card title                  | Share this match                                                                                                                                               |
| What sharing does           | Sharing sends this match to throwingwood.com, where it gets its own link. Anyone with the link can watch the replay for 28 days and see the result for a year. |
| The name                    | Name on the replay: the name the match was played under, with SETTINGS (a guest's changes only there); signed in, "From your profile."                         |
| Under the name              | Your side is shown by this name. The other side is the bot. Nothing else about you is sent.                                                                    |
| When it was played          | The score sheet shows the day and time the match was played.                                                                                                   |
| Card buttons                | GET THE LINK, NOT NOW; after sending TRY AGAIN, BACK                                                                                                           |
| While it is checked         | CHECKING THE MATCH, the slow bar, then "This takes a few seconds."                                                                                             |
| `name`                      | Pick a name for your side.                                                                                                                                     |
| `engine`                    | This match was played on another version of the game, so it cannot be shared.                                                                                  |
| `does-not-replay`           | This match did not pass the check, so it cannot be shared.                                                                                                     |
| `too-long` (known here too) | This match is too long to share.                                                                                                                               |
| `busy`                      | Sharing is busy right now. Try again later.                                                                                                                    |
| `unavailable`, unknown whys | Matches cannot be shared right now.                                                                                                                            |
| `too-many`                  | Too many matches shared at once. Try again later.                                                                                                              |
| The error `failed`          | This match could not be shared. (TRY AGAIN once, then "This match could not be shared. Not this time.")                                                        |
| No connection               | No connection. (TRY AGAIN as often as pressed)                                                                                                                 |

The iPhone, Apple TV and Vision Pro apps still say SHARE AND MAKE THE REEL and "Name on
the reel" until they follow; their share is the same call and gives the same link.

## Links and share tags

The pitch pages function (`backend/pages/pitch.mjs`) reads the pitch's record and its
kept replay, never a reel. A shared match's title is "Riverside vs Club Bot · Kubb:
Throwing Wood" and its description "Final: Riverside won, against Club Bot, in 9 turns.
Watch the replay." (or "Pro Bot won, against Riverside, ..."). The computer's side, which
the engine names "Computer", is shown as "<Level> Bot" on the page, the share card and
the embed (`backend/bot-name.mjs`): the player's level, else the match's `computer`
setting, else the engine's Club; "Bot" for a level the engine does not make. A computer
side under a name of its own keeps it, with the bot beside it: "Lucky Larch (Club Bot)
won, against Riverside, ...". The api's `matchInfo` resolves the level the same way.

## Engines

The function carries the engines the site carries (`docs/ENGINES.md`), and plays each
match on the one it was played on: a pitch's `match.engine`, a shared match's `engine`.

- **The package** (`npm run reels:bundle`, `tools/reels-bundle.mjs`): the handler
  bundled by esbuild, one Lua bundle per carried engine, `engines/<major.minor>.json`
  (`{ engine, sources }`), and wasmoon 1.16.0 beside them. The zip is the same bytes for
  the same vendored engines and the same `backend/reels/` code, so its key,
  `reels/<sha256>.zip` in the code bucket, changes only when one of them does. About 5 MB
  unzipped.
- **A merge does not ship it.** A pull request that changes `backend/reels/` (or what it
  imports) goes live only with steps 1 to 3 below, `infra:plan -- site` then `infra:apply
-- site` on `main` after it merges (a Modify of `ReelsFunction` alone), and the
  rewritten `infra/deployment.json` in a pull request. Until then the api asks the old
  code (web 3.2.9's fast pay ran on the replay path until the apply on 2026-12-18).
- **`REEL_ENGINES`** is the same set, by major.minor and newest first (`reelEngines()`).
  `tools/infra.mjs` passes it to the site stack; the pitches stack takes it from the
  site stack's `ReelEngines` output, so the api never names an engine the function
  lacks. `infra/deployment.json` records it in `reels.engines`.
- A match of an engine the package does not hold is `why: "engine"`; a match from
  before `match.engine` was written has no engine and is not checked.

**Adding an engine** (`vendor:sync -- --tag vX.Y.0 --keep`), after the pull request that
vendors it has merged (until then a new-engine share is refused `engine`, and asking
again later works):

1. On `main`: `npm ci`, `npm run check`, then `npm run reels:bundle` (a new code key).
2. `AWS_PROFILE=cloud-engineer npm run infra:plan -- site`: **Modify** `ReelsFunction`
   (the code key and `REEL_ENGINES`, for example `3.0,2.1` to `3.1,3.0,2.1`), and
   `PagesRevision` and `PagesEndpoint` if the pitch pages code changed. Anything added,
   an IAM change or another replacement is a stop.
3. `AWS_PROFILE=cloud-engineer npm run infra:apply -- site`
4. `AWS_PROFILE=cloud-engineer npm run infra:plan -- pitches`: **Modify** `ApiFunction`
   (`REEL_ENGINES` the same list). No change to `ApiRole`.
5. `AWS_PROFILE=cloud-engineer npm run infra:apply -- pitches`
6. Commit the rewritten `infra/deployment.json` in a pull request.

**Dropping an engine** (`node tools/vendor.mjs drop <mm>`): the same steps, site then
pitches, the two applies back to back. Between them the api still names the dropped
engine, and a share of it fails the check as `engine`, as it does after.

Check it, read only: `aws lambda get-function-configuration` on `kubb-xyz-site-reels`
and `throwing-wood-api` shows the same `REEL_ENGINES` on both.

## Logs

One JSON line per job through `logLine` (`backend/log.mjs`), in `/aws/lambda/kubb-xyz-site-reels`:
`check`, `verify`, `badges` and `sheet`, each with its outcome, the step that failed and
the engine, never a name. The render's `reel` lines went with the reels (API.md "Logs").
