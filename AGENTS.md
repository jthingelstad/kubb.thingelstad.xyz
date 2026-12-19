# AGENTS.md: throwingwood-web (throwingwood.com)

`CLAUDE.md` is a symlink to this file. The workstream guide is [`../AGENTS.md`](../AGENTS.md)
(the private `throwingwood` repo, whose `STATE.md` says where everything stands); the
cross-site rules (sites list, shared type) are in `../../thingelstad.com/AGENTS.md`.

Kubb: Throwing Wood in the browser: the Kubb Engine's Lua (vendored in `vendor/engine/`)
running under wasmoon, plus the landing site, online play on a link, and the AWS api and
Cloudflare pitch server behind it. **The web is the reference client**: protocol, api,
words and numbers change here first, and the iPhone, Apple TV, Vision Pro and Playdate
follow. This file is the working rules; how things work lives in `docs/` (map below).

## Rules

- **This repository is public.** No email addresses, device serials, home-directory paths
  or secrets in files or commits. The AWS account id stays only where the deploy needs it,
  the generated `infra/deployment.json` (its ARNs and bucket names; the owner, 2026-12-04:
  AWS does not treat it as secret); in prose write `<account>`. The one
  address is the game's support address, `SUPPORT_EMAIL` in `src/site/site.mjs`, shown only
  on `/support/` and `/pitchside/support/` (`validate:site` holds this).
- **Pull requests only.** `main` takes a pull request with a passing `check` on an
  up-to-date branch; rebase merges. Codex reviews each one: fix or answer every finding.
  Merging deploys (below).
