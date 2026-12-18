# The pitch server

Live pitches on Cloudflare Durable Objects (the plan: `docs/PITCH-SERVER.md`; the wire
protocol: [`PROTOCOL.md`](PROTOCOL.md)). Live for throwingwood.com since 2026-11-21; the
rooms server it replaced (`docs/ROOMS.md`) is deleted.

Revision 2 of the protocol (version 7 of the Worker, 2026-11-28; PROTOCOL.md sections 3a,
7a, 11 and 12): member keys minted on a member's first `rev: 2` join and required on
every later one, the host's lobby while a match runs, `act` only from the match's players
and the host, the host's `kick`, the match's start and log in `log` pages after a full
join or resync, and an observer at a pitch with no player connected answered as at an
unused code (the object counts such a connection against the new-pitches limit too).
Since version 9 (2026-12-01) revision 2 is the only one: a join that does not say `rev: 2`
is refused `update`, a member left in storage without a key gets one nobody holds, and a
socket an old join opened is told `update` and closed (4003) when the object wakes. Keys
live only in the `members` record and the `pitch` record's `retired` list, in the
pitch's SQLite: no log line, `/dev` view or push carries one. Since version 11 the same
holds for the place a member comes from (PROTOCOL.md section 3, "From one place"): an
HMAC, under the Worker's `PUSH_SECRET`, of the pitch's code and its address (an
IPv6 /64), never the address. A rotation of `PUSH_SECRET` renames every place, so the
places a kick bound are forgotten then.
Since version 13 (2026-12-04) `ALLOWED_ORIGINS` is the site and the game's host alone,
`https://throwingwood.com` and `https://play.throwingwood.com`: `app.throwingwood.com`,
which no client sends (the iPhone app sends no `Origin`), was taken out.

Version 11 (2026-12-02) hardens the server against the security review of that night,
with nothing new on the wire: while a match runs the host passes only to a player of it,
the host it passed from hosts again when it returns, and a host who plays no side acts
only while it may stand in for someone (PROTOCOL.md section 4, section 5 `act`).

| File                   | What it is                                                                                      |
| ---------------------- | ----------------------------------------------------------------------------------------------- |
| `core.mjs`             | the pitch core: pure logic, no Cloudflare APIs (tested in `tests/pitch-server/`)                |
| `card.mjs`             | player cards (revision 3): the token, its HMAC-SHA256 in JavaScript, its check, pure            |
| `names.mjs`            | the names check, from `names-words.json` (PROTOCOL.md section 6a)                               |
| `names-words.json`     | the engine's word lists, written by `tools/names-words.mjs`; never edited                       |
| `emotes.json`          | the emote catalog's ids and numbers, written by `tools/pitch-emotes.mjs`; never edited          |
| `src/worker.mjs`       | the Worker: checks each request and hands it on                                                 |
| `src/pitch-do.mjs`     | `PitchDO`, one per pitch code: the core over hibernating sockets and SQLite                     |
| `src/lobby-do.mjs`     | `LobbyDO`, one for all: the open games list                                                     |
| `src/lobby.mjs`        | the list's rules, pure, and Playing now's sections                                              |
| `src/house.mjs`        | the house pitches' fixed codes, their copies and the `HOUSE_PITCHES` and `PLAYING_NOW` switches |
| `src/push.mjs`         | pushes to AWS: envelope, signature, backoff, pure                                               |
| `src/http.mjs`         | the Origin filter and CORS, pure                                                                |
| `cloudflare.config.ts` | what `cf deploy` deploys                                                                        |
| `wrangler.jsonc`       | the same Worker for `wrangler dev` and the tests                                                |
| `test/`                | the Durable Object tests, in the Workers pool (vitest); `identity.spec.js` is revision 2's      |
| `driver/`              | the load and behaviour driver for a running server                                              |

## Endpoints

- `GET /health`: `ok <VERSION>`.
- `GET /ws?pitch=<code>`: the pitch's WebSocket (PROTOCOL.md section 1). 426 without an
  upgrade, 400 on a bad code, 403 on an `Origin` not in `ALLOWED_ORIGINS`; no `Origin`
  (the iPhone app) is let through; 429 past the address's connections (`admit()` in
  `src/worker.mjs`, also where a Turnstile check would go) or, for a pitch not yet made
  or with no player connected, its new pitches; 503 when the pitch holds `SOCKETS_MAX` sockets (PROTOCOL.md section 1).
