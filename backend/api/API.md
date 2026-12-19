# The api function: its contract

`throwing-wood-api` (the Lambda function in `infra/pitches.json`, stack
`throwing-wood-pitches`, code in this folder) is
what the pitch server reports to and what the apps call for everything that is not live
play. It replaces the old rooms function's non-play messages (`report`, `game`,
`replay`, `reel`, `share`) with plain HTTPS (`reel` is retired: it answers every
request `unavailable`). The design is `docs/PITCH-SERVER.md`; the
pitch server's side of a push is `backend/pitch-server/PROTOCOL.md`.

It is on: `"pitchesStack": true` in `infra/deployment.json` since 2026-11-21 (docs/PITCH-SERVER.md
"Step 3: turning it on").

## Addresses

| Who                       | Address                                                                                                                                                                                                |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| The web and iPhone apps   | `https://throwingwood.com/api/<call>` (CloudFront, the site's web ACL, to `throwing-wood-site-api`, or once switched the Web Function `throwing-wood-web-api`: "The site api on Lambda Web Functions") |
| The pitch server's pushes | `<ApiUrl>push`, the function URL of `throwing-wood-api` (a pitches stack output)                                                                                                                       |

Every shipped client uses the first row: the web's `API_URL` is `/api` on its own origin
(`src/site/site.mjs`), and the iPhone app's production base is
`https://throwingwood.com/api/` in every tagged build, the App Store's 1.1.0 and 1.0.0 before it among them.
No client has ever called the function URL for anything but `push`. So the function
can hold every other call to CloudFront ("The origin gate").

The function strips a leading `/api`, so `/api/report` and `/report` are the same call.
A trailing slash is ignored. Every answer is JSON with `cache-control: no-store` and
`x-content-type-options: nosniff`.

## Calls

| Call     | Method | Body or query                                                    |
| -------- | ------ | ---------------------------------------------------------------- |
| `push`   | POST   | a signed envelope (below); only the pitch server                 |
| `report` | POST   | `{ "r": <report> }`                                              |
| `game`   | POST   | `{ "g": <match played on one device> }`                          |
| `replay` | GET    | `?pitch=<code>`, or `?pitch=<code>&n=<match>`                    |
| `reel`   | POST   | `{ "pitch": <code>, "n"?: <game>, "v"?: <kept replay version> }` |
| `share`  | POST   | `{ "g": { "client"?, "engine", "start", "log", "end" } }`        |

The account calls (`account/...` and `places`) are in "Accounts" below, and the pitch
record's (`pitches`, `pitch/<code>`) in "The pitch record".

A request body from an app is at most 300 KB (`413 too-big` over it); each call has its
own, smaller limit below. The shapes are the old rooms messages' with the `t` field
dropped (the path says what it is) and `room` spelled `pitch`. Each call below is its
whole contract: nothing here needs the retired `docs/ROOMS.md`.

### report

`r` as the clients build it (`src/net/report.js`): `kind` (`"throw"`, the default, or
`"feedback"`), `mode` (`practice`, `solo`, `watch`, `pitch`), `happened` and `should`
(throw: text, 1000 characters each, at least one not blank) or `text` (feedback: 2000
characters after trimming), optional `pitch` (a code), `client`, `engine`, optional `paint`, and the game
as it stood. At most 64 KB.

`paint` (either kind, optional) is where the player painted on a picture of the pitch, in
the same frame and units as the report's `pieces`, which with a `paint` are the pieces
its picture showed (the last throw's rest when there is one) and are never dropped to fit (the thrower's view frame, metres: x
across, y along the pitch): `{ "brush": <radius in metres>, "strokes": [ [ [x, y], ... ],
... ] }`. Numbers to 2 decimals; `brush` 0.05 to 1; at most 32 strokes and 800 points in
all, each stroke at least one point; x from -6 to 6 and y from -4 to 12. A `paint` out of
that shape is `400 bad-message`. New clients no longer send `selectedPieces` (pieces
marked by name); one from an older client is still accepted as it is. Answer `{ "ok": true }`. Kept gzipped under
`reports/<yyyy-mm-dd>/` in the private games bucket, for good. At most `ReportsPerDay`
reports and `ReportBytesPerDay` bytes a UTC day are kept, all devices together ("The
day's caps"); past them `429 too-many`.

**An error report** (`kind: "error"`, the web game's own uncaught errors and unhandled
rejections; `src/net/errors.js` builds it and is the one source of its shape) carries
exactly these fields and no other (any other is `400 bad-message`): `source` (`error` or
`rejection`), `message` (1 to 300 characters), optional `stack` (at most 60 lines and 8000 characters), `version`
(the web's, `1.30.0`), `commit` (7 to 40 hex), `engine`, `client`, `mode` (`home`,
`practice`, `solo`, `watch`, `pitch`, `observe`, `settings`, `embed`, `other`; the embed sends none today), `os`
(`ios`, `android`, `mac`, `windows`, `chromeos`, `linux`, `tvos`, `visionos`, `other`), `browser` (`safari`,
`chrome`, `firefox`, `edge`, `samsung`, `other`) and `installed` (a boolean), `build` (an app's build number, 1 to 6 digits); `client`, when
sent, is `web`, `ios`, `tvos`, `visionos` or `android`; and from version 2 `v`, `context`,
`crumbs` and `game` (below). At most 200 KB (a web report up to 60 KB goes with `keepalive`,
so it is sent even as the page closes).
Its `mode` is optional and no game goes with it. The function scrubs the message and stack again
(every address cut to its path, a pitch's code taken out), writes one `client-error` line
to the log ("Logs") and keeps the report as checked, and nothing more, privately for good, as
a typed report is kept (Jamie, 2026-12-18: "keep them for good, like player reports"):
`{ t, error }` gzipped under `errors/<yyyy-mm-dd>/<ms>-<random>.json.gz` in the private
games bucket (`keepError`, records.mjs), with no lifecycle rule. (Web 3.2.13 shipped them
with a one-year rule, `ErrorReportsExpire`; it was removed the same day, before any
report was a day old.) Never a name, member id, address, pitch code or user agent. A write that fails is logged
(`error keep`) and the report still answers `{ "ok": true }`. Each carries `fp`, its
fingerprint (16 hex): a hash of the `client`, the message with every number (and `0x`
run) made `#`, and the stack's top three frames with their origin, the bundle's content
hash and every number taken out, so one fault groups across builds, hosts and devices
of a client (`errorFingerprint`, checks.mjs). `npm run errors:pull` copies them to
`build/errors/` as `cloud-engineer` and `npm run errors:show` groups them by `fp`, the
most reports first, with first and last seen, clients, versions, engines, modes and
devices (`tools/errors.mjs`); never into git. Its own day's caps are in the code (`LIMITS`
`errorsPerDay` 2000 and `errorBytesPerDay` 256 MiB, the checked report's bytes), counted on
`reports#<day> | errors`, apart from the typed reports; past them `429 too-many`, which
the game ignores. The game sends each distinct error once a page, at most 5 a page and 20
a day a device, and never retries.

**Version 2: enough to find the cause** (Jamie, 2026-12-18: "make sure the error reports
have enough information for Claude to be able to investigate and work on it"; web 3.2.15).
The bar: the kept report alone lets someone find the cause and, usually, play the game
again to the moment it failed. A version 2 report adds `v: 2` and three optional parts,
whose rules are `src/net/error-detail.js` (the one source, the server's checks and the
web's builder alike). The privacy rule is the error report's: never a name (generated or
typed), member id, account id, email, address, pitch code or user agent, and nothing
linked to an account. A part that is not as the game makes it is left out, never kept,
and named in `dropped`; the error is kept without it.

The match's tags (`context.pitchTag`, `context.gameTag`, Jamie 2026-12-18: "matches have
tags that can be used to attach") are accepted, and no client sends them yet. A game's
tag looks up (`tag/<TAG>`) to its players' names and tags, so a report with one is
linked to an account: the clients send them once Jamie has decided the privacy page and
the stores' answers (throwingwood-apple `docs/DISTRIBUTION.md`, "Error reports and match
tags").

| Part      | What it holds                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `context` | The moment, every field optional and no other: `since` (ms since the page loaded or the app launched), `hidden` (in the background), `online`, `conn` (the pitch connection: `none`, `connecting`, `open`, `reconnecting`, `closed`, `replaced`, `lobby`, `match`, `unreachable`), `screen` (the counts' screen name), `level` (`kid`, `beginner`, `club`, `pro`), `scene`, `phase`, `need`, `side` (`A`, `B`), `turn`, `actions` (in the match so far), `settings` (at most 16 settings that change play, each a number, a boolean or a short lower-case token), `osVersion` (an app's, `18.2`), `device` (`phone`, `tablet`, `desktop`, `tv`, `vision`, `other`: a class, never a model), `viewport` (`{ w, h }`), `dpr`, `memory` (GB, where the device says), `heap` (MB in use, where known), `pressure` (`normal`, `warning`, `critical`: the OS's memory warning), `pitchTag` and `gameTag` ("Tags": the pitch's on any pitch, the game's once the api keeps it, a pitch's game or a signed-in match after `game` answered `{ ok, tag }`; never a player's; `errors:show` looks a game's up for its replay). |
| `crumbs`  | The last 30 things that happened, oldest first, each `{ t, k, n }`: `t` the ms before the error (0 or less, at most a day), `k` one of `screen`, `tap` (a button's id in code: the web's `data-test`, never its words), `play` (an action's type), `count` (a counted action), `net` (the connection's state), `page` (`hidden`, `visible`, `online`, `offline`, `memory`), `error` (an error before this one), and `n` a short token from code (1 to 48 of letters, digits and `_./:#+-`, no space).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `game`    | The match or practice it happened in: `kind` (`match` or `practice`), `engine` (its full version), and for a match `now` (the snapshot at the error, its text), `start` (the first snapshot's text) with `actions` (every action since, at most 4000); for practice `opts` and `ops` (numbers, booleans and short lower-case tokens only). Every team's name is `Team A` or `Team B`, every player's `Player A1`, `Player B2`, ..., every player id `paa`, `pab`, `pba`, ... and every member id `member1`, ...: the client swaps each original for its placeholder wherever it stands (a key, a value, a word inside the score sheet's lines) and leaves out any part that still holds one, listed in `cut` (`now-names`, `start-names`, `actions`); the server checks every team, player, id and thrower action and drops a game that is not all placeholders. At most 180 KB: `start` and `actions` go first (`start-size`), then `now` (`now-size`).                                                                                                                                                            |

Over the report's size the web leaves out the game, then the crumbs, then the stack. The
`client-error` line stays small: it carries `screen`, `crumbs` (how many) and `game` (its
kind) and never the parts themselves, which only the kept report holds.

Reading them: `npm run errors:show` prints, for each fault, the latest report's stack with
each web frame on the game's hosts mapped to `src/<file>:<line>:<col>` through the
deploy's own source maps (the build links them, `tools/build.mjs`, they are served beside
the bundles and never removed; fetched once into `build/sourcemaps/`, `tools/sourcemap.mjs`;
`--no-map` skips it), then its context, crumbs and game. `npm run errors:replay -- <file>`
plays the game on this checkout's engine, its own when carried: a match from `start`
through each action, checked to reach `now`'s hash, or `now` alone restored; practice from
its options and steps (`replayError`, tools/errors.mjs). Its names are the placeholders.
`tests/net/error-detail.test.mjs` shows a report made, kept, shown and replayed.

**An error report from an app** (the owner, 2026-12-08: the apps' errors go "through the
existing feedback mechanism so it is one channel"). The iPhone and iPad, Apple TV and
Vision Pro apps send their own errors to the same `POST report`, the same `r` with
`kind: "error"`, under the same checks, scrubbing, caps and log line as the web's. What an
app sends, and nothing else:

```json
{
  "r": {
    "kind": "error",
    "source": "error",
    "message": "PitchError: the pitch closed before the match began",
    "stack": "KubbPitch/PitchController.swift:412\nKubbRenderer/OnlinePitch.swift:88",
    "version": "2.0.0",
    "build": "565",
    "engine": "1.13.10",
    "client": "ios",
    "mode": "pitch",
    "os": "ios"
  }
}
```

| Field                            | Required | What an app puts there                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| -------------------------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `kind`                           | yes      | `"error"`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `source`                         | yes      | `"error"`: a thrown error caught where the app stops it (a task's top, the engine's call, a decode). (`"rejection"` is the web's unhandled promise.)                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `message`                        | yes      | The error's type and its description, `"PitchError: ..."`, 1 to 300 characters, not blank.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `stack`                          | no       | Where it happened, at most 60 lines and 8000 characters: `#fileID:#line` frames (`Module/File.swift:412`) of the throw and the catch, never `#filePath`; from version 2 also the call stack as `<binary> +0x<offset>` frames (`ThrowingWood +0x1a2b3c`: the binary's name and the address's offset into its text segment, MetricKit's `offsetIntoBinaryTextSegment`, always with `0x`), never a binary's UUID, which the build number already names ("Symbolicating an app's stack"). Android sends its `package/File.kt:line` frames (the release is not minified, so they are the source's). |
| `version`                        | no       | `CFBundleShortVersionString`, `"2.0.0"` (three parts of digits).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `build`                          | no       | `CFBundleVersion`, `"565"` (1 to 6 digits, as a string).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `engine`                         | no       | The engine the error happened on, its full version, `"1.13.10"`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `client`                         | yes      | `"ios"` (iPhone and iPad), `"tvos"` or `"visionos"`: the platform the app runs on.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `mode`                           | no       | `home`, `practice`, `solo`, `watch`, `pitch`, `observe`, `settings` or `other`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `os`                             | no       | The same as `client`: `ios`, `tvos`, `visionos` or `android`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `v`, `context`, `crumbs`, `game` | no       | Version 2, as the web's above: `context.osVersion` is the OS's version (`18.2`), `context.device` its class, never its model; `context.pressure` the last memory warning; crumbs from the app's counted screens and actions and its button ids; `game` the session's trail with the same placeholders (the iPhone's `ReportTrail` already pseudonymises member ids).                                                                                                                                                                                                                           |

An app's report carries no `browser`, `installed` or `commit` (each `400 bad-message` from
an app's `client`), and no other field: never a name, member id, pitch code, device model,
locale, a file path from the device or anything typed (the OS's version only in
`context.osVersion`, from version 2). Before sending, the app
takes out of `message` and `stack` every URL's query and fragment and every pitch code
(the web's `scrubMessage`, src/net/errors.js, is the reference); the function scrubs
again (also every UUID, such as an app container's in a path, and a home directory's
name) and adds `sig` and `fp`, and keeps it for good as the web's. The `client-error`
line's `front` is the `client`. An app sends
each distinct error (its source, message and first frame) once a launch, at most 5 a
launch and 20 a day a device (a count kept on the device by UTC day), never retries, only
from a release build, and only while `features.errorReports` in `/versions.json` is not
`false` (docs/VERSIONS.md). The request is the app's plain `report` call: POST to
`https://throwingwood.com/api/report`, `content-type: application/json`, no cookies, no
credentials; any answer, `429 too-many` included, is final.

**Symbolicating an app's stack.** A `<binary> +0x<offset>` frame names its build by the
report's `version` and `build`. `scripts/testflight.sh` in throwingwood-apple archives each
upload under `build/testflight/<version>-<build>/` (the Apple TV's and Vision Pro's under
`tvOS/` and `visionOS/`) and keeps it, its dSYMs in the `.xcarchive`'s `dSYMs/`, and uploads
them to App Store Connect too. On the Mac that made the upload (Otto): `dwarfdump --uuid`
on the dSYM shows the binary's UUID, and `atos -arch arm64 -o <Binary>.dSYM/Contents/Resources/DWARF/<Binary> -l <text> <text + offset>`,
`<text>` the binary's `__TEXT` address (`0x100000000` for an app's executable, `0` for a
framework; `otool -l` shows it), names the function, file and line (throwingwood-apple `docs/DISTRIBUTION.md` "Error
reports"). Android's frames need nothing: its release is not minified (`isMinifyEnabled =
false`), so there is no R8 mapping to keep; one is kept with the build if that changes.

### game

`g`: `mode` (`solo` or `watch`), `start` (the first snapshot), `actions` (at most 4000),
optional `hashes` (one an action), `file`, `client`, `engine`, and `final`, the match's
last snapshot once it is over (web 3.2.9 on; a signed-in match that has it is paid at once
and checked after, "Badges"). At most 256 KB; the web drops `final` first when a match
is over it. Answer
`{ "ok": true }` (and `tag`, the match's, when a signed-in match was kept for badges: "Tags"). Kept under `games/browser/<yyyy-mm-dd>/`. At most `GamesPerDay`
matches and `GameBytesPerDay` bytes a UTC day ("The day's caps"); past them
`429 too-many`, which the web takes as any failed send (the match waits on the device
and is tried once more on a later load). The iPhone app sends `game` too, for a signed-in
match against a bot (`BadgeMoment.soloGame`), with no `file`, and so does Android
(`SoloGame.message`). With a session, the kept
recording's key goes on the account's `device` log row as `record`, so its score sheet
can be read back ("A game's score sheet").
With badges on ("Badges"), a `game` sent with the session's cookie (the web sends it
`credentials: "same-origin"` only while its `badges` switch is on) also earns that account
Throws and Matches; a cookie that is not a session, or a badges job that fails, is logged
and the match is kept all the same.

**`final`, the client's side** (every client that sends `game`; the api's side is
"Badges", "Paid at once, checked after"):

- **What it is.** The engine's snapshot text after the match's last action, exactly as
  the engine wrote it (`snapshot()`; on the apps the save written as the match ended),
  never rebuilt or reformatted. Its engine hash is the last entry of `hashes`, which is
  how a client knows it has the right one: the web takes `engine.snapshot()` when
  `need.kind` is `over` (src/net/record.js); the iPhone, Apple TV and Vision Pro keep the
  save on the finished match when its FNV hash is the last action's
  (`FinishedSoloMatch.final`, `game(client:)`); Android sends the track's `snap` when its
  `hash` is the last action's `h` (`SoloGame.message`). Nothing else is needed: `end`,
  `options` and `file` play no part in the payment.
- **Missing or `null`.** The match is played again in the request, as before: slower, but
  kept and paid the same. A client that cannot be sure it has the last snapshot leaves it
  out.
- **Not a string.** The whole `game` is refused, `400 bad-message` (checks.mjs
  `checkGame`): a client sends a string or nothing.
- **A string the engine cannot read** (not over, not a snapshot, an engine the reel
  function does not carry): logged `badges` `final-<why>`, then played again in the
  request. Nothing is paid from it.
- **Another match's snapshot, or one edited.** Paid at once from what it says, then the
  check plays `start` and `actions` and pays what they earned (`differs`) or takes it all
  back (`refused`). Only the client's own engine output is ever paid for good.
- **Size.** It counts toward the 256 KB (about 11 KB for a match); a client leaves it out
  rather than go over, so the match is never lost to it.

### The day's caps

The pitches stack's parameters, handed to the function as environment
(`GAMES_PER_DAY`, `GAME_BYTES_PER_DAY`, `REPORTS_PER_DAY`, `REPORT_BYTES_PER_DAY`;
`capsFromEnv` in `checks.mjs`). Absent or 0 is no cap: so a function whose stack has
not been applied since they came in caps nothing.

| Cap                 | Default | Why that number                                                                                                                     |
| ------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `GamesPerDay`       | 5000    | one hidden tab watching the computer records a match every few minutes all day (some hundreds); many such and every solo player fit |
| `GameBytesPerDay`   | 256 MiB | a typical match is tens of KB as text; 5000 of them fit, and a day at the cap adds about $0.006 a month to S3 for good              |
| `ReportsPerDay`     | 500     | a report is typed by a person; honest days are a handful                                                                            |
| `ReportBytesPerDay` | 32 MiB  | 500 reports at the 64 KB limit                                                                                                      |

The pitch server's pushes have a day's cap too, in the function itself (`LIMITS` in
`checks.mjs`, so it holds from the deploy of the code with no stack change):
`pushesPerDay` 100 000 and `pushBytesPerDay` 2 GiB (the signed bodies' bytes), every
pitch together, counted on `games#<day> | pushes` (`n`, `b`) before the push is written.
About 1000 real matches a day fit (a match is tens to a few hundred pushes of about 5 to
20 KB). Past it:

- a `start`, an `act` that does not end its match, or an `open` is answered
  `200 { "ok": true, "kept": false, "why": "cap" }`: taken, so the pitch stops sending
  it, and nothing is kept or folded;
- a match's end (the `act` with `over`, and `keep`) has `pushFinalReserve` (a quarter)
  more room, and past that is answered `429 too-many` with `retry-after` the seconds to
  the next UTC day (spread over its first ten minutes). The pitch tries it again then,
  and such a wait spends none of its tries, so a real match's kept replay waits for the
  next day's room rather than being lost.

Each pitch also has its own day of pushes on the pitch server (10 000 and 256 MiB;
PROTOCOL.md "Pushes"), so one pitch cannot spend the day's cap alone in under a day.
Worst case with both, a day at the cap (us-east-1 on-demand prices, December 2026):
2.5 GiB of push bodies (cap and reserve) written once to S3 (about 125 000 PUTs, $0.63,
and 2.5 GiB kept for good, $0.06 a month for each such day) and folded into DynamoDB
(the state item takes each snapshot, gzipped, so at most the bodies' bytes again, plus
the final halves: under 6 million write units, about $3.50), and the refused pushes past
it one failed conditional write each (at most what the function's 5 concurrent runs can
answer, about 40 a second: 3.5 million, about $2.20) and their invocations (about $1).
About $7 a day at most, against $200 to $350 a day and over 200 GB a day kept for good
without it (the security review of 2026-12-02). A counter that cannot be written lets
the push in and logs `error`, as for the other caps.

Counted on `games#<day>` and `reports#<day>` (`n` and `b`, the stored text's bytes
before gzip; error reports on `reports#<day> | errors`, their logged text's bytes), conditionally, before the record is written; a refused shape counts
nothing. Over a cap the answer is `429 { error: "too-many" }`: both clients read
`too-many` already ("Too many sent at once. Try again in a moment." on the feedback
card), and a match the web could not send stays on the device as any failed send does,
never disturbing play. A counter that cannot be written lets the record in (and logs
`error`): a lost record is worse than one over the count.

### replay

A successful read for a well formed code answers 200:

```json
{ "pitch": "<code>", "v": 1764000000000, "at": 1764000000000, "sealed": false, "replay": { ... } }
```

`replay` is the engine's replay of the pitch's last finished match with its final
snapshot as `snap`, or `null` (and `v` 0) when there is none yet. `v` and `at` are when
the match ended. `sealed` is true for a shared match against the computer: such a pitch
never plays again. A replay is served only once both its halves are in (the pitch
server's `keep` and the snapshot from the action that ended the match); while a
rematch's halves arrive, the last whole replay is still the one served. If the store
cannot be read, the api answers 503 (`unavailable`). A match kept with emotes (Throwing
Wood 3.0, "Emotes") adds `emotes`, `[{ s, d, by, seat?, id }]`, beside `replay` and never
inside it; a match without any has no `emotes`.

With `n` (a match number, 1 to 9999; anything else is `400 bad-message`) the answer is
that match's replay, in the same shape: every match on a pitch keeps its own once it is
whole, so a series' or a rematch's earlier games keep a link
(`/p/<code>#<n>`, the fragment read by the page) after the next ends. When that match has no replay of its own (a
shared match, or one kept before 2026-12-04) the pitch's last replay is served if it is
match `n`; otherwise `replay` is `null` and `v` 0. A pitch made again under its code
replaces an older pitch's match `n`. The client can retry the read
before opening a live connection.

**The replay window** (the owner, 2026-12-04; `src/replay/window.js`): a kept replay is
served for 28 days after its match ended (`v`). After that the answer carries no replay,
and says how the match ended instead:

```json
{
  "pitch": "<code>",
  "v": 1764000000000,
  "at": 1764000000000,
  "sealed": false,
  "expired": true,
  "n": 1,
  "result": {
    "teams": { "A": "Mighty Maple", "B": "Lucky Larch" },
    "winner": "B",
    "turn": 9,
    "how": "king",
    "computer": null
  },
  "replay": null
}
```

`n` is the match's number on the pitch; `result` is read from the kept final snapshot
here (`backend/pages/pitch.mjs` `resultOf`), each team name checked against the
engine's word lists as the pitch's link card checks it (a name the game did not make is
`Team A` / `Team B`), `winner` `"A"`, `"B"` or null, `computer` `{ side, level }` or null,
and `result` itself null when the snapshot cannot be read. `winner`, `turn` and `how` are
null unless the match's result is verified ("Verified results"): the client then says
only that the match is over. The records are not shortened:
the state, the kept replay and its backup still live a year (Records), so the window is
the api's to apply, and the page's link shows the result for that year. A client shows
the winner and one sentence, "This match is no longer available for replay."; it never
plays one.

`games` lists the pitch's finished matches, one line each: `{ n, v, winner, turn,
names }`. A line's `winner` and `turn` are null until that match's result is verified
("Verified results").

### Verified results

A finished match's result (who won, on which turn, how, and where the pieces lay) is
read from its final snapshot, which the pitch server passes on from a player's device.
Its link shows that result only once the result is verified: the match has been played
again on the engine it was played on, from its kept replay, and ended on exactly that
snapshot (2026-12-08). Until then, and for good when the check refuses it, the link card,
the page's preview words, the embed's title and the expired replay's `result` say the
teams and that the match is over, and nothing from the snapshot. A shared match
(`sealed`) was checked before it was kept, and shows its result.

- The push that makes a match whole (its `keep`, or the act that ended it, whichever
  comes second) asks this function to verify it: an asynchronous invoke of the push
  function itself with `{ verify: { pitch, made, n } }`. The push is answered only once
  the ask is made; an ask that fails fails the push (`500 failed`), and the pitch sends
  it again. A push sent again asks again while the match has no verdict.
- That invocation reads the match's `game#<n>` item and asks the reel function, which
  carries the engines, with `{ verify: <the kept replay, with its final snapshot> }`,
  waiting at most 50 seconds. The reel function (`backend/reels/verify.mjs`) loads the
  replay as a share is checked (from its setup, or from a start snapshot only when it is exactly a new match's, `checkStart`; every action taken in order, the hashes the log carries,
  the computer's throws its own, each person's throw one the dial could make, every
  name one the engine allows), requires the match over at its last action and its own
  final snapshot to be the kept one, and answers `{ ok: true }` or `{ ok: false, why,
step }`. It reads and writes nothing.
- The verdict `checked: { v, ok }` (`v` the kept replay's) goes on `game#<n>` and, when
  it holds the same match, `replay`; the match's line in `games` gets `checked: ok`. A
  match on an engine the reel function does not carry is refused without asking
  (`why: "engine"`). The reel function busy (its two places taken by other checks) is
  asked again in a fresh invocation, ten in all, about ten minutes; the reel function
  failing, a store that cannot be written, or a list of games without the
  match's line yet throws, and Lambda tries the invocation twice more.
- Readers show the result only when `sealed`, or `checked.ok` is true for the very
  version they read (`checked.v` equal to the item's `v`): the pitch pages
  (`backend/pages/pitch.mjs` `verified`), the expired `result` and the `games` lines.
- A match kept before 2026-12-08 has no verdict and shows no winner.

It proves what the engine's own docs say a server can prove (the engine's
`docs/SESSION.md`): not that a person made the throws. The check takes a few seconds of
the reel function per finished match; it shares that function's two at a time with
shares, badges and score sheets.

### reel

Retired. The highlight reels, videos of a pitch's best throws made by the reel function,
went on 2026-12-14 (Jamie: "We are going to remove reels entirely and just focus on
replay on the web. No more making videos."), in web 3.0.24 (`docs/CHECKS.md` "What went
with the reels"). The call stays for the iPhone, Apple TV and Vision Pro apps already in
people's hands, which ask it after a share and when a player opens a pitch's reel card.

The request is as it was, `{ "pitch": <code>, "n"?: <game>, "v"?: <version> }`, and only
`pitch` is read. Every well formed request is answered, at once and the same:

```json
{ "pitch": "<code>", "v": 0, "reel": null, "why": "unavailable" }
```

Nothing is read, started, written or counted. A `pitch` that is not a code is still
`400 bad-pitch`. The apps already read `unavailable` as a final answer ("Reels cannot be
made right now.", with no TRY AGAIN) and go on showing the match's link with COPY LINK.
A client that does not ask is right: no new client asks.

The `product` line is `reel` with `outcome: "none"` and `why: "unavailable"`, one a
request ("Logs").

### share

A match against the computer is played on one device and has no pitch. Sharing it sends
the finished match once, when the player asks; the reel function plays it again through
the engine, and a match that passes is kept as a **sealed** pitch under a fresh code,
for a year. From then on the code is a pitch like any other to look at (`/p/<code>`,
`replay`, the embed, the share tags), and one nobody plays on. The design, the
card and its words are `docs/CHECKS.md` "Sharing a match against the computer" and "The
share card"; this section is the whole contract for a client.

The request, `{ "g": { ... } }`:

```json
{
  "g": {
    "client": "ios",
    "engine": "1.0.0",
    "start": "<the match's first snapshot, renamed>",
    "log": [{ "a": { "type": "throw", "...": "..." } }],
    "end": { "winner": "A", "throws": 60 }
  }
}
```

| Field          | Required | What it is                                                                                                                                           |
| -------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `g.client`     | no       | the program (`web`, `ios`): 1 to 32 of `a-z`, `0-9`, `.`, `-`. Checked, then dropped: it is never stored or passed on                                |
| `g.engine`     | yes      | the full version of the engine that played the match (`engine.version`): 1 to 64 of `a-z`, `0-9`, `.`, `-`, `+`                                      |
| `g.start`      | yes      | the snapshot text the engine gave right after `newMatch`, renamed (below); a string, at most 16 KB                                                   |
| `g.log`        | yes      | every action applied, in order, each `{ "a": <the action object> }` as the engine produced it (throws, raises, punishment kubbs, the computer's too) |
| `g.end.winner` | yes      | `"A"` or `"B"`, the side the engine says won                                                                                                         |
| `g.end.throws` | yes      | the number of throw actions in `log`, both sides; a non-negative integer                                                                             |

The match must be:

- a person against the computer: the computer plays side B alone, as the web's and the
  iPhone's solo setups make it;
- side B's team and every one of its players named `Computer`;
- side A's team and every one of its players named with the name picked on the share
  card: a generated player name or one of the engine's defaults (`names.valid`'s `ok`
  or `default` on the match's own engine), or the signed-in sharer's own card name,
  typed (Throwing Wood 3.0, engine 3.0.1 on). A typed name passes only when the request
  carries the sign-in cookie of the account whose card has that name: the api reads the
  session and sends the reel function `vouched: ["<card name>"]` beside the match, and the
  reel function takes a typed name only from that list, in the engine's shape (`names.typed`)
  and free of the never-fine words (Jamie, 2026-12-10: only account holders have typed
  names; a guest's share, or a typed name that is not the sharer's own, is `why:
"name"`). Make it with the engine:
  the session call `renameStart` with `{ start, names: { A: "<name>" }, log }` returns
  `{ start, log }`;
  send both as it returns them (the log carries ids made from the name);
- finished: the last action ends the match.

Send the body as ASCII JSON (every character above `~` as a backslash-u escape), so
its length is its size. The whole body may be at most 256 KB, the log 1000 actions and
`start` 16 KB; past any of them the answer is `too-long`. Send no hashes: the check
works them out. The function waits up to 20 s for the check and itself runs 30 s at
most, so wait for the answer longer than that (the web and the iPhone: 45 s).

The answer, always 200 once the request is well formed, even when nothing was kept:

```json
{ "code": "k7mq2xh9pd", "v": 1 }
{ "code": null, "v": 0, "why": "busy" }
```

`code` is the pitch, `https://throwingwood.com/p/<code>`, live at once. `v` here says
only that the match was kept (1) or not (0); it is not the kept replay's version. The
match's replay is `replay` for the code; no reel is made (`reel` above).

| `why`             | Meaning                                                                                                                           | What the device does                                 |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| `unavailable`     | this function does not share matches (no reel function)                                                                           | keep the match; offer again later                    |
| `engine`          | the reel function does not carry this engine's major.minor                                                                        | keep the match; it may be shareable after an update  |
| `busy`            | the day's 200 checks are used (UTC days), or the reel function could not take the check within 20 s                               | keep the match; offer again later                    |
| `name`            | a name or line in the shared start that the engine's `names.check` refuses, or side A's name is not one the share card could give | "Pick a name for your side."; share again            |
| `too-long`        | the match is longer than a shared match may be                                                                                    | final for this match: it cannot be shared            |
| `does-not-replay` | the match does not play again to the same end through the engine, or is not a person against the computer                         | final for this match: something on the device is off |

The same match shared again (the same `start` and `log`, so the same name) is answered
the code it got the first time, at once, without a check and without counting against
the day. A device that lost an answer just sends the same request again. The same
match under another name is another share.

Refusals (`{ error, message }`, "Refusals" below), nothing kept:

| `error`       | When                                                                                                                                                                                                                                         |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bad-message` | the body is not a JSON object; `g` is not an object; `client` or `engine` is not a valid tag; `start` is not a non-empty string; `log` is not a list of `{ a: <object> }`; `end` is not `{ winner: "A" or "B", throws: integer at least 0 }` |
| `too-big`     | the body is over 300 KB                                                                                                                                                                                                                      |
| `failed`      | the records could not be read or written, or the reel function failed to answer (not a timeout); try again later. A share that could not be kept leaves nothing; its check still counts for the day                                          |

What is checked, in order. The function, which knows no Kubb, refuses on cheap signals
first:

1. the shape (`bad-message`), then the size (`too-long`);
2. no reel function: `unavailable`;
3. `engine`'s major.minor not among the reel function's (`REEL_ENGINES`, every engine the
   site carries; `docs/ENGINES.md`): `engine`;
4. what the reel function would refuse anyway, without spending the day's count or the
   reel function on it (`shareProblem` in `checks.mjs`): an empty `log`, an action with no
   `type`, an `end.throws` that is not the log's own count of `throw` actions (the
   reel function's replay counts the same), or a `start` that is not a snapshot (JSON with
   its `opts`): `does-not-replay`. A finished match with no throw at all (a resignation)
   is not refused here; the reel function takes one;
5. shared before: the stored code, if its sealed state and its whole replay are there;
   an incomplete share is never answered, and is replaced;
6. the day's 200 checks (a conditional counter): `busy`;
7. then it invokes the reel function synchronously with `{ check: g }` (no `client`)
   and waits up to 20 s, asking again every 2 s while it is throttled. A reel function that
   does not answer in time is `busy`.

The reel function (`backend/reels/check.mjs`) plays it through the engine of that
major.minor and answers; it writes nothing:

1. the engine is one it carries: else `engine`;
2. the engine's `names.check` passes every name and line of the start and the log:
   else `name`;
3. `start` is exactly what `newMatch` makes of its own options (`checkStart`): else
   `does-not-replay`; the sides and names are as above: else `name` for side A's name,
   `does-not-replay` for the rest;
4. the log, replayed from `start` with every check on (`replayLoad` with `checkCpu`,
   `checkThrows`, `document` and `names: "check"`): no action refused, each of the
   computer's throws the one the engine makes again from the snapshot before it, each
   of the person's throws one the dial could make, the match over at its last action
   with the winner and throw count claimed: else `does-not-replay`;
5. the finished document keeps its log: the engine drops a document's log past its
   log budget, and such a match has no replay, so it is `too-long`. The document and
   the replay must each fit 256 KB, or it is `too-long`.

What the check cannot prove is in the engine's docs/SESSION.md ("What a server can
prove"): that a person made the throws, among others. A client may know `too-long`
before it sends (the same three sizes, and the log as the document would hold it
against the engine's log budget) and then sends nothing.

**The sealed pitch.** What is kept, written in one transaction so all of it is kept or
none is, and expiring together a year on:

- `pitch#<code> | state`: the finished match, `over` and `sealed`, with its last
  snapshot, names, `cpu` and `level`;
- `pitch#<code> | replay`: the replay the check made (the engine's `replayOf`),
  `sealed`, its version the time it was shared;
- `share#<sha256> | share`: the code, keyed by the SHA-256 of the ASCII JSON of
  `[start, log]`, written only if there is none or it names an incomplete share.

The code is 10 characters of the pitch alphabet, made by the function with
`crypto.randomInt`. `replay`
answers it with `sealed: true`: a client that opens `/p/<code>` shows the finished
match from that replay and never joins, starts a rematch or plays on. A push for the
code is taken and ignored. The pitch pages read it as any finished pitch, with the
computer's title and description: "Mighty Maple vs Computer · Kubb: Throwing Wood",
"Final: Mighty Maple won, against the computer (club), in 9 turns. Watch the replay."

What is never kept: `client`, a user agent, or any id of the device or of a member. The
kept match does carry its setup, and with it the day and time the match began.

Locally (`npm run dev`) the api stand-in checks shares in its own process
(`devShareChecker` in `tools/reels-dev.mjs`), so a shared match's pitch and replay
work on a laptop.

## Accounts

Accounts are optional (Jamie, 2026-12-08): every mode works without one. An account is an
email address that no other player ever sees, and a player card (a generated name, one of
the nine scene kings and a city) that the players on a pitch with you will see. Nothing
about age is asked (Jamie, 2026-12-11; `over13` is ignored, "Signing in"). The code
is `accounts.mjs` (the rules), `accounts-store.mjs` (the table, in memory and on
DynamoDB) and `accounts-services.mjs` (the mail, Turnstile, the newsletter and the city
search, each behind a function the tests and the stand-in replace). Only the client
function (`throwing-wood-site-api`, and the Web Function `throwing-wood-web-api` with the
same code) answers them; the push function answers 404.

They are closed (`503 accounts-off`, nothing read) while the function has no accounts
table or no sender (`ACCOUNTS_TABLE`, `MAIL_FROM`), so production is safe until the
pitches stack with the table is applied. The web shows nothing about accounts until
`/versions.json`'s `social.accounts` is `true` (the web's `src/net/social.js`). The Apple
apps call none of them before 2.1.

| Call                 | Method | Body or query                            | Answer                                                            |
| -------------------- | ------ | ---------------------------------------- | ----------------------------------------------------------------- |
| `account/start`      | POST   | `{ email, turnstile, newsletter }`       | `202 { sent: true }`                                              |
| `account/link`       | GET    | `?t=<token>`                             | `200 { email }`                                                   |
| `account/verify`     | POST   | `{ token }` or `{ email, code }`, `app?` | `200 { account, made }` and the cookie                            |
| `account`            | GET    |                                          | `200 { account }`                                                 |
| `account/card`       | PUT    | `{ name, king, city }`                   | `200 { account }`                                                 |
| `account/card-token` | POST   | (no body)                                | `200 { card, expires }`                                           |
| `account/newsletter` | PUT    | `{ on }`                                 | `200 { account }`                                                 |
| `account/signout`    | POST   | `{ everywhere? }` (or no body)           | `204`, the cookie cleared                                         |
| `account/tv`         | POST   | (no body)                                | `201 { code, poll, expires, every }`                              |
| `account/tv/confirm` | POST   | `{ code }`                               | `200 { confirmed: true }`                                         |
| `account/tv/poll`    | POST   | `{ code, poll }`                         | `200 { waiting: true }` or `200 { account, made }` and the cookie |
| `account/export`     | GET    |                                          | `200`, everything kept, as JSON                                   |
| `account`            | DELETE |                                          | `204`, the cookie cleared                                         |
| `places`             | GET    | `?q=<text>`                              | `200 { places: [city] }`                                          |

The calls for places, near me and Watch a pitch are below ("Pitch places", "Pitches near
me", "Watch a pitch"); they are closed the same way.

`account` is `{ id, tag, email, newsletter, card, created }`: `id` 16 characters of
base64url, `tag` the player's tag ("Tags"), `newsletter` a boolean, `card` null until one is saved, else `{ name, king,
city }`, `created` the time it was made (epoch ms). A `city` is `{ name, region, country,
lat, lon }` with `lat` and `lon` rounded to 0.1 degree (about 10 km: enough for "near
me", not enough to find anyone). `king` is a scene id of the engine's catalogue (`day`,
`beach`, `night`, `tournament`, `court`, `snow`, `bw`, `neon`, `mars`: `KINGS`, held to
the vendored engine's `core/scenes.lua` by a test). A body is at most 4 KB.

### Signing in

`account/start` checks the address (one plain address, at most 254 characters, kept in
lower case: else `400 bad-email`) and the Cloudflare Turnstile token, server side with the secret key (the widget's site key
is public and in the web code). There is no age question (Jamie, 2026-12-11: the 13+ box went with kid mode): `over13`, which
older clients send (App Store 3.0.0), is optional and ignored. `TURNSTILE_MODE` (the pitches stack's `TurnstileMode`)
is `observe` by default: the answer is logged and nothing is refused. With `enforce`, a
token that does not pass, is missing or could not be checked is `400 turnstile`.
Turnstile is the website's alone (Jamie, 2026-12-09: "We don't need bot check for iPhone
sign in. Only web."): a request with no `Origin` header is an app's (a browser always
sends one with a POST; the apps send none), is logged as `turnstile: "app"`, and is never
refused for want of a token, in either mode; a token it carries is not checked. Leaving
out `Origin` is something a script can do too, so an app's start is held only by the
limits below (per address, per network, mail a day); the apps need no change for
`enforce`. Then
the limits ("Limits", `429 slow-down`), and the mail. The answer is the same `202 {
sent: true }` whether the address has an account or not.

The mail (from the stack's sender, play@ on throwingwood.com, through its configuration
set, which does not send to an address that bounced or complained) is plain text with an
HTML twin dressed as the site (`signin-mail.mjs`: tables and inline styles, a dark palette
for readers that ask for one, the code copying as six digits) that fetches nothing, so no
images, web fonts or tracking: a link, `https://play.throwingwood.com/signin/#t=<token>`
(`SIGNIN_ORIGIN`), and a six-digit code, both good for 15 minutes and once. The token is
32 random bytes; it is in the fragment, so it never reaches a server's log. A new
`start` for the same address replaces its login: the last mail's link and code stop
working. A mail that SES did not take is `503 unavailable`. `newsletter` is kept with the
login and acted on only once the link or the code is used, so nobody can put an address
that is not theirs on the list.

`account/link` answers the address a link will sign in to, so the page can say "Sign in
as ..." before the tap, or `404 expired`. `account/verify` takes the token, or the
address and the code. A wrong code is `400 bad-code`; the fifth wrong code ends the login
(its link too), and after that it is `404 expired`. A used, replaced or old link or
code is `404 expired`. Two tries of one login at the same moment: one signs in. The
first sign-in of an address makes its account, and its answer says so: `made` is `true`
for the sign-in that made the account and `false` for every later one (Throwing Wood
2.1.2, for the clients' anonymous `account_created` count, docs/ANALYTICS.md; an added
key, so a client that does not read it is unchanged). When the box was ticked the address goes
on the Buttondown list then (a list that does not answer is logged; the sign-in still
works and the box stays off). The answer sets the session cookie.

### The session

`__Host-tw_session=<id>.<token>` (HttpOnly, Secure, SameSite=Lax, Path=/, a Max-Age of 90
days), an opaque random token of 32 bytes beside the account's id; the table keeps only
the token's hash. A session lasts 14 days from its last use (written at most once an
hour) and never more than 90 days from its making. A call that needs one and has none
(or one that ended, or is not ours) is `401 signed-out`, and clears the cookie. The hourly
write is conditional on the session's row still being there, so a session that a sign-out
removed while a request was reading it stays signed out. Through
the function URL the cookie comes in the event's `cookies` and goes out in the answer's
`cookies` (payload 2.0); `fromEvent` and `toResult` in `handler.mjs` carry it. The local
stand-in's cookie is `tw_session` without Secure, on http://127.0.0.1.

One sign-in at a time (Jamie, 2026-12-10): a new session (`account/verify`) ends every
other session of the account, so signing in on one device signs the others out; a client
finds out at its next call, `401 signed-out`. An Apple TV's session (`account/tv/poll`,
kept with `tv: true`) is apart: a TV's sign-in ends only an earlier TV's, and a phone's or
browser's leaves it. Kubb: Pitchside has its own slot the same way (Jamie, 2026-12-12):
`account/verify` with `app: "pitchside"` keeps its session with `pitchside: true`, a
Pitchside sign-in ends only an earlier Pitchside session, and a phone's, browser's or TV's
leaves it (and it leaves them). Any other `app` is `400 bad-message`, before anything is
counted or used; leaving it out is the primary slot. A single update to the account's
`active` row replaces the primary, TV or Pitchside session key. Signing out everywhere
clears all three in one write. A session
predating these slots works until its slot is first set. Unpublished and displaced
sessions are ignored, including by the export, even if cleanup is interrupted.

`account/signout` ends this session, or with `everywhere: true` every session of the
account, and answers 204 signed in or not.

### Signing in a TV

An Apple TV has no keyboard worth typing an address on, so it signs in by a code that a
signed-in phone confirms (Throwing Wood 3.0; Jamie, 2026-12-10: "bring accounts to Apple
TV which we should do", a code on the TV confirmed from a phone). `account/tv` (no
session) answers `201 { code, poll, expires, every }`: `code` is 8 characters of the
tags' alphabet (no 0, O, 1, I, L or U), shown on the TV and in its QR code of
`https://play.throwingwood.com/tv/#<code>`; `poll` is 32 random bytes the TV keeps to
itself; `expires` is ten minutes on (epoch ms, `deviceTtl`); `every` the seconds between
polls (5). The table keeps only the code's hash and the secret's (`device#<hash>`, `pair`,
gone at `exp`).

`account/tv/confirm` `{ code }` needs the phone's session (`401 signed-out`): the
code as typed, in either case, with spaces, dashes or a `#`. A code that is not one,
has run out, or was confirmed already is `404 expired`; else the TV's code is this
account's, `200 { confirmed: true }`. The web's `/tv/` page asks first, naming the
account's card: "Sign in the Apple TV as <name>?".

`account/tv/poll` `{ code, poll }` answers `200 { waiting: true }` until the code is
confirmed, then, once, `200 { account, made: false }` with a new session's cookie, as
`account/verify` does; the code is gone after. A wrong secret, an unknown or used code is
`404 expired`. The TV's session is like any other: 14 days from its last use, 90 at
most, ended by SIGN OUT EVERYWHERE, by the account's next TV sign-in and by deleting the
account.

### The card

`account/card` saves `{ name, king, city }`. `name` must be a player name the engine's
word lists make (`backend/pitch-server/names.mjs`, the pitch server's own check over
`names-words.json`, which `check` holds to the engine: the engine is not loaded here), or,
while typed names are on, a name the player typed, judged as "Typed names" says and kept
in its clean form; a default name ("Player 1") or anything else is `400 bad-name`. `king` is the card's avatar
(Throwing Wood 2.1.2; Jamie, 2026-12-09: any of the 28): one of the 28 ids in
`public/art/manifest.json`'s `avatars[].id` (`<scene>-<piece>` with an optional `-b`, such
as `day-king` or `neon-kubb-b`; `AVATARS` in `accounts.mjs`, held to the manifest by a
test), or, as a card saved before the avatars says, one of the nine scene ids alone (that
scene's king: `mars` is `mars-king`). Anything else, a URL or an upload included, is
`400 bad-king`. `city` is optional (Throwing Wood 2.1.2, the profile's "city
optional"): left out, `null` or `""` saves a card without a city, and so without a
country or a point; `account`'s `card.city` is then `null`, the card token carries
neither, and `pitches/near` signed in with no point is `400 bad-place`. A city given must
be one the city search gives: the function asks the
search again for its name and the card is refused (`400 bad-city`) unless the same city,
region, country and rounded point come back, so nothing typed reaches another player.
The search not answering is `503 unavailable`. Change it as often as you like (within the
limits).

`places` is the city search: Open-Meteo's geocoding in production (no key), at most 8
cities, rounded; a search shorter than 2 or longer than 60 characters is `{ places: [] }`.
The tests and the stand-in search a fixed list (`FAKE_PLACES`).

### The card token

`account/card-token` (signed in, with a card) answers `200 { "card": "<token>",
"expires": <epoch ms> }`: the account's card signed for the pitch server, good for an
hour (`CARD.ttl`), which a client sends on its revision 3 `join` (PROTOCOL.md section
3b). The token is `tw1.<payload>.<mac>`: the payload is the JSON
`{ "v": 1, "acct": "<account id>", "name", "king", "country", "city": { "name",
"region" }, "iat", "exp" }` (times in seconds; `country` is the city's, and a card
without a city carries neither `country` nor `city`) in base64url
without padding, and the mac is HMAC-SHA256 of the text `tw1.<payload>` under the card
key, base64url without padding (`backend/pitch-server/card.mjs`, shared by both sides).
The pitch shows others the name, king and country, and names the account only in its
signed pushes back here. No card saved yet is `409 no-card`; signed out `401
signed-out`; no card key (`CARD_KEY_ARN` unset, or it could not be read) `503
unavailable`. Each call makes a new token; a client keeps one until it has under five
minutes left. A card changed with `account/card` reaches the pitch with the next token.
With badges on ("Badges") the payload also carries `adorn` (the king's adornment step, 0
to 3) and `b`, the badges with a count: `{ "<badge id>": [count, level] }`, level 0 for
none to 3 for Pro, at most 40 (`CARD.badgesMax`). From pitch server 37 a card made for a call from a TestFlight app
(`x-throwing-wood-channel: testflight` and no `Origin`, as the Tester badge reads it)
carries `ch: "testflight"`; the pitch never shows it, and says in its `keep` push which
seats played from one (`beta`) for the beta bonus ("Chips"). A token is at most 1600 characters
(`CARD.maxChars`, raised from 1024 for these: the pitch server must take the larger cards
before the api's `Badges` is turned on). The pitch shows others `adorn` and `badges`
beside the name, king and country; a 2.0 app never reads either.
From Throwing Wood 3.0 the payload may also carry `p`: the names of the pitches the
player plays on most (their games there, then their last game), at most three
(`CARD.pitchesMax`), names only, never a code. Only Open and Open, nearby pitches are
named: an Invite only pitch is a private group's, and its name does not travel on a card.
A Quick Pitch, a faded one and a code with no record are never named. A player with none
gets a card without `p`. The pitch checks each name as it checks a pitch's own name and
shows the others `pitches` (PROTOCOL.md section 3b); a client reads a card without it as
before.
With emotes (Throwing Wood 3.0, "Emotes": wherever chips are) the payload also carries
`e`, the emotes the player owns, the free eight included, as a bit set over the catalog's
numbers: emote `n` is bit `n - 1`, byte `floor((n - 1) / 8)`, bit `(n - 1) % 8` with the
least significant bit first (emote 1 is byte 0's `0x01`, emote 9 byte 1's `0x01`), as many
bytes as the highest emote owned needs and at most 64, base64url without padding (a reader
takes a byte past the end as zero). It is the pitch server's `emoteBits` and `ownsEmote`
(`backend/pitch-server/card.mjs`) byte for byte. The pitch lets the free eight through
whatever `e` says; the api sets their bits anyway. The free eight alone are `_QAAAAQ`; all 72 are 12 characters. `signCard`
keeps only the fields it knows, so the api adds `e` to its payload and signs it again with
the same key (`withCardBits` in `backend/api/emotes.mjs`). After a purchase the client
asks for a new token.

### The newsletter, your data, leaving

`account/newsletter` `{ on: true | false }` adds the address to the Throwing Wood list on
Buttondown or marks it unsubscribed there, then answers the account; a list that does not
answer is `503 unavailable` and changes nothing. `account/export` is everything kept
about the account (the account and its sessions' times, never a hash), as a download.
`DELETE account` deletes every row of the account, its address row and any login in
flight, ends every session, and asks Buttondown to remove the address when this account
put it on the list (an address signed up on the website's own form stays, even when the
account later ticked the box: a subscribe that finds the address there already is not the
account's). A Buttondown
that does not answer is logged; the account is deleted anyway. Kept matches stay and can contain the names used during play.
Deletion first closes a one-way hash of the random account ID. This marker keeps
late game deliveries from recreating account rows. The original session can retry
an interrupted deletion until the last transaction removes the session and address.
If the session is lost, the next verified email sign-in completes that deletion
before creating a new account.

### Limits

In the accounts table, like the day's caps (`limit#<what>#<hash>`, a counter an hour or
a day, gone a little after its window). A limit reached is `429 slow-down`. A counter
that cannot be written lets the request in.

| Limit (`ACCOUNT_LIMITS`)                                   | Value        |
| ---------------------------------------------------------- | ------------ |
| sign-in mails to one address                               | 5 an hour    |
| sign-in mails asked for from one network                   | 20 an hour   |
| sign-in mails, every address together                      | 2000 a day   |
| links and codes tried from one network (`link`, `verify`)  | 60 an hour   |
| city searches from one network                             | 120 an hour  |
| card and newsletter changes to one account                 | 60 an hour   |
| typed names new to one account's card ("Typed names")      | 5 a day      |
| typed names one account has Claude Haiku judge             | 20 a day     |
| card tokens made for one account                           | 120 an hour  |
| TV codes asked for from one network (`account/tv`)         | 10 an hour   |
| TV codes one account confirms or tries                     | 10 an hour   |
| TV polls from one network                                  | 1500 an hour |
| score sheets one account asks for (`account/sheet`)        | 120 an hour  |
| gift news one account reads or marks seen (`account/news`) | 120 an hour  |
| wrong codes a login takes                                  | 5            |

A network is the device's IPv4 address's /24 or IPv6 address's /64, kept only as a hash.
The device's address is CloudFront's `CloudFront-Viewer-Address` when the origin request
policy passes it, else the last `X-Forwarded-For` entry that is not CloudFront's own (the
entries before it are the viewer's to write and are not believed): `viewerIp` in
`handler.mjs`. With five wrong codes a login and five logins an address an hour, a code
is guessed at most 25 times an hour in a million.

### The keys

The Turnstile secret key, the Buttondown key and the Anthropic key (`ANTHROPIC_API_KEY`,
"Typed names") are in the Secrets Manager secret
`throwing-wood/api-runtime` (made and filled by hand, never by the stack and never read by
a session: `RUNTIME_SECRET`), read when first needed and cached five minutes like the
push secret; a value is never logged. Its Apple push key (`APNS_KEY_P8`, `APNS_KEY_ID`)
is read by the push function alone, for Watch a pitch ("Watch a pitch").

## Badges

Throwing Wood 2.1's badges (the plan's "Badges"; Jamie, 2026-12-08), built dark behind
the pitches stack's `Badges` parameter (`BADGES=on` on the api and reel functions, off by
default) and the site's `social.badges` switch (docs/VERSIONS.md). Off, `account/badges`
and `account/claim` answer `503 badges-off`, cards carry no badges and nothing below is
written. The rules are the engine's (its docs/BADGES.md): the api keeps facts and levels,
the engine says what they are worth.

- **The jobs.** The api carries no engine. It asks the reel function, which carries every
  engine, with `{ badges: job }` (synchronous, the share checker's key and its way of
  waiting: `backend/reels/badges.mjs`). A `facts` job runs the engine's `badges.facts`
  over a kept replay or a device game and answers each seat's record; a `count` job runs
  `badges.count` on the newest engine with badges over an account's kept records and
  answers its badges, levels and adornment step. A `count` job lists each account's kept
  records in the order they were kept (each row's `at`, oldest first; rows kept in the
  same millisecond in their sort key's order), never the table's sort-key order: the
  engine counts in the list's order, and since engine 2.1.2 a streak (`winStreak`, most
  wins in a row) depends on it. Only engines 2.1 and later have badges;
  a match on an older engine is skipped, earning nothing, and a Kid match (a 2.0 app's,
  on 1.13) earns nothing either.
- **A pitch's match.** Once a kept match's result is verified ("Verified results"), each
  seat its `keep` push named an account for (`accounts`) keeps its record
  (`acct#<id>` / `match#<code>#<made>#<n>`), and those accounts are counted again. The
  seats' records also wait on the pitch eight days (`facts#<made>#<n>`, the member ids
  taken out) for a guest's claim.
- **A device match.** A signed-in `game` ("game") keeps the person's seat as
  `match#device#<id>`, the engine run with `where: "device"`: such a match earns
  Throws and Matches only. `<id>` is the first 32 hex of the SHA-256 of the engine, the
  start and the actions, so the same match sent twice is kept, and earns, once.
  Without `final` (below), the `game` call answers only after the `facts` job, then the
  `count` job: the match played again on the reel function is about 85 ms an action
  (measured 2026-12-18: 31 actions 1.8 s, 102 actions 4.8 s, 158 actions 13.7 s; the
  checks, `checkCpu` and `checkThrows`, are about a twentieth of it, the engine's creation
  0.1 s, a cold start 0.15 s), and `count` about 0.15 s. The device's `reward` and its end
  card's badge row wait for that answer. A match whose replay outlasts the request (the
  site api's 30 seconds, near 350 actions) is not kept: each send of it waits as long
  again.
- **Paid at once, checked after** (Jamie, 2026-12-18: "Go ahead with the fast-pay,
  background-check approach"). Playing a device match again from its start takes about 85
  ms an action, as above, and the end card waited on it. A `game` that carries `final`
  (its last snapshot) is instead kept from that snapshot alone: a `facts` job with `final:
{ engine, snap }` (`badges.facts` from the snapshot with an empty log, about 10 ms; the
  same match and seat facts as the whole replay but `behind`, which no pay reads). The row
  is kept and paid at once, marked `unchecked: true`, and the answer (`tag`, `reward`)
  goes back without waiting. An unchecked row counts toward no badge: `count` jobs and the
  served badges read checked rows alone. The site function then asks the push function
  (`CHECK_FUNCTION`, an asynchronous invoke of `{ deviceCheck: { acct, record, beta, t,
tries } }`) to check it: the push function reads the recording back from `record`,
  plays it from its start with every check (`badges.deviceCheck`), and
  - agrees on what the pay reads (`result`, `resigned`, `opponent`, `standing`, the beta
    bonus): the checked record goes in place of the unchecked one, the pay as it was, and
    the account is counted (`ok`);
  - differs on any of them: the row and its pay are taken back, then kept and paid from
    the checked record (`differs`; an honest device never sees it);
  - refuses the match (it does not replay, or names no person's seat): the row, its
    ledger entry, its pay (the balance may go below zero), the run of wins, its place in
    the day's five and its season's counts are taken back (`refused`). Only a refusal
    takes anything back. The match's tag and its line in "Your games" stay.
  - cannot run (the reel function busy, an engine it does not carry, its own error, the
    engine throwing rather than answering, `engine-error`, logged as an `error` line
    `badges start`, `badges facts` or `badges job` with its message; the recording not
    there yet): asked again in a fresh invocation, `VERIFY_TRIES` (10) in
    all, then given up with the pay as it was (`gave-up`). Anything else throws, and
    Lambda tries the invocation twice more.
  - An ask that fails makes the check in the request instead. A `game` without `final`
    (the 3.2 apps, a `final` the reel function cannot read) is played again in the request
    as before. Every step is logged ("Logs": `badges` `device-fast`, `device-check`,
    `chips` `reversed`). Since nothing waits on the replay any more, a match long enough to
    pass the site function's 30 s is paid too, where before it could not be kept.
- **Never taken away.** A badge's level is kept in `badge#<id>` and only ever goes up: a
  count that comes out lower (a rule changed, a match taken out) leaves a level shown
  where it was.
- **The served badges** (3.0; the owner, 2026-12-10: new badges with no App Store
  release). Besides the engine's, the api counts the badges of
  `src/badges/badges-over.json` (the site serves both at `/badges.json`, docs/VERSIONS.md
  "/badges.json") from the rows it keeps, settling an account's whenever it is counted
  again, makes an account, and answers `account/badges`. By kind:
  - `count`: levels at counts. `pitchesMade` counts the account's `made#` rows (every
    pitch it made, and every pre-3.0 place it made). `pitchesPlayed` counts the
    different pitches it played a kept match on: its `played#` rows and its pitch match
    rows' `rec.pitch`.
  - `event`: one level, a kept match on the badge's `scene` on one of its days. The day
    is the match's in US Central time: the row's `t` (when the match ended, ms: a pitch
    match's verdict time, a device match's arrival), else its `at`, as a date in
    `America/Chicago` (`centralDay`, `Intl.DateTimeFormat` `en-CA`). A match at 10 PM
    Central on July 11 is July 12 in UTC and still counts as the 11th.
  - `first`: one level, the first `n` of `accounts` (every account) or `pitchMakers`
    (accounts with a `made#` row). A place is one transaction (`store.takePlace`): the
    account's mark (`first#<badge>`), one more on the badge's line (`first#<badge>` /
    `line`, while `n` is under the badge's `n`) and the badge row, all or nothing. However
    many ask at once the line never passes `n`, one account never takes two places, and a
    failed write leaves nothing behind for the next settle to trip on. An account that
    finds the line full is marked late (`late: true`), and the line stays closed for
    good. Accounts from before the badge take their place the first time the api
    settles them (their badges read, a match counted), in that order: at deploy on 2026-12-10 the table held one account and one maker, so
    this is the backfill.
  - `build`: one level, a kept match after a build of the badge's `channel` said so. An
    app from TestFlight sends `x-throwing-wood-channel: testflight` on its signed-in
    calls, `POST /api/game` included; the api keeps it once (`channel#testflight`, `{ at }`) and ignores it from a
    browser (any request with `Origin`) or for a channel it does not know. Tester counts
    the account's kept matches from then on. It is the app's own word, not a proof: a
    thank-you badge, nothing rides on it. Earned from the first 3.0 TestFlight build;
    no backfill.
    A one-level badge's `level` is `"one"` (rank 1 in `levels` and on a card). A served
    badge's level is never lowered either.
- **`GET account/badges`** (signed in): `200 { "badges": [{ id, count, level, earned }],
"levels", "adornment" }`, `level` `null`, `"beginner"`, `"club"`, `"pro"` or `"one"`,
  `earned` when each level came (seconds; rows kept before 2026-12-10 hold ms, which the
  clients read too), `levels` every level earned summed, `adornment` the king's step 0 to
  3 (the engine's `badges.list` `adornments`, 10, 30 and 60 levels). `id` is any badge of
  `/badges.json`. A client takes its own counts from here and others' from their cards.
- `account/export` carries `matches` (each kept record, an opponent given as a count, never
  a member id) and `badges` (this answer).

### Claiming a match

A guest who signs in at the badge moment keeps the match just played (the plan's
"Guests and past games"): `POST account/claim { pitch, n, proof }`, signed in. The device
proves the seat it played without sending its member key. The pitch server's `keep` push
carries each person seat's commitment (`seats`, PROTOCOL.md "Pushes"):

    proof       = sha256 hex of "throwing-wood seat <code> <n> <member key>"
    commitment  = sha256 hex of the proof (its 64 hex characters, as ASCII)

The api keeps the commitments with the match (`badge` on its `half`, `replay` and `game`
rows) and compares the proof's hash with them in constant time. A proof is one match's
(its number is in it), and a seat is kept once: the claim row
(`pitch#<code>` / `claim#<made>#<n>#<side><seat>`) is written only if absent. A claim
sent from a TestFlight app marks the row `beta: true`, so a seat with no build of its own
earns the beta bonus when it is kept ("Chips").

- `200 { claimed: true, pending: false, badges, levels, adornment }`: kept and counted.
- `202 { claimed: true, pending: true }`: the seat is the account's, but the match is not
  verified yet; it is kept and counted when it is.
- `400 bad-proof` (not 64 hex), `400 bad-pitch`, `400 bad-message` (`n` not 1 to 9999),
  `403 not-yours` (no seat has that commitment), `404 expired` (more than seven days after
  the match ended, `BADGE_LIMITS.claimWindow`), `409 claimed` (the seat had an account, or
  is claimed, or this account keeps the match already), `409 not-yet` (the match is not
  kept whole yet: ask again shortly), `429 slow-down` (30 claims an account an hour).

A seat whose `keep` came from a pitch server without commitments cannot be claimed.

## Chips (Throwing Wood 3.0)

What a signed-in player earns by playing (Jamie, 2026-12-13), a balance that buys emotes
("Emotes"). The numbers are
`src/chips/chips.json`; `backend/api/chips.mjs` keeps them. Chips ride on the badges
(above): with `BADGES` off nothing is paid. The api pays from `start` in that file (the
deploy), whatever the site's `social.chips` switch says. No match before it is paid, but
every badge level an account holds is, those reached before it too (Jamie, 2026-12-13). The switch only shows them (docs/VERSIONS.md).

- **A match.** Paid in the same transaction that keeps the seat's record ("Badges": a
  pitch match once verified or claimed, a device match when sent), so a match kept once is
  paid once. A device match paid at once and refused by its check is taken back in one
  transaction: its row, its ledger entry and its pay (the row keeps its ledger key,
  `ledger`, for that), the run of wins, and its place in the day's five when it is the
  same day ("Paid at once, checked after"). Bots, Kid matches and a seat with no win or loss earn nothing; a side that
  resigned earns nothing and its run of wins ends. A match pays 10 for playing; a win adds
  5 against a Beginner Bot, 10 against a Club Bot and 20 against a Pro Bot or a person
  (a person on the other team makes it a person's match; a device bot win counts like any
  other); a win by the king adds each of the winner's baseline kubbs still standing (five
  less those the other side knocked down) at 1, 2 or 4 by the same opponents; and each win
  in a row after the first adds 5 more, never more than that win's own bonus (5 against a
  Beginner Bot, 10 a Club Bot, 20 a Pro Bot or a person; `streak.capAtWin`, Jamie,
  2026-12-18) and never more than 25 (`streak.cap`). Example: a third win in a row against
  a Club Bot with three baseline kubbs standing is 10 + 10 + 6 + 10 = 36; a fifth win in a
  row against a Beginner Bot with none standing is 10 + 5 + 0 + 5 = 20.
- **A win the other side gave up early** (Jamie, 2026-12-18). When the other side
  resigned before the match's fourth turn (`resign.minTurns`), the win pays only the 10
  for playing (and its beta bonus), and the run of wins stays where it was: neither one
  more nor broken. The rule means "the side that resigned threw at least two turns of its
  own", but the engine's facts give the turn the match ended in (`turns`), not each side's
  turns, so the match's turn count stands in for it. `chipsFields` marks such a seat
  record `earlyResign: true` when it is kept, and the fast pay and its check compare it
  (`PAY_FIELDS`). Matches kept before 2026-12-18 are not paid again.
- **The beta bonus** (Jamie, 2026-12-14: "I would like to give a 20% "bonus" chips for
  games that players play on the test flight or beta builds."). A match played on a
  TestFlight build of an app pays `betaPercent` (20) of its whole payment more, rounded up
  to a whole chip, as its own part, `parts.beta` (the example above from TestFlight is
  36 + 8 = 44). The build is the app's own word, `x-throwing-wood-channel: testflight`
  with no `Origin` (as the Tester badge reads it; a browser is never a test build), and
  a match is the build's that played it: a device match by the `POST /api/game` call
  that sends it; a pitch match by the `keep` push's `beta` (pitch server 37), from the
  card each seat's app was given (`ch`, "The card token"); a claimed seat by its own
  `beta` if the push says so, else by the app that claims it. A push from an older pitch
  server says nothing and pays none. It counts within the five a day (a match past them
  pays nothing, bonus included), never on badges, and nothing paid before it is paid
  again.
- **Five a day.** The first five matches a day that earn are paid (`perDay`); the rest of
  the day's matches still keep the run of wins going but pay nothing. The day is the
  player's: it runs from when its first paid match was kept to the next midnight in the
  player's time zone. A client sends the zone (an IANA name such as `America/Chicago`) as
  `x-throwing-wood-tz` on its signed-in calls, `POST /api/game` included; the api keeps it
  on the chips row when it changes (a name the runtime does not know is ignored) and uses
  `America/Chicago` until one is said. A zone said mid-day leaves the running day's end
  where it was; the next day ends at the new zone's midnight. The day counts when the api
  keeps the match, not when it was played.
- **Badges.** Each badge level an account holds pays once, whenever it was reached:
  Beginner 25, Club 50, Pro 100, a one-level badge 50. A row holds every level up to its
  `level` and any its `earned` names, so a Pro badge from before chips pays all three. They sit outside the five a day. They are paid whenever
  the account's badges are settled (a match counted, `account/badges`, `account/chips`),
  each level's key (`<badge>.<level>`) kept on the chips row.
- **`GET account/chips`** (signed in; `503 badges-off` with badges off): pays any badge
  level due, then `200 { balance, today: { paid, of, until }, streak, zone, recent,
preview, news }`: `today.paid` matches paid in the running day of `of`, `until` when it ends (ms,
  `null` with no day running), `streak` the wins in a row, `zone` the day's zone,
  `recent` the newest 20 payments (`{ at, kind: "match", amount, parts: { played, won,
standing, streak, beta? }, opponent, won, standing }`, `{ at, kind: "badge", amount, badge,
level }` or a spend, `{ at, kind: "emote", amount, emote }` with `amount` negative, `at`
  in ms), a gift `{ at, kind: "gift", amount, gift, emote }` ("Gifts"), and `preview` true when the account's tag is one of the file's
  `preview` tags: that account sees chips on the web before the switch is on. It pays
  any gift due first and carries `news`, the gifts not yet seen ("Gifts").
- `account/export` carries `chips`: `{ balance, zone, payments }`, every payment.
- Deleting an account deletes its chips with its other rows.

## Emotes (Throwing Wood 3.0)

Short animated reactions a signed-in player sends from the pitch, bought with chips (the
owner, 2026-12-14; the design is `docs/EMOTES.md`). The catalog is
`public/art/emotes/catalog.json`; the api carries a copy of what it needs,
`backend/api/emotes.json` (each emote's `id`, its number `n`, its `tier`, null for a flag,
`collection`, `defaultAvailable`, and the catalog's `catalogRevision`), written by
`node tools/emotes-catalog.mjs write` and held to the catalog by
`tests/api/emotes.test.mjs`. The prices are `emotes` in `src/chips/chips.json`, by tier:
Beginner 250, Club 1,000, Pro 2,500, a flag (no tier) 250. Emotes ride on chips: with
badges off every call here is `503 badges-off`. Signed out is `401 signed-out`.

- **The free eight.** Every account owns the catalog's `defaultAvailable` eight from the
  start. They are never bought and never written: `owned` adds them.
- **`GET account/emotes`**: `200 { catalogRevision, owned, fav, prices, balance, used }`.
  `owned` is every emote the player owns, the free eight included, in the catalog's order;
  `fav` the quick eight the player chose, in their order (`[]` until any are chosen: the
  client shows the free eight then); `prices` the price block; `balance` the chips; `used`
  the player's counts, `{ "<id>": count }`.
- **`POST account/emotes/buy`** `{ id }`: one transaction takes the price off the chips
  row (its version as read, so the balance read is the balance spent), adds the emote to
  the emotes row (likewise) and writes the ledger row `chips#<at>#e#<id>`
  `{ at, kind: "emote", amount: -price, emote }`; two buys against one balance cannot
  both spend it (the second is read again and refused). Answers `200 { bought, ...the GET
answer }`. One already owned, a free one included, is `200` with `bought: false` and
  charges nothing. An id the catalog does not have is `400 bad-emote`; too few chips
  `409 chips`. Buying is open while the site's `social.chips` switch is on
  (`src/site/versions.mjs`), or for an account whose tag is one of `chips.json`'s
  `preview` tags; otherwise `403 chips-off`. Reading and favorites are not behind it.
- **`PUT account/emotes/fav`** `{ fav: [<id>] }`: at most eight, each one owned, none
  twice, else `400 bad-fav`. `[]` clears them. Answers as the GET.
- **The card.** The card token carries `e`, what the player owns ("The card token"); the
  pitch server lets a card send only what its `e` owns (the free eight always pass).
- **Counting.** A `keep` push may carry the match's `emotes` and a `tally`, and a tally due
  before any `keep` comes as a `tally` push of its own ("Pushes"; PROTOCOL.md section 5
  "emote"). Each kept emote counts one for its sender's `acct` and one for the pitch; a
  tally counts each account's sends (between matches, and the kept emotes of a match that
  kept no replay, which the pitch folds into its tally so each is counted once). A player's counts are `acct#<id>/emote-use`,
  a pitch's `pitch#<code>/emote-use`, beside its record and only for a pitch with a record,
  each `{ "<id>": count }`, counted for all time. Each account's part and the pitch's part
  is one write with a receipt (`pitch#<code>/emotes#<made>#<k>#<hash>`, 30 days), so a
  push sent again counts nothing twice and a part that failed is done by the next try. A
  deleted account counts nothing. A count that fails fails the push, and the pitch sends it
  again.
- **Most used.** The three most used, most first, ties in the catalog's order, as
  `emotes: [{ id, count }]` (`count`, not `n`: `n` is an emote's number in the catalog):
  on the player's own `GET account` (`account.emotes`), the profile by tag
  (`GET tag/<TAG>`, `player.emotes`), and a pitch's card (`GET pitch/<code>` and
  `GET tag/<TAG>`, `pitch.emotes`). `[]` when there are none.
- **The replay.** The kept `emotes` are served beside `replay` ("replay"), each
  `{ s, d, by, seat?, id }`: who sent each (`acct`) is taken out before it is kept with
  the match.
- `account/export` carries `emotes`: `{ owned, fav, used }`, and `chips.payments` the
  spends. Deleting an account deletes its emotes and counts with its other rows.
- The log says which emote was bought and how it went (`emote-buy`), never who
  ("Logs").

## Gifts (Throwing Wood 3.2)

Chips, and at most one emote, that we give a player rather than play earning them (Jamie,
2026-12-18: "a gift chip allocation to each registered player of 1,000 chips so that
they can get a free emote"). `backend/api/gifts.mjs`. Gifts ride on chips: with badges
off nothing is paid and `account/news` is `503 badges-off`; signed out is
`401 signed-out`. Like badges' chips they are paid whatever the site's `social.chips`
switch says.

- **A gift for everyone** is an entry in `gifts` in `src/chips/chips.json`, merged and
  deployed like any change (`tests/api/gifts.test.mjs` holds the list: ids once, the
  fields below, known emotes, a window of at most 62 days). The file ships with
  `"gifts": []`. An entry:

  ```json
  {
    "id": "christmas-2026",
    "chips": 1000,
    "title": "Merry Christmas",
    "message": "A thousand chips from us. Pick yourself an emote.",
    "from": "2026-12-25T06:00:00Z",
    "until": "2027-02-01T06:00:00Z",
    "who": "all"
  }
  ```

  `id` a slug (`a-z`, `0-9`, `-`, at most 24; it is the log's `gift`, so never a
  person's name); `chips` a whole number from 0 to 100,000; `emote` optional, one catalog
  id; `title` at most 60 characters and `message` at most 280, the player's words; `from`
  and `until` ISO times with their zone (the example is Christmas 2026, Jamie's
  choice: midnight Central on December 25 to midnight Central on February 1, every
  account, new ones too; the words are placeholders). The window is when an account can receive it, not when it was meant
  for: an account that does not open the game (or play) before `until` never does, so a
  window of one day reaches only that day's players;
  `who` `"existing"` (accounts made before `from`, by the email row's `created`) or
  `"all"` (any account, those made during the window too). A gift gives chips, an emote
  or both. An entry that does not pass is left out, never half paid.

- **A gift for one account** (support, or a few people) is the row `acct#<id>` /
  `gift#<giftId>`, the same fields without `who` (`from` and `until` optional), written
  by `node tools/chips-gift.mjs` as `AWS_PROFILE=cloud-engineer`: `--tag <TAG> --id
<slug> --chips <n> [--emote <id>] --title "..." --message "..." [--from <ISO>]
[--until <ISO>]` is a dry run that finds the account by its player tag and prints the
  row (never an address or an account id); `--apply` writes it. It refuses an id a
  config gift has, or one the account has or received. `--report <giftId>` scans the
  table and prints how many accounts received that gift, their chips and how many have
  seen it: counts only.
- **Paid lazily, once.** An account receives each gift that is live (`from` <= now <
  `until`) and meant for it the next time its chips settle: a match counted,
  `account/badges`, `account/chips`, `account/news` (each settles badges, and gifts after
  them). One transaction: the chips row's balance (written over the version read, as
  every chips write is), the receipt `acct#<id>` / `gifted#<giftId>` written where
  absent, the ledger row `chips#<at>#g#<giftId>` `{ at, kind: "gift", amount, gift,
emote? }`, the emote added to the emotes row's `owned` (its version as read) when the
  account does not own it, and an account's own gift row marked `paid`. However many
  calls race, the receipt pays it once. An emote owned already (bought, or one of the
  free eight) gives nothing more; a gift of only such an emote is received with nothing
  to show. Gifts sit outside the five a day and the beta bonus. A gift that cannot be
  paid is logged and tried again at the next settle; it never fails the call that
  settled it. A deleted account receives nothing.
- The receipt keeps the gift's words, so the news reads the same after the gift leaves
  the config, until it is seen. The ledger's gift rows show in `account/chips`'s
  `recent` as `{ at, kind: "gift", amount, gift, emote }` (`emote` null when none was
  given).
- **`GET account/news`** (signed in; 120 an account an hour with `seen`, "Limits"): pays
  any gift due, then `200 { news: [{ id, kind: "gift", chips, emote, title, message, at
}], balance }`: the gifts received and not yet seen, oldest first, at most 20. `emote`
  is the emote given, or null; `at` when it was received (ms). A client shows them as it
  opens (the "you have a gift" screen), then says so.
- **`POST account/news/seen`** `{ ids: [<giftId>] }` (at most 50): marks those seen on
  the account, so no other device shows them again; an id the account never received is
  ignored. Answers as the GET (without paying). `400 bad-message` when `ids` is not a list
  of gift ids.
- **`GET account/chips`** carries `news` too, the same list, so a client that reads its
  chips as it opens needs no other call.
- `account/export` carries `gifts`: `{ received: [{ id, kind, chips, emote, title,
message, at, seen }], waiting }`, `waiting` the account's own gifts not yet paid.
  Deleting an account deletes its gift rows with its other rows.
- The log says which gift and how it went (`chips-gift`), never who ("Logs").

### The gift screen

What the web shows (web 3.2.12, `src/ui/look/gift.jsx`, docs/CLIENT.md "Gifts"); the
apps show the same. Signed in, the home asks `account/news` once as it opens and, when
it has gifts, shows one card over the home once nothing else is over it (the opening, a
sheet), never during a match; a guest never sees it. A paper card (3 px ink line, 8 px
corners, 5 px ink shadow) over the page dimmed with ink at 45%, a wood band in label
type: "A GIFT FROM THROWING WOOD", or "GIFTS FROM THROWING WOOD" for more than one.

- **One gift of chips:** the chip on a baton disc, the gift's `title`, "+1,000 chips"
  (display type, 48), its `message`, a baton row "YOUR CHIPS" with the `balance`, then
  LATER (quiet) and OPEN THE SHOP (the go button).
- **One emote** (one the catalog knows): its still in a baton frame, "A new emote", its
  name with its tier, the `message` (and "+N chips" under the name when chips came with
  it, and the balance), then LATER and SEE IT IN THE LOCKER, which opens the Locker on
  the emote's own card (it plays, marked owned; its close leaves the Locker). It stars
  nothing: every player starts with the free eight as the favorites, the most there can
  be.
- **Several:** "While you were away" and a row each (the chip or the emote's still; the
  amount or the emote's name; the title and message, muted), the balance, then LATER and
  OPEN THE SHOP.

Either button, Escape (LATER) or a tap on the dim posts `account/news/seen` with every
id the card showed, so no device shows them again. Where the Shop is not there, the go
button is GOT IT.

### On this machine

The local api stand-in (`npm run dev`, port 8798, or `node tools/pitch-dev.mjs
--api-only`) reads its config gifts from the file `KUBB_DEV_GIFTS` names, in place of
`chips.json`'s, again on every settle, so it can change while the stand-in runs: a list
of gifts, or `{ "gifts": [...] }`. Its log says how many it read, or what is wrong with
one (a gift that does not pass is left out). For a client building the gift screen:

```sh
cat > /tmp/tw-gifts.json <<'JSON'
[{ "id": "test-gift-1", "chips": 1000, "emote": "popcorn-kubb",
   "title": "A gift for you", "message": "A thousand chips. Pick an emote.",
   "from": "2026-12-01T00:00:00Z", "until": "2026-12-31T00:00:00Z", "who": "all" }]
JSON
KUBB_DEV_GIFTS=/tmp/tw-gifts.json npm run dev
```

Sign in on the stand-in (the code is in its log) and `GET /api/account/news` answers
the gift. Use `"who": "all"` (an account made on the stand-in is made after any `from`)
and a window around today, at most 62 days. A gift is received once an account: to see
the screen again, change the `id` in the file (no restart) or sign in with another
address; the stand-in's accounts are in memory and go when it stops.

## Typed names (Throwing Wood 3.0)

A signed-in player types their own name (`account/card`) and the name of each lasting
pitch they make (`POST pitches`), and names must stay family friendly with nobody
reviewing them (Jamie, 2026-12-10). Guests and Quick Pitches keep the names the game
makes. `backend/api/typed-names.mjs` judges a name in three gates, cheapest first:

1. **The shape**, the engine's own rules (`names.typed`, kubb-engine `docs/NAMES.md`
   section 13): 3 to 24 letters (Latin scripts only), digits (at most 4), spaces and
   `' - . &` between them; no link, email or handle; nothing posing as a bot, as the
   people who run the game, as the game or as the engine's own names. The api runs a
   port of the rules over `typed-rules.json` (the engine's `names.typedRules`, written
   by `tools/names-words.mjs` at a vendor sync and held to the engine by `check`), and
   `tests/api/typed-names.test.mjs` holds the port to the engine's `names.typed` on a
   corpus. A name is checked and kept in its clean form (white space made one space and
   trimmed, curly apostrophes and dashes made plain), never as sent.
2. **A short word list** (`typed-words.json`): words never fine, found through
   look-alike spellings (accents, digits for letters, spaces, repeated letters). Roots
   that cannot hide inside an ordinary word are found anywhere; the rest only as a whole
   word, so Scunthorpe and Hancock pass.
3. **Claude Haiku** (`claude-haiku-5-5`, effort low, a JSON schema answer): is it
   family friendly, a reason of a few words, and, when it is not, three family-friendly
   names close to it. Each suggestion goes through all three gates again (the shape, the
   list, then one more ask for all of them together), and only those that pass are
   offered. The name is sent as data, alone: nothing about the player goes with it. A
   refusal by the model itself is a no. When Haiku cannot answer (no key, the network, a
   cut or odd answer), the name is refused and the client offers the picker. About
   $0.0002 an ask. A name that insults or targets a real person is refused; a famous
   person's name on its own is not, because it is often a real player's own name too, and
   the bar is family friendly, not who someone is.

A name the game makes passes without any of it. Each verdict is kept 30 days in the
accounts table (`typed#<kind>#<hash of the name>`, `verdict`, with the suggestions), so
saving a name again, or taking a suggestion, asks nothing. An account has at most 20
names judged a day, and a card takes at most 5 typed names new to it a day ("Limits").

**Refused** is `400 bad-name` with three more fields:

```json
{
  "error": "bad-name",
  "message": "That name is not family friendly.",
  "why": "judged",
  "suggestions": ["Sunny Sam", "Happy Sam"],
  "picker": false
}
```

`why` is one of the engine's codes (`short`, `long`, `handle`, `link`, `character`,
`letter`, `digits`, `punctuation`, `clean`, `text`, `default`, `bot`, `staff`, `game`,
`house`, `never`), or `words` (the list), `judged` (Haiku), `unavailable` (Haiku could not
answer) or `off` (typed names are switched off). `message` says it in plain words for the
player. `suggestions` (0 to 3) are names this call has judged fine: a client shows them as
taps, and sending one back passes without another ask. `picker` true: offer the name
picker (the game's own names) instead.

**The switch** is `/versions.json`'s `social.typedNames` (docs/VERSIONS.md): the api
imports the same `SOCIAL` from `src/site/versions.mjs`, so one merge turns typed names on
or off for the api and every client together. Off, only made names pass (`why: "off"`,
`picker: true`). It ships off.

**The privacy words are settled** (Jamie, 2026-12-10): "A name you type is checked by
Claude, an AI from Anthropic, to keep the game family friendly; only the name is sent."
They go on `/privacy/`, with `/support/`'s names answer changed to match, in the pull
request that turns the switch on, and not before.

**The private log.** Each judged name is a `name-check` line ("Logs"): the kind, the name,
the verdict (`ok`, `refused`, `words`, `error`) and the reason, for spot checks. Never the
account, its email or anything else that says who, and never a `product` line.

## The pitch record (Throwing Wood 3.0)

The plan "Throwing Wood 3.0: Players, Pitches, Games" (Jamie, 2026-12-10): a pitch is the
social connection, made by any player and lasting while it is used. Its name, mode and
PIN are fixed when it is made, and its scene is too, but for its owner, who may change it
(Jamie, 2026-12-11: "the owner of a pitch should be able to change its scene."); the game
options are the host's, before each START.
The record is the pitch's `place` row in the accounts table, grown (`social.mjs` "the
pitch record"), so the regulars, the map, Watch a pitch, the export and deleting an
account read it as before.

| Call                      | Method | Body                                                                    | Answer                             |
| ------------------------- | ------ | ----------------------------------------------------------------------- | ---------------------------------- |
| `pitches`                 | POST   | `{ name, scene, mode, point?, pin? }` or `{ name, scene, quick: true }` | `201 { pitch }`                    |
| `pitch/<code>`            | GET    |                                                                         | `200 { pitch }`                    |
| `pitch/<code>`            | DELETE |                                                                         | `204` (pull up stakes)             |
| `pitch/<code>/scene`      | PUT    | `{ scene }`                                                             | `200 { pitch }`                    |
| `pitch/<code>/open-again` | POST   | `{}`                                                                    | `200 { pitch }`                    |
| `pitch/<code>/players`    | GET    | query `sort`, `cursor`                                                  | `200 { players: [], total, next }` |
| `account/pitches`         | GET    |                                                                         | `200 { pitches: [pitch] }`         |

`pitch` is `{ code, name, scene, mode, open, quick, listed, pin, pinCode?, point, made,
last, games, regulars, faded, mine }`:

- `mode` `invite` (Invite only), `open` (Open) or `nearby` (Open nearby: on the map), or
  null for a place from before 3.0 that is not listed (its lobby says); `open` is what the
  pitch server writes into the game document (false, true, or null for "leave it");
- `quick` true for a Quick Pitch; `listed` true when it is on the map;
- `pin` whether it has a PIN, and `pinCode` the four digits, for the owner's session only
  (Claude's call in the plan: "The owner sees their pitch's PIN on its card; nobody else
  does");
- `point` `{ lat, lon }` for the owner's session, null for anyone else;
- `made` and `last` (the last game's end) epoch ms or null, `games` the games played
  there, `regulars` the signed-in players who play there;
- `faded` when it faded (epoch ms) or null; `mine` true only for the owner's session.

`pitch` never carries its owner's account id. `GET pitch/<code>` adds (the 3.0 polish,
2026-12-11):

- `maker`, who made it, `{ name, king, tag }` from their card, to anyone who can open the
  pitch (Jamie, 2026-12-11), never their city; null for a Quick Pitch, a place nobody
  claimed and a maker whose account is deleted;
- `you` `{ games }`, the session's own games there (absent signed out);
- `on`, how many are on it now (players and watchers), from the pitch server's live
  read ("The list of pitches"), or null when the api has no live read;
- `players`, the regulars its card names: at most 12, most games first, each `{ name,
king, games, tag }` from their card (none for a Quick Pitch).

**Who played here.** `GET pitch/<code>/players?sort=games|last&cursor=` lists the
accounts that played on the pitch (its `player#` rows: a guest has no lasting id and a bot
is no one), 20 a page, each `{ name, king, tag, games, last, maker, you }`: the maker
first whatever the sort (with 0 games when they never played there), then by games (or
by the last game with `sort=last`), `you` true on the session's own row. `total` counts
them all, `next` is an opaque cursor for the next page, null on the last. No session is
needed. 120 an hour from one network (`429 slow-down`). A Quick Pitch lists nobody;
`404 no-pitch` for a code with no record, `400 bad-message` for another `sort`, `400
bad-cursor` for a cursor this call did not give. A code with no record is `404 no-pitch`: a pitch from before 3.0, or one a
2.0 app made itself, which keeps today's 30-day room. A pitch's games are the `replay`
call's (`?pitch=<code>`, then `&n=`), as before.

**Making one.** The api makes the code: 12 of the code alphabet, one with no record, no
`open` item and no state, so a code is never used again (records are never deleted).
`name` is absent or null, or for a lasting pitch while typed names are on a name its maker
typed, judged once as "Typed names" says (`400 bad-name`; a Quick Pitch takes no typed
name); `scene` a scene id (`400 bad-scene`). A pitch is known by its tag or a name given
to it, never a spun one (Jamie, 2026-12-10: "Never the name generator"): one of the
engine's pitch names (an app from before) is taken and kept as none, and a pitch with no
name goes by its tag. Every answer's `name` follows the same rule
(`backend/pitch-shown.mjs`): a name the game made, kept on a pitch from before, is
answered as null, so those pitches go by their tags with no migration.

- A lasting pitch needs a session (`401 signed-out`) and becomes the account's (`made#`
  row). `mode` is `invite`, `open` or `nearby` (`400 bad-mode`); `nearby` needs `point`
  `{ lat, lon }` (kept to 0.01 degree, as "Pitch places") and no other mode takes one
  (`400 bad-point`); `pin` is four digits as a string, or absent (`400 bad-pin`). Twenty
  a day an account (`429 slow-down`).
- A Quick Pitch (`quick: true`) needs no session: Invite only (`mode` absent or
  `invite`), no owner, no place, no PIN, never listed. Thirty an hour from one network
  (`429 slow-down`). It ends 24 hours after the last person leaves it (the pitch server
  says so: PROTOCOL.md), and its games are kept. It is in nobody's `account/pitches`.

The PIN is kept as its digits (for the owner's card) and as a salted hash, sha256, hex, of
`throwing-wood pin <code> <salt> <pin>`, the pitch server's own (`pinHashOf`); only the
salt and hash go to the pitch server. A 3.0 pitch's place is fixed: `PUT
pitch/<code>/place` on it is `409 fixed`.

**Fading.** A pitch with no game for 90 days fades (`fadedAt`: 90 days from its last
game, or its making when it has none; a place from before 3.0 from its last change): it
leaves every list and the map, its link says it has faded (the pitch server refuses a
join with `faded`), and its games stay as history (a year, as replays). Pulling up
stakes (`DELETE pitch/<code>`, the owner's session only: `403 not-owner` for anyone else)
fades it at once, the same way; nobody's history changes (Jamie, 2026-12-10: "That
should not change any history for players that played on the pitch."). A Quick Pitch
does not fade this way.

**Opening it again** (the 3.0 polish, 2026-12-11). `POST pitch/<code>/open-again` is the
owner's alone (`401 signed-out`, `403 not-owner`), on a pitch that has faded (`409
not-faded`; `404 no-pitch` for a code with no record). It takes the fading away and
starts the 90 days again from now (`reopened` on the record, which `fadedAt` counts from
when it is later than the last game), puts an Open nearby pitch back on the map, and
keeps its name, mode, PIN, games and tag. The answer is the pitch as `GET` gives it to
its owner.

**Changing the scene.** `PUT pitch/<code>/scene` with `{ scene }`, a scene id, is the
owner's alone: it needs a session (`401 signed-out`) and the account that made the pitch
(`403 not-owner`; a Quick Pitch has no owner, so it is always that). `400 bad-scene` for
a scene that is not one, `404 no-pitch` for a code with no record, `409 not-made` for a
place from before 3.0 (its scene is its lobby's, `PUT pitch/<code>/place`), and `409
faded` once it has faded. The same scene again is a `200` that changes nothing. The
answer is the pitch as `GET` gives it to its owner (`mine`, `pinCode`). Nothing else
changes: its name, mode, PIN, place, games and tag stay. It is not refused while a
match is played there: the pitch server reads the new scene from the record (the
`record` read) and puts it into the lobby once no match runs, so a match being played
keeps its scene and the next game is on the new one. After the change, a client that
is on the pitch sends the pitch server `{ "t": "record" }` so it reads the record at once
(PROTOCOL.md "The pitch record", section 5 `record`, server 32); with nobody on the
pitch, it reads it when it next opens.

**`account/pitches`** needs a session: the pitches the account made, plays on (a
`played#` row) and follows (a `watch#` row made by a tap: "Watch a pitch"), at most 50,
the most recent game first (a pitch with none by its making), each `pitch` with `played`
and `followed`, `mine` marking the ones it made, `plays`, the account's own games there
(0 for one it only made or follows), from which its profile shows the pitches it plays
on most, and `fadesAt`, when it will fade (epoch ms; null once it has, and for a Quick
Pitch). A pitch it played or followed that has faded, a Quick Pitch and a code with no
record are left out; the account's own pitches stay when they fade, with `faded`, so
their owner can open them again. Another player's pitches reach a
profile only on their card (`p`, "The card token"), Open pitches alone.

**Before 3.0.** A place with a maker is that account's pitch (Claude's call in the plan):
its record has `mode` `nearby` when listed and null otherwise (its lobby keeps saying
open or not), and it fades from its last game. A place with no maker, and a code with no
place, stay rooms from before 3.0.

## Tags

The plan's "Tags" (Jamie, 2026-12-10: names "can be changed and are not unique", so each
player, pitch and game shows a tag that is "immutable and guaranteed unique"; "Tags become
the unique IDs"). A tag is `#` and 8 characters of `23456789ABCDEFGHJKMNPQRSTVWXYZ`
(`#K7QM3RXT`), the engine's one form (3.0.2, `names.tag`): the api keeps and answers
it so, `#` and capitals, and a link or a call's path carries the 8 characters alone. Players,
pitches and games share one pool, and a tag is never used again. The code is `tags.mjs`.

- **Who gets one.** An account when it is made; a pitch when it is made, a Quick Pitch's
  too (2026-12-10: a pitch with no name goes by its tag); a game when the api keeps it:
  every game on a pitch (a Quick Pitch's too) and a signed-in player's match on one device
  kept for badges (`game`). A guest and a bot get none. A pitch's tag is written on its
  record too (`pitch#<code>` `place`, `tag`), where the link previews read it
  (`backend/pages`) with the read they already make. Things made before tags got theirs
  from the backfill (`tools/tags-backfill.mjs`), which also writes a record's `tag` where
  it is missing; run it again after this change to tag the Quick Pitches.
- **How.** A random tag, put to `tag#<TAG>` only if absent (another draw on a collision,
  at most 8), and to the thing's own row only if absent. Both writes commit together.
  Two makers racing keep the first tag. Primary keys do not change: a tag is how people see
  and find a thing, never a key, and a pitch's tag is not its code.
- **Where it travels.** `account`'s `tag`; `pitch`'s `tag` (`pitches`, `pitch/<code>`,
  `account/pitches`, `pitches/near`, `account/watch`; null only before the backfill reaches
  it); the pitch record push's `pitch.tag`, which the
  pitch server writes into the game document; `replay`'s `tag` (the match served) and each
  `games` line's; `game`'s answer `{ ok, tag }` when a signed-in match was kept; `share`'s
  `tag`; the export's account, pitches and each match. Deleting an account keeps its tags'
  rows as `{ kind, gone }`, with no account, so they are never used again and find nothing.

| Call        | Method | Query | Answer                                   |
| ----------- | ------ | ----- | ---------------------------------------- |
| `tag/<TAG>` | GET    |       | `200 { kind, tag, ... }` or `404 no-tag` |

The tag with or without `#` (`%23`), any case. No session is needed; with one, the answer
adds `withYou`, the games the session's account shared with a player (never otherwise
changed). 120 an hour from one network (`429 slow-down`). The answer by `kind`:

- `player`: `{ player: { tag, name, king, country, city?, adorn?, badges?, earned?,
pitches, pitchList, pitchesTotal, withYou? } }`, what the card already shows the
  players on a pitch (`pitches` its `p`), never the account id or address.
  `pitches` are each pitch's typed name, else its tag; the signed card (`card.mjs`
  `pitchesOf`) takes only names the game makes until the pitch server takes these too.
  The 3.0 polish (2026-12-11) adds, beside the fields the 3.0 apps read unchanged:
  `city` `{ name, region }`, whenever the player's card has one, including a city set
  before this release; saving the card with `city` null removes it; `earned`, `{ <badge id>: ms }`,
  when each badge reached the level `badges` shows; `pitchList`, the same Open and Open
  nearby pitches whole, `{ tag, name, scene, games, made, code }` (`games` the player's
  there, `made` true for one they made), their most games first, at most 3, never one
  that faded; `pitchesTotal`, how many there are; and `withYou` (absent signed out, for
  the player themself, or 0).
- `pitch`: `{ pitch }`, its card (`pitch/<code>`'s, without `code`, `point` and `mine`)
  with `join`, true for an Open or Open nearby pitch that has not faded, and `players`.
  Only then does it carry `code`: an Invite only pitch shows its name and mode, never its
  code, and nobody's PIN.
- `game`: `{ game: { tag, n, at, sealed, pitch, result, players, expired }, replay }`.
  `pitch` is `{ tag, name }` (null for a shared match), `result` the kept result
  (`replay`'s), `players` each seat `{ side, name, tag, bot, level?, gone?, withYou? }`
  (a guest has a null tag; a bot `bot: true`, `level` its level and the name "<Level>
  Bot", "Club Bot", or "Bot" when the level is not known; an account deleted since
  `gone: true` and a null name), and `replay` the kept replay while it is open ("The
  replay window"), else null with `expired` true. A device match has no replay and
  `expired` true. It never carries a pitch code.

An unknown tag, a deleted account's and a Quick Pitch's are `404 no-tag`; through
CloudFront that 404 arrives as the site's `/404.html` ("Refusals"), so a client reads the
status, not the body. Closed like the account calls (`503 accounts-off`).

## Pitch places

A pitch's maker can give it a place (Jamie, 2026-12-08; the plan's "Pitches near me"): a
generated name, its scene, where it is, and whether it is listed for "near me". A pitch
is unlisted by default. `social.mjs` is the code.

Where it is is a point, not a town (Jamie, 2026-12-09: "for players having a city the way
we are doing it today works. For pitches though I think those need to be location based
using coordinates"). The web takes it from the device's location (USE MY LOCATION) or a
town from the city search, whose point it sends; the api keeps `[lat, lon]` rounded to
0.01 degree (about 1 km north to south, less east to west: which part of town, never a
house), and tells it only to the place's maker.

| Call                 | Method | Body or query                                          | Answer          |
| -------------------- | ------ | ------------------------------------------------------ | --------------- |
| `pitch/<code>/place` | GET    |                                                        | `200 { place }` |
| `pitch/<code>/place` | PUT    | `{ name, scene, point: { lat, lon }, listed, proof? }` | `200 { place }` |

`place` is `{ code, name, scene, point, listed, regulars, games, last, mine }`: `point`
`{ lat, lon }` to 0.01 degree for its maker's session and null for anyone else,
`regulars` the signed-in players who have played there,
`games` the matches finished there since it had a place, `last` when the last ended
(epoch ms, or null), `mine` true only for its maker's session. Anyone with the code reads
it (`404 no-place` before it has one), as anyone with the code can open the pitch; it
never names its maker.

`PUT` needs a session (`401 signed-out`). `name` must be one of the engine's pitch names
(2.1, themed to each scene: every name in `backend/pitch-server/pitch-names.json`, which
`tools/names-words.mjs` writes from the vendored engine and `check` holds to it), or a
team name a page from before 2.1 made (`pitchNameValid`), else `400 bad-name`. `scene` is
a scene id (`400 bad-scene`), `listed` a boolean (`400 bad-message`), and `point` an
object whose `lat` (-90 to 90) and `lon` (-180 to 180) are numbers (`400 bad-point`). A
body without `point` but with `town`, as the web sent before points (1.47 and earlier), is
taken when the town comes back from the city search as it is, as that town's point
(`400 bad-point` otherwise; the search not answering is `503 unavailable`). The account
limit on changes applies (`429 slow-down`).

**Who the maker is.** Until player cards ride on the pitch (protocol revision 3), the pitch
cannot tell the api which account made it, and a member id is not a credential. So the
pitch server's `open` push carries `maker`, a commitment to the key of the member whose
join made the pitch (PROTOCOL.md "Pushes"), kept on the pitch's `open` item. Only the
device that made the pitch holds that key (every client keeps its member key per pitch),
and it proves it without sending it:

- `proof` = sha256, hex, of `throwing-wood maker <code> <member key>` (UTF-8);
- the commitment = sha256, hex, of the proof's 64 hex characters.

The first signed-in account to send a `proof` whose sha256 is the commitment becomes the
place's maker (`makerProof` and `makerCommitment` in `social.mjs`); from then on only that
account changes the place, with or without the proof (`403 not-maker` for anyone else,
and for a pitch whose `open` has no commitment: made before the pitch server sent one, or
its 30 days gone). The api keeps neither the key nor the proof. Once cards come, the pitch
can name the maker's account in a signed push and the proof is not needed.

A place stays with its code. Deleting the maker's account takes the place off the map and
leaves it without a maker; its name stays (it shows in the lobby), and the maker's device
can claim it again from a new account with the same proof.

## Pitches near me

| Call           | Method | Query        | Answer                    |
| -------------- | ------ | ------------ | ------------------------- |
| `pitches/near` | GET    | `?lat=&lon=` | `200 { pitches: [near] }` |

`lat` and `lon` are the device's location (the web asks for it only on USE MY LOCATION,
or when the browser already allows it), rounded to 0.01 degree, used for the search and
not kept. Without them the session's card's city is the point; with neither,
`400 bad-place`. A faded pitch is left out. `near` is `{ code, name, scene, km, regulars, games, last }`, listed
pitches only, nearest first, at most 50; `km` whole kilometres, at least 1 (a point is
kept to about 1 km). A pitch's place never says its town or its point to anyone but its
maker. The map is in cells of whole degrees (an area is
`<floor lat>:<floor lon>`, "44:-94"): a listed pitch has one row in its point's cell, and
a search reads the cell of the point and the eight around it, so it finds every listed
pitch within about 111 km (less east to west far from the equator), and some further.
Searches from one network: 120 an hour (`429 slow-down`). No session is needed: listing
needs an account, opening a pitch does not.

## The list of pitches

Pick a pitch (Jamie, 2026-12-11, "One list of pitches"): one list, ranked here, behind the
Backyard (the one-device matches, which the client draws itself).

| Call           | Method | Query                                         | Answer                                          |
| -------------- | ------ | --------------------------------------------- | ----------------------------------------------- |
| `pitches/list` | GET    | `?filter=&q=&scene=&level=&lat=&lon=&cursor=` | `200 { pitches: [row], next, total, fallback }` |

No session is needed; a session makes the list personal. 600 calls an hour from one
network (`429 slow-down`).

- `filter`: `all` (the default), `playing` (someone playing now), `need` (an Open pitch
  with someone waiting and a seat free), `yours`, `following`, `played`, `house`, `near`,
  `new` (made in the last 7 days). `yours`, `following` and `played` need a session
  (`401 signed-out`); `near` needs `lat` and `lon`, or the session's card's city, as
  `pitches/near` does (`400 bad-place`). Anything else is `400 bad-filter`.
- `scene` narrows any filter to one scene. `q`, 40 characters at most (`400 bad-query`),
  narrows to names containing it, case and accents ignored ("cafe" finds "Café").
- `level`, `beginner`, `club` (the default) or `pro` (`400 bad-level`): the house ranked
  high.
- 20 rows a page; `next` is an opaque cursor for the next page, or null
  (`400 bad-cursor` for one this call did not give). The cursor tracks rows already
  shown across live ranking changes. Long continuations expire after 30 minutes.
  `total` is how many the filter
  found. `fallback` is the house at `level`, a row, given only when `need` found none;
  otherwise null.

What is listed: every lasting Open and Open, nearby pitch that has not faded; the three
houses, one row each; and, signed in, the viewer's own made, followed (by a tap) and
played pitches, Invite only among them (at most 200 of those, the most recent). Never a
Quick Pitch.

A `row` is `{ code, tag, name, scene, mode, house, level, pin, quick, players,
watchers, seats, free, state, score, friends, games, last, made, faded, fadesAt, km?,
mine, followed, played, playedAt?, why }`:

- `playedAt` is the signed-in viewer's last game on this pitch in epoch ms,
  or null when unknown. `last` remains the last game by anyone.

- `players`, `watchers`, `seats`, `free`, `state` (`waiting` or `playing`) and `score`
  are the pitch server's, now (below). A pitch nobody is on is 0 and 0, `waiting`, and
  `seats`, `free` and `score` null.
- `house` is true for a house: its `name` is the house's ("Sapling Meadow", "Clubhouse
  Green", "Baseline Grounds"), `level` its level, `code` the copy a newcomer should open
  (the pitch server's `houseFor`), and `players` and `watchers` everyone on any copy.
  Another pitch's `level` is the level of its bots now, or null.
- `friends`: up to 3 `{ name, tag }`, the accounts on the pitch now that the viewer has
  shared a game with (`with#`); empty for a guest.
- `km`, under `near` only: whole kilometres, at least 1.
- `faded` is false (a faded pitch is not listed); `fadesAt` when it will fade, null for a
  house.
- `why` says where the row is ranked: `friends`, `yours`, `following`, `need`, `house`,
  `busy`, `played`, `new` or `open`.

The ranking, signed in: friends playing now; yours or followed with someone on; Open with
a free seat and someone waiting; the house at `level`; busy and watchable; played or
followed, most recent first; the other houses; the rest, the busiest then the most
recent. A guest: busy with a free seat; the house at `level`; busy and watchable; the
other houses; the rest. Ties go to the most recent game (then the houses Beginner, Club,
Pro).

**The index.** The list reads one partition of the accounts table, `list#open`: a row
for each lasting Open or Open, nearby pitch, `{ name, fold, scene, mode, made, last,
games, tag, pin, reopened? }` (`fold` the name as `q` matches it). It is written when the
pitch is made, refreshed at each kept game and scene change, rewritten when the pitch is
opened again and deleted when its stakes are pulled up; fading is worked out when it is
read. The client function reads the partition at most once every 30 seconds, so a new
pitch may take that long to show to others. `tools/list-backfill.mjs` wrote the rows for
the pitches made before it (a dry run by default, `--write` to write; it only adds rows).

**Who is on now.** The client function reads the pitch server's `GET /live` (PROTOCOL.md
"live"), signed with the card key (`x-live-at`, `x-live-signature`; pitch server 34 and later), at most
once every 5 seconds, waiting at most 2.5 seconds. A failed read (a 404, a timeout, no
key) is a `warn` line in the log and a list ranked without it; the call never fails for
it. The same read fills a pitch record's `on` (players and watchers now; 0 for a pitch
nobody is on, null without a read).

## Watch a pitch

The plan's "Watch a pitch" (Jamie, 2026-12-08): a signed-in player watches pitches, and
when someone comes to one's lobby their iPhone or iPad says so, "2 players on Driftwood
Cove (Club). Tap to join.", naming the pitch and how many players are on it, never a
player.

| Call                   | Method | Body                                   | Answer                        |
| ---------------------- | ------ | -------------------------------------- | ----------------------------- |
| `account/watch`        | GET    |                                        | `200 { watching: [watch] }`   |
| `account/watch/<code>` | PUT    |                                        | `200 { watch: { code, at } }` |
| `account/watch/<code>` | DELETE |                                        | `204`                         |
| `account/tv`           | PUT    | `{ token, platform: "ios", sandbox? }` | `204`                         |
| `account/tv`           | DELETE | `{ token }`                            | `204`                         |

All need a session. `watch` is `{ code, name, scene, at, auto }`, the name and scene from
the pitch's place (null without one). A faded pitch (90 days without a game, or its
stakes pulled) leaves the list and is not counted against the 50; its `watch#` row stays.

**Following only on a tap** (Jamie, 2026-12-11, the 3.0 polish). A pitch is followed only
by `PUT account/watch/<code>`: playing there follows nothing. From 2026-12-09 to 12-11
playing on a pitch watched it on its own (a `keep` push, or a seat claimed); those
`watch#` rows carry `auto: true` and stay as history, but they are "Played on", not
"Following": `account/watch` and `account/pitches`' `followed` leave them out, they are
not counted against the 50, and no lobby push goes to them (only the export lists them,
with `auto`). A tap on one makes it a follow. `DELETE account/watch/<code>` still leaves
an `unwatched#<code>` row; `PUT` takes it away. The pushes keep their guards: never to
someone on the pitch, at most one an hour a watcher a pitch. An account follows at most
50 pitches (`400 too-many`); following one again changes nothing. `token` is the device's APNs token
in hex (`400 bad-token`), `platform` `ios` for an iPhone or iPad (`400 bad-platform`; the
Apple TV and Vision Pro get no pushes, web push may follow), `sandbox` true for a build
that Xcode signed for development. A token belongs to one account: signed in to another,
it moves. An account keeps 10 tokens; an eleventh replaces the oldest. The app asks for
permission on the first tap of Watch, never at launch.

**The pushes.** The pitch server sends the push function a signed `lobby` push when a
player comes to a pitch's lobby, at most one a pitch a minute ("Pushes", PROTOCOL.md
"Watch a pitch"). For each of the pitch's watchers, the earliest 200, that follows it by
a tap (not an `auto` row): one Apple push on
each of their devices, unless they were pushed about this pitch in the last hour (a
conditional write on the watcher's row, so two pushes at once push once) or are on the
pitch. Who is on the pitch is the push's `accounts`: the accounts of the signed-in
players connected to it, from their cards (PROTOCOL.md section 3b and "Watch a pitch");
without cards it is empty and the hour is the only guard. The text is `<n> player(s) on
<pitch name> (<level>). Tap to join.`: the name from the place ("a pitch you watch" without one), the level the pitch's
last match's bot played (Beginner, Club or Pro; left out when none did). The Apple push is
an alert to `api.push.apple.com` (`api.sandbox.push.apple.com` for a sandbox token) over
HTTP/2, token-based (a JWT signed ES256 with the push key, for the Team ID, made again
every 50 minutes), `apns-topic` the apps' bundle id, collapsed and grouped by the pitch,
good for ten minutes, carrying `pitch` (the code) for the app to open. A token Apple
answers 410, or 400 `BadDeviceToken`, `Unregistered` or `DeviceTokenNotForTopic`, is
deleted. Without the accounts table the push function takes a `lobby` push and sends
nothing (`kept: false, why: "off"`); without the Team ID and topic it sends no Apple push.

**Regulars.** A `keep` push (a match finished) adds one to its pitch's place's `games` and
sets `last`. For each signed-in player it names (`body.accounts`, the seats' accounts of
PROTOCOL.md section 3b, `{ A: [acct | null], B: [...] }`, read by `seatAccounts` in
`social.mjs`: each account once, the empty seats left out), it counts that player's games
there, and their first match on a pitch with a place makes them a regular: one
transaction marks their `player#` row `counted` and adds one to the place's `regulars`,
so a player who played before the pitch had a place is counted at their next match
after it has one, and never twice. Deleting an account takes one off `regulars` only for
a row marked `counted`, and never below none. A match with no signed-in seat makes no
regulars. A keep sent again counts nothing twice; a failed count fails the delivery.
On redelivery each count and its receipt commit together. The two friend counts
share one transaction. Only matches marked for this scheme resume social writes,
so a duplicate from before this change cannot count again. Changing a place writes only the fields its maker edits
(an update, never the whole row), so a keep's counts made at the same time are kept.

The card key, `throwing-wood/card-key`, is the pitches stack's own (`CardKey`, generated
by Secrets Manager, never copied by anyone): the client function reads it
(`CARD_KEY_ARN`, cached five minutes like the push secret) to sign card tokens, and
`backend/pitch-server/deploy.sh` puts it on the pitch Worker as `CARD_KEY` to check
them. The push function has no grant to it. Rotating it ends every card in flight: the
pitch takes cards signed with the new key only once the Worker is deployed again, so
rotate it, deploy the Worker at once, and expect players who join in between to join as
guests (`why: "invalid"`) until their next token.

## Your games

The 3.0 polish (2026-12-11): a signed-in player's games, on any pitch and in the
Backyard, and the accounts they played with.

| Call            | Method | Query    | Answer                        |
| --------------- | ------ | -------- | ----------------------------- |
| `account/games` | GET    | `cursor` | `200 { games: [game], next }` |

A session is needed (`401 signed-out`). 20 a page, newest first; `next` is an opaque
cursor for the next page (`400 bad-cursor` for one this call did not give), null on the
last. 120 pages an hour an account (`429 slow-down`). `game` is `{ tag, at, kind, won,
pitch, with, vs }`:

- `kind` `pitch` (a seat in a game on a pitch), `device` (a signed-in match on one
  device: the Backyard, the `game` call) or `watched` (watched on a pitch to its end,
  signed in);
- `tag` the game's tag, `at` when it ended (epoch ms), `won` true or false once the
  result is verified, else null (always null for `watched`);
- `pitch` `{ tag, name, scene, code, faded }`, or null for a device game; `code` only
  while the pitch has not faded and is not a Quick Pitch that ended (taken as 24 hours
  with no game and no opening);
- `with` the players on the account's side but itself, `vs` the other side's (for
  `watched`, `with` is empty, `vs` is side A then B and `split` the number of side A's
  players at its start, since 2026-12-11). A player is `{ name, king, tag,
bot, gone }`: an account by its card (and `gone: true`, a null name and the tag it had
  once it is deleted); a bot `"<Level> Bot"` with `bot` its level and no tag; a guest by
  its generated name, no tag.

**Account-bound recordings and guest transfers.** For signed-in solo matches and guest games on sign-in, clients may include `forAccount` (the account id)
beside `g` in `POST game` or beside the proof in `POST account/claim`. The session
still determines the player. A mismatch returns `409 account-changed`. For these
transfers `game` succeeds only after the account log write, otherwise it returns
`503 unavailable` even if the private recording succeeded. A client may retry an
interrupted transfer later that day for the same account. A claim accepted with
202 already belongs to its player.

A bound game may also return `reward: {amount, balance, preview}`. The amount is
the match payment, including zero, stored as `paid` on the match row in the same
transaction as the balance. A retry returns that same amount with the current
balance. If absent (including older matches), omit the chips row on the end card.
Never infer the payment from ledger order or a device clock.

**The rows.** Each game is a row in each account's log (`acct#<id>` `log#<at>#<game>`),
written whole on its key, so writing it again changes nothing:

- a `keep` push (the push function's `watch.keep`, including a resumed delivery)
  writes a `pitch` row for each seat account and a `watched` row for each account in its
  `watched` (pitch server 33: the signed-in observers on the pitch as it ended, at most
  50 account ids, else none), a Quick Pitch's games too. Each seat is `{ acct, tag }`,
  `{ bot }` (its level), `{ name }` (a guest's generated name) or `{}`.
- the verify (`verify`, once the result is checked) sets `won` on each seat account's
  row and each claimed seat's.
- a seat claimed (`account/claim`, 200 or 202) writes that account's row, with `won`
  when the match is verified already.
- a signed-in match on one device kept for badges (`game`) writes a `device` row, keyed
  on the match, so sending it again writes the same row.

**Friends** are the accounts you shared a game with, on any side (Jamie, 2026-12-11). At
each keep (and a claimed seat) every pair of distinct seat accounts adds one to both
`acct#<a>` `with#<b>` and `acct#<b>` `with#<a>` (`{ games, last }`). A watcher is not a
friend. They rank a pitch high on the list of pitches.

Verification can return the badge facts from the same replay (engine feature
`verifiedFacts`). Earlier reel function builds and retries with an existing verdict use the
separate facts call. Each match and its season counts commit together. Recounts
compare the match generation and badge revisions before replacing saved levels.
A claim interrupted before its log and friends are complete can resume with the
same proof and account.

## A game's score sheet

For Kubb: Pitchside (Jamie, 2026-12-12): a game in a signed-in player's own log ("Your
games") as Planet Kubb Notation, the text the match's own engine writes (`sheet()`).

| Call            | Method | Query        | Answer                    |
| --------------- | ------ | ------------ | ------------------------- |
| `account/sheet` | GET    | `game=<TAG>` | `200 { tag, name, text }` |

`game` is the game's tag ("Tags"), with or without its `#`, in any case (`400
bad-message` when it is missing). A session is needed (`401 signed-out`). Only a game in
the caller's own log answers: a pitch seat, a watched game or a device game; any other
tag, or one that is not a game, is `404 no-game`. `tag` is the game's (`#XXXXXXXX`),
`name` the engine's file name for it (`<date>-<time>-<a>-v-<b>.txt`) and `text` the
sheet. `404 no-sheet` when there is none to be had: a pitch game whose kept replay is gone
(a year) or on an engine no longer carried, a Kid match, a log that does not play again or a name the engine does not allow (it plays
with `names: "check"`, as the verify does),
or a device game kept before 2026-12-12 (its row has no `record`). The games bucket, the
table or the reel function failing is `503 unavailable`. 120 an hour an account (`429
slow-down`).

- **A pitch or watched game** is played again from its kept replay.
- **A device game** is read from its recording in the private games bucket (the log row's
  `record`, a key under `games/browser/`). The recording's own `file`, when the device
  sent one (the web does), is the sheet; otherwise the start and actions are played again.
- **Playing again** is the reel function's, which carries the engines: `{ sheet: <replay
or { engine, start, actions, hashes }> }`, synchronous like the share checker,
  answering `{ ok: true, engine, name, text }` or `{ ok: false, why }` (`shape`,
  `engine`, `kid`, `does-not-replay`, `no-sheet`, `engine-error`;
  `backend/reels/sheet.mjs`). A refusal is `404 no-sheet` (an `engine-error` is logged
  too); no answer, or one the api does not know, is `503 unavailable`.
- **Kept privately**: an answer is cached on the account (`acct#<id>` `sheet#<TAG>`, at
  most 300 KB), so asking again plays nothing. It goes with the account and is never
  exported. Nothing is logged that says who asked, and there is no product line.

## The accounts table

`throwing-wood-accounts` (the pitches stack's `AccountsTable`), kept apart from the
pitches table: on demand, pk and sk, TTL on `exp` (seconds), point-in-time recovery on,
kept if the stack goes. The client function's role reads and writes it; the push
function's reads and writes only the rows Watch a pitch needs, a kept game's tag and its
pitch's row on the list (pk `pitch#`, `acct#`, `device#`, `tag#`, `list#`: never an
address, a login or a limit). A row
without `exp` never expires. Hashes are sha256, hex, of a kind and the value
(`hash("email", address)`).

| pk                    | sk                                                     | What                                                                                                                                                                                                                                                                    |
| --------------------- | ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `acct#<id>`           | `email`                                                | `{ email, newsletter, listed, created }`: the address, the newsletter's box, whether this account put it on the list                                                                                                                                                    |
| `acct#<id>`           | `card`                                                 | `{ name, king, city, country, point, changed }`                                                                                                                                                                                                                         |
| `acct#<id>`           | `active`                                               | `{ primary?, tv?, pitchside? }`: current session keys by class, null when revoked                                                                                                                                                                                       |
| `acct#<id>`           | `session#<hash>`                                       | `{ made, used, exp, tv?, pitchside?, slotted? }` (seconds): a session, by its token's hash                                                                                                                                                                              |
| `email#<hash>`        | `acct`                                                 | `{ id }`: which account an address signs in to                                                                                                                                                                                                                          |
| `login#<hash>`        | `link`                                                 | `{ email, th, ch, newsletter, tries, exp }`: an address's login in flight, 15 minutes; `th` its token's hash, `ch` its code's                                                                                                                                           |
| `login#<hash>`        | `token`                                                | `{ eh, exp }`: a link's token, to its address's login                                                                                                                                                                                                                   |
| `limit#<what>#<hash>` | `<window>`                                             | `{ n, exp }`: a limit's counter                                                                                                                                                                                                                                         |
| `acct#<id>`           | `watch#<code>`                                         | `{ at, auto? }`: a pitch the account follows (`auto` when playing there added it, 2026-12-09 to 12-11: "Played on", not a follow)                                                                                                                                       |
| `acct#<id>`           | `with#<id>`                                            | `{ games, last, tag }`: an account it shared games with (a friend), the games and the last one's end, the other's tag when written ("Your games")                                                                                                                       |
| `acct#<id>`           | `log#<at>#<game>`                                      | `{ at, kind, pitch?, made?, n?, gtag, side, won, seats, rev? }`: a game in the account's log, `at` 13 digits, `<game>` `<code>#<made>#<n>` or `device#<match>` ("Your games"); a claim merges into the row by its `rev`; a device row's `record` is its recording's key |
| `acct#<id>`           | `sheet#<TAG>`                                          | `{ tag, name, text, at }`: a game's score sheet, cached ("A game's score sheet")                                                                                                                                                                                        |
| `acct#<id>`           | `unwatched#<code>`                                     | `{ at }`: a pitch the account stopped watching; playing there does not watch it again                                                                                                                                                                                   |
| `acct#<id>`           | `device#<hash>`                                        | `{ token, platform, sandbox, at }`: a device's push token, by its hash                                                                                                                                                                                                  |
| `acct#<id>`           | `made#<code>`                                          | `{ at }`: a pitch the account made (3.0), or whose place it made                                                                                                                                                                                                        |
| `acct#<id>`           | `played#<code>`                                        | `{ at }`: a pitch the account is a regular on                                                                                                                                                                                                                           |
| `acct#<id>`           | `match#<code>#<made>#<n>`, `match#device#<id>`         | `{ rec, at, t }`: a kept match's seat record, `t` when the match ended (since 2026-12-10) (the engine's `badges.facts`, the member id taken out) ("Badges")                                                                                                             |
| `acct#<id>`           | `badge#<id>`                                           | `{ id, count, level, earned, changed }`: a badge, its level never lowered                                                                                                                                                                                               |
| `acct#<id>`           | `first#<badge>`                                        | `{ at, late? }`: the account's place in a first-N badge's line, or `late` when it came after the line was full                                                                                                                                                          |
| `first#<badge>`       | `line`                                                 | `{ n }`: how many have a first-N badge, never past its `n`                                                                                                                                                                                                              |
| `acct#<id>`           | `channel#<channel>`                                    | `{ at }`: when an app of that build channel (`testflight`) first said so                                                                                                                                                                                                |
| `acct#<id>`           | `badges`                                               | `{ levels, adornment, b, at }`: the summary the card token carries                                                                                                                                                                                                      |
| `acct#<id>`           | `chips`                                                | `{ balance, streak, n, ends, badges, tz, rev }`: the balance, the wins in a row, the running day's paid matches and its end (ms), the badge levels paid, the player's zone ("Chips")                                                                                    |
| `acct#<id>`           | `chips#<at>#m#<match>`, `chips#<at>#b#<badge>.<level>` | `{ at, kind, amount, ... }`: a payment, `at` 13 digits (ms), `<match>` the kept match row's key after `match#` ("Chips")                                                                                                                                                |
| `acct#<id>`           | `chips#<at>#e#<emote>`                                 | `{ at, kind: "emote", amount, emote }`: an emote bought, `amount` negative ("Emotes")                                                                                                                                                                                   |
| `acct#<id>`           | `chips#<at>#g#<gift>`                                  | `{ at, kind: "gift", amount, gift, emote? }`: a gift received ("Gifts")                                                                                                                                                                                                 |
| `acct#<id>`           | `gift#<gift>`                                          | `{ id, chips, emote?, title, message, from?, until?, made, paid? }`: a gift for this account alone, `paid` when received (tools/chips-gift.mjs, "Gifts")                                                                                                                |
| `acct#<id>`           | `gifted#<gift>`                                        | `{ gift, at, chips, emote, title, message, own?, seen? }`: a gift received, once (a config gift's or the account's own), `seen` when a device said so ("Gifts")                                                                                                         |
| `acct#<id>`           | `emotes`                                               | `{ owned, fav, rev }`: the emotes bought (the free eight are not written) and the quick eight chosen ("Emotes")                                                                                                                                                         |
| `acct#<id>`           | `emote-use`                                            | `{ "<emote>": count }`: the emotes the player sent, for all time ("Emotes")                                                                                                                                                                                             |
| `acct#<id>`           | `season#<yyyy-mm>`                                     | a month's counts, added once a match (kept for the seasons to come)                                                                                                                                                                                                     |
| `pitch#<code>`        | `facts#<made>#<n>`                                     | `{ seats, ... }`: a verified match's seat records, waiting for a claim; eight days                                                                                                                                                                                      |
| `pitch#<code>`        | `claim#<made>#<n>#<side><seat>`                        | `{ acct, at, beta? }`: a claimed seat; eight days                                                                                                                                                                                                                       |
| `pitch#<code>`        | `pair#<made>#<n>#<hash>`                               | `{ exp }`: two accounts made friends by a claimed seat in that game (a hash of the pair, never an id), so claims at once count the pair once; eight days                                                                                                                |
| `device#<hash>`       | `acct`                                                 | `{ id }`: which account a push token is with                                                                                                                                                                                                                            |
| `pitch#<code>`        | `place`                                                | `{ name, scene, town, point, area, listed, maker, games, last, regulars, changed }` (`town` null since points; older rows keep theirs); the 3.0 record adds `made`, `mode`, `quick`, `pin`, `pinSalt`, `pinHash`, `faded`, `opened` (a Quick Pitch's first opening)     |
| `pitch#<code>`        | `emote-use`                                            | `{ "<emote>": count }`: the emotes sent on a pitch with a record, for all time ("Emotes")                                                                                                                                                                               |
| `pitch#<code>`        | `emotes#<made>#<k>#<hash>`                             | `{ exp }`: a push's emotes counted for one account or the pitch (a hash of which, never an id); 30 days                                                                                                                                                                 |
| `pitch#<code>`        | `watcher#<id>`                                         | `{ at, pushed }`: who watches the pitch, and when they were last pushed (seconds)                                                                                                                                                                                       |
| `pitch#<code>`        | `player#<id>`                                          | `{ games, first, last, counted }`: a regular (`counted` once the place's `regulars` holds them)                                                                                                                                                                         |
| `near#<area>`         | `pitch#<code>`                                         | `{ point }`: a listed pitch on the map                                                                                                                                                                                                                                  |
| `list#open`           | `pitch#<code>`                                         | `{ name, fold, scene, mode, made, last, games, tag, pin, reopened? }`: a lasting Open or Open, nearby pitch on the list of pitches ("The list of pitches")                                                                                                              |
| `tag#<TAG>`           | `tag`                                                  | `{ kind, acct?, code?, made?, n?, mk?, at }`: what a tag names ("Tags"); `{ kind, gone }` once its account is deleted                                                                                                                                                   |
| `acct#<id>`           | `tag`, `gtag#<match>`                                  | `{ tag, at }`: the account's tag; a device match's                                                                                                                                                                                                                      |
| `pitch#<code>`        | `tag`, `gtag#<made>#<n>`                               | `{ tag, at }`: the pitch's tag; a kept game's                                                                                                                                                                                                                           |

`account/export` carries the account's places (`places`), watched pitches (`watching`,
the `auto` rows too), the pitches it stopped watching (`unwatched`),
devices (`devices`, the tokens with them), the pitches it is a regular on (`regular`) and
the accounts it shared games with (`with`, `[{ tag, games, last }]`, never an id) and its
games log (`games`, `[{ at, kind, pitch, tag, side, won, seats }]`, each seat
`{ tag }`, `{ bot }` or `{ name }`, never an id).
`DELETE account` deletes the watcher rows, the tokens' rows and the regular rows (one
regular fewer on each place), its own `with#` and `log#` rows with the account's (a
partner's `with#` row naming it may stay: every read skips an account that is gone), and takes its places off the map ("Pitch places") before
the account's own rows, its kept matches, badges and seasons among them ("Badges").

## Refusals

`{ "error": <code>, "message": <text> }` with the status: `bad-message` and `bad-pitch`
400, `bad-signature` 401, `forbidden` 403 (an origin not allowed, or a call without the
origin key while the gate is on), `not-found` 404, `method` 405, `too-big` 413,
`too-many` 429 (a day's cap on `game` or `report`), `failed` 500, `unavailable` 503.
The account calls add `bad-email`, `turnstile`, `bad-code`, `bad-name`,
`bad-king` and `bad-city` 400, `signed-out` 401, `expired` 404, `slow-down` 429 and
`accounts-off` 503 ("Accounts"). Badges add `bad-proof` 400, `not-yours` 403, `claimed`
and `not-yet` 409 and `badges-off` 503 ("Badges"). The pitch record adds `bad-mode` and `bad-pin` 400,
`not-owner` 403, `no-pitch` 404 and `fixed` 409 ("The pitch record"). Tags add `no-tag`
404 ("Tags"). Emotes add `bad-emote` and `bad-fav` 400, `chips-off` 403 and `chips` 409
("Emotes").
The message is for a person; clients branch on `error`.

Through CloudFront these arrive as the function wrote them: the distribution's error
page (`/404.html`) replaces only a 404 (since the edge change of 2026-12-02; it replaced
a 403 too, so an origin-gate refusal reached the apps as the site's HTML 404 page). An
unknown `/api/` path, the function's one 404, still gets that page: CloudFront's error
pages are the distribution's, not a behaviour's. `/api/*` responses carry the site's
security headers (HSTS, `nosniff`, the Permissions-Policy) like every page.

A 429 with no JSON of this function's comes from in front of it, when the function's 10
concurrent runs are all in use. The clients read either as `too-many` and say to try
again later.

## The origin gate

The function URL is public (it must be, for the pitch server's pushes), and its address
is in this repository. Without a gate anyone could call `report`, `game`, `reel` and
`share` there, round CloudFront and the site's web ACL. So CloudFront adds a key to
every request it forwards to the api origin, as the header `x-throwing-wood-edge`
(`ORIGIN_HEADER` in `checks.mjs`), and with the gate on the function refuses every call
but `push` (signed already) that does not carry it: `403 forbidden`, nothing read or
kept. The key is compared in constant time (both sides hashed first). The same five-minute
cache as the push keys bounds rotation even when the old key still matches. An expired
key that cannot be refreshed is refused. The next read can retry after 30 seconds.

The key is the secret `throwing-wood/api-origin-key`, generated by Secrets Manager in
the pitches stack (`OriginKey`). Nobody copies it: the site stack puts it in the api
origin's custom header by a dynamic reference to its ARN (`ApiOriginKeyArn`, which
`tools/infra.mjs` takes from the pitches stack's `OriginKeyArn` output), and the
function reads it at run time with its role's exact-ARN grant (`ORIGIN_KEY_ARN`), only
while the gate is on. Its value is in CloudFront's distribution config, where those who
may read that config can see it.

It is on (`"apiOriginGate": true` in `infra/deployment.json`). It is off unless
configured: `ORIGIN_GATE` is the pitches stack's `OriginGate` (`off` by default), and a
function without it holds to nothing. While off, the `request` line
of every app call says whether the header came (`edge`, never its value). It rolls out
in an order with no outage whichever stack goes first:

1. this code merged (deployed as before: the gate is off, the caps not set);
2. `npm run infra:apply -- pitches` (the key, the grant, the caps; the gate
   still off), then `npm run infra:apply -- site` (CloudFront sends the key: the site
   stack's `ApiOriginHeader` output says `on`);
3. check that the app calls come with it: in Logs Insights on
   `/aws/lambda/throwing-wood-api`,
   `filter message.event = "request" and message.route != "push" | stats count() by message.edge`
   shows only `edge: true` over a day (a site, web or iPhone call is never `false` once
   CloudFront sends the key);
4. a pull request setting `"apiOriginGate": true` in `infra/deployment.json`, then
   `npm run infra:apply -- pitches`. The tool refuses this while the site stack does not
   send the key.

To turn it off: `"apiOriginGate": false` and apply pitches. A changed key reaches the
function on its own (it reads again); CloudFront takes it at the next site apply, so
change it only with the gate off.

## CORS

A request with an `Origin` header is answered only when that origin is in the function's
`ALLOWED_ORIGINS` (the pitches stack's `AllowedOrigins`: the site, `throwingwood.com`, and
the game's host, `play.throwingwood.com`; `http://localhost` and `http://127.0.0.1` were
taken out on 2026-12-04, since a local page talks only to the local api stand-in, which
its CSP holds it to, and `app.throwingwood.com` too, which no client sends), with `access-control-allow-origin: <origin>` and
`vary: origin`. Another origin gets `403 forbidden`. A request with no `Origin` (the
iPhone app, curl) is answered as it is. `OPTIONS` answers the preflight (204, the call's
method, `content-type`, a day's max age). `push` takes no CORS at all.

The site's pages call `/api/*` on their own origin, so the CSP's `connect-src 'self'`
already covers it.

## Pushes

The pitch server's contract (PROTOCOL.md "Pushes to AWS"): `POST` with

- `x-pitch-scope: production`, naming the production Worker's own key;
- `x-pitch-signature: sha256=<hex>`, the HMAC-SHA256 of the raw body under that key;
- `idempotency-key: <pitch>:<made>:<k>`;
- the body `{ "v": 1, "pitch", "made", "k", "topic", "sent", "body" }`, `topic` one of
  `start` (`k` `start:<n>`), `act` (`act:<n>:<seq>`), `keep` (`keep:<n>`), `open`
  (`k` `open`), `lobby` (`k` `lobby:<time>`), `record` (`k` `record:<time>`) and `tally`
  (`k` `tally:<time>`).

The function checks the signature over the raw bytes, in constant time, before it
parses anything. A wrong or missing signature is `401 bad-signature` and nothing is
kept. `production` is the only scope taken: a push with any other scope, or with none,
is `401 bad-signature` before its key is read. The dev Worker's `dev` scope and the
unscoped shared key were retired on 2026-12-02 (`docs/PITCH-SERVER.md`, "Signing
keys"), and an envelope that still carries the dev Worker's `"dev"` field is
`400 bad-message`. The push log records the scope.

Each key expires after five minutes even on uninterrupted successful requests.
Concurrent requests share the refresh. A missing or unreadable key returns
`503 unavailable`, including on expiry. A failed or empty read is retried after 30 seconds.

Then, with the envelope checked against its key and the header (`400 bad-message` when
it does not agree; the pitch keeps retrying such a push until a fixed receiver takes
it):

- `start` and `act`: the signed body byte for byte, gzipped, to
  `games/pitch/<code>/<made, 13 digits>/<n, 4 digits>-<seq, 6 digits>.json.gz` (a start
  is seq 0), only if nothing is there (`If-None-Match: *`), and folded into the pitch's
  state item. An `act` with `over: true` keeps its snapshot as one half of the replay.
- `open` (the pitch was made: `{ pitch, host, maker? }`, `host` the maker's name or null,
  `maker` the commitment of its key, 64 hex, from pitch servers that send it: "Pitch
  places"): the `open` item, `{ made, host, maker? }`, 30 days (as long as the pitch server keeps a pitch nobody is on), unless one for a later `made` is there. Not a
  match: nothing goes to the games bucket. It is what the pitch link's preview shows
  before any match ("CHEERFUL CEDAR IS WAITING FOR PLAYERS"). This function must take
  `open` before a pitch server that sends it is deployed (an untaken push is retried
  for as long as the pitch lives).
- `keep`: the replay (`meta`, `n`, `h0`, `log`) backed up to `replays/` in the games
  bucket ("Records"), then kept as the other half, gzipped, a year on. Its `accounts`
  (PROTOCOL.md section 3b: `{ A: [acct | null], B: [...] }`, each seat's account in the
  match header's order) is kept beside it, on the half, `replay` and `game#<n>` items, for
  the badges to come; it is in no answer and not in the replay. A `start`'s `accounts`
  is in its recorded push and nothing else. Accounts that are not that shape are dropped
  and the push is taken. A backup that
  fails fails the push (`500 failed`), and the pitch sends it again.
  A replay over 256 KB is answered `200 { ok: true, kept: false, why: "too-long" }`, so
  the pitch stops sending it. The first time a keep is kept, its pitch's place counts it
  ("Watch a pitch", "Regulars").
  From Throwing Wood 3.0 a keep may carry `emotes`, the emotes sent during the match,
  `[{ s, d, by, seat?, id, acct? }]` (docs/EMOTES.md "Kept with the game": `s` the `seq`
  of the last stored action before it, `d` the ms after it, `by` `A`, `B` or `w` for a
  watcher, `seat` the place on that side), and `tally`, `{ "<acct>": { "<id>": count } }`,
  emotes sent since the last push that carried one. Both are checked and what does not
  pass is left out (an id the catalog does not have, an entry of another shape; past 300
  emotes, or past 256 (account, emote) counts in a tally); neither fails the push. They are
  counted ("Emotes"), and the emotes, `acct` taken out, are kept beside the replay.
- `tally` (Throwing Wood 3.0, `k` `tally:<time>`: `{ pitch, tally }`): emotes sent while
  no match ran, when the tally is due before any `keep` carried it (PROTOCOL.md section 5
  "emote"). Checked as a keep's `tally` and counted once by `(pitch, made, k)` ("Emotes");
  nothing else is kept. A count that fails fails the push (`500 failed`), and the pitch
  sends it again. The answer is `200 { ok: true }`, or `kept: false, why: "off"` where
  nothing counts (no Watch a pitch). This function must take `tally` before a pitch server
  that sends it (server 36) is deployed: a refused push is given up, its counts with it.
- `lobby` (players came to the lobby: `{ pitch, people, accounts? }`, `people` 1 to 64,
  `accounts` up to 64 account ids, the signed-in players connected, from their cards,
  revision 3): nothing is kept of it; the
  watchers are pushed ("Watch a pitch"). It is sent once and never retried, so nothing
  in it fails the push. This function must take `lobby` before a pitch server with
  `WATCH_PUSH` on is deployed.
- `record` (a read, Throwing Wood 3.0: `{ pitch }`): the pitch server reads a pitch's
  record when it opens. Nothing is kept and the day's cap does not apply; the answer is
  `200 { ok: true, pitch: <record> }`, the record
  `{ name, scene, open, fixed, quick, opened, faded, pin }` (`open` true, false or null;
  `fixed` true for a 3.0 pitch, whose name, scene, mode and PIN are fixed, false for a
  place from before 3.0; `opened` a Quick Pitch's first opening,
  epoch ms, or null; `faded` a boolean; `pin` `{ salt, hash }` or null), or `pitch: null`
  for a code with no record (it opens as a pitch from before 3.0). A read that fails is
  `503 unavailable`. An `open` push also marks a Quick Pitch's first opening. This function
  must take `record` before a pitch server that sends it is deployed.

Every push that was taken answers `200 { "ok": true }`; one already had adds
`"duplicate": true`. Past the day's cap ("The day's caps") a push is answered
`200 { "ok": true, "kept": false, "why": "cap" }` and nothing is kept, or, for a match's
end past its reserve, `429 too-many`. Pushes may come in any order and any number of times:

- the state is folded by `(made, n, seq)`: a later `made` (the code wiped and opened
  again) or `n` (a rematch) starts it afresh, an older push changes nothing, a late
  `start` fills the names, `cpu` and `level`;
- the replay's halves meet in a half item of their own match (`half#<made>#<n>`, so
  the pushes of matches in a row may cross); the one that comes second makes the
  `replay` item whole, never over a later match's, the same match kept later, or a
  sealed pitch, and the half item goes. A half for a match the replay already holds,
  or one older, is not kept. The match's own `game#<n>` item is written then too
  (never over a later `made`'s), whatever became of `replay`.

### Dev pushes (retired)

Until 2026-12-02 a dev Worker marked every push `"dev": true`, and this function kept a
marked push's `start` and `act` under `games/dev/pitch/` (expired after 14 days by the
games bucket's lifecycle rule) and nothing else. The dev Worker is deleted and the
`dev` scope is refused. `games/dev/` held nothing on 2026-12-02; its lifecycle rule can
go in a later change to the bucket.
(2026-11-22: before the mark the dev Worker's pushes went in with live play's; a QA
pass's four pitches are there for good, listed in `tools/games.mjs` `TEST_PITCHES`.)

## Records

The pitches stack's table (`pk`, `sk`, TTL on `exp` in seconds; nothing else is in it):

| pk                             | sk                 | What                                                                                                                                                                                                    |
| ------------------------------ | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pitch#<code>`                 | `state`            | the latest match: `rev`, `made`, `n`, `seq`, `over`, `z` (the last snapshot, gzipped), `hash`, `names`, `cpu`, `level`, `sealed`? ; 48 hours after the last push, a year once over                      |
| `pitch#<code>`                 | `open`             | the pitch was made: `made`, `host` (a generated player name, or null); 30 days, the latest `made`                                                                                                       |
| `pitch#<code>`                 | `half#<made>#<n>`  | one match's replay being put together: `made`, `n`, `v`, `z`, `s`, `hash`, `cpu`, `level`, `accounts`? (the seats' accounts: "Pushes"), `badge`? (`{ host, series, seats }`: "Badges"); gone once whole |
| `pitch#<code>`                 | `replay`           | the last whole replay, the same fields, and `checked` once its result is verified or refused; a year from its end (served 28 days: "The replay window")                                                 |
| `pitch#<code>`                 | `game#<n>`         | match `n`'s own whole replay (`n` 4 digits), the same fields and `checked`, written with `replay`; the latest `made`'s; a year from its end (served 28 days: "The replay window")                       |
| `pitch#<code>`                 | `reel`, `reel#<n>` | left from the highlight reels (before web 3.0.24): read and written by nothing; gone with their replay                                                                                                  |
| `share#<hash>`                 | `share`            | a shared match's `code`, by the SHA-256 of its start and log; a year                                                                                                                                    |
| `shares#<day>`                 | `count`            | the day's shares (UTC days); 3 days. The `reels#<day>` counters left from the reels expire the same way                                                                                                 |
| `games#<day>`, `reports#<day>` | `count`            | the day's stored matches and reports: `n`, and `b` their bytes before gzip ("The day's caps"); 3 days                                                                                                   |
| `games#<day>`                  | `pushes`           | the day's pushes from the pitch server: `n`, and `b` their signed bytes ("The day's caps"); 3 days                                                                                                      |

The pitch pages (`backend/pages/`) read `state`, then (unless a match is in play) `open`
and `replay` (with its `checked`) together, a newer `open` winning over a retained finished match,
with `GetItem`; the reel function (`backend/reels/`) reads and writes nothing (the api
hands it what it checks). The old rooms table and
its `room#` items were deleted on 2026-11-21.

The pitches stack's private games bucket (`throwing-wood-pitches-games-<account>`): the
pushes above, `games/browser/` and `reports/` as the rooms function wrote them, and
`replays/`. Nothing in it is ever served.

`replays/<code>/<made, 13 digits>/<n, 4 digits>.json.gz` is the backup of every kept
replay (`backend/api/records.mjs`): `{ code, made, n, v, hash, replay }`, `replay` the
engine's replay as the `replay` item holds it. A pitch's match is written from its `keep`
push, before the table's half; a shared match once its share is kept, under its code (a
backup that fails there is logged as `share backup` and the share still answers). Written
once (`If-None-Match: *`); the bucket's lifecycle rule deletes each a year and a day after
it was written, so it outlives the table's copy. A match taken out on request is deleted
from here as well as from the table.

## Logs

The function's log group is `/aws/lambda/throwing-wood-api` (30 days), in Lambda's JSON
format: each line the code writes is one record, `{ timestamp, level, requestId,
message }`, with the line itself as the object `message`, so a query reads its fields as
`message.event`, `message.route` and so on. Lambda's own lines are records too (the
`platform.report` one has the duration and memory). The lines are written by `logLine`
(`backend/log.mjs`). The site api's Web Function (`throwing-wood-web-api`, "The site api
on Lambda Web Functions") writes to the same group, its lines the same objects under
`message` (each record also carries `requestId`, `endpointName` and `region`), but its own
records are a Web Function's: `platform.initStart` and `platform.initReport` (an
environment started, `record.metrics.totalDurationMs`), `platform.invokeSummary` every
minute an environment runs (`record.requests`, `record.concurrentRequests`,
`record.instanceId`) and `platform.spinDownStart`/`Report`; there is no `platform.report`
per request. A panel built on `platform.report` covers the Lambda functions only.
`node tools/api-latency.mjs` reads both kinds. Twelve kinds, told apart by `event`:

| `event`        | When                                                                    | Fields                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| -------------- | ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `request`      | every call, once, as it is answered                                     | `route` (the call's name, or `other`: a path that is no call is never written), `method` (`GET`, `POST`, `PUT`, `DELETE`, `OPTIONS` or `other`), `status`, `ms`, `code` when it was refused, and for an app's call (not `push`) `edge`, whether it carried the origin header ("The origin gate")                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `push`         | every push that was signed and read                                     | `push` (its key), `topic`, `pitch`, `made`, `lag`, `wait`, `recorded` (`kept`, `had`), `scope` (`production`); a `lobby` push `kept` and the counts `watchers`, `pushed`, `devices`, `gone`, or `why: "off"`; a `tally` push `kept`, `senders` (the accounts whose counts it wrote) and `place` (whether it wrote the pitch's), or `why: "off"`                                                                                                                                                                                                                                                                                                                                                                                     |
| `product`      | a thing a player did that we count                                      | `action` and that action's few fields: below                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `verify`       | a finished match's result checked ("Verified results")                  | `pitch`, `made`, `n`, `verify` (`ok`, `does-not-replay`, `engine`, `had`, `busy`, `sealed`, `not-whole`, `bad-job`, `unavailable`), `step` when refused, `tries` when busy, `engine`, `ms`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `badges`       | an account's badges kept something ("Badges")                           | `badges` (what: `kept`, `none`, `kid`, `engine`, `facts-<why>`, `failed`, `first-won`, `first-closed`, `claimed`, `claim-pending`), `kind` for a match: `pitch`, `device` (played again in the request) or `device-fast` (paid from `final`, with `ms`, the keep's time; `final-<why>` when the reel function could not read it, and the match is then played again: a `device` line follows)                                                                                                                                                                                                                                                                                                                                       |
| `device-check` | a device match paid at once was checked ("Paid at once, checked after") | `check` (`ok`, `differs`, `refused`, `kept`, `had`, `busy`: asked again, `gave-up`, `failed`, `bad-job`, `skip`), `why` (the refusal or what could not run: `does-not-replay`, `engine-error`, `engine`, `shape`, `busy`, `no-record`, ...), `reversed` and `amount` (the chips taken back) when it took anything back, `engine`, `actions`, `tries`, `inline` when it ran in the request, `ms`                                                                                                                                                                                                                                                                                                                                     |
| `chips`        | chips moved                                                             | `chips` (`match`, `match-unpaid`, `badges` with `levels`, `emote`, `gift`, `reversed` with `amount`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `name-check`   | a typed name was judged ("Typed names")                                 | `kind` (`player`, `pitch`), `name` (the clean text), `verdict` (`ok`, `refused`, `words`, `error`), `reason` (Haiku's few words, the word the list found, or the error's name). Never who asked                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `error`        | something of ours failed (level ERROR)                                  | `error` (where: the call's part, or `unhandled`, `verify job`, `device-check job`, the reel function's `badges start`, `badges facts`, `badges job`, `unhandled rejection`, `uncaught exception`), `name`, `message`, `stack` (the first 8 frames, at most 1,500 characters); an email address in any of its text is written `<address>` (`logLine`)                                                                                                                                                                                                                                                                                                                                                                                |
| `client-error` | the web game or an Apple app hit an error (an error report, "report")   | `source`, `message`, `stack`, `sig` (12 hex: a hash of the source, the message and the stack's first frame, the same for every report of one error), `fp` (16 hex: the fingerprint, "An error report", the same for one fault across builds; also the kept report's), `version`, `commit` (the web), `build` (an app), `engine` (the full version), `front` (`web`, `ios`, `tvos`, `visionos`, or `unknown` when none was named), `mode`, `os`, `browser`, `installed`; from version 2 `v`, `screen` (the context's), `crumbs` (how many), `game` (its kind) and `dropped`, never the parts themselves (the kept report holds them); any of the optional ones may be absent. Level INFO: it is the game's error, not the function's |
| `warn`         | a read we could do without failed, and the call went on without it      | `warn` (`live`: the pitch server's live list, for `pitches/list`), `status` or `name`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `listening`    | the site api's Web Function started and is taking requests              | none                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |

None of the `badges`, `device-check` or `chips` lines names the account, a pitch or a
player. A `device-check` of `refused` or `differs` is a device that sent a match the
engine does not agree with; `gave-up` is a check that never ran, with the pay standing:
both are worth a panel.

A push's `lag` is the milliseconds from the pitch server's send to this function (the
network, and a cold start), and `wait` from the thing itself (the action's `ts`, the
match's end, the pitch's making) to that send: near nothing when the first try got
through, and as long as the retries took when it did not. A refused push (`bad-signature`,
`bad-push`, `unavailable`) is its `request` line's `code`. Together they are what AWS can
see of the pitch server, which keeps its own log at Cloudflare
(`backend/pitch-server/README.md` "Operate").

**A product line never says who.** It has no pitch code, name, member id, typed text or
address: only what happened and a few plain facts about it. The whole list is
`PRODUCT_FIELDS` in `backend/api/product.mjs`; `productLine` drops any field that is not
on it and any value that is not the plain kind its field takes (a generated name has a
capital and a space, so it is never a value), and `tests/api/product.test.mjs` pins the
list. Adding a field is a decision made there.

| `action`         | When                                               | Fields                                                                                                                                         |
| ---------------- | -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `pitch-open`     | a pitch was made (its `open`, the first time)      | none                                                                                                                                           |
| `match-start`    | a match started on a pitch (its `start`, once)     | `engine`, `scene`, `opening`, `raising`, `sides` ("2v1"), `people`, `computers`, `level`, `rematch`, `apps`, `watching`                        |
| `match-over`     | a pitch's match ended and was kept (`keep`, once)  | `engine`, `actions`, `minutes`, `apps`, `watching`                                                                                             |
| `game`           | a match on one device was kept (`game`)            | `mode`, `front`, `engine`, `scene`, `level`, `outcome` (`finished`, `left`), `how`, `winner` (`player`, `computer`), `actions`                 |
| `report`         | a report was kept                                  | `kind`, `mode`, `front`, `engine`                                                                                                              |
| `share`          | a match against the computer was shared, or not    | `front`, `engine`, `outcome` (`shared`, `again`, `refused`), `why`                                                                             |
| `reel`           | an app asked for a highlight reel (retired)        | `outcome` (`none` only since web 3.0.24), `why` (`unavailable`)                                                                                |
| `replay`         | a kept replay was asked for                        | `outcome` (`found`, `expired`: past its 28 days, `none`)                                                                                       |
| `account-start`  | a sign-in mail was asked for (`account/start`)     | `turnstile` (`pass`, `fail`, `missing`, `error`, `app`: from an app, which sends none), `outcome` (`sent`, `turnstile`, `slow-down`, `failed`) |
| `account-verify` | a sign-in link or code was used                    | `via` (`link`, `code`), `outcome` (`ok`, `bad-code`, `killed`, `expired`), `created` (a new account)                                           |
| `account-delete` | an account was deleted                             | none                                                                                                                                           |
| `account-device` | a TV's code was asked for, confirmed or used       | `step` (`start`, `confirm`, `signed-in`), `outcome` (`ok`, `expired`)                                                                          |
| `pitch-place`    | a pitch's place was set (`PUT pitch/<code>/place`) | `listed`, `first` (its maker's first claim)                                                                                                    |
| `watch`          | a pitch was watched, or no longer                  | `on`                                                                                                                                           |
| `pitch-make`     | a pitch was made (`POST pitches`)                  | `kind` (`quick`, `invite`, `open`, `nearby`), `pin`                                                                                            |
| `pitch-stakes`   | an owner pulled up stakes (`DELETE pitch/<code>`)  | none                                                                                                                                           |
| `pitch-reopen`   | an owner opened a faded pitch again                | none                                                                                                                                           |
| `pitches-list`   | the list of pitches was read (`pitches/list`)      | `filter`, `n` (the rows on the page)                                                                                                           |
| `tag-lookup`     | a tag was looked up (`tag/<TAG>`)                  | `kind` (`player`, `pitch`, `game`, `none`)                                                                                                     |
| `watch-push`     | people came to a watched pitch's lobby (`lobby`)   | `watchers`, `pushed` (watchers pushed), `devices` (pushes Apple took), `gone` (tokens Apple said are gone)                                     |
| `emote-buy`      | an emote was bought, or asked for                  | `tier` (`beginner`, `club`, `pro`, `flags`), `emote` (its id), `outcome` (`bought`, `owned`, `chips`, `off`)                                   |
| `chips-gift`     | a gift was settled for an account ("Gifts")        | `gift` (its id), `outcome` (`paid`; `already`, another call paid it first; `ineligible`, once an instance; `failed`), `chips` (paid, else 0)   |

`engine` is a major.minor, `front` the program that sent it (`web`, `ios`, `android`,
`tvos`, `visionos`, `other` for any other tag, `unknown` when it named none; the Apple
TV and Vision Pro have been their own since 2026-12-18, `other` before). A pitch's
match lines say which apps it was on (pitch server 39), as counts by the same fronts,
only those with one or more: `apps` the people's seats (`{ "web": 2, "ios": 1 }`, adding
up to the people seated), `watching` the members connected with no seat in it
(observers, and an Apple TV hosting), each as the match started (`match-start`) or
ended (`match-over`). A seat whose app joined without saying is the tag on its own
actions, else `unknown`; a line from before server 39 has neither field. Counts, never
a seat or who. `people` are the people seated and `computers` the computers playing: each
computer player in a team, and one more when a whole side is the computer's. `level` is
the level those computers play at (`mixed` when they play at several, absent when no
computer plays; a match that names none plays at `club`). A push sent again counts nothing twice. The account lines never carry an address, a token, a code, an account id, a name, a city or a network: they count sign-ins, not who signs in. What these lines cannot count: practice (never sent), a match against the
computer on the iPhone unless it is shared, and page views (Tinylytics has those).

The reel function (the site stack's `ReelsLogs` group, 30 days, the same format) writes
`{ event: "check", check, step, engine, played, actions, ms }` for each share it checks,
`{ event: "verify", verify, step, engine, played, actions, ms }` for each finished pitch
match it verifies, `{ event: "badges", kind, badges, engine, ms }` for each badges job
and `{ event: "sheet", sheet, engine, bytes, ms }` for each score sheet it writes, never
a name. The pitch pages function is not changed.

**Gone in web 3.0.24, with the reels** (a dashboard panel on them goes blank): the reel
function's `{ event: "reel", reel, v, tag, engine, step, ... }` lines for each step of a
render and its plain-text timing lines; the api's `error` lines `reel read`, `reel
write` and `reel start`; and the `product` line `reel` with `started`, `rendering`,
`done` or `failed` (only `none`, `unavailable` is left).

The owner's Grafana has two dashboards built on these lines and the site's access log,
"Throwing Wood" (health) and "Throwing Wood product" (use). A dashboard reads a field by
its name here, so renaming one is a change to both.

## No budget, no alarms

No alert in this stack mails anyone. (The stack's one mail sender, `MailSender`, is
throwingwood.com's for players' sign-in mail; the client function sends only the sign-in mail with it, "Accounts".)

From 2026-11-28 to 11-30 it made a monthly cost budget, `throwing-wood-account-monthly`:
50 USD, mailed at 80% spent and at 100% forecast. It counted the whole account, not this
product's share, and the account spends more than twice that on everything else, so it
mailed twice every month whatever Throwing Wood did. The owner removed it on 2026-11-30.
A budget that could tell this product's cost from the rest would need a cost allocation
tag, and is the owner's to ask for.

The stack has no CloudWatch alarm and gets none. From 2026-11-28 to 11-30 it had three,
mailed through the SNS topic `throwing-wood-alerts`: invocations in an hour, throttles in
five minutes and the games bucket's size. The owner removed them with the topic on
2026-11-30: "I do not want to pay for additional cloudwatch alarms. They are expensive
and we can do the same with Dagu when it is really needed." What limits the cost is
below ("Limits that are not here": the caps, the 10 concurrent runs, the web ACL, the
origin gate). What watches it is the owner's own scheduled checks on Otto: the hourly
cloud check reads `throwing-wood-api`'s errors and throttles, and the Monday cost review
reads Lambda's and S3's lines of the bill. A new watch goes there, never into this
stack as an alarm.

## Limits that are not here

The old rooms function held 3 reports, renders and shares a connection. There is no
connection now: what is left is the day's caps (200 shares, and the stored
matches' and reports' above), the request sizes, the function's 10 concurrent runs and,
on `/api/*`, the site's shared `edge` web ACL. Until the origin gate is on, a caller who
learns the function URL can reach `report`, `game`, `reel` and `share` without
CloudFront; the same checks and caps apply there.

## The client routes' own function

The pitches template adds `throwing-wood-site-api` for CloudFront (`API_ROUTES` `site`),
and CloudFront's `/api/*` goes to it: with the origin gate on, `tools/infra.mjs` points
the site stack's api origin at its URL (`pitches.siteDomain` in `infra/deployment.json`).
Its role can read the edge key, store browser games and reports, serve replays and
ask the reel function for checks, and (since the 3.0 polish) read the production push key, only to sign its
read of the pitch server's `GET /live` ("The list of pitches"); it takes no pushes. Its router serves the five client calls. The Worker keeps its existing
`ApiUrl` and signing keys. Both functions write to the existing API log group.
Each reserves five concurrent executions. `throwing-wood-api` is `API_ROUTES` `push` since
2026-12-04 (the security scan: its logs showed no client call on its own URL after
2026-12-02, only pushes and a scanner's refused tries): it answers the Worker's pushes
alone, and its role lost the browser games, reports and edge key grants.

Both run with 1024 MB (web 3.1.11; 256 MB before): Lambda gives CPU in step with
memory, and at 256 MB a cold start (about half a second of start and a second more for
its first call, the TLS handshakes and the keys' first reads) and the signed-in calls'
many small DynamoDB requests were slow. At this volume the cost stays well under a dollar
a month. The site function reads its two keys (the origin gate's and the card key) side
by side as it starts, and a signed-in call reads its session, the account's active
sessions, its closed flag and the account together.

How the move was made:

Apply the merged templates from Otto with the repository's deployment profile.
Plan and apply `pitches` to create the client origin, then `delivery` to allow
code updates to both functions. Plan and apply `site` to move CloudFront. The
site uses the new domain only when the origin header is enabled. Check a replay
through the site and a subsequent acknowledged Worker push before retiring
the combined handler on the old URL. Keep the generated deployment metadata in
version control. During this transition the old endpoint still serves the
previous client routes behind the same edge key. A site stack update pointing
the origin back to the original domain restores that route.

## The site api on Lambda Web Functions

Jamie, 2026-12-14: "Yes I think we will get better performance from a lambda web
function." The client routes move from the Lambda function `throwing-wood-site-api` to
the Web Function `throwing-wood-web-api` in the same stack: the same code
(`handler.mjs` `apiFromEnv` builds the api for both), served by an ordinary Node HTTP
server (`main.mjs`, `web.mjs`). An environment keeps running between requests and
answers up to 16 at once, so a burst of a player's calls finds it warm, and the api, its
clients and its keys' first reads are made as the environment starts, before its first
request.

What it keeps, held by `tests/site/pitches.test.mjs`:

- the site function's environment (`API_ROUTES` `site`, `ORIGIN_GATE` `on`, the day caps,
  the tables, the keys, the mail) but `NODE_OPTIONS`, which only turned on source maps the
  bundle does not have; its 30 second timeout; and its role's grants, statement for
  statement, but for the logs it may write: the api's group and the Web Function's
  `.local` group beside it (`/aws/lambda/throwing-wood-api.local`, 30 days), where Lambda
  writes before it copies the lines on;
- the origin gate: CloudFront still adds `x-throwing-wood-edge`, and the endpoint is
  `IamAuth` besides, signed by CloudFront's origin access control
  (`throwing-wood-web-api`, the site stack's `ApiOriginAccess`), with a resource policy
  that lets only the site's distribution call it. Its address answers nobody else;
- the request sizes: a body past 6 MB (a function URL's own limit) is refused `413
too-big` before the api reads it, with its `request` line (`route` `other`); each route
  keeps its own limit below that;
- the logs: the same `request`, `product` and other lines, as objects (`logLine` passes
  the object when `AWS_LAMBDA_HTTP_ENDPOINT` is set, which only a Web Function sets), so
  `message.event` and the rest still read.

Settings (`infra/pitches.json`): `MaxConcurrencyPerEnvironment` 16 (the api waits on
DynamoDB, S3, Secrets Manager, the reel function and Haiku far more than it computes; the
pages function, which draws images, takes 8), `MaxEnvironments` 2 (the least an endpoint
takes: 32 calls at once, where the function had 5), `RateLimit` 100 a second (the least
above none). Each environment has 2 vCPUs and 2 GB.

**Code.** The package is `tools/api-bundle.mjs` `bundleWebApi`: `index.js` with the AWS
SDK inside (the Web Functions runtime has none) and `package.json`, named
`api-web/<sha256 of its contents>.zip` in the code bucket. A merge's deploy makes a new
revision of a new package (`tools/web-api-deploy.mjs`: the live revision's settings, only
the code changed) and moves the endpoint to it whole once it is active; the stack's own
revision is kept (`Retain`) and an `infra:apply` from the same commit builds the same key,
so it leaves the endpoint alone. The delivery role's `WebApiCodeDelivery` allows exactly
that: read and write `api-web/*`, get the endpoint and revisions, create a revision,
update the endpoint, and pass the function's role to Lambda.

**The move**, with no gap (run from an up-to-date main, as `AWS_PROFILE=cloud-engineer`;
`npm run infra:plan` before each apply):

1. `npm run infra:apply -- site`: the code bucket lets Lambda read `api-web/*` for this
   function (and the site's `ApiOrigin` output says `url`).
2. `npm run infra:apply -- pitches`: the Web Function beside the old function, with no
   traffic. Its first environment's lines show in the api's log group.
3. `npm run infra:apply -- delivery`: a merge may now make new revisions.
4. Set `"apiWebFunction": true` in `infra/deployment.json`, then
   `npm run infra:apply -- site`: `/api/*` goes to the endpoint, signed (`ApiOrigin`
   `web`). CloudFront's change takes a few minutes, the old origin answering until it is
   done.
5. Check with reads: a replay or `pitches/list` through `https://throwingwood.com/api/`,
   and `node tools/api-latency.mjs --since <the switch>` shows the routes' lines under
   the Web Function. Commit `infra/deployment.json` in a pull request.
6. Later, in its own pull request: remove `SiteApiFunction`, its URL, permissions and role
   and the delivery role's grant for it, once a week of traffic has been served.

To go back before step 6: `"apiWebFunction": false` and `npm run infra:apply -- site`.

**Cost.** A Web Function is billed for the memory an environment holds for as long as it
runs, idle time between requests included, plus its active CPU and $0.30 a million
requests. At the site api's volume (about 5,000 calls and 800 environment starts a month,
each running about ten minutes) that is about $0.40 a month if the memory counted is what
the api uses (about 200 MB), and about $3.70 if it is the environment's whole 2 GB; CPU
and requests add a few cents. The Lambda function cost a few cents. The first month's bill
says which.

## Android

The Android app uses the primary session with the same email code and cookie as
the iPhone. It sends `android` as its client and OS. A Play test build sends
`x-throwing-wood-channel: play-beta`. The API and pitch server accept this channel
for the beta bonus. The Tester badge keeps the earliest qualifying date in its
existing row across both stores. Requests from browsers cannot set this channel.

For followed pitch alerts, PUT and DELETE on `account/device` carry
`{ platform: "android", token }`. Preserve the FCM registration's case. Android
and Apple device keys have separate namespaces. The push function sends a data
message with `pitch` and `text` using FCM HTTP v1. Only an explicit UNREGISTERED
response retires a device. Follow rules, the hourly limit and leave behavior are
unchanged. Production delivery needs the Firebase service account object in
`FCM_SERVICE_ACCOUNT` in the existing runtime configuration. Never commit it.