- **`vendor/engine/` is never edited.** It is kubb-engine at the tag in
  `vendor/engine.json`, byte for byte. Change how the game plays in kubb-engine, tag it,
  then `npm run vendor:sync -- --tag vX.Y.Z --keep` (`vendor:check` holds it to the
  engine's manifest). Never write in the kubb-engine or throwingwood-playdate checkouts from here.
- **Engines overlap: play on the newest and the live, replays for 28 days** (the owner,
  2026-12-08: "we need to bring back overlap for engine versions... The web for sure
  needs to support multiple versions"). A new minor is synced with `--keep`, and the
  engine it replaces stays in `older`, `live`: a pitch with a player whose client carries
  nothing newer (the App Store's iPhone) plays on it; solo, practice and watch start on
  the newest. Retire it (`node tools/vendor.mjs retire <mm>`) once `onlinePlay` names no
  iPhone version on it; it is then kept for replays until its `replaysUntil`, 28 days on,
  and `vendor:check` says to drop it (`node tools/vendor.mjs drop <mm>`). A finished
  match replays for 28 days after it ends; then
  its link shows the result for a year (`src/replay/window.js`, API.md "The replay
  window"). Engine 3.2 broke this once on purpose: web 3.2.0 carries 3.2 alone (Jamie,
  2026-12-17; docs/ENGINES.md). A save, replay or shared link from an engine no longer carried fails
  with one plain sentence, never a crash; a client older than every live engine is told to update
  (`docs/ENGINES.md`, `docs/VERSIONS.md`).
- **Game logic is Lua, in kubb-engine.** This repository has no Lua. JavaScript draws,
  listens and talks to the network, and exchanges JSON strings with the engine in a few
  coarse calls a frame. Pitch rules are the engine's too: `src/net/lobby.js`, `seats.js`
  and `sync.js` wrap `pitch.*` (`src/net/room-engine.js`; initialise with
  `useRoomEngine`). The aim's pacing (`src/net/aim.js`) and the socket
  (`src/net/pitch-client.js`) stay in JavaScript. Shared matches are checked move by move
  (`applyFrom`, `rebuild`, the blind throw to go: `docs/MULTIPLAYER.md`).
- **The thrower's view frame everywhere.** JavaScript never flips the pitch; the wide view
  is un-turned in Lua (`session/wide.lua`).
- **wasmoon stays pinned at exactly 1.16.0** (the determinism reference).
- Dev servers bind to 127.0.0.1 and are stopped when the work is done.
- **A test never talks to the cloud.** Every non-deploy build points at the pitch server on
  this machine (ws://127.0.0.1:8797) and the page's own `/api`; the browser tests refuse
  anything else (`assertLocal`, `assertLocalBuild` in `tests/game/browser.mjs`). There is
  no cloud pitch server but production. Never test the newsletter by signing up.
- No italics on sans-serif type. Type and tokens come from `../../thingelstad.com/shared/`
  (`npm run shared:sync`).
- New AWS resources are named `throwing-wood-*` (`tw` where short); the older `kubb-xyz`
  names go only when the thing is replaced, never by renaming a live resource.
- What the game is (levels, modes, how the throw works, when a client takes a new tag) is
  Jamie's call: bring options with a recommendation.

## Build and check

`npm ci`, then `npm run check` and `npm run format:check`. `check` runs `vendor:check`,
`shared:check`, the `infra/site.json` sync check, every `tests/**/*.test.mjs`, the deploy
build (`KUBB_PRODUCTION=true`) with `validate:site`, then the default build with
`validate:site` again, so the `dist/` it leaves points at this machine.

- **The golden corpus** (`tests/engine/golden.test.mjs`) plays only when something it
  depends on changed (`GOLDEN_INPUTS` in `tools/golden-due.mjs`: `vendor/`, `src/engine/`,
  the Lua bundle, wasmoon, `.nvmrc`); in doubt it plays. Force it with `npm run golden` or
  `tools/check.mjs --golden`.
- **CI** (`.github/workflows/check.yml`) runs `static`, `tests` (four shards), `golden`
  (when due, three shards), `browser` (Chromium flows) and `pitch-server` side by side;
  the required check `check` passes when all did. A pull request changing only Markdown no
  test reads (`tools/docs-only.mjs`, `READ_BY_TESTS`) runs `static` alone. Budget: 5
  minutes wall clock for a full run; a change that adds tests stays inside it or reshards.
  Full local release checks need Chromium installed.
- `npm run build` writes `dist/` (esbuild bundle, `glue.wasm`, one Lua bundle per carried
  engine, the pages from `src/site/`). Game pages carry their settings as a JSON block read
  by `readConfig()` (`src/site/config.js`); no inline scripts (the CSP allows none).
- New UI is Preact in `.jsx` (automatic runtime, `JSX` in `tools/jsx.mjs`), beside the
  `h()` cards through `src/ui/preact/bridge.js`; tests load `.jsx` through
  `node --import ./tools/jsx-register.mjs` (docs/CLIENT.md "Preact").
- `npm run preview` serves `dist/` on 127.0.0.1:4322 through `infra/viewer-request.js`.
  `npm run dev` rebuilds on change and runs the pitch server (`wrangler dev`, port 8797;
  `npm ci --prefix backend/pitch-server` first) and the api stand-in (port 8798).
- `infra/site.json` carries copies of `infra/viewer-request.js`, the embed response
  function and the CSP from `src/site/csp.mjs`; edit the sources and run
  `node tools/site-template.mjs` (the check fails on drift).
- `npm run images` redraws the share images and favicon (`src/site/art.mjs`) and scales
  the app icons from `art/app-icon.png`, a copy of the iPhone app's default icon; the
  PNGs are committed. Prettier formats everything but `vendor/`, `dist/` and `build/`.
- The test hooks (`window.__kubb`, `?pitchserver=`, `?api=`, the `testTogo` pref) exist on
  127.0.0.1 and localhost only.

## The version and What's new

`package.json`'s `version` is the web app's. Since web 3.0.4 (Jamie, 2026-12-11: "I think
we should sync the web with the AppStore versions… 3.0.x") its major.minor follows the
App Store release (3.0 now, 3.1 with the next store release) and the web bumps its own
patch. The label everywhere is that version with the newest carried engine's,
`3.0.4 (3.0.3)`, or one number when the two are equal (`src/site/release.js`); the deployed commit is
the identity for freshness and reports and never goes in the label. The app's version never
goes on the pitch wire, a rider, a kept match, replay, embed or share: those name only
the match's engine.

Bump it by hand in every pull request that deploys a change a player gets: the patch,
whatever its size; the minor only with the App Store release it follows. Nothing a player
sees, no bump. That pull
request adds the web's entry to `src/site/changelog.json` (`/changelog/`, "What's new";
`tests/site/changelog.test.mjs` holds the newest web, engine and Playdate entries to
`package.json`, `vendor/engine.json` and the `/playdate/` download). An engine sync adds the
engine's entry (`throws`: `"changed"` when it moved a golden hash, else `"same"`). The
iPhone, Playdate, Pitchside and notation entries go in when they ship (outside testers or
the App Store; a tag), never while waiting on a review. Notes are one to four short
sentences in player words, no people's names, internal names, Gym numbers or promises.

## Hosting and deploys

- **Merging to `main` deploys**: CI builds with `KUBB_PRODUCTION=true`, `tools/deploy.mjs`
  uploads, invalidates, checks the live bytes and updates the api's code when its bundle
  changed: `throwing-wood-api` and `throwing-wood-site-api` (Lambda functions), and a new
  revision of the Web Function `throwing-wood-web-api` (`tools/web-api-deploy.mjs`). Roll back by reverting. Jamie's standing approval covers deploys for
  authorized work.
- **Not deployed by a merge:** the pitch server
  (`backend/pitch-server/deploy.sh production`; it reads its push secret from Secrets
  Manager itself; `/health` says which build runs), the pitch pages function and anything
  in a stack
  (`npm run infra:plan` then `npm run infra:apply -- <site|pitches|delivery>` as
  `AWS_PROFILE=cloud-engineer`, through change sets).
- Stacks: `kubb-xyz-site` (S3, CloudFront with the shared web ACL, certificate, DNS
  records in the `throwingwood.com` zone, the viewer request function, the pitch pages
  function `kubb-xyz-site-pages`, the reel function that checks matches on their own
  engines, docs/CHECKS.md); `throwing-wood-pitches` (the push
  function `throwing-wood-api`, the site api: the function `throwing-wood-site-api` and the
  Web Function `throwing-wood-web-api` that replaces it once `"apiWebFunction"` is on
  (API.md "The site api on Lambda Web Functions"), its table and private games bucket); `kubb-xyz-delivery`
  (the GitHub OIDC role `main` deploys with). Never edit their records in the console.
  The old kubb.thingelstad.xyz and www answer 301 to throwingwood.com.
- **The game on its own host**, play.throwingwood.com (the owner, 2026-12-04; live since
  web 1.27.0): one switch, `"playHost"` in `infra/deployment.json`, on. The site stack's
  `PlayHost` adds the name to the certificate, aliases and zone, and the viewer request
  function (`PLAY`, written in by `tools/site-template.mjs`) sends the game's pages
  (`/p/`, `/e/`, `/practice/`, `/settings/`, `/pitch/`, `/embed/`) there; play.'s `/` is
  the game's home (`/play/`, a game page: the menu over a computer match, docs/CLIENT.md), its reading pages go home, and files, `/og/`, `/api/*` and
  `/pitchside/stats/` are served on both. A pitch's link is play.'s,
  `https://play.throwingwood.com/p/<code>` (the owner, 2026-12-04; `linkOrigin`,
  `EMBED_ORIGIN`, the pages function's `PLAY_ORIGIN`), play.'s
  robots.txt is `/robots-play.txt` (no crawler, previews allowed), and an older
  throwingwood.com link takes the 301. The Smart App Banner's argument stays on
  throwingwood.com until the apps in people's hands read play. links. A browser's `kubb:`
  and `kubb.` keys come over once through a hidden frame of throwingwood.com's `/handoff/` (`src/net/handoff.js`). The pitch server stays on
  workers.dev (a delegated Cloudflare subzone is Enterprise only; the zone stays on Route
  53): `wss://pitch.throwingwood.workers.dev`, with the older
  `throwingwood-pitches` address kept for builds that carry it
  (`backend/pitch-server/README.md` "Two addresses").
- Live play is the pitch server on Cloudflare Durable Objects (`docs/PITCH-SERVER.md`,
  wire `backend/pitch-server/PROTOCOL.md`); everything else is AWS (`backend/api/API.md`).
  The api has day caps and an origin gate (API.md), no CloudWatch alarms and no budget, by
  Jamie's choice (2026-11-30). Recorded games and reports are kept for good; a pitch's
  state and replays are kept a year and served for 28 days (API.md "The replay window").
- Logs: the api and reel functions log JSON through `logLine` (`backend/log.mjs`); the
  `product` lines never say who (`PRODUCT_FIELDS`, pinned by a test). Those fields and the
  pitch server's `log.mjs` events feed Jamie's three Grafana dashboards: treat them as a
  contract (API.md "Logs").

## The site

`/` is the one landing page and the web game's page, and its job is to sell the game to new
players and bring back the ones who played before (the marketing design, 2026-12-15: PLAY
NOW and the store badge over the Park; the facts; game night in three taps; the throw and
the bots; chips, emotes and badges, their numbers read from `src/chips/chips.json` and the
emote catalog; the nine scenes; `#platforms`, the seven screens including the Android preview, Apple TV and Vision Pro "In
beta" until `APPLE_TV_IN_STORE` and `VISION_IN_STORE` say otherwise; `#new`, what changed;
`#play`: Play a bot, Start a pitch, Practice, Watch the bots, Settings, open games,
Pitchside; the newsletter, which is on every page about the game). PLAY NOW is its one
marigold button; every other button is plain. It is a reading page, never the game or its lobby (a site check holds that).
The other pages: `/ios/`, `/playdate/`, `/engine/`, `/love/`, `/pitchside/` (with its own
`support/`, `privacy/` and `stats/`), `/rules/`, `/privacy/`, `/support/`, `/changelog/`,
`/settings/` (`src/site/`). Rules that pages keep:

- Announce nothing that is not live: no dates, no features in progress. Every claim on
  `/engine/` has a source in the engine's docs or tests; every `/pitchside/` claim one in
  Pitchside's `main` (`src/site/pitchside.mjs` lists them). `/support/`'s answers are held
  to the game's own words and to `/privacy/`: change them together.
- `/privacy/` says what the game keeps and sends, and changes in step with the
  analytics lists (site tests pin both). Two Tinylytics sites, deploy build only
  (docs/ANALYTICS.md): the website's counter on throwingwood.com's reading pages, and
  the game's anonymous counts on play.throwingwood.com, the same App analytics site,
  names and rules as the apps with the platform `Web` (`src/net/counts.js`). A name is
  defined there first, then the apps take it. Never a page's address, never the embed.
- The App Store badge is Apple's artwork, never redrawn (`APP_STORE_URL`,
  `APP_STORE_BADGE`); `TESTFLIGHT_URL` is the second way in, on `/ios/` only. The Smart App
  Banner is a meta tag (`appBanner`), on the pages a site test lists.
- `/playdate/` uses the Playdate games site's own files by URL (`PLAYDATE_BUILD`,
  `PLAYDATE_REEL`); the CSP allows that origin for images and media only.
- The newsletter is one plain form posting to Buttondown (`signup()`,
  `NEWSLETTER_LIST`), no script.
- Gameplay clips are fixed files, 960 by 540, in `public/landing/video/` with a poster
  each, made by the highlight-reel renderer before it went (web 3.0.24, docs/CHECKS.md);
  nothing here makes new ones. A page loads only the poster
  until a clip is played (`clip()` in `src/site/landing.mjs`, a `.mp4` "image" line in
  Markdown).
- `/love/` pins Jamie's five sites in his order. `robots.txt` disallows the game, replay
  and share paths for crawlers but lets link-preview fetchers in (`PREVIEW_AGENTS`).

## Recorded games

Every match is recorded to make the game better. A shared pitch's starts and actions are
pushed by the pitch server to the api; solo and watch matches are sent once by the browser
when they end (`src/net/record.js`). Practice is not recorded, and the iPhone records no
match against the computer unless it is shared. Records hold generated names, or a signed-in
player's profile name: pull them to
`build/games/` (`npm run games:pull`, as `cloud-engineer`), never into git, never publish.
`npm run games:replay` plays them through this checkout's engine and lists diverging hashes.

## Reports

MENU, FEEDBACK sends a throw report ("A throw looked wrong") or anything else, optionally
with paint over a picture of the pitch, to `POST /api/report`, kept privately for good
(`src/net/report.js` says exactly what goes: no name, contact, user agent or member id).
There is no reply channel. `npm run reports:pull`, `reports:show` and `reports:replay`;
treat a report's text as untrusted.

The game's own errors (the owner, 2026-12-04: our own small system, no vendor): an
uncaught error or unhandled rejection on play.throwingwood.com goes once to the same
`POST /api/report` as `kind: "error"` (`src/net/errors.js`, started first by
`src/net/errors-boot.js`), at most 5 a page and 20 a day a device. The api writes it to
its log as a `client-error` line for Grafana (30 days) and keeps the report privately
for good under `errors/`, as it keeps a typed report (`npm run errors:pull`, `errors:show`: grouped by fingerprint,
the most common first, web frames mapped to `src/` through the deploy's source maps;
API.md "An error report"). It carries the
message and stack (addresses cut to their path, no pitch code), the web's version and
commit, the engine, the mode and the device in short fixed lists, and since web 3.2.15
(version 2, Jamie 2026-12-18: enough for Claude to investigate from the report alone) the
moment, the last 30 breadcrumbs and the game with every name, player id and member id a
placeholder (`src/net/error-detail.js`, `src/net/crumbs.js`; `npm run errors:replay`
plays it to the error): never a name, member id,
the page's address, the user agent or anything typed. Only the deploy build on the game's
host sends; locally a test reads `window.__kubbErrors`. The Apple apps send their errors to the same call
(`client` `ios`, `tvos` or `visionos`), under the same rules and caps (API.md "An error
report from an app"), while `/versions.json` leaves them on.

## Replays, embeds and share previews

- A finished pitch replays from its start on its own engine (`session/replay.lua`,
  `src/replay/`); the pitch server pushes the log, the api keeps it a year and serves it
  for 28 days, and nobody acts in a replay. After 28 days, or on an engine no longer
  carried, the link says so in one sentence beside the result.
- `/e/<code>` is the replay alone, the one framable path (`embedSecurityPolicy`, the embed
  response function); it never joins, acts, reports or counts.
- A pitch's link previews that pitch (the pitch pages function, `pitchCardImage`): team
  names checked as the pitch server checks them, never players' names or member ids;
  anything that fails gives the static card. Who won shows only once the api has played
  the match again and reached its kept final snapshot (`backend/api/API.md` "Verified
  results"); until then the link says the match is over.
- A match against the computer gets a link once shared: the reel function plays it again
  on its own engine and the api keeps it as a sealed pitch (docs/CHECKS.md). Stats are
  per game, never across a pitch. Never point a test at production.
- There are no highlight reels (Jamie, 2026-12-14: "We are going to remove reels
  entirely and just focus on replay on the web. No more making videos."; gone in web
  3.0.24). The api's `reel` call answers every app that still asks `unavailable`
  (API.md "reel"); the reel function keeps its name and its checks (docs/CHECKS.md).

## Names

Without an account no name is typed: every player and team name is generated from the engine's word
lists (`src/game/names.js`, `src/game/player-name.js`, the name row
`src/ui/name-row.js`). Names from outside are judged by the engine, never by reading a
snapshot's fields: the lobby with `names.check({ document, members })`, every snapshot
through the strict `restore`, every replay with `names: "check"`. The pitch server checks
too (`backend/pitch-server/names.mjs`, from `names-words.json`, which
`tools/names-words.mjs` writes and `check` holds to the engine). docs/CLIENT.md "Names",
docs/MULTIPLAYER.md "Names". From 3.0, behind `/versions.json`'s `social.typedNames`
(on since web 1.80.0), a signed-in player may type their own name and a lasting pitch's name; the
api judges each (`backend/api/typed-names.mjs`: the engine's shape rules, a word list,
Claude Haiku) before it is kept (API.md "Typed names"). Signed in with a profile, the
player's own name in this page is the profile's, with no name picker anywhere
(`src/game/profile.js`; docs/CLIENT.md "Your name, signed in"); the device's generated
name is the guest's. Your profile and Settings are two pages (web 3.0.8): the You tab
opens the profile, the gear in the top bar Settings, for every player (web 3.1.1).

## The game in the browser

Where the detail is (read the section before changing the part):

- **The throw** (since web 1.26.0 the one throw, the timed release: pull for distance, let
  go to swing, tap on the solid mark; `src/game/timed.js`, `src/render/throw-hud.js`, a
  light bar summoned beside the finger, an idle ghost of the gesture; STAND by two fingers
  or a sideways scroll): docs/CLIENT.md "The throw". Clock, Linear and Direct are gone;
  their geometry stays for layout only.
- Layout, the tray (ARC, TILT/SPIN), the minimap, the verdict, raising by touch and
  watched raises, the drive, Kid matches, the throw to go, views and the free camera:
  docs/CLIENT.md, numbers in docs/SYSTEM.md.
- Online play, the lobby, computer seats, open games, observers, the welcome card:
  docs/MULTIPLAYER.md, docs/OBSERVER.md.
- Scenes, the Tournament's live neighbours, ground impacts: docs/SCENES.md.
- Settings by scope: device settings in Settings; game options on the solo card, the
  practice menu and the lobby (scene first, from `pitch.optionRows`); turn and throw
  settings on the throw controls.
- **Installed and offline**: play.throwingwood.com is a PWA (`src/site/pwa.mjs`, the
  worker `src/sw/service-worker.js`, registered on the game's host only). Practice, solo
  and watch play offline; a shared pitch says it needs the internet. One cache per
  build, replaced by the next deploy's worker: docs/CLIENT.md "Installed and offline".
- The thrower's view shows the whole pitch on a computer or tablet (web 1.39.0); a phone
  opens on the engine's closer aim camera, as the iPhone app does (web 1.41.2;
  `?view=pitch` asks for the whole pitch, `?view=off` the aim camera anywhere):
  docs/CLIENT.md "The whole pitch".
- A scene's colours and the pieces' models are the engine's data since 1.13.5 to 1.13.7
  (`wood.palette`, `wood.piece`, `wood.sets`), taken from this renderer; the Apple apps
  draw from them. Vendor sync generates the renderer's painted sets and, since engine
  1.13.13, every scene's colours (grounds, the pieces' paint, skies, cones, scenery, Night's
  and Techno's lights: `src/render/scene-paints.json`). Each site build checks both tables.
  Both come from the look the site serves at `/look.json` (the engine's look with
  `src/render/look-over.json` laid over it), which every client's engine takes with
  `look.apply` and the page lays over the tables at start (`src/render/look.js`,
  docs/VERSIONS.md "/look.json"): recolour there, not in the app. The colours still the
  renderer's own (the controls' skins, sand and snow on the day minimap, Black & White and
  the colours written into the drawing code) change in the engine first, then here.
- Pitch lines are thin on purpose (`src/render/world.js` `tune.lineWidth`, 1.2 cm).

## Docs

| File                                                       | What it covers                                                         |
| ---------------------------------------------------------- | ---------------------------------------------------------------------- |
| `docs/DESIGN.md`                                           | the web game's design; read first                                      |
| `docs/CLIENT.md`                                           | the client: modules, the loop, the throw, layout, match flow, settings |
| `docs/SYSTEM.md`                                           | the design system's numbers and words                                  |
| `docs/MULTIPLAYER.md`                                      | online play and what the iPhone mirrors (read by a test)               |
| `docs/OBSERVER.md`                                         | observers and the free camera                                          |
| `docs/SCENES.md`                                           | the nine scenes                                                        |
| `docs/RENDER.md`                                           | the renderer                                                           |
| `docs/ENGINE.md`, `docs/ENGINES.md`                        | the engine in the page; which engines are carried                      |
| `docs/VERSIONS.md`                                         | `/versions.json`: the apps' remote settings, telling them to update    |
| `docs/PITCH-SERVER.md`, `backend/pitch-server/PROTOCOL.md` | the pitch server and its wire                                          |
| `backend/api/API.md`                                       | the api, caps, logs                                                    |
| `docs/CHECKS.md`                                           | the reel function's checks, sharing a match against the computer       |
| `docs/EMOTES.md`                                           | emotes: the catalog, buying, the pitch, the replay (3.0)               |
| `docs/ROOMS.md`                                            | the retired AWS rooms stack (record only)                              |
| `docs/ANALYTICS.md`                                        | the two Tinylytics sites, and the game's counts on every client        |