- `GET /open`: the open games list, CORS for `ALLOWED_ORIGINS`, cached 5 s; with
  `HOUSE_PITCHES` or `PLAYING_NOW` on, Playing now's `house`, `join` and `watch` beside
  `games`, which is unchanged (PROTOCOL.md section 5 "open").
- `GET /dev/pitch?pitch=<code>` with `Authorization: Bearer <DEV_KEY>`: the object's
  numbers (version, commit order, when it woke and from what, sockets, `s`, head, stored
  actions, outbox, alarm, database size). `POST /dev/pitch?pitch=<code>&op=wipe` closes
  every socket (4000) and wipes the pitch. Both answer 404 without the key, or when no
  `DEV_KEY` is set. Leave `DEV_KEY` out of production.

## Configuration

Plain variables (`env` in `cloudflare.config.ts`, `vars` in `wrangler.jsonc`;
`wrangler.jsonc` has no `PUSH_URL`, so `npm run dev` never pushes to AWS):

| Name                     | Meaning                                                                                          |
| ------------------------ | ------------------------------------------------------------------------------------------------ |
| `VERSION`                | shown by `/health` and `/dev/pitch`; change it with each deploy                                  |
| `ALLOWED_ORIGINS`        | comma separated; an origin without a port matches any port (`http://localhost`)                  |
| `PUSH_URL`               | the AWS receiver; unset, nothing is pushed and the outbox waits                                  |
| `COMMIT_ORDER`           | `relay-first` (the core's default) or `write-first`                                              |
| `DEV_WRITE_FIRST_PREFIX` | local only: codes starting with it run write first, to compare the two                           |
| `UNKNOWN_PITCH`          | `open` (default) or `refuse`                                                                     |
| `HOUSE_PITCHES`          | `on`: the three house pitches and GET /open's `house` (PROTOCOL.md 4b); `off`                    |
| `PLAYING_NOW`            | `on`: GET /open's `join` and `watch` (PROTOCOL.md section 5 "open"); `off`                       |
| `HOUSE_CODES_LOCAL`      | local and tests only: `beginner=<code>,club=<code>,pro=<code>` (`src/house.mjs`)                 |
| `HOUSE_COPIES`           | local and tests only: copies of each house, 1 to 50 (50; PROTOCOL.md 4b "Nobody waits")          |
| `WATCH_PUSH`             | `on`: players coming to a lobby send the api `lobby` pushes (PROTOCOL.md "Watch a pitch"); `off` |
| `DEV_WATCH_PREFIX`       | local only: codes starting with it send `lobby` pushes whatever `WATCH_PUSH` says                |
| `CARD_CITY`              | `on`: a revision 3 member view's card carries its `city` (PROTOCOL.md 3b, 2.1.2); `off`          |
| `CROWD_HOLLERS`          | `on`: a revision 3 observer may cast a shout, one in 2 s (PROTOCOL.md 5 "cast", 2.1.2); `off`    |
| `PITCH_PIN`              | `on`: a host may set a four-digit PIN new members must carry (PROTOCOL.md 4c, 2.1.2); `off`      |
| `WATCH_GAP_MS`           | at most one `lobby` push a pitch in this long (60000)                                            |
| `LOG`                    | `1` on the deployed Worker: the everyday log lines are written ("Operate")                       |
| `OBSERVERS_MAX`          | the cap on observers a pitch (the core's default is 20)                                          |
| `ACTS_PER_MINUTE`        | stored actions a minute for a whole pitch (core default 120) ...                                 |
| `ACTS_BURST`             | ... after a burst of this many (240)                                                             |
| `STARTS_PER_HOUR`        | matches started an hour on a pitch (30) ...                                                      |
| `STARTS_BURST`           | ... after a burst of this many (10)                                                              |
| `PUSHES_PER_DAY`         | `start` and `act` pushes one pitch makes a day (10 000; PROTOCOL.md "Pushes")                    |
| `PUSH_BYTES_PER_DAY`     | ... and their bytes (268435456, 256 MiB)                                                         |
| `ACTS_MAX`               | actions one match may log (3000)                                                                 |
| `SOCKETS_MAX`            | open sockets on one pitch (64)                                                                   |
| `PUSH_TRIES_MAX`         | attempts before a push is given up (40, about 2 h 45 min)                                        |
| `LISTING_GAP_MS`         | at most one report to the open games list a pitch in this long (1000)                            |

None of these is set on either Worker today but `HOUSE_PITCHES`, `PLAYING_NOW` and `WATCH_PUSH`, `on` since 18, and 2.1.2's switches, set `off` until the web uses each (anything but exactly
`on` is off): the defaults are the ones above, each a positive integer when set (anything
else keeps the default). PROTOCOL.md section 9 says what honest play needs of them.

Rate limiting bindings (`bindings.rateLimit` in `cloudflare.config.ts`, `ratelimits` in
`wrangler.jsonc`), keyed by the request's `CF-Connecting-IP`:

| Name            | Limit                                               | Checked                                              |
| --------------- | --------------------------------------------------- | ---------------------------------------------------- |
| `CONNECT_LIMIT` | 120 new connections a minute (`LIMITS.connections`) | `admit()` in `src/worker.mjs`, every `/ws`           |
| `PITCHES_LIMIT` | 30 new pitches a minute (`LIMITS.pitches`)          | `makes()` in `src/pitch-do.mjs`, a code not yet made |

Cloudflare counts them at each of its locations and approximately, and lets a period of
10 or 60 seconds only. A `namespace` is the counter's id and must be unique in the
account: production 1001 and 1002 (`wrangler.jsonc`'s local counters say 2001 and 2002).
Change a limit in
`cloudflare.config.ts` (and `wrangler.jsonc`, to keep them alike) and deploy. Without a
binding, without the header (`wrangler dev`, the tests), or when the binding fails, a
request is let through. Many players can share one address (a school, a phone network),
so the limits are set for a crowd, not a person.

Secrets (`cf deploy --secrets-file <file>`). The deployed Worker's `PUSH_SECRET` is AWS
Secrets Manager's `throwing-wood/push-secret-production`, and its `CARD_KEY`
`throwing-wood/card-key` (both made by the pitches stack; `deploy.sh` reads both, and
refuses to deploy when either cannot be read, so the stack with `CardKey` is applied
before the first deploy of revision 3); the committed template
`.prod.vars.tpl` names the 1Password item (vault `Otto`) that mirrors it, and `op inject`
renders the gitignored file from it (`docs/PITCH-SERVER.md`, "Signing keys").
`.dev.vars` (gitignored) is what `wrangler dev` reads on this machine: copy
`.dev.vars.tpl` and set any local value (no 1Password item; the dev Worker's were for
the cloud dev Worker, removed on 2026-12-02).

| Name          | Meaning                                                                                                           |
| ------------- | ----------------------------------------------------------------------------------------------------------------- |
| `PUSH_SECRET` | the HMAC key shared with the AWS receiver; unset, no pushes                                                       |
| `CARD_KEY`    | the key player cards are checked with (PROTOCOL.md section 3b); unset, every card joins as a guest (`why: "off"`) |
| `DEV_KEY`     | the bearer key for `/dev/pitch`; local only (`.dev.vars`), never on the deployed Worker                           |

A new local key is `openssl rand -hex 24`.

## Two addresses

Since 2026-12-04 the pitch server answers on two addresses, one server behind both
(the owner, 2026-12-04: the shorter name):

- `wss://pitch.throwingwood.workers.dev`, the Worker `pitch`: the address everything
  new uses.
- `wss://throwingwood-pitches.throwingwood.workers.dev`, the Worker
  `throwingwood-pitches`: the address the apps up to 1.11 carry, kept while those
  builds are in people's hands.

`throwingwood-pitches` owns both Durable Object classes, so every pitch, the open games
list and every push live there, with `PUSH_SECRET`. `pitch` runs the same code with no
objects of its own: its `PITCH` and `LOBBY` bindings name `throwingwood-pitches`'s
namespaces, so a pitch opened on one address is the same pitch on the other, and players
on either play together. Its rate limiters share the owner's namespace ids, so one
address is counted once across both. `deploy.sh` deploys both from the same commit, the
owner first. `/health` answers `ok <VERSION>` on each.

Retiring the old address, once no build that carries it is in use, takes two steps: a
transfer of both classes to `pitch` (`exports.durableObject` with `state:
"expecting-transfer"` there, then `state: "transferred"` here; the storage moves with
them), then deleting `throwingwood-pitches`, on the owner's word.

## Release day: house pitches and Playing now

Both ship dark (`off` in `cloudflare.config.ts` and `wrangler.jsonc`), so a deploy before
release day changes nothing a 2.0 app or today's web sees. On release day, once App
Review has approved the 2.1 builds: set `HOUSE_PITCHES` and `PLAYING_NOW` to `"on"` in
`cloudflare.config.ts` (and `wrangler.jsonc`, to keep them alike), bump `VERSION`, and
deploy as below. A house pitch takes its option when its object next builds the pitch
(after the deploy restarts it); its lobby is made at the next player's join. To turn
them off again, set `off` and deploy: the codes are ordinary pitches again (idle-wiped
30 days on), and /open is `{ now, games }`.

## Deploy with nobody there

Before the first scoped deploy, apply the pitches stack as described in
`docs/PITCH-SERVER.md`, "Signing keys". Install the Worker dependencies with `npm ci`
in this directory. Bump `VERSION` in `cloudflare.config.ts` for each release.

For an authorized deploy, run the script from this directory on any machine where the
`cloud-engineer` AWS profile works (Otto, or a development Mac with it set up):

```sh
sh deploy.sh production
```

When `PUSH_SECRET` is not in the environment, the script reads it from Secrets Manager,
`throwing-wood/push-secret-production`, as `AWS_PROFILE` (default `cloud-engineer`) in
`AWS_REGION` (default `us-east-1`). A value already in the environment is used as it
is. Any other mode is refused (the `dev` mode went with the dev Worker on 2026-12-02). Cloudflare is `CLOUDFLARE_API_TOKEN` when it is set, else this machine's `cf`
login.

The script stops before `cf deploy` on a value that is empty, an unresolved
`{{resolve:...}}` reference, or a read that fails, so none of them can replace a working
Worker secret. A value read stays in the script's own environment: the aws call's
stderr is discarded, nothing prints a value, and `cf deploy` gets a temporary file
(mode 600, removed on exit) of variable references only.

The `asm-exec` resolver route this section used to give (2026-11-29) does not resolve
anything on the owner's machines as of 2026-12-01, and it is no longer needed.

## Deploy by hand, from 1Password

The older way, for a person at the machine. The 1Password item mirrors the secret
above; when they differ, Secrets Manager is right.

`cloudflare.config.ts` holds the two Workers, `throwingwood-pitches` and `pitch` ("Two
addresses"; on workers.dev only: no route, no zone): `ALLOWED_ORIGINS` without the localhost entries, no
`DEV_WRITE_FIRST_PREFIX`, and a secrets file with `PUSH_SECRET` only, so `/dev/pitch`
answers 404 there. Bump `VERSION` with each deploy:

```sh
npm ci
op inject -i .prod.vars.tpl -o .prod.vars && chmod 600 .prod.vars  # gitignored
npx --no cf deploy --mode production --secrets-file .prod.vars </dev/null
npx --no cf deploy --mode pitch </dev/null
```

It prints the version id; `</dev/null` keeps it from ever asking a question. `cf`
cannot read a process substitution (`<(op inject ...)`), so it gets a real file; delete
it after if you like. No mode, or any other, is refused. Production is live since
2026-11-21, on workers.dev only: a route or custom domain for it is a later step. The first deploy creates both Durable Object classes with
SQLite storage; a class is never renamed or removed without a migration.

A deploy reaches new requests at once. A pitch busy at the time keeps its old code until
its object restarts: in one test that was never during a two minute match, in the proof
of concept it was about 300 s, with every socket dropped at once. The objects rebuild
from storage either way and clients resume (PROTOCOL.md section 7).

Roll back by deploying the previous commit.

## Operate

- Logs: Workers Logs is on for the Worker (`observability` in `cloudflare.config.ts`),
  with the automatic line for every request turned off (`invocationLogs: false`): that
  would be a line a socket message, each with a pitch link's code in its URL. What is
  kept is what the code writes (`src/log.mjs`), one object a line, so every field can be
  filtered on in the dashboard's Workers Logs (Query Builder: `event = "push-failed"`):

  | `event`          | When                                                                                                                                                                   | Fields                                                                                       |
  | ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
  | `join`, `leave`  | a socket opened or closed on a pitch                                                                                                                                   | `pitch`, `sockets` (on it now)                                                               |
  | `refused`        | a connection refused (426, 400, 403, 429, 503)                                                                                                                         | `status`, `why` (`upgrade`, `code`, `origin`, `connections`, `pitches`, `sockets`)           |
  | `wipe`           | a pitch was wiped (idle 30 days, or the local dev op)                                                                                                                  | `pitch`                                                                                      |
  | `abandoned`      | a running match none of whose people had been on for 10 minutes, ended by the pitch (PROTOCOL.md section 4a)                                                           | `pitch`, `n`, `seq`                                                                          |
  | `own-away`       | a player came back on another device and its own away member gave up its place (PROTOCOL.md section 3b)                                                                | `pitch`                                                                                      |
  | `push-failed`    | AWS did not take a push: the first try and every tenth                                                                                                                 | `pitch`, `k`, `topic`, `status` (0: no answer), `tries`, `message` (why there was no answer) |
  | `push-recovered` | a push got through after failing                                                                                                                                       | `pitch`, `k`, `topic`, `tries`                                                               |
  | `push-dropped`   | a push given up: a 4xx but 401/408/429, or `PUSH_TRIES_MAX` tries                                                                                                      | `pitch`, `k`, `topic`, `status`, `tries`, `message` (why there was no answer)                |
  | `keep-too-long`  | a match's kept replay over 256 KB, not pushed                                                                                                                          | `pitch`, `n`, `acts`, `bytes`                                                                |
  | `outbox-full`    | the outbox at its bound: its oldest pushes dropped                                                                                                                     | `pitch`, `dropped`, `held`                                                                   |
  | `push-capped`    | a `start` or `act` not pushed: the pitch's day of pushes is spent (PROTOCOL.md "Pushes"); the first and every hundredth                                                | `pitch`, `k`, `capped` (since the pitch woke)                                                |
  | `listing-failed` | the open games list did not take a report                                                                                                                              | `pitch`, `message`                                                                           |
  | `record-failed`  | the api did not answer the pitch's record read; the pitch opens on what it holds (PROTOCOL.md 4d)                                                                      | `pitch`, `status`, `message` when there was no answer                                        |
  | `alarm-failed`   | the alarm could not be set or cleared                                                                                                                                  | `pitch`, `message`                                                                           |
  | `lobby-failed`   | a Watch a pitch `lobby` push was not taken (never retried)                                                                                                             | `pitch`, `status`, `message`                                                                 |
  | `exception`      | an error nothing else caught, in the Worker (`where`: `worker`) or a pitch (`wake`, `fetch`, `message`, `close`, `socket-error`, `alarm`), thrown again after the line | `where`, `pitch` (a pitch's), `name`, `message`                                              |

  The failures (`push-failed`, `push-dropped`, `keep-too-long`, `outbox-full`,
  `push-capped`, `listing-failed`, `record-failed`, `lobby-failed`, `alarm-failed`,
  `exception`) are always written; the rest only where `LOG` is `1` (the deployed
  Worker; not `wrangler dev` or the tests). Nothing is written on the relay path, and no
  line has a name, a member id or a frame. `npx wrangler tail throwingwood-pitches` shows
  them live (the objects' lines, and the old address's); `npx wrangler tail pitch` the
  new address's own (`refused` at the door). Cloudflare keeps them 3 days on the free plan (7 from 2026-12-01).

  Since 2026-11-24 the owner's otto-ops job `send-cloudflare-to-cloudwatch` copies them
  every 10 minutes, about 10 minutes behind, into the CloudWatch log group
  `/otto-ops/cloudflare` (kept 731 days), with Cloudflare's own numbers for the Workers
  and their objects: invocations, open connections, billable time, rows, storage and
  the free plan's daily limits. The Grafana dashboard "Throwing Wood pitch server" reads
  that group. The copy takes each line's fields as written here, so **the table above is
  a contract with that dashboard**: a renamed event or field stops a panel, and a new
  event is not copied until the job's list knows it (`LOG_EVENTS` in otto-ops
  `scripts/send_cloudflare_to_cloudwatch.py`). `exception` (pitch server 38) waits on
  that list. Until then an uncaught error shows there only as Cloudflare's count of
  invocations whose `status` is not `success`, and its cause is in Workers Logs for 7 days. A line's `pitch` is kept in the copy and
  never shown on a panel. What the api sees of the pitch server is its pushes: how late
  each came and each one refused (`backend/api/API.md` "Logs").

- Is the running build the one on `main`? `GET /health` answers `ok <version>`. A merge
  does not deploy a Worker, and twice in November 2026 a merged change waited days for
  its deploy. otto-ops checks every hour that production answers and runs `main`'s
  `version`, and tells the owner when it has been behind for a while.

- A stuck pitch: read `/dev/pitch`, then wipe it if it must go.
- The outbox: `outbox` and `retrying` in `/dev/pitch`. A pitch with pending pushes is
  never idle-wiped, so with no receiver every played pitch stays.
- Storage: each action stores its relayed record (about 600 B) and, until it is pushed,
  its snapshot in the outbox; the head keeps one snapshot. A finished pitch nobody is on
  is wiped 30 days after its last change, once its pushes are taken (PROTOCOL.md section 4a).

## The AWS receiver (build step 3)

What `PitchDO` sends is in PROTOCOL.md, "On the wire to AWS": one signed `POST` per
push, keyed `<pitch>:<made>:<k>`, retried until a 2xx. `test/receiver.mjs` is a working
stand-in: it checks the signature and the key exactly as the real one must.

The real one is `backend/api/` (its contract `backend/api/API.md`), the Lambda function
`throwing-wood-api` in the `throwing-wood-pitches` stack. Its signing key and `PUSH_URL`
steps are `docs/PITCH-SERVER.md` section 12. `--scenario match` proves the chain on
this machine: against `npm run dev` (the pitch server and the api's local stand-in,
`tools/pitch-dev.mjs`) it plays one short match to its end, waits for the outbox to
empty and, with `--replay <the local api's base URL>`, for the api to serve the kept
replay. A
pitch played on the production Worker is recorded with the live games, so the driver
is not pointed there. (Until 2026-12-02 a dev Worker in the cloud served for this; it
was removed with its signing key, its bearer key and the api's `dev` scope.)

## Test

```sh
npm ci
npm run test:do
```

The tests run in workerd through `@cloudflare/vitest-plugin`, with miniflare's outbound
service as the AWS receiver: joining, the relay, simultaneous actions, resume, the
literal ping, a rebuild after eviction giving the same frames, the idle wipe, pushes
with failures and the alarm's retries, the open games list and its expiry, the Worker's
refusals and CORS. CI runs them in the `check` job. The pure parts are also tested from
the root (`npm run check`, `tests/pitch-server/`).

`npm run dev` serves the Worker on 127.0.0.1:8797 for the driver. Stop it when done.

## The driver

`node driver/driver.mjs --url ws://127.0.0.1:8797 --scenario <name>`, or the dev
Worker's `wss://` address. Synthetic members and payloads only. It writes
`results/<label>-<time>.json` (gitignored) and wipes its pitch at the end (`--keep yes`
does not). With `DEV_KEY` in the environment or `.dev.vars` it reads `/dev/pitch` too.

| Scenario | What it does                                                                                        |
| -------- | --------------------------------------------------------------------------------------------------- |
| `turns`  | a match of turns: aim at 15 Hz, an action at the release (`--players`, `--observers`, `--duration`) |
| `order`  | `turns` twice: relay first, then write first (a `DEV_WRITE_FIRST_PREFIX` code)                      |
| `simul`  | two players act at once, `--rounds` times                                                           |
| `resume` | three players drop and come back                                                                    |
| `idle`   | idle gaps with and without pings: did the object sleep and rebuild?                                 |
| `rtt`    | round trips to `/health`                                                                            |
| `match`  | one match to its end (`--acts`, the last `over`): outbox empty, then the kept replay (`--replay`)   |

`--exec-at <s> --exec '<command>'` runs a command part way, a redeploy for instance.
The numbers measured on 2026-11-21 are in `docs/PITCH-SERVER.md` section 8.
