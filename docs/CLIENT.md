# The game client

The browser side of Kubb: Throwing Wood: the pages `/practice/` and `/p/<code>`, the
requestAnimationFrame loop, the throw by pointer, the HUD, playback with sound, and the
match's cards. The game itself is the Lua engine (docs/ENGINE.md); the drawing is
`src/render/` (docs/RENDER.md). JavaScript draws, listens and plays sounds; every rule is
the engine's.

## Routes

`src/main.js` shows the title while wasmoon and the Lua load (`data-test=loading`), then:

| Page                | What it is                                                                                                                                                                                                                                                                                                                                        |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/practice/`        | The open practice pitch: BATONS or KUBBS (the drill), reset, and its scene in MENU.                                                                                                                                                                                                                                                               |
| `/settings/`        | The device's settings alone (your name in its name row, Throw, Sound, Throw control, Throw side): the same rows as MENU's, from Settings on the web game's page, with DONE back to it; signed in with a profile, the same without the name row (the profile is its own page on Pick a pitch, web 3.0.8). The engine is loaded for the names only. |
| `/p/<code>?solo=1`  | A match against the computer. The options card first (your name and SHUFFLE; Scene as nine picture tiles; the engine's rows for it: no Surface or Kubbs row, Computer level (Beginner, Club, Pro), opening, raising, wind, throw to go; remembered), then START.                                                                                  |
| `/p/<code>?kid=1`   | KID MODE's old link, now the same as `?solo=1` (Kid is gone: "Kid matches", below).                                                                                                                                                                                                                                                               |
| `/p/<code>?watch=1` | The computer against itself, match after match: no options card, the solo card's saved options, North against South. The winner card stays up 20 s (NEXT MATCH, STOP, HOME), then the next match starts by itself, the other team first. Seen in the wide view by default ("The wide view", below).                                               |
| `/p/<code>`         | A shared pitch: the lobby (your name, Team A or B or watching, a side of several's team name, the host's match options, START), then the match with everyone on the link. docs/MULTIPLAYER.md.                                                                                                                                                    |
| `/e/<code>`         | The embed: a kept replay alone, for a frame on another site ("The embed", below).                                                                                                                                                                                                                                                                 |
| `/signin/#t=<t>`    | Where a sign-in mail's link lands, while accounts are on ("Accounts", below): "Sign in as <email>?" and SIGN IN.                                                                                                                                                                                                                                  |
| `/t/<TAG>`          | What a tag names (3.0, while accounts are on: "Tags", below): a player, a pitch or a game, with WATCH for a kept game's replay.                                                                                                                                                                                                                   |

`/p/<code>?observe=1` is a shared pitch watched without a seat (WATCH on the open games
list): in step at once, mid-match or not, it never acts or hosts and has its own card
between matches. docs/OBSERVER.md.

With the game on its own host (`"playHost"`, AGENTS.md "Hosting") these pages are
play.throwingwood.com's, and throwingwood.com sends a browser there. A pitch's link, its
replay and its embed are play.'s too, `https://play.throwingwood.com/p/<code>` (the owner,
2026-12-04: "the replay URLs feel like they should be on the play URL"), and play.'s
robots.txt keeps every crawler off the whole host; a link made before, on throwingwood.com,
takes the 301. The first time a browser opens a game page
on play., before anything reads its prefs, it takes the settings it kept on throwingwood.com
(`src/net/handoff.js`: a hidden frame of throwingwood.com's `/handoff/`, at most 1.5 s, once).

**The tabs** (web 3.1.1, the redesign boards GHome, GPitches, GYou and WHome; Jamie,
2026-12-14: "Just build it for everyone."). The home is a tab shell (`mountShell`,
`src/ui/look/shell.jsx`, mounted by `bootHome`): the opening's Park stays behind as a still
(`openingPark(canvas, {still: true})`), a TopBar (logo, chips, Sign in, the gear to
Settings) and on a phone a GameBar at the foot (Pitches, Locker, PLAY, Badges, You); only
the middle scrolls. Where `WIDE_QUERY` matches one WideBar at the top carries both. Signed
out shows Pitches and PLAY only; Badges and Locker follow their `social` switches. PLAY is
the first tab: a hello, the Backyard card (CHANGE and PLAY), the day's chip line and three
tiles (Play a friend, Practice, Watch bots). Pitches is Pick a pitch below. The chips pill
opens the Locker.

Each tab has its own address (web 3.1.3): PLAY the page's own, then `#pitches`,
`#locker`, `#badges`, `#you`, and `#settings` for Settings over the tab it was opened
from (`TAB_HASH`, `tabFromHash`). A tab picked pushes its address, so the browser's back
steps back through the tabs and leaves the game only from where the visit began; back
and forward show the tab the address names (`followAddress`). `#games` is Your games
over Pitches. A tab not there (signed out) is PLAY; one asked for before the account
is heard waits for it. Signing out inside Settings keeps Settings open over PLAY.

The tabs' pages (web 3.1.3, the boards GPitches, GLocker, GBadges, GYou and GSettings and
their wide W boards) share `TabPage` (`src/ui/look/page.jsx`): on a phone the title on
the sky with the paper under it, its top corners round, only the paper scrolling; wide,
one paper panel under the bar with the title inside it. `useModel` redraws a page when
its model says something changed; `mountScreen` mounts a tab in the host.

- **You** (`src/ui/look/you.jsx`, over `accountModel` in `src/ui/account.js`): your
  face, name, tag and city on the sky; three numbers (games, won, pitches; from the
  Played and Winner badges' counts and `GET account/pitches`); the badges' strip, which
  opens Badges; the rows Your games (`#games`), Your pitches (Your pitches over the
  tab) and Settings; EDIT and SHARE. With no profile yet, MAKE YOUR PROFILE. A first
  sign-in opens the profile editor over it.
- **Badges** (`src/ui/look/badges.jsx`): "<n> of <all>" beside the title, the Next up
  card, then every badge as a grid (three a row, six wide), earned first; a tap opens
  the badge's card (`badgeDetail` from `src/ui/badges-board.js`). The old board
  (`openBadges`) stays for other players' badges and ALL BADGES at a match's end.
- **Locker** (`src/ui/look/locker.jsx`, over `lockerModel` in `src/ui/emotes.js`): the
  chips card (the balance and today's chip games), the day's chips (`chipsSection`),
  Your emotes (every one owned, the favorites starred: a tap stars or unstars, eight at
  most, the last one stays), New in the shop (three) and Most used; SHOP (one button)
  opens the whole shop in the tab, its back button returns. The shop
  (`src/ui/look/shop.jsx`, web 3.1.9) is a grid of tiles by tier, the emote large over
  its price (no name since web 3.1.12: the card names it); a tap on one (there or in New in the shop) opens its centered card
  (`Card`, never a sheet; the page under it inert, the focus on its close and back on the
  tile), which plays the emote with its sound (`emotePreview`), REPLAY, its price and the
  one BUY (Owned, or `Need 750 more`). Wide, the chips stand in a card at the left.
- **Settings** (`src/ui/look/settings.jsx`, from the gear): Your name (a guest's, with
  shuffle), Game (Sound, Throw side, Throw control, Throw), and signed in the Account
  rows (email, Newsletter, DOWNLOAD MY DATA, SIGN OUT, SIGN OUT EVERYWHERE, Delete
  account) and the version. A row with choices opens a small card of them. The parts are `src/ui/look/parts.jsx` (PopTitle, BigButton,
  RoundButton, Card, icons) and `src/ui/look/bars.jsx` (TopBar, GameBar, WideBar,
  `tabsFor`); `src/ui/home-account.js` is now headless (who is signed in, sign-in, the
  first profile).
  The bars (web 3.1.20): on a phone the game bar lies 18 px over the page (web
  3.1.12) and, off PLAY, has the paper under its rounded top corners, so no sky shows
  there; a card open in a tab (its dim stays inside the middle) dims the top bar and
  the game bar too and blocks their taps (`:has()` on the shell); a card over the whole
  game (`overlay`, the profile and signing in) keeps between the two bars; the wide
  bar's two sides share the room the pill leaves, so the pill stands in the middle.

**The game's home: Pick a pitch** (web 1.91.0, the 3.0 polish boards "Pitches", "Filters",
"Backyard" and "Kinds"; it replaced the menu over a computer match, Play online and the
solo card). play.throwingwood.com/ (built as `/play/`) is a game page, not a reading page.
On a fresh home visit in a tab, the two kubbs and the King trade a look over Park.
The logo plays once over a slow orbit drawn by the game renderer. After 2.65 seconds
the entire opening fades in place for 300 ms, revealing Pick a pitch. Tap or Escape
skips it. Reduced motion, arriving by a link into the game, and returning home skip it.
The installed game caches the same animation. The entry script owns dismissal even
if the main bundle is late, and a missing image immediately gives way to the list.

Its frame is the page's own HTML (`homeScreen` in `src/site/landing.mjs`), so it is up at
the first paint and the Backyard works before anything loads; `mountPickPitch`
(`src/ui/pick-pitch.js`, mounted by `bootHome` in `src/main.js`) fills it. Top to foot:

- **The head** (web 3.1.3): "Pitches" and NEW PITCH in the sky band (`/p/?make=1`:
  signed in it makes a pitch, signed out a Quick Pitch), then the field. Your face,
  Sign in and the gear are in the tabs' bars. Wide, the list is one paper panel and
  its rows three a row. No logo.
- **Push navigation** (web 3.0.9; Jamie, 2026-12-11: "The ui naturally feels like you
  should tap a pitch and it would slide left revealing the thing you tapped"): a pitch's
  card, a player and Your games (`#games`, the `games-open` class) slide in from the right while the
  list moves a third of the way left; BACK or the browser's back slides them out
  (`slide` in `src/ui/push.js`: the View Transitions API, 250 ms ease-out, the
  direction in `<html data-nav>`; a plain swap where the API is missing, with reduced
  motion, and in automated browsers unless a local test asks for it). The list keeps
  its scroll. Sheets stay for short pickers and confirms only. JOIN on a house pitch and
  PLAY on the Backyard still go straight into the game. No edge swipe.
- **The one field** ("Name, #tag or code", `fieldIntent` in `src/net/pitch-list.js`): a
  `#tag` goes to `/t/<TAG>`, a code or a pitch link joins `/p/<code>`, anything else
  searches the list by name (300 ms after typing stops). A word that could be a code is a
  name while the search finds pitches by it. There is no player-name search.
- **The filters** (web 3.1.3): All, Playing and Yours as one segmented bar
  (`FILTERS_SHOWN`), then MORE, a small card with Need players, Following, Played on,
  House, Near me, New and By scene (`FILTERS`); MORE shows the name of a filter picked
  from the card. Signed out, Yours,
  Following and Played on ask to sign in. Near me asks the browser for a place once
  (rounded to 0.01); By scene shows the nine scene tiles and lists that scene's pitches.
- **The list**: the Backyard row first, only under All with nothing typed; then the api's
  rows in the api's order (`GET /api/pitches/list`, backend/api/API.md; the client never
  reorders), 20 a page with "Show 20 more", refreshed every 30 s while the first page shows
  and the tab is visible. A row is the scene's picture, the pitch's name (else its house's
  name, else its tag, as a tag chip), the line, and one action: JOIN when a seat is open,
  WATCH when it is full with a game on, else a chevron to the pitch's card
  (`openPitchCard`). The rest of the row opens the card too; a house has no card, so its row goes in. No FOLLOW on a row: follow is
  on the card.
- **The row's line** (`rowLine`): the scene's name, a lock when the pitch has a PIN, then
  by the api's `why`: House and the level and "N playing"; a friend's name "playing";
  "needs N more" and the mode; "you played here" and when; "N watching"; for your own
  pitch "fades in N days" (14 days or fewer) or "no games yet"; else "N games" and "last
  game" when. Near me adds the distance in km. Parts are joined by " · ".
- **States**: "Finding pitches…" until the first answer; "Can't reach the pitches right
  now. Your Backyard still works." with TRY AGAIN; offline the list dims under "No signal. The other pitches come back when you are
  online."; an
  empty filter says why in one line, and where the api sends `fallback` rows (house
  pitches) they follow it; a search with no match says `No pitch called "<q>".`; the count
  line under a filtered list.
- **The foot**: YOUR GAMES (today's `#games`, `showOnlineGames`), the install button (or the
  iPhone's Share line) and the version.

**The Backyard** (`src/ui/backyard.js`, the lineup in `src/game/backyard.js`): you and bots
on this device, no signal needed, the engine's solo session. Its row says the scene and
the lineup ("Park · you vs Club Bot", "2 v 2 with bots"); PLAY on the row starts at once
with the last lineup (`/p/?solo=1&play=1`), the rest of the row opens the Backyard lobby
(`/p/?solo=1`). The lobby: the scene (CHANGE SCENE opens the scene sheet), your seat with your
throw (Easy, Std, Hard, this game only, where the device takes a throw level), Team A and
Team B with a Level on each bot (a sheet), ADD A BOT (a level sheet; it seats the bot on the
team with fewer players, you counted on Team A, and on Team A when they are even, so the
teams may stand one apart; at most 6 a team), SIDES 1, 2, 3 or 6 (both teams even), the game line with OPTIONS
(Opening, Raising, Wind, Throw to go; on a wide screen the rows show in place) and PLAY.
Bots are "<Level> Bot" (`core/botnames`: "Club Bot", "Club Bot 2"). 1 v 1 is the match the
solo card always made (Team B "Computer", `cpu: "B"`); more a side passes every bot as a
`{ cpu: true, level, name }` player. Such a side has no team name of its own, so the
engine calls it "Team A" (a team name must be a generated one, and a kept match is checked
again on RESUME); the page shows its players joined instead, "Marta & Club Bot",
"Marta, Pro Bot & Club Bot" (`sideNamesOf` in `src/ui/bot-words.js`, read from the
match's start): the header, the map's summary and the winner card ("Marta & Club Bot
win"). The match, its save and its score sheet keep the engine's name. The lineup is kept with the solo options (prefs
`solo`: `computer`, `bots: { A, B }`). Watch the bots is no longer offered on the home;
its code stays. The screen counts as `/home`. The reading pages stay on throwingwood.com.

A failure to start shows a plain error card with RELOAD and HOME. HOME, on every card, is
`config.home`: play.'s home, `/`, where the game has its own host, else
the landing page's `/#play` (`/` is the landing page and the web game's page in one since
the 1.0 design; `/web/` answers 301 there for links from before). `/p/<code>?solo=1&play=1` (the Backyard row's PLAY,
the landing page's PLAY NOW) always starts at once: with no kept match options
(`soloKept`) on `FIRST_MATCH` (Park, a Beginner bot, 2-4-6, by hand, no wind), and those
options are kept; otherwise on the kept options and lineup. `?solo=1` opens the Backyard
lobby. The HOW TO THROW overlay
(four steps: pull back, let go, tap on the solid mark, aim if you like) shows on the first
visit, from MENU and from a pitch's welcome card; `?nohowto` skips it. Its picture is the
game's own throw display, drawn by `drawThrowGhost` (`src/render/throw-hud.js`, the idle
ghost's call) on a patch of the pitch's green, with the player's bands
(`Game.throwBands`), Throw side and Throw setting, a finger beside the bar on touch and on
it with a mouse; each step plays its part of the ghost's timeline (`ghostWindow`) and the
last plays the whole gesture. With reduced motion each step shows a still of its gesture, ending with the aim circle. Its words follow the input: touch, a mouse and keys, or One
key's three presses. Until web 3.0.13 it drew the 1.x linear meter (Jamie, 2026-12-11:
"this dialog shows the OLD 1.x throwing controls"); `tests/ui/howto.test.mjs` holds the
picture to `drawThrowGhost` call for call, and the meter's drawing is gone from the code.

## Files

| File                                                                                         | What it does                                                                                                                                                                                                                                                 |
| -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `src/main.js`                                                                                | Boot, the routes above, the practice tray, the solo flow; hands `/p/<code>` to `src/net/pitch.js`.                                                                                                                                                           |
| `src/game/game.js`                                                                           | `Game`: the loop, input, playback, the raise and punishment scenes, framing. The seam.                                                                                                                                                                       |
| `src/game/hud.js`                                                                            | `Hud`: the rail (who throws, what, the counts), the verdict flag and chips, the rest distance, SLOW MOTION and WATCH, the advantage, the tray's place, the stand-ins.                                                                                        |
| `src/game/look-parts.jsx`                                                                    | The score strip's plate (faces, names, pips, the counts for a screen reader), the throw's steps (THROW, POWER, RELEASE) and the hint, Preact components `hud.js` places and renders (web 3.1.8).                                                             |
| `src/ui/end-chips.jsx`                                                                       | The end card's chips row (what the match paid and the balance), a Preact component `end-card.js` puts in through the bridge (web 3.1.8).                                                                                                                     |
| `src/ui/motion.js`, `src/ui/look/count-up.jsx`                                               | The moments: a number counting to its new value (`countTo`, `CountUp`), a picture flying from one place to another (`flyTo`), a one-shot bump; none under Reduce Motion (web 3.1.25).                                                                        |
| `src/game/tray.js`                                                                           | The tray (the 1.0 design): ARC, TILT/SPIN and STAND as plates of one size, opened one at a time, ARC and TILT/SPIN also set by a slide on the plate; their words, pictures and the slide's scale (pure, `tests/game/tray.test.mjs`).                         |
| `src/game/plan-sliders.js`                                                                   | The plan's ARC and TILT/SPIN sliders (`PlanSlider`, DOM) and their scales and words (pure, `tests/game/plan-sliders.test.mjs`).                                                                                                                              |
| `src/game/layout.js`                                                                         | Pure: where the dial (or the linear meter), the tray, the header and the minimap go, the tall-canvas framing (`worldFit`, `stillFit`, `panFor`), and the wide view's box (`wideBox`).                                                                        |
| `src/game/scenes.js`                                                                         | The client's own cameras for raising and punishment, and the pieces in them.                                                                                                                                                                                 |
| `src/game/auto-raise.js`                                                                     | Pure: automatic raising for the turn (AUTO ALL) or the match (REST OF GAME on the raise panel).                                                                                                                                                              |
| `src/game/player-name.js`                                                                    | Pure: the device's name (the `name` pref), a generated one: rolled on the first run, a typed name from before replaced on load ("Names").                                                                                                                    |
| `src/game/names.js`                                                                          | The engine's `names.*` door: roll, step, choices, the single-name check (`passes`, `shown`), the lobby's "II" (`apartNames`) ("Names").                                                                                                                      |
| `src/ui/name-row.js`                                                                         | The name picker: a button per word, its sheet of words by theme, four names to take and SHUFFLE THESE; the name row (the name and CHANGE); `NAME_FIT` ("Names").                                                                                             |
| `src/ui/seg.js`                                                                              | The segmented bar: every two to four way choice, one Tab stop with the arrow keys inside ("The 1.0 system", below).                                                                                                                                          |
| `src/ui/welcome.js`                                                                          | The pitch link's welcome for a device new to the game (docs/MULTIPLAYER.md "The welcome").                                                                                                                                                                   |
| `src/game/raise-touch.js`                                                                    | Pure: raising by touch, where the drawn kubb is, which end a tap or drag means, its tilt.                                                                                                                                                                    |
| `src/game/sound.js`                                                                          | `Sound`: the knocks and the king's chord through Web Audio; unlock on the first pointer down; mute remembered.                                                                                                                                               |
| `src/game/nudge.js`                                                                          | The throw's nudge: when the ghost of the one throw shows (pure; the ghost is `render/throw-hud.js`, "The nudge", below).                                                                                                                                     |
| `src/game/prefs.js`                                                                          | `prefs`: localStorage, wrapped so a blocked store only forgets.                                                                                                                                                                                              |
| `src/game/draw.js`                                                                           | The renderer's functions the game uses, in one place.                                                                                                                                                                                                        |
| `src/ui/cards.js`                                                                            | `Cards`: the engine's hand-off, pass and settle as status cues that ask for no tap (naming who acts on a shared pitch), the winner, the Backyard lobby (`options`, through `src/ui/backyard.js`), a plain notice, and the raise and punishment panels.       |
| `src/ui/pick-pitch.js`                                                                       | Pick a pitch, the game's home: the field, the filters, the Backyard row and the api's list with its states ("The game's home").                                                                                                                              |
| `src/ui/look/parts.jsx`                                                                      | The new look's shared parts: PopTitle, BigButton, RoundButton, Card, the icons.                                                                                                                                                                              |
| `src/ui/look/bars.jsx`                                                                       | TopBar, GameBar, WideBar and `tabsFor`: the tabs' bars.                                                                                                                                                                                                      |
| `src/ui/look/shell.jsx`                                                                      | `mountShell`, the home's tab shell, and the PLAY tab (`PlayScreen`).                                                                                                                                                                                         |
| `src/ui/look/page.jsx`                                                                       | TabPage and the pieces the tabs share (rows, heads, `useModel`, `mountScreen`).                                                                                                                                                                              |
| `src/ui/look/you.jsx`                                                                        | The You tab (`openYouTab`).                                                                                                                                                                                                                                  |
| `src/ui/look/badges.jsx`                                                                     | The Badges tab (`openBadgesTab`).                                                                                                                                                                                                                            |
| `src/ui/look/locker.jsx`                                                                     | The Locker tab and its shop (`openLockerTab`).                                                                                                                                                                                                               |
| `src/ui/look/settings.jsx`                                                                   | Settings from the gear (`openSettingsTab`).                                                                                                                                                                                                                  |
| `src/net/pitch-list.js`                                                                      | Pick a pitch's pure half: the list query, reading the answer, a row's title, line and action, the one field, the empty and count words.                                                                                                                      |
| `src/ui/backyard.js`, `src/game/backyard.js`                                                 | The Backyard lobby and its sheets; the lineup of you and bots, kept with the solo options and turned into the match's teams.                                                                                                                                 |
| `src/ui/lobby.js`                                                                            | `Lobby`: the shared pitch's lobby (web 3.1.4): reads the pitch into one view, runs its cards' actions.                                                                                                                                                       |
| `src/ui/lobby.jsx`, `lobby-words.js`                                                         | The lobby's screen (seats under Us and Them, PLAY or READY, the seat, menu and options cards); its words and seat rules.                                                                                                                                     |
| `src/ui/watching.js`                                                                         | `WatchCard`: an observer's card between matches, in place of the lobby (docs/OBSERVER.md).                                                                                                                                                                   |
| `src/ui/watch-view.js`                                                                       | `WatchView` (WIDE VIEW or THROWER'S VIEW, MENU's View, V) and `CamBar` (the hint, RESET VIEW) for anyone watching.                                                                                                                                           |
| `src/render/freecam.js`                                                                      | The free camera's orbit and its limits (pure, docs/OBSERVER.md).                                                                                                                                                                                             |
| `src/render/scenes.js` and its looks                                                         | The `Stage` and the scene styles (`beach.js`, `night.js`, `neon.js`, `minnesota.js`, `tournament.js`, `mono.js`; the day is world.js), the things round a pitch (`scenery.js`), the rings and puffs (`impacts.js`), the spin (`spinAmount`). docs/SCENES.md. |
| `src/game/neighbours.js`, `src/engine/neighbours-worker.js`, `src/engine/neighbours-host.js` | The Tournament's live neighbours: the page's half (when, the clock, the model, `playRecording`, the people, the turn) and the worker running a second engine (docs/SCENES.md "The Tournament's live neighbours").                                            |
| `src/game/rulings.js`                                                                        | The flag after a throw, with a Kid match's rulings in their own words.                                                                                                                                                                                       |
| `src/game/free-camera.js`                                                                    | `FreeCamera`: the mouse, fingers, wheel and keys that move the free camera (docs/OBSERVER.md).                                                                                                                                                               |
| `src/net/pitch.js`                                                                           | `Pitch`: the shared pitch's controller: joins the pitch, runs the lobby, drives the Game through the seam, aim casts, hollers.                                                                                                                               |
| `src/net/lobby.js`, `seats.js`, `sync.js`                                                    | Thin wrappers over kubb-engine's `pitch.*` rules; cached seat/actor reads keep these calls out of the render loop (docs/MULTIPLAYER.md).                                                                                                                     |
| `src/net/pitch-client.js`, `src/net/aim.js`                                                  | The pitch server's client (`backend/pitch-server/PROTOCOL.md`) and the aim on the wire (docs/MULTIPLAYER.md).                                                                                                                                                |
| `src/net/api.js`                                                                             | `apiCall`: the HTTPS api (`backend/api/API.md`) that replays, shares, reports and records go through.                                                                                                                                                        |
| `src/game/stand-pad.js`                                                                      | STAND: where the thrower stands, the plate's map to the ground and back and its words (pure), and `StandPad`, its DOM and pointer ("Standing", below).                                                                                                       |
| `src/ui/settings.js`                                                                         | The device's settings rows (Your name, Throw, Sound, Throw control, Throw side), shared by MENU and the `/settings/` page ("Settings", below).                                                                                                               |
| `src/ui/menu.js`                                                                             | `Menu`: the grid (SETTINGS, which opens the device's rows from `src/ui/settings.js`, SCORE SHEET, HOW TO THROW, FEEDBACK), Raising, View when watching, Scene in practice, then back, resign, home ("Match flow").                                           |
| `src/ui/scene-tiles.js`                                                                      | The Scene as picture tiles (in three labelled rows, or three by three), the scene picker over the screen, and the scene plate (the solo card, the lobby, practice's MENU, Playing now).                                                                      |
| `src/ui/report.js`, `src/net/report.js`                                                      | The report card, and what a report carries and how it is sent (below, and `backend/api/API.md`).                                                                                                                                                             |
| `src/ui/sheet.js`                                                                            | The score sheet card (below).                                                                                                                                                                                                                                |
| `src/net/record.js`                                                                          | What a solo or watch match's record carries and how it is sent (`POST /api/game`).                                                                                                                                                                           |
| `src/replay/player.js`, `src/replay/fetch.js`                                                | The replay player (`ReplayPlayer`, `startReplay`) and `fetchReplay`, a pitch's kept replay by its code (below).                                                                                                                                              |
| `src/ui/howto.js`                                                                            | The HOW TO THROW overlay over the game's own throw display.                                                                                                                                                                                                  |
| `src/ui/dom.js`                                                                              | `h()` and `button()`.                                                                                                                                                                                                                                        |
| `src/ui/preact/bridge.js`                                                                    | Preact beside the `h()` cards: `mount`, `element`, `DomNode` ("Preact", below).                                                                                                                                                                              |
| `src/ui/tag-line.jsx`, `src/ui/tag-line.js`                                                  | The tag line with COPY, a Preact component, and `tagLine()`, its door for the `h()` cards.                                                                                                                                                                   |
| `public/game.css`                                                                            | The game pages' styles, linked by `src/site/pages.mjs` after the site's.                                                                                                                                                                                     |
| `tests/game/`                                                                                | Among them `layout.test.mjs` (pure), `client.test.mjs` and `multiplayer.test.mjs` (Playwright); `browser.mjs` is their helper.                                                                                                                               |

## Preact

New UI is written in Preact (Jamie, 2026-12-14: "now with tabs and more complex UI I
think it is time to adopt Preact for the web interface"), as components in `.jsx` files
with the automatic runtime: no `import { h }`, `class` not `className`, `onClick` for a
listener. The cards, sheets and rows already built with `h()` (`src/ui/dom.js`) stay as
they are until a piece is rewritten; the two live side by side through
`src/ui/preact/bridge.js`:

- `mount(Component, props, parent)` renders a component into an element of its own and
  returns `unmount`. Preact owns that parent's children: give it an empty one.
- `element(Component, props)` builds the component's one root element now, for `h()`
  code that wants a node to append (`{ el, update(props), unmount() }`). The root must be
  one element whose tag never changes.
- `<DomNode node={el} />` puts an `h()`-built element inside a component, in a host
  element of its own.

Shared state is a signal (`@preact/signals`): the module that owns it exports `signal()`s,
components read `.value`, and `h()` code sets `.value` and follows a change with
`effect()`. Given as a child or a prop (`{words}`, not `{words.value}`), a signal changes
that text or attribute alone, a microtask or two later, without drawing the component
again. The first piece written this way is the tag line (`src/ui/tag-line.jsx`; its `h()`
door is `tagLine()` in `src/ui/tag-line.js`), with the same element, classes and words as
before.

JSX has one setting, `JSX` in `tools/jsx.mjs`: `tools/build.mjs` bundles with it, and the
tests run under `node --import ./tools/jsx-register.mjs`, which turns a `.jsx` module into
JavaScript with esbuild as Node loads it (`tools/check.mjs` passes it; add it to run one
test by hand). A component is tested in node like the `h()` cards, in the stand-in DOM
(`tests/ui/fake-dom.mjs`, which has the node calls Preact makes):
`tests/ui/preact.test.mjs` holds the bridge and the tag line. Import the modules before
`fakeDom()`, as every such test does. What render, layout effects and the bridge do is
there at once and a signal's change a microtask or two later; a `useEffect` waits for the
next frame (35 ms in node), so a test that reads one waits for it.

## The multiplayer seam

A `Game` knows nothing of networks. It is told who may act in this browser, reports every
action taken here, and plays actions taken elsewhere.

```js
const game = new Game({ engine, canvas, ui, sound, cards, seat, onAction });
```

- **`seat`** `{ sides: ["A"], cpu: true }`: the sides this browser plays and whether it runs
  the computer's side, passed to `engine.setControl`. An optional `seat.mayAct(need)`
  overrides the engine's `need.local`. `game.setSeat(seat)` changes it mid-match.
- **`onAction(action, snapshotText, hash)`**: called after every action applied here (a
  throw, the computer's throw when `cpu` is true, a raise, a punishment kubb, a resignation),
  with the engine's snapshot and hash after it, for the pitch to commit.
- **`game.applyRemote(action, trust?)`**: an action taken elsewhere. Applied with
  `engine.apply` and played back here; queued while a throw is still playing back. With
  `trust` `{ from, ctx }` on an engine that has it (1.5.0) it goes through
  `engine.applyFrom` with the live check instead: who sent it, and a person's throw held
  to the dial, before anything changes. Returns the engine's result (`{ ok: false,
refused?, why }` on a refused action, nothing changed).
- **The blind throw to go** (engine 1.5.0, a pitch match started with `togoBlind`): a
  release that `frame` answers with `held` is sealed here (`game.sealHeld`: `togoSeal`
  with a 16-byte salt from `crypto.getRandomValues`), its commitment reported by
  `onAction`, its reveal kept with the match (`game.blindKept`) and reported once every
  person's side has committed (`game.blindStep`, after the need is entered); a
  commitment the match no longer holds (made again from the pitch's log) is reported
  again. `game.forgetBlind()` at a new match. docs/MULTIPLAYER.md "Checked move by
  move".
- **`game.showRemoteAim(state)`**: someone else's aim (their `aimState()`), shown for 1.5 s
  while it is their throw.
- **`game.remoteFeed`** (optional): a function the game calls every frame while it is not
  this browser's turn; what it returns (an aim state, or nothing) is drawn with
  `showRemoteAim`. The pitch hands it the aim buffer's picture, 100 ms behind and between
  samples (docs/MULTIPLAYER.md "Being there").
- **`game.onRelease`** (optional): called with the aim as it stood the frame before this
  browser's throw went, before `onAction`; the pitch sends it as the release's frame.
- **`game.adopt(snapshotText)`**: take a match snapshot through the engine's strict door
  (`restoreChecked`: `names: "check"`, and on 1.5 `strict: true`). On engine 1.5 a
  shared pitch hands it only the snapshot of a match it made again from the pitch's log
  (`rebuild`), never the head it was offered; on an older engine, the head as before.
- **`game.aimState()`**: this browser's aim, for the pitch to send while aiming.
- **`game.whoActs(need)`** and **`cards.who(need)`** (optional): `{ text, mine }`, who acts
  for this need. The HUD's status pill shows the text (marigold when it is this browser's),
  and the engine's cards name them; a card for someone else's turn has a WATCH button and
  closes itself after 2.5 s.

A computer player in a team (engine 0.17, docs/MULTIPLAYER.md "Computer players") is the
computer's throw like a computer side's: `need.cpu`, thrown in the browser whose seat has
`cpu: true` (the host's) and reported by `onAction`; `seat.mayAct` never gives it to a
person. The hand-off cue adds "Bold Birch throws first · computer · Pro" when the turn
opens with one (`handoffCpu`, from `card.handoff.throwerCpu`).

Solo is only this seam with no network: `seat = { sides: ["A"], cpu: true }`, the local
player owns team A and this browser runs the computer as B (`src/main.js` `startSolo`).
A shared pitch is the same seam with the pitch server behind it: `src/net/pitch.js` joins
the pitch, builds the seat from the match's teams, sends what `onAction` gives it and
calls the three methods as actions, states and casts arrive. On engine 1.5 every action
another member sent goes through `applyFrom` with its sender and the host, a head is
verified against the match rebuilt from the log, and a refusal is "out of step": one
calm card, the last good state, nothing more sent (`src/ui/out-of-step.js`, its words
the iPhone app's too). docs/MULTIPLAYER.md has the rules ("Checked move by move").

## The loop

One requestAnimationFrame loop (`Game.start`, `stop`, `destroy`). The canvas fills the
window at `devicePixelRatio` (capped at 3), is measured every frame so a resize or an
orientation change is picked up at once, and the safe-area insets come in through CSS
variables. The loop skips frames while the page is hidden and resets its clock when it
comes back; `dt` is capped at 1/20 s. An unattended game (`game.unattended`, the
computer against itself) keeps going while hidden: requestAnimationFrame stops there, so
a one-second timer steps it in 1/20 s steps over the time since (up to 90 s a step:
browsers slow a hidden tab's timers to once a minute after a few minutes), drawing
nothing and skipping each throw's playback.

Phases (`game.phase`): `aim` (a throw is wanted: this browser's, or the computer's shown
as WATCH), `play` (a recording playing back), `raise`, `punish`, `lift` (a raise being
watched: "Match flow"), `over`. Actions from elsewhere wait behind `play` and `lift`: a
shared pitch's own queue is held through both (`Pitch.drain`).

In the Tournament scene each tick also posts the match clock to the neighbours' worker
(`Game.sceneryTick`): stopped under a card, in a hidden tab and while a replay is paused,
never waited on, and plays the other pitches' sounds that are due
(`Game.neighbourSounds`; docs/SCENES.md "The Tournament's live neighbours").

## The throw

**The timed backswing since web 3.1.2** (Jamie, 2026-12-14: the ring swings down on its
own, a tap in the stripes is the power, a tap on the solid mark the release, one motion on
one bar; "Just build it for everyone"). THROW starts it: a press on the bar (a mouse), a
tap on the THROW button (the hint in the throw tray or the rail, below) or Space. The ring then drops on its own (`timed.js beginDescent`, `descentBack`): at one
even speed, `descent` 90°/s, from 6 o'clock through the stripes to `maxBack` 175°, about
1.9 s after THROW (web 3.1.5; Jamie, 2026-12-14: "It should go one even speed"). Web 3.1.10
ran it at the forward sweep's 400°/s; a tap's timing error is then four times the
backswing error and the stripes could not be hit (Jamie: "way too fast"), so 3.1.14 is back
on 90°/s. Where an untapped
swing is let down ("TOO LATE"). The next tap is POWER (`powerTap`): its depth is
the backswing, exactly what a pull to that depth was, and the forward swing starts from it
at the throw's tempo (400°/s; Easy's slower, below). POWER reads the active engine's
`dial.deadDeg` (currently 30°). A shallower tap shows TOO EARLY before RELEASE.
RELEASE uses the tap time for feedback and accepts through 180°. When the engine
supplies `dial.timedStopMax`, `timedSamples` caps the emitted stroke at that last
safe tick so a legal tap cannot round onto a sky penalty. Older engines keep the
original samples (`tests/game/timed-power.test.mjs`).
The shared pull fixtures keep their historical `minBack`. Space is pressed three
times, and so is the button.
After a let-down (TOO LATE or TOO EARLY) THROW waits half a second (`timedTune.rearm`,
`timedRearmed`; web 3.1.28) so a fumbled swing's next tap is not a second swing at once;
nothing is lost, the throw is still to come.

**The THROW button since web 3.1.15** (Jamie, 2026-12-14: "It is really annoying that you
cannot tap throw to throw on mobile. I do not like the swipe down to start a throw at
all. I think the throw button should do it"). The hint (`look-parts.jsx LookHint`, the
throw tray's pill upright, the rail's over ARC and TILT on a phone on its side and on a
computer) is a button while this player's own throw waits or runs (`act`, `hud.js
updateLook`): a press on it is THROW, then POWER, then RELEASE at the press's own time
(`Game.throwButton`), its words saying which. On touch the bar, hidden while aiming,
comes up at its home (`L.dial`: over the tray at the Throw side's edge upright, in the
rail above the button on its side), so the finger on the button never covers the ring or
the bands; a tap anywhere on the pitch is still POWER and RELEASE too. The swipe down
that was THROW on touch is gone, and with it the bar summoned beside the finger: every
press on the pitch aims, a tap places the circle and a drag nudges it, the target's ring
included. A press on the controls' own ground (the bar under a tall pitch, the rail beside
a wide one) that misses THROW, ARC and TILT/SPIN does nothing (`Game.onControlsGround`,
web 3.1.18), so a near miss of THROW never moves the circle. With a mouse the button is one more way beside the bar (and its throw zone)
and Space. On touch the idle ghost's three taps press the button in (`nudgeShown.press`, its
`ghost-press` class) and draw no fingertip (`drawThrowGhost`'s `finger: false`), since the
button stands over the canvas.

The words on the bar are one each (Jamie, 2026-12-14: labels of one or two words, no
instruction sentences): THROW, POWER, RELEASE, and TOO EARLY or TOO LATE; HOW TO THROW and the nudge's
ghost show the same three taps (`ghostAt`: throw, power, tap). Settings, One key is gone (a stored `oneKey` pref is not read): every throw is three presses. The pull's functions (`beginTimed`,
`trackTimed`, `startTimed`) stay in `timed.js` for the shared fixture the Apple and
Playdate tests read. The paragraphs below describe the pull this replaced where they speak
of pulling and letting go.

The descent's speed is the power's difficulty: a tap's timing error (the same spread the
release is measured with, 25 / 45 / 90 ms for pro, club and beginner) times the ring's
speed is the backswing error. The Gym check below (the engine's session, n 300 a cell,
`build/timed-power/probe.lua` in a kubb-engine checkout, git-ignored) compared the pull
(back error 3% of the distance) with constant descents of 60 to 240°/s; 90°/s keeps every
level's base and field rates inside docs/reference/PLAY.md while making power a skill of
its own, where a faster ring dropped beginners and clubs below it.

**Easy swings slower, Hard has smaller targets (web 3.1.17, engine 3.1.1).** Jamie,
2026-12-14: "the diff between easy and standard should be the speed of the throw with easy
slower. And then standard to hard should be the targets are smaller." `timedTune.sweep` and
`timedTune.descent` are by throw level: Easy 240 and 54°/s, Standard and Hard 400 and 90°/s
(`sweepFor`, `descentFor`). `beginDescent` keeps the level's descent on the stroke, so
`descentBack`, `descentTime`, `descentAt` and `timedLate` follow the stroke's own speed, and
the ghost (`ghostAt`'s `descent`, HOW TO THROW) shows the player's own tempo. Engine 3.1.1
gives Easy Standard's bars and gains (it had bars 2.5 times as wide); Hard keeps its narrower
release bar. A tap's timing error times the ring's speed is its error in degrees, so Easy at
0.6 of the speed is a hand 0.6 as loose on Standard's bars. The engine's meter probe
(`lua5.4 tools/meterprobe.lua --n 400 --ranges 4,6,8 --parts hand --meter standard --hands
2,1.4,1.2,1`, a lone field kubb felled at 4 / 6 / 8 m) puts a beginner's hand (x2) at 55 /
21 / 14% on Standard; at 0.7 of the speed (x1.4) 69 / 30 / 17%, at 0.6 (x1.2) 71 / 38 / 21%,
at 0.5 (x1) 76 / 50 / 26%, against PLAY.md's club row 72 / 48 / 27. 0.6 makes Easy clearly
easier (a beginner near club at 4 m, between beginner and club farther out) while the ring
still reaches 130° of backswing in about 2.4 s; 0.5 would match club everywhere but takes
3.9 s to the bottom. The probe scales the recorded pull's misses, an approximation of a
slower ring's; the timed-power probe above was not rerun. Settings' note says it in a line
(`THROW_NOTE`: "Easy swings slower. Hard has smaller targets."). A match on an older engine
(3.1.0 and before, kept for mixed pitches and replays) still has Easy's wide bars, so there
Easy is both wider and slower.

| Throw (engine 3.1.0, n 300)                            | Level    | Pull: hits | Timed: hits | Power off by (pull → timed) |
| ------------------------------------------------------ | -------- | ---------- | ----------- | --------------------------- |
| A lone field kubb at 4 m                               | Pro      | 91%        | 91%         | 1.1° → 2.3°                 |
|                                                        | Club     | 75%        | 75%         | 1.1° → 4.2°                 |
|                                                        | Beginner | 48%        | 44%         | 1.1° → 8.3°                 |
| A lone field kubb at 6 m                               | Pro      | 69%        | 69%         | 1.3° → 2.3°                 |
|                                                        | Club     | 48%        | 42%         | 1.5° → 4.4°                 |
|                                                        | Beginner | 24%        | 17%         | 1.4° → 8.3°                 |
| A base kubb at 8 m (PLAY.md: 39–48 / 19–27 / 7–13%)    | Pro      | 46%        | 46%         | 1.4° → 2.0°                 |
|                                                        | Club     | 25%        | 22%         | 1.6° → 4.1°                 |
|                                                        | Beginner | 16%        | 8%          | 1.5° → 7.7°                 |
| A group of three at 5 m (two or more down)             | Pro      | 92% (31%)  | 92% (32%)   | 1.2° → 2.2°                 |
|                                                        | Club     | 71% (22%)  | 70% (19%)   | 1.2° → 4.0°                 |
|                                                        | Beginner | 48% (14%)  | 38% (10%)   | 1.2° → 8.3°                 |
| The 3.1 close drive, six kubbs 1 m out (kubbs a throw) | Pro      | 5.3        | 5.2         | 0.5° → 2.4°                 |
|                                                        | Club     | 4.4        | 4.5         | 0.5° → 4.0°                 |
|                                                        | Beginner | 3.1        | 3.0         | 0.5° → 8.4°                 |
| The same, hit hard past the stripes                    | Pro      | 5.8        | 5.8         |                             |
|                                                        | Club     | 4.7        | 4.7         |                             |
|                                                        | Beginner | 3.2        | 3.3         |                             |

"Power off by" is the typical miss of the backswing from the plan's: the pull's was
3% of the distance, the timed tap's is its timing error at the ring's speed. A pro hits as
before; a club player loses a few points at 6 and 8 m; a beginner, whose tap is about
twice as loose, now finds power as hard as the release (about half their taps at 4 m and
most at 8 m fall outside the stripes), and drops to the low end of PLAY.md's base range.
The close drive does not change: at 1 m the bar is wide and a hard tap only adds pace.

**One throw since web 1.26.0** (the owner, 2026-12-03 and 12-04, after he and Tyler played
it: the timed release everywhere; Clock, Linear and Direct are gone from Settings). Pull
back for distance, let go to start the swing, tap to release: `src/game/timed.js` turns
the three into the engine's ordinary touch samples (`timedSamples`, at the throw level's
tempo since 3.1.17, above; one tempo of 400°/s for every level before it), so the
engine is unchanged and the live check believes it. The display is a light heads-up bar
on the linear meter's geometry (`src/render/throw-hud.js`, "Think more like a heads up
display, something that's kind of transparent and light that appears when you start
pulling down"): on touch it is hidden while aiming (`timedHidden`), comes up at its home
when the throw starts (since web 3.1.15 by the THROW button; before, a pull summoned it
beside the finger), and fades 1.2 to 1.6 s after the tap; with a mouse or keys it
stands at its edge. A tap on the pitch still aims. Keys: hold Space (or Enter) to pull,
let go to swing, press on the solid mark.
A stuck player (the nudge's trigger, `src/game/nudge.js`: a new device after 8 s, any after
30 s idle or two fumbles) is shown a ghost of the gesture on the display
(`drawThrowGhost`, `ghostAt`: THROW, POWER in the stripes, RELEASE on the solid mark,
the THROW button pressing in on touch and a fingertip on the ring with a mouse; a still picture
under reduced motion), drawing only, until the next press.
Standing has no control on touch: two fingers dragged on the pitch walk the stance
(sideways along the line, up forward, `twoFingers`, `standBy`), and a sideways wheel or
trackpad scroll walks it along the line; A/D and W/S still step. STAND's plate is hidden
while the timed throw is on (`noStand`). Settings, Throw side moves the bar to either
edge. Since web 1.26.1 the clock's, the linear meter's and Direct's own drawing and
strokes are gone from the code (the dial's drag and its feed, the touch pendulum trial,
Direct's gesture, the old nudge's ghost knob and the coach's stroke lines). What stays of
them is geometry: the layout still gives the bar its box where the screen has the room
and the clock's box where it has not, and the press order below still tells the pull
from the aim. The notes below on the meters' looks, words and strokes are their history.

All by Pointer Events with pointer capture; the canvas has `touch-action: none` and the
game page no text selection. A press is tried in this order: the bar's knob or the
clock's ring, the target's ring, the bar's body, the target circle (56 px round it on
touch, 30 px with a mouse), the thrower, then beside the clock's ring (touch) or the bar's
throw zone, and last a tap on the pitch. A press on the bar, its zone or beside the clock
is THROW; with the display hidden (touch) every one of them aims (`Game.down`), and THROW
is the button. The tray (ARC, TILT and STAND, "The tray" below) is DOM and comes before all of it;
a press outside it first closes an open plate. On a
wide canvas a finger grabs the bar's knob across its channel only, and the rest of its
body is throw zone (a tap aims, a drag pulls): `linearFirst` and `inLinearZone` in
`src/game/layout.js`, "What the old meters left" below.

- **The target**. Tap to centre on nearby wood. Drag the circle with a mouse, or
  drag anywhere on the pitch with a finger. A baton drag keeps the final marker
  coordinates on lift. Its lens looks down at 65° from the player's side.
  The view spans 45 cm at the aim point. A dashed line shows the approach
  from the stance. On 3.2 an amber ! marks a fallen kubb the last miss hit
  first if it still crosses the approach. It moves to the rim for a blocker
  outside the lens. Walk sideways or change ARC to try a different shot.
  Slow moves near standing wood ease down to 2 mm per pixel,
  fast moves travel 10 mm per pixel. The axes stay fixed from the press through
  lift. Inkasts retain the half-travel touch projection. Arrow keys still nudge.
- **Standing**: STAND in the plan, a drag on a picture of the line ("Standing", below).
  Or A/D and W/S, or STAND's arrow keys. There is no WALK.
- **The plan**: the ARC and TILT (a baton) or SPIN (a kubb) sliders and STAND, each a
  plate of the tray opened by a tap ("The tray" and "The plan's sliders", below), and ARC
  and TILT (SPIN) set by a slide on the plate itself ("A slide on the plate", below); R/F
  and Q/E step them without opening anything.
- **Side view** (the engine's plan view: the camera out over the shoulder, the planned arc
  dashed): shown while ARC's plate is open (SIDE VIEW is no longer a button: the 1.0
  design); held Shift peeks; dragging TILT shows it. Starting a throw turns it off (the
  press closes the plate).
- Space skips a playback.

**The plan's sliders** (2026-11-19, `src/game/plan-sliders.js`). Jamie: "I'd like to make
arc and tilt less buttons and more a slider with continuous movement. "Plan View" is also
a super weird label. Need a different word. ... It is all a hangover from us starting on
play date". The four step buttons were the Playdate's "hold B and press the d-pad"; they
are two sliders now, and PLAN VIEW is SIDE VIEW.

- **ARC** is vertical, up a higher arc, and continuous: the track is the engine's planned
  release on the clock, fed through `engine.setArc`. A higher release is a higher loft,
  and the header reads the loft (`ARC 32°`). The knob sits where `aim.plan.release` says,
  so the engine's clamp and a fresh plan move it.
- **The drive** (engine 0.16; the owner: "We need a way to throw low and hard into a
  group."). A baton's ARC runs from `aim.controls.arc.min`, the throw's floor, read every
  frame it is drawn (0 at a kubb a metre away, about 12 at 4 m, 15 from about 5 m; it
  moves with the circle and the stance), to 165, and `arc.knee` (15) is where the drive
  begins: under it the baton leaves the hand flat or going down, hard, and does not turn
  end over end. The track is two straight scales joined at the knee, the drive taking up
  to 30% of it at a floor of 0 and none once the floor is the knee (`valueAt`,
  `fractionOf`, `driveShare`), so a thumb can reach it; the part is tinted and named
  DRIVE where it is tall enough, the knee a heavy mark. A plan under the knee reads
  `DRIVE 3°` or `DRIVE −5°` on the plate and the slider, "Arc, 5 degrees down, drive" to a
  screen reader, its plate's picture a line falling into a kubb, and its caption "Low and
  hard, no flip." A thrown kubb's ARC starts at the
  knee and has no drive. Numbers in docs/SYSTEM.md "The drive".
- **TILT** (a baton) or **SPIN** (a kubb) is horizontal, 0 in the middle with a long heavy
  mark, to 20 degrees either way for a baton's tilt and 3 for a kubb's spin.
- **Any value** (engine 0.9 on; Jamie, 2026-11-20: "sliders, not step buttons"). The
  engine gives each slider's range in `aim.controls` (`{ min, max, value, default, tick,
step, unit, scope }` for `arc`, `tilt` and `spin`), and the slider takes any value in it:
  `setArc`, `setTilt {deg}` and `setSpin {spin}`. Its marks are drawn from `tick` (a small
  one at every tick, a full one at every `step`), and the value is free between them. The
  header reads whole degrees and a spin to a hundredth (`TILT 7R`, `SPIN 1.25L`).
  Only neutral reads `SPIN 0`. Smaller nonzero settings read `SPIN <0.01L` or
  `SPIN <0.01R`, spoken as “Spin less than 0.01 left” or “Spin less than 0.01 right”.
  An arrow key moves one tick. PageUp and PageDown, R/F and Q/E move a step.
- **On 0.8 and 0.7** (no longer carried since 2026-11-21; a match played or replayed on its own engine) there is no
  `aim.controls`: TILT and SPIN settle on the engine's steps, 5 degrees and 1, through
  `stepSide(target - current)`, the knob easing onto the nearest when let go, as before.
- **Spin is kept for the turn** (engine 0.9): the spin a kubb was thrown with is where the
  same side's next kubb starts (`aim.plan.spin`, `controls.spin.value`; in practice, throw
  to throw). The slider shows the kept value when the next kubb comes up, and nothing on
  the page resets it.
- **Read it while you drag.** Each slider is a plate in the game's look (paper, ink rim,
  hard shadow, the linear meter's wooden knob) with its value on a wooden header above
  the track, and its marks in a lane beside the slot: above it for TILT, on ARC's inner
  side (toward the screen's centre, away from the thumb). The finger is under the knob,
  never on the words or the marks. The whole body takes the press (at least 44 px across
  the drag): a press anywhere jumps the knob there and keeps dragging. `role="slider"`
  with `aria-valuemin/max/now` and `aria-valuetext`; the arrow keys step it while it has
  the focus.
- **Dragging shows the arc.** While a slider is held, and `tune.slidePeek` (0.5 s) after,
  the engine is fed `plan` (the side view), so the player sees what the change did without
  a second button; ARC's open plate shows it the whole time it is open.
- **The slider says what it does** (a tester, 2026-11-19: "I can't tell what tilt does at
  all", and nothing said how arc and tilt affect the toss; Jamie: "Have the UI show it not
  a separate how to page"). While a slider is held, and through the peek after, one line
  above the plan says what it does, in the iPhone's words set in the HUD's capitals:
  ARC "Higher drops steeper. Lower drives harder." (a kubb's "Higher drops steeper.
  Lower skids in.", and a drive's "Low and hard, no flip."; terse since web 3.1.21), TILT "Tilt leans the baton
  to steer it through a group.", SPIN "Spin keeps a drilled kubb steady in the air."
  (`plan-sliders.js` `CAPTIONS`, `Hud.showCaption`). It sits above the plan's block (and
  above the linear meter's prompt tab), where the finger on the slider is not, below the
  far half where the targets are. While TILT is held a small baton beside the words leans
  by the plan's tilt (`leanOf`, 5 degrees a step, against a dashed upright): the web draws
  no baton in the thrower's hand while aiming, so this is where the lean shows.
- **Once a frame.** A drag only records where the finger is (`Game.planSlide`); `aimFrame`
  sends the latest place to the engine once a frame (`applySlide`), before its `frame`
  call. `setArc` replans and refits the camera at once (`throw.setArc` calls `replan`), so
  the dashed arc and the dial's release band follow the drag; it does not set `planDirty`,
  and needs not.
- **Online**, the aim is cast on its own clock, 15 a second at most and only when it
  changed (`src/net/aim.js`): a drag that changes the aim every frame sends no more than
  walking or dragging the circle does, under the pitch server's 16 a second.
- **Where.** In the tray ("The tray", below): each slider is the inside of its plate,
  shown while the plate is open. ARC's lane of marks is toward the screen's centre.
- B still peeks as Shift does (the Playdate's B button) but is not documented on the
  page.

**A slide on the plate** (web 3.1.16; the owner, 2026-12-14: "I'd like to be able to change
spin, angle, arc without multiple taps. Just slide on it to change angle or spin and same
with arc?"). ARC's and TILT's (SPIN's) plates in the tray take a slide as well as a tap
(`src/game/tray.js` `bindSlide`): one stroke, no tap to open or close.

- A press on the plate that moves `SLIDE_SLOP` (8 px) along the control's own way, up or
  down for ARC, across for TILT and SPIN, is a slide: the plate opens, and from there the
  knob moves as far as the finger does on the open plate's track (`slideAlong`,
  `slideTo`), from where it was, never jumping to the finger; letting go closes the plate
  again if the slide opened it (a plate already open stays open). The open plate stands
  above or beside the finger, so its header (`ARC 42°`, `TILT 9R`) and the caption read
  while it moves, and the side view shows while held and the peek after, as a drag on the
  open slider does.
- The value is continuous: the engine takes any value in `aim.controls` (`setArc`,
  `setTilt {deg}`, `setSpin {spin}`; `throw.setTilt`, `throw.setSpin` in
  `vendor/engine/session/throw.lua` clamp and keep fractions), so the slide does not snap
  to the marks. Only a match on an engine with no `controls` settles TILT and SPIN on
  their steps, as before.
- It is the control's own hold (`PlanSlider` `grab`, `glide`, `letGo`), so the game sees
  what a drag on the open slider sends (`Game.planSlide`, once a frame). The press stays on
  the plate's band by pointer capture, with `touch-action: none` there: a slide never aims,
  pulls or throws on the pitch behind it. A slide the other way (down on TILT) is neither
  a slide nor a tap: nothing changes and nothing opens.
- A tap (a press that moved less than the slop) opens and closes the plate as before.
- Two small arrows on the closed plate's edges, ARC's at its top and foot, TILT's and
  SPIN's at its sides, show which way it slides (taught on the control, no words). STAND
  takes no slide (it is hidden with the timed throw).
- Browser test: `tests/game/tray-slide-client.test.mjs` (a finger in portrait and
  landscape, the mouse on a desktop).

**Standing** (Jamie, 2026-11-19: "Can you audit the control surface from a broader level
that would catch these type of odd engagements. It is all a hangover from us starting on
play date"). WALK, the Playdate's held A, was a toggle that made the next drag on the
pitch a joystick for the thrower: the same press meant something else depending on a
button pressed before it. The pitch could not take a direct drag instead: in the
thrower's view the camera stands behind the thrower, whose spot projects below the
screen's bottom edge (about 180 px below a phone's, far more on a desktop). So STAND
(`src/game/stand-pad.js`) is a plate in the tray, at least 44 px tall open: the throwing line
seen from above, the ground behind it the rules allow (light), the advantage line dashed
when there is one, and a ring where the thrower stands.

- A press anywhere on it puts the ring under the finger and the thrower there; a drag
  follows by position, not speed. The plate spans the line's width (`halfWidth` either
  way), from `backMax` behind it to `tune.front` (0.6 m) in front of the forward limit
  (the advantage line for a baton, the line for a kubb). `groundAt` and `fractionOf` map
  both ways. The span is frozen at the press, so the plate does not slide under the
  finger as the stance moves.
- Once a frame (`applyStand`, after `applySlide`) the latest place goes to the engine's
  `setStance`, which clamps it to the line's ends, `backMax` and the forward limit, as its
  walk keys are. JS does not clamp. Nothing is thrown and the target circle stays.
- While held, and `tune.standPeek` (1 s) after, the caption above the plan says where and
  what: "1.2 M LEFT, 0.5 M BACK. Stand on your line or behind it." (or "... or
  up to the advantage line."). The aria-label carries the same words. STAND is the tray's
  third plate: closed, the line from above with the ring; open, this plate.
- With the focus, the arrow keys step it `tune.keyStep` (0.25 m). A/D/W/S still walk as
  the engine's keys do. The pitch's presses (a tap aims, a drag moves the circle, the
  linear zone's stroke) never walk.
- The pitch's own "stance" press (on the thrower where it is drawn) is still in the press
  order, and only matters in a view where the thrower is on screen.

**What the old meters left** (Clock, Linear and Direct were the player's choice until web
1.26.0; their drawing and strokes went in 1.26.1, and their history is in git). Still in
use:

- **The bar's box** is the linear meter's: 47% of a tall screen (`linearH` 0.47, between
  `linearHMin` 390 and `linearHMax` 450 px), its foot where the thumb is; on a wide canvas
  the whole safe height at its edge, from `tune.linearTopWide` (10 px) under the safe top
  to 7 px over the safe bottom, at most 450. Where the track would be shorter than
  `minTravel` (320 px upright) or `wideMinTravel` (210 px wide, lower than the iPhone's 260
  so a 6.1-inch phone's Safari with its bars showing keeps it) the layout's `meter` is
  `"clock"`, and the display uses the clock's box. Since web 3.1.8 the box is always the
  linear one: on a tall screen its foot stands on the throw tray, on a wide one it is the
  rail's middle (`--look-r` and `--look-l` for `game.css`).
- **The marks**: the power band striped, the release band solid, both end-marked; the
  overpowered zone cross-hatched, starting at `overDeg` (150) or past the power band,
  whichever is further back (`overFrom`), as the engine's overpower cost counts from the
  band's far edge. The throw's distance sits on an inverted tab ("1.5 M" to the tenth
  under 5 m, "8 M" beyond; `metresWords`). A watched turn shows the display faded with a
  WATCH tab on the thrower's team colour.
- **The throw zone and the press order**: below `tune.zoneFrom` (0.6 of a tall canvas's
  height), or the meter's half with a finger on a wide canvas, a press is the pull; a
  release within `tapSlop` (10 px) is a tap and aims. Beside the clock's box a touch counts
  out to 2.1 radii (`touchReach`).
- **A press on the target's ring always aims** (web 1.5.2; the owner, 2026-11-27): the ring
  as drawn, 10 px round its line and never under 44 px across (`src/game/target-ring.js`,
  the iPhone's `TargetRing`), before the bar's body and zone; only the knob comes first.
  Upright, while the ring's centre is in the throw zone, the zone narrows to the meter's
  half of the width (`zoneNarrows`), so a drag on the other half moves the aim. From
  web 1.42.0 to 3.1.14 a finger's pull mostly down from the ring was the throw on a
  touchscreen; since 3.1.15 THROW is the button and every press on the ring aims.
- **Throw side**: Settings, Throw side (the `meterSide` pref, right by default) puts the bar
  at either edge, mirrored (`linearGeometry(rect, side)`); on a wide canvas the clock's box
  goes lower left, and a box that reaches the header row on the left moves the rail in
  beside it.

**The match screens** (web 3.1.8, the new look's boards MReady, MLength, MLine, MHit,
MEmotes, MMenu, MSetup, MEnd, WPower, WRelease and WEnd, with the shared parts GScore and
GTray). `layout.js` `layoutFor` has every place, `hud.js` draws the parts, `game.css`
"the look" styles them; docs/SYSTEM.md "Match screens" has the numbers.

- **The score strip** (GScore; `hud.js` `updateStrip`, `.hud-rail > .strip`) takes the
  old header's place at the top left: your face, your name and your side's kubbs
  standing as pips, "vs", the other side's the same way round, then MENU as a round
  button beside it. Under it the status label is one ink pill (whose turn, the baton
  count: "Ole · Turn 1 · Baton 1 of 2", THROW TO GO). Pips are the kubbs standing in a
  side's half, five places at least (`pipsFor`), in the team's colour. A side of several
  says Us and Them; a bot is "<Level> Bot" from the match's lineup (`Game.lineupBot`), a
  signed-in player their profile's name and face, a guest the generated name. The old
  rail's counts (`rail-n-A`, `rail-n-B`) stay for screen readers and the stand-ins.
- **The throw tray** (GTray; a tall screen): 80 px over the safe bottom (`L.bar`), with
  no ground of its own since web 3.1.30 (the pitch runs on under it), with ARC and TILT (SPIN for a kubb) as two small plates (58 by 48, the word
  over the value), the hint, and the emote button (56, round). The plates stand at the end
  away from the throw's bar and the emote button at the other (mirrored with Throw side,
  Left). The bar's home stands on the tray.
- **The rail** (a wide screen, a phone on its side too): 280 px at the throw's edge
  (236 on a phone), top to bottom (`L.rail`): the steps at its top, the bar in the middle,
  and at its foot the hint over ARC, TILT and the emote button. The minimap stands at the
  pitch's top left, the strip beside it (under it in a window too narrow beside the
  rail for both), the verdict in the strip's row, or at the
  pitch's foot where the rail leaves that row too narrow (a phone on its side). There
  the corner's plates (practice, the watch view) stand under the strip at its left and
  SKIP under its right end (`layout.js` `cornerRow`, `skipPlace`); SKIP goes under the
  corner's plates wherever they would meet. The world is framed
  in the room the rail leaves (`layout.js` `railFit`, the view's `fit` beside the rail;
  the pitch camera fits that width too, `roomW`), so nothing to aim at or pick is ever
  under the rail. The rail has no ground of its own since web 3.1.30: the sky and grass
  run on to the edge under it, and each control carries its own dark plate.
- **The hint** (`hintFor`): one or two words for what to do now, THROW, POWER or RELEASE
  from the throw's own state (`Game.throwStep`, the timed backswing's stroke: its descent
  is POWER, its sweep RELEASE), TOO LATE or TOO EARLY after a stroke that missed
  (`Game.throwWord`, timed.js `timedWords`), NEXT BATON (NEXT KUBB) while the last
  throw's verdict shows, WATCH on the other side's turn and SEND ONE with the emote picker
  open. Gold for POWER and RELEASE. The bar keeps only the distance beside its knob.
  Since web 3.1.15 it is the THROW button while this player's own throw waits or runs
  (`act`; "The throw", above): a press on it is THROW, POWER or RELEASE, whatever word
  it shows. Otherwise (WATCH, SEND ONE, the flight) it is words only and a press falls
  through to the pitch.
- **The steps** (`.look-steps`): THROW, POWER and RELEASE as three numbered chips, done
  ticked and the one now in gold; a column under the strip on a tall screen, two rows at
  the rail's top on a wide one, left out on a wide screen under 480 px tall (a phone on
  its side: the hint says the same).
- **Emotes** stay anytime (web 3.0.28) and dim to 0.35 while POWER or RELEASE runs; the
  board hid them while aiming, which is Jamie's call to make.
- **An open plate** grows from its plate in the tray up to the strip's foot (ARC 86 wide
  by 256, 300 on a wide screen; TILT, SPIN and STAND 200 wide, 240 on a wide screen), or,
  from the rail, beside it over the pitch, under the minimap where they meet. ARC open is
  the side view. Its band, Escape, a press outside or another plate closes it; the keys
  are as before. The held slider's caption stands above the open plate, or beside it
  toward the middle, never on the bar or the minimap (`hud.js` `showCaption`; "the plan
  keeps clear" holds it in every layout).
- **Cards**: the set-up (the Backyard, `backyard.js`), MENU (`menu.js`: BACK TO THE
  PITCH first, then Settings, Score sheet, How to throw and Feedback as plain rows,
  Raising and View, RESIGN and HOME quiet) and the end card (`end-card.js`: the result as
  a pop title, the winners' faces beside how it ended, the chips this match paid with the
  balance, the badge levels, PLAY AGAIN across, REPLAY and SHARE under it, HOME last since web
  3.1.25) are lk cards over the pitch, 420 to 440 px wide.
- **Moments** (web 3.1.25, `src/ui/motion.js`; Jamie, 2026-12-15: "add some animation and
  impact to certain game events"): a chips balance counts to its new value
  (`src/ui/look/count-up.jsx` `CountUp`: the end card from before the match to after, the
  top bar and the Locker); the end card's chips row and badge levels pop in, the
  levels one after another; a purchase in the Shop flies chips off the price while the
  top bar's balance counts down (the one balance on the page: the Shop's head has none
  since web 3.1.26), says Yours!, then flies the emote to the way back to the Locker,
  where it is marked NEW. Under Reduce Motion the numbers are simply the new ones and
  nothing moves.
- **Today's five kubbs fall** (web 3.1.29, `src/ui/chips.js` `kubbsToFall`, `KUBBS_FALL`;
  Jamie, 2026-12-15): the device keeps `{ until, paid }`, the day's count it last showed
  (prefs `chipsKubbsSeen`, `today.until` from account/chips). When the Locker shows the
  five, each match paid since then tips its kubb over, once, in the order paid (the n-th
  match paid is kubb `of - n`; a new day counts from none): 400 ms standing, then 650 ms
  to fall (rocks back 7 degrees, tips right on its corner, bounces 9 degrees, lies down
  and greys), 250 ms between two. The falls wait until the five are on the screen, and
  the count is kept only then (`onSeen`), so one not scrolled to falls next time. The
  end card does not show the five. Reduce Motion: simply down.
- **The king topples** (web 3.1.29, `src/game/king-moment.js` `KING_MOMENT`; Jamie,
  2026-12-15): when a playback reaches a king burst not taken back (not the throw to go),
  for everyone who sees the throw, replays too: the canvas shakes 320 ms through six
  small offsets (6 px at most, grown 3% so no edge shows; the controls stay still), KING!
  stands over the pitch for 1 s (a flag in the display face, 56 to 112 px, popping in
  over 140 ms, fading over the last 200), and a device with `navigator.vibrate` buzzes
  35 ms, 50 off, 25 ms (the iPhone's two king pulses at 0 and 85 ms) while Haptics is on
  (Settings' "Haptics" row, shown only where the device can vibrate; prefs `haptics`).
  Reduce Motion: no shake, KING! simply shows for the second.

The iPhone's caption strip beside HOLLER has no web counterpart. On
a short screen only the newest holler shows.

**The nudge** (2026-11-19). Jamie: "A couple of users have had a lot of confusion on how
to throw. It would be awesome if we see the user not making progress on a throw to
animate a nudge in the screen on what to do. Have the UI show it not a separate how to
page." `src/game/nudge.js` is the trigger (every number in its `tune`); since web 1.26.0
what it shows is the ghost of the one throw on the display (`drawThrowGhost`, `ghostAt`
in `src/render/throw-hud.js`: a fingertip pulls to the stripes, lets go and taps on the
solid mark; a still picture under reduced motion). `Game.nudgeFor` and `drawGhostOn` are
the hooks.

- **When.** Only while it is this player's own throw: the aim, `mayAct()`, no card or
  menu, no pointer down, no pull or swing held, the engine's dial idle, no plan view;
  never watching, in the wide view, a replay or the embed. Its waits count only that
  time. A device with fewer than `learnedAt` (3) throws (the `throwsMade` pref, capped at 9) is nudged after `wait` (8 s) without a pull; a learned one after `fumbles` (2) taps
  in a row that made no throw, `fumbleDelay` (0.8 s) after the last, or after `idle`
  (30 s) with no input of any kind. A throw clears the fumbles. Whether a tap threw is
  the engine's answer on the frame after it (`nudgeEnd`).
- **Stops** at once (a `fadeOut` of 0.15 s) when a pull begins.
- **Drawing only.** The ghost is never fed to the engine, sent or recorded.
- **Tests.** `tests/game/nudge.test.mjs` (the trigger) and
  `tests/game/nudge-client.test.mjs` (Playwright). They shorten the waits through
  `window.__kubb.game.nudge.tune`, which exists only on test hosts; `game.nudgeFreeze`
  holds the ghost at a time and `game.nudgeState()` reads it.

**The coach chip.** It once followed the clock's and the linear meter's stroke (PULL BACK
TO THE STRIPES, a SLOW flick's lead); since web 1.26.0 the one throw teaches on its own
display, and the chip carries only the king in the line. `src/game/coach.js` (`withKing`,
`stageOf`; tested in `tests/game/coach.test.mjs`); `Hud.showCoach` places it over the
bar's tab from its inner edge (over the clock's box where the screen has no room for the
bar), never on the king, and it takes no presses.

**The king in the line** (web 1.25.0, engine 1.13.0; its docs/SESSION.md "The king out of
the line" and docs/CLIENTS.md "1.13.0"). The iPhone QA of 2026-12-02 found a first-time
player who only swung with the aim offered losing on the second baton of the match, "KING
TOO EARLY: GAME OVER". Engine 1.13 offers a person a line clear of the king and says when
the line as aimed is not: `aim.kingInLine`, true while the line from the stance to the
circle passes within the king's reach on its way to a field kubb (and from the start of a
turn whose offered aim could not avoid it, `need.setup.kingInLine`, which the aim already
carries). While it is true the coach's chip shows **The king is in the way** (the
chip's capitals: THE KING IS IN THE WAY), and it goes on the
frame the aim or the stance moves off the line (`withKing` in `src/game/coach.js`). The
chip keeps off the king and the target's ring together (`Game.coachAvoid`, web 3.1.8:
the bar's home on the throw tray brought the words up to where the ring can be).

- **Who and when.** This player's own aim only (the plan showing), a Kid match too, over
  the nudge's ghost; never while watching (the computer's throw, the Thrower's View,
  someone else's throw on a shared pitch), never in the wide view. The chip has the words
  alone. While a slider's caption is up (walking STAND is how the king comes into the
  line and goes out of it) the words stay, alone: the one exception to one voice at a time.
- **Where.** The coach's place, but never on the king: the king is on the line, which an
  upright screen draws straight up the middle over the clock's prompt, so where the chip
  would meet the king as drawn (`Game.pieceBox`) it goes under it if that still clears the
  prompt, else beside it on the side with more room (wrapping to fit, never onto the linear
  meter), else over it. Placed again only when the king moves on the screen. No animation,
  so reduced motion needs nothing of its own. No setting.
- **The stance.** A stance not set may now stand off the target's axis (engine
  `throw.autoStance`). The page draws the stance, the STAND plate, the minimap and the
  camera from `aim.thrower` and the engine's camera, so none of it changed.
- Tested in `tests/game/coach.test.mjs`, `tests/engine/king-line.test.mjs` (the scripted
  new player on Park and the Court, two turns a side: the king never falls early, no offered
  line through it; the field on and off) and `tests/game/king-line-client.test.mjs`.

## Framing

On a landscape screen the renderer's scale rule holds. A tall canvas (a phone upright)
would show the 400 x 240 frame as a thin band, so the client passes its own mapping as
`view.fit` (docs/RENDER.md): `worldFit` zooms to 1.3 times the width fit, places the far
baseline at 41% of the height (its frame y read from each throw's aim camera,
`Game.farFrameY`; 33% of a fixed frame y until web 0.17.0, which left the far kubbs at
30% and under the verdict), and pans across (eased) to keep the target circle in sight;
the pan holds while the circle is dragged. The raise and punishment scenes use
`stillFit`, the whole width (the raise zoomed 1.8 on its kubb). Every un-projection goes
through the same `view.fit`, so a finger lands where it points (tested in
`layout.test.mjs`).

On a short wide canvas (a phone on its side, 460 px high or less) the raise and
punishment panel is a bar along the bottom (see "Match flow"), and the scenes keep the
renderer's rule: on the phones measured the near baseline is already clear of it. The
rule `stillFit` holds is that the punishment scene's near baseline (`punishNearY()`,
frame y 164.0: the camera looks straight down the pitch, so the whole baseline is level)
sits at least `tune.stillClear` (8 px) above the bar's top, taken as `tune.stillBar`
(80 px: the bar's two-line height, 71 px, with its 8 px off the safe area) above the
safe area's bottom inset. Where the renderer's rule would bring the baseline lower, as on
a 640 x 300 window, the scene is lifted by just the difference at the same scale and
nothing else moves. The raise needs no lift: its kubb, both numbers and a drag along it
sit near frame y 91, far above the bar. Taller canvases and tall screens are unchanged.

The raise and punishment cameras are the client's own (`src/game/scenes.js`): across the
lying kubb from the defender's side, and high over the defender's baseline. Since web
0.17.0 the raise camera stands twice as far off (2.3 m back, 2.1 m up), so twice the
ground shows round the kubb: its numbers in docs/SYSTEM.md "The raise view".

### The whole pitch

The thrower's view shows the whole pitch, in every mode, on a computer and a tablet (a
trial behind `?view=pitch` from the owner's word of 2026-12-04, "on a computer, you should
probably see the whole pitch"; the default since web 1.39.0, his word the same day). **A
phone opens on the engine's aim camera**, as the iPhone app does (web 1.41.2, the owner's
pick of 2026-12-04 after a match played in Safari on an iPhone against the app: on a
393 x 659 window the whole pitch drew the far kubbs a few px tall and the two players saw
different games). A phone is a touchscreen whose screen's short side is under 500 CSS px
(`phoneScreen`, `isPhone` in `pitch-view.js`), read from the screen so a turned phone or
Safari's bars change nothing; an iPad keeps the whole pitch. `?view=off` keeps the
engine's aim camera on this device (the `view` pref `"off"`), `?view=pitch` the whole
pitch, a phone too (`"whole"`; the trial's old `"pitch"` counts as no choice), and
`?view=auto` goes back to the device's default. The engine's aim camera is the Playdate's
long lens on the target half: the near pitch, the horizon and the Tournament's other
pitches are off the screen, and a tap cannot aim at what is not shown. Here
the thrower's own aim and throws are drawn through the page's camera,
`src/game/pitch-view.js`: level, behind the middle of the thrower's baseline, its eyes,
lens and principal point fitted to the canvas so the whole pitch, the far kubbs' tops and
a band of land and sky beyond are in view, the pitch taking at least 60% of the height
under the header. A wide canvas gets about a person's eyes (about 6 m back and 3 m up on
a laptop), a tall one a crane's. It depends on the canvas alone, so it never moves while
a player aims, stands or throws, and `view.fit` is the renderer's rule (no `worldFit`
zoom or pan). Everything that maps a finger to the ground goes through the same camera
(`Game.aimCameraShown`), so a tap on any part of the pitch aims there. The other side's
throws (the engine's watch cameras, the TV director by default, or its end camera), the
raise and punishment scenes and the wide view keep their own cameras: a match cuts from
the whole pitch to the director's angles when the other side steps up and back when this
player's turn comes. While ARC or TILT is open the pitch camera swings out to the engine's side view
(its shoulder camera) and back over the same 0.4 s, so the side view is kept. Drawing only: the engine, the aim and every hash are the same. The
land to the horizon holds about three times the grass tufts, so tufts under 3 px are
left out in this view (`tune.tuftMin`). Tests: `tests/game/pitch-view.test.mjs` (every
canvas shape), `tests/game/pitch-view-client.test.mjs` (a click on a far corner aims
there, a throw plays through the camera).

## The wide view

Watching the computer is seen from one fixed place by default (Jamie, 2026-11-16: "It'd be
fun to actually do more with the camera on the web version because we could zoom out. We
have a lot more screen. We could see a lot more."): the whole pitch, both baselines, the
six stakes, the king and every kubb, with each throw watched from there, from the
thrower's end through the flight to what falls, and no aim, follow or impact cuts. It is
meant to be left running (Jamie: "Think more like Zen screensaver ... I'm just watching
some Kubb being played"), so the camera never moves.

- **Where it stands.** On a landscape window, a broadcast camera high on the sideline
  (6.5 m out, 7 m up), square to the middle of the pitch: the pitch's 8 m run across the
  window, Team A's baseline on the left and Team B's on the right, the same size, so
  neither team is nearer. On a tall window (box width under 1.05 times its height) it
  stands high behind Team A's baseline with the pitch running up the screen.
  The engine's `session/wide.lua` `wide.tune`.
- **Filling the window.** The client passes `engine.setWide(box)` the whole window as the
  400 x 240 frame's coordinates see it, less the HUD's margins (`layout.js` `wideBox`:
  70 px at the top for the rail, 132 on a tall window, 16 elsewhere). Lua fits the
  camera's lens and centre to that box so the pitch, a baton at the top of its flight
  (1.95 m) and the throwers' ground fill it. The frame stays only as the coordinate system:
  the ground, the rough, the pieces, the bursts and every un-projection go through the
  same camera and the same scale rule, so nothing is letterboxed. It is fitted again on
  every resize.
- **One view for both teams.** The session keeps Team B's throws in Team B's view frame
  (the pitch turned 180 degrees, core/frame). In the wide view the engine's `session/api.lua` passes
  every result through `wide.out`, which puts in the wide camera and un-turns the pieces,
  the aim, the minimap and the bursts' anchors into the world frame (Team A's) whenever
  the session's frame (`Session.frameSide`) or its last recording's (`Session.recSide`)
  is Team B's. JavaScript still never flips anything: it draws what Lua gives it. The
  thrower's arrow takes `facing = -1` for Team B there. Turning only the camera would show
  the same pitch, but the light and the rough are fixed in the drawn frame, so the shadows
  would swing round at every change of ends.
- **What shows.** The rail (who throws, `TURN n · BATON n OF n`, the counts), the result
  flag, SLOW MOTION, and the thrower's ring with its arrow. No dial, target circle, arc,
  minimap or advantage label: they are a thrower's tools. The bursts are drawn at 16% of
  the window's short side (30% in the thrower's view). The calm pacing and the hidden tab
  are unchanged.
- **Switching.** A button beside MENU names the other view (THROWER'S VIEW while the wide
  view shows, WIDE VIEW otherwise), MENU has View (Wide, Thrower's), and V toggles. The
  choice is remembered as the `watchView` pref; wide is the default. Players (solo,
  a side on a shared pitch, practice) always use the thrower's view and have no switch;
  a member watching a shared pitch's match has it.
- **Too small.** Where the smallest base kubb would stand under 2 CSS px for a watcher
  (`tune.observeMinPx`) or 6 otherwise (`tune.wideMinPx`), the thrower's view shows
  whatever is chosen and the button is hidden; it comes back when the window grows. Every
  wide view today has a watcher, so a phone held upright (about 4.5 px) now keeps it.
- **The free camera.** A watcher (watching the computer, a member with no side on a shared
  pitch, an observer, a replay outside the embed) may fly round in the wide view: drag,
  wheel, two fingers, the arrows, W A S D, + and -, with RESET VIEW to go back. It starts
  as the engine's wide camera, untouched. Its controls, limits and what it cannot do are
  docs/OBSERVER.md. Players never get it.

## Playback

`engine.showAt(t)` each frame with the engine's cameras. The bursts come from the
recording's `timeline.bursts` and are drawn at their anchors as they happen; the king's
burst inverts the screen. Each piece's first touch plays a knock: one of
`public/sounds/knock-1..9.wav`, a random take, never the last one and preferably not one
still sounding, at a rate of 1 +- 0.06, so knocks together overlap as different takes. The
king gets a short chord. Audio unlocks on the first pointer down; mute is remembered.
In the Tournament the other pitches are heard too, quiet and far (`Sound.distant`,
docs/SCENES.md).

After a throw the flag (1 DOWN, MISS, ...) and the verdict chips (power, release,
steadiness and side; only for this browser's throws) show, and the rest distance in
practice. An off-target verdict is the plain word (LONG, SHORT, SLOW, LOW, HIGH, SHAKY,
PULLED LEFT, PULLED RIGHT) in a `.chip.off`: inverted like the flag (ink with paper type),
larger and heavier, and ahead of the on-target chips (POWER ON, ARC ON, STEADY, STRAIGHT),
which keep the plain paper pill (`verdictChips` in `src/game/hud.js`). Tyler's report,
2026-11-16: a long throw's POWER LONG read just like POWER ON under a MISS, and three
throws he took for perfect had been judged long. The verdict never stops an aim (web
0.17.0): it takes no presses, goes at the first aim input (`Game.aimInput`), else 3.5 s
after the throw rests (`tune.flagFor`), and stands under the header upright or in the
header's row on a wide screen (at the pitch's foot on a phone on its side, web 3.1.8,
where the rail leaves the row no room), clear of the target, the tray, the minimap and the meter
(`layout.js` `verdictBox`; docs/SYSTEM.md "The verdict").

### Watching the other side throw

The other side's throws are watched through the engine's watch cameras (engine 1.13.2,
`setView`'s `watch`, its docs/SESSION.md "A view from one side"; the owner, 2026-12-04:
the end camera is "too far back", with "a wide angle ... that seems strange", and "we
should not be seeing first person through the computer ... let's do something that's
more visually interesting"). Since web 1.34.0 the director, `tv`, is the default (the
owner, 2026-12-04: "TV is great!"): each throw gets a shot list from three angles (`near`,
the player's end a step in with a 40 degree lens; `side`, a broadcast camera tracking
along the sideline; `target`, low behind the kubbs looking back at the thrower), and a
throw that strikes something cuts once, a moment before the strike, so the slow motion
plays on the second angle. `?cam=near`, `?cam=side` or `?cam=target` holds one angle on
this device, `?cam=off` keeps the end camera and `?cam=tv` goes back to the default (the
`cam` pref, null for the default). `Game.applySideView` passes it with the side and box,
and passes none under reduced motion (the held end camera, held-end.js, stays the calm
view; a change of the setting is followed). The camera comes in `showAt` with kind
`"watch"` and is drawn as any. The trial that came first (web PR 260) drew these from
`src/game/watch-cam.js`; the engine's are its numbers, and the file is gone.

### Sliced throws

From engine 1.7.0 (`slices` in its features; its docs/SESSION.md "Sliced throws" and
docs/CLIENTS.md "1.7.0", "1.7.0: sliced throws") a throw is computed a few milliseconds a
frame instead of whole at the release. On 1.7 that is required, not a choice: its faithful
pieces (a weighed tournament set, switched on by the pointer tune) cost two to five times
the old pieces' where pieces touch, so a throw computed whole stops the page for up to
about a second on a phone's browser (a hit into a pile). The page asks for slices on an
engine that lists `slices` and nowhere else: an engine from before 1.7.0, were one
carried again, is called exactly as before (docs/ENGINES.md says which engines the site
carries).

- **One budget**, `SLICE_MS` (4 ms) in `src/engine/index.js`, on the host's clock
  (`__kubbClock`, `performance.now`, set before the first call). `engine.sliceMs` is the
  same number; only a test lowers it.
- **The door** (`Engine.sliced`): `frame`, `apply`, `applyFrom`, `cpuPlay`, `rebuild` and
  `replayStep` take a `done`; with one, on an engine with `slices`, the call carries
  `slice: { budgetMs }`. An answer with `inFlight` is a job: `Game.tick` calls `advance`
  first thing each frame, and `done` gets the call's own answer, exactly the unsliced
  one, when it completes. A call the engine would refuse mid-flight (a snapshot, a hash,
  an action, an aim call) finishes the job first (`Engine.finish`), so nothing ever reads
  the match between two states; `new`, `restore` and `replayLoad` drop it with the
  session. `Engine.whenIdle(fn)` runs fn once no job is in flight.
- **Every throw the page computes in a drawn page is sliced:**
  - the release (`aimFrame`, the person's and the computer's, the throw to go's batons
    included): the playback starts at once from a pending recording
    (`startPlayback(null, ...)`), drawing `showAt(t)`'s pieces with `t` never past the
    answer's `computed` (past it the newest computed frame holds; `pending` keeps the last
    picture). On completion the recording fills in its knocks, bursts and length
    (`fillPlayback`; a knock already passed sounds once, a burst already passed starts
    then), and only then is the action emitted: tracked, hashed and sent
    (`releaseLanded`);
  - the blind throw to go's reveal and a baton to go applied again (`applyOwn`, `apply`
    with `slice`): only the last baton in computes the throws, when nobody is aiming;
  - every incoming action on a pitch (`applyFrom` with `slice`): while one is in flight
    the pitch's queue waits as it does behind a playback, and `Pitch.applied` judges it
    (the hash after it, a refusal) once it completes; an action that computes nothing
    (a raise, another side's baton to go while this side still aims) completes in its
    first slice, as before;
  - a pitch's rebuild (`rebuilding` holds the queue the same way), the computer's skipped
    turn (`cpuPlay`; the pitch stands still meanwhile), the computer's turn played out
    when a person resigns against it (`resignSteps`), and a replay's every step, NEXT
    THROW's included;
  - SKIP, Space, a practice press and a watcher catching up during a throw in flight
    skip it once its recording comes (`skipWanted`), still in slices; NEXT THROW in a
    replay goes on then (`nextWanted`); RESIGN goes in after the throw
    (`Engine.whenIdle`).
- **Computed whole, on purpose:** a hidden tab's quiet steps (`Game.hiddenStep`, watching
  the computer in a background tab: no frames to give, nothing drawn and nobody waiting,
  as the engine's docs/CLIENTS.md "1.7.0: sliced throws" item 6 says), and anything that
  must have the match whole now: `visibilitychange` to hidden and `pagehide` finish a job
  in flight (`Game.finishJob`), as do a switch of engine, a Game's `destroy` and the rare
  call that needs the match mid-flight (a feedback report's snapshot, a pitch's full
  state arriving). The server's checks (the reel function, `backend/reels/`) play
  replays whole: they draw nothing.
- **Tests**: `tests/engine/slices.test.mjs` (a match frame by frame sliced at 4 ms and
  one step a slice against unsliced, hash for hash, and the pieces drawn mid-flight
  against the finished throw's; applyFrom and rebuild sliced; an action mid-flight
  finishes the job first; 1.5 and 1.4 are never sent `slice`) and
  `tests/game/slices-client.test.mjs` (the page watching the computer: releases in
  flight, the picture never ahead of what is computed, the trail's hashes as the same
  actions give unsliced, a hidden tab completing a throw in flight).

## Match flow

- **The hand-off** (the 1.0 design's, said rather than asked since web 1.33.0; the
  owner, 2026-12-04: "too many of these confirmation style things you have to click on"):
  a status cue (`Cards.cue`), a short plate in the verdict's box with the pitch live and
  undimmed under it: the title ("Your turn" for this browser's own turn, else the name's:
  "Lucky Larch’s turn") and one line. Nothing to tap: taps and keys go to the throw, the
  first one takes the cue away at once, and otherwise it fades after 2.5 s. It is a
  status region for screen readers, and the keyboard goes to the meter's stand-in (not on
  a touchscreen whose keys have not been used, where the bar is hidden and the stand-in's
  focus ring drew an empty box at its home: web 1.41.2, `nextControl`). No
  turn number (the header says it), no map (the minimap is the map), no bases. The
  settle before a raise or punishment by hand, the pass inside a team ("Over to …") and
  the throw to go are the same cue. Cards that still ask for a tap in a match: HOW TO
  THROW on a first visit, MENU and its RESIGN, the winner card, and the notices for
  something gone wrong (a pitch out of step, an engine it cannot play). The line says what the thrower faces, from the session's need, in plain words
  (`handoffLine` in `src/ui/handoff-words.js`, the words in one table, `HANDOFF_LINES`):
  a turn of batons "Six batons. Two field kubbs to clear first." (the field kubbs standing
  in the other half, from the engine's hand-off card), "Six batons. Aim for the base
  kubbs." with none, "Six batons. Go for the king." when every base kubb of the other
  side is down; an inkast "Throw three kubbs into the other half."; a raise by hand "Stand
  your kubbs up."; and, which the design's list did not cover, punishment kubbs "Place one
  punishment kubb.". Counts are words up to ten. Someone else's turn on a shared pitch is
  the same cue.
- **The computer's turn** shows no card: the header, the meter faded with WATCH on the
  computer's colour.
- **Raising by hand**: the kubb lying, its two ends numbered on the pitch. Tap or click
  anywhere on the kubb (its drawn outline plus `tune.margin`, 24 px) and it stands on the
  nearer end; a tap within `tune.labelR` of a number takes that end. A drag that starts on
  the kubb tips it toward the end the finger moves to (`tiltItem`, the same pivot as the
  engine's `tipPose`), and that end's footprint and number light past half way; let go
  there and it stands, short of it nothing is sent. A refused end (`ok === false`) is
  never chosen: a tap or drag toward it lights the allowed end for `tune.hintMs`. END 1
  and END 2 are hidden until focused, for the keyboard and screen readers, and the canvas
  label names the ends while the raise is up. All send the same `raise` choice
  (`src/game/raise-touch.js`, pure; `Game.raisePick`, `Game.raiseDragTo`). AUTO is the
  engine's choice for this kubb. With more than one kubb still
  to raise the panel also has AUTO ALL: the rest of this turn's are stood on the engine's
  choice, one after another, each watched (below). REST OF GAME, on the panel by hand and beside
  BY HAND while AUTO ALL runs, does that for every kubb for the rest of the match (it was
  also MENU's Raising row until the settings restructure: raising is a match option, so
  the part-way choice is on the raise controls, not in the device's settings; the 1.0
  design put it back in MENU as Raising, By hand or Automatic). While it is
  automatic the panel only says so, with BY HAND to take it back. It is this player's
  choice, never sent or recorded apart from the raises themselves, never for the other
  team, held while a card or the menu is open, and given back to the player if the
  engine refuses a raise. It is not kept on the device: a match that always raises
  itself is the match's own Raising option (the solo card, the lobby), which never asks.
  `src/game/auto-raise.js` (pure, its 0.4 s in `tune`), `Game.autoRaiseTick`.
- **Watching a raise** (web 0.17.0; the owner, 2026-11-22: "When you hit auto to raise
  kubbs you should watch the computer raise them."): every raise that comes as a `raise`
  action with its need, and was not made by hand here, is shown on the raise view, each
  kubb tipped up onto its end with the hand's own tip, one after another, from the need's
  own poses: AUTO, AUTO ALL, REST OF GAME and MENU's Raising (`Game.raise(null, { watch
})`, `Game.raiseAuto`), a `raise` from another browser on a shared pitch
  (`applyRemote`) and a replay's log (`ReplayPlayer.step`). The action is applied and
  sent first, then the clip plays (`Game.showAction`, `startLifts`, `liftFrame`, phase
  `lift`), then the next view is entered: the actions and their order are what they
  were. 0.4 s before the first kubb, half a second a kubb, 4 s at most in all; actions
  arriving meanwhile wait (a shared pitch holds its queue through `lift`) and hurry it;
  a tap or a key skips to the end and stands the rest of the turn's at once; a hidden
  tab shows none; reduced motion stands each kubb without tipping, still one at a time.
  The kubbs the engine raises itself (a match raising automatically, the computer's
  raises, watching) and a punishment kubb it places are watched the same way since web
  0.19.0, from engine 0.16.0's `setup.settled` on the next throw need, in its order
  (`lift.js` `settledClips`, `Game.settledLifts`): each kubb's poses are the raiser's
  frame, drawn as given, and since web 0.21.0 (engine 0.17.0) each entry's own
  surroundings (`others`, `king`) round it, as the raise-by-hand view draws its need;
  after a restore there is none. `src/game/lift.js` (pure), numbers in
  docs/SYSTEM.md "Watching a raise".
- **Punishment**: drag or tap the kubb in the defender's half; the stakes and the king carry
  keep-out circles and a refused spot says why (TOO NEAR A STAKE); PLACE IT when allowed.
  Engine 1.8.1 supplies the final orientation in `entry.seat` and the absolute
  centre height in metres in `entry.restZ`. The tip starts relative to the local
  surface, then the clip settles at that world height. The wide view and either
  end use the frame supplied by the engine. Older carried engines supply only a
  quaternion, and their flat-pitch clips retain the original edge height.
- **The panel on a phone on its side** (a screen 460 px high or less): the raise and
  punishment panel is a bar across the bottom, 12 px in from the safe area's sides and 8
  px up from its bottom, at most 760 px wide and centred. The kicker sits on its first
  line and the words under it (one line, or two for raising by hand), the buttons in one
  row at the right (AUTO and AUTO ALL; BY HAND and REST OF GAME; PLACE IT), and a refused
  spot's reason beside the kicker, so the bar is 61 px tall, 71 px with two lines. It
  covers grass outside the pitch only: never the kubb being raised or its numbers, never
  the half a punishment kubb goes in (`stillFit` above). END 1 and END 2 join the row
  when the keyboard reaches them. On a shared pitch the bar shows only for the player
  who acts; the others see the status pill and no panel, as before.
- **The raise and punishment panel** keeps two slots in every state (the 1.0 design's one
  rule for it; nothing else about it changed): the automatic choices, plain, at the left
  (AUTO, AUTO ALL, REST OF GAME; BY HAND and REST OF GAME while it raises itself), and the
  one confirming action at the right (PLACE IT, go; raising by hand, END 1 and END 2, out
  of sight until focused). `slots` in `src/ui/cards.js`.
- **The end card** (web 3.0.4, the 3.0 polish's MatchEnd board: "one card in place of
  three"; `src/ui/end-card.js`, its words in `END_TEXT`, shown by `Cards.end`): one card at
  the foot of the pitch, which stays undimmed above it, and MENU stays above it. The head is
  the pitch's name (else its tag; a Quick Pitch "Quick Pitch · today only", a match
  against the computer "Backyard") with a quiet FOLLOW for a signed-in player on a pitch
  they do not follow (FOLLOWING once tapped). Then the result ("You win!", "Kai wins",
  "Team A wins"), one sentence of how ("You toppled the king on turn 9. Club Bot had 2
  kubbs left."), the two sides' faces and names with "vs", yours first (every face and
  name opens that player's profile, `/t/<TAG>`; a guest and a bot open nothing), the
  badge levels this game earned in one row once the facts are in (a guest sees one wood
  strip instead: "Sign in and games like this earn badges." with SIGN IN, which keeps
  the game: "Kept. This game is yours."), and the foot: SHARE and REPLAY quiet, PLAY
  AGAIN the go (on a pitch too, every player's: docs/MULTIPLAYER.md "The edges"; LOBBY
  quiet beside them for a player on a pitch; REPLAY leads for a browser that arrived after
  the end). HOME and SCORE SHEET are on MENU. SHARE on a match against the computer is the
  share card (src/ui/share.js), which makes the link; on a finished pitch "Share this
  match" (`openShareCard`): the game's link with COPY LINK and EMBED, BACK quiet. REPLAY on a match against the computer plays it here.
  Watching the computer, a replay's end and a shared match keep the older winner card
  (`Cards.winner`): NEXT MATCH, SCORE SHEET, STOP THE BOTS and HOME.
- **The menu** (the 1.0 design), from MENU, a word inside the header's plate: a two by two
  grid of plain buttons, SETTINGS, SCORE SHEET (a match), HOW TO THROW and FEEDBACK (with
  an api address); Raising (By hand, Automatic) in a match that raises by hand, for the
  side this browser plays: Automatic is the raise panel's REST OF GAME, By hand its BY
  HAND (`Game.setRaise`; `Game.matchRaising` says the match's option); View when
  watching, and on the practice pitch that pitch's own Scene (the practice
  menu was not drawn: its rows stay under the grid); BACK TO THE MATCH as the one go
  button (BACK TO THE PITCH in practice), RESIGN and HOME quiet, and the release label at
  its foot. RESIGN against the computer ends the match at once (web 1.5.2; the owner,
  2026-11-27, with the iPhone app's `PitchSession.endResignation`: "they should not have
  to watch the computer play out its turn"): the engine takes a resignation only on the
  side's own turn and holds it as `need.resignPending` until then, so `Game.endResignation`
  cuts whatever plays (the throw, a watched raise, the engine's raises, the verdict; no
  more knocks) and makes what stands between with no frames: the computer's throws as its
  skip makes them (`cpuPlay`), this side's raises by the engine's choice (AUTO's action)
  and a punishment kubb on the engine's own spot (the need's `cursor`), each action into
  the trail and the kept match with the hash after it, exactly the actions and hashes the
  resignation played out would give (`tests/game/resign-client.test.mjs`); then the winner
  card. A kept match reopened with its resignation waiting ends on its first frame, once
  a throw still being computed is in (web 3.1.22: cut in flight, its action was lost). It
  still waits at the throw to go (only a person throws their own baton; once it is out
  the match ends the same way), on a pitch and on an engine before 1.4
  (`Game.resignationWaits`). SETTINGS opens the device's settings as their own card in the menu's place
  (`settingsCard`), DONE at its bottom right (or Escape) back to the menu; Escape closes
  the menu. RULES left the menu with the design (the rules are on the site). A match's
  options are never in it.
- **Settings** (the owner's settings sheet, 2026-11-20: each setting lives where its
  scope says). Device settings are kept on the device and never asked per match: your
  name (prefs `name`, `src/game/player-name.js`; a generated name, "Names" below), the throw
  (`throw`), the throw's side (`meterSide`, shown as Throw side) and the sound (`muted`). They are one set of rows,
  `deviceRows` in `src/ui/settings.js`, shown by MENU's SETTINGS in every mode and as the
  `/settings/` page, linked as Settings on the web game's page (`prefsDevice` reads and
  writes the same prefs there). One column at every width (web 3.0.7, the 3.0
  polish's Settings and Profile boards; the wide two-column page is gone). A guest's
  Settings: "Settings", "Kept on this device. Game options are in each game's lobby.",
  "Your name for now"
  (the grey guest face, the name and SHUFFLE, which spins a new one from the engine's
  words; "A name we picked for you. Players see it on the pitch."; no word pickers), then
  "This device" and its rows: Sound, Hollers, Throw (its label over a full-width bar),
  Throw side. **Signed in with a profile** it is the same card without the
  name row (web 3.0.8: the profile and its Account rows are a page of their own on Pick
  a pitch, which undid web 1.81.0's "Settings is a section of your profile"). The foot is the version line at the left and DONE, a quiet word, at the
  right. Game settings (Computer level,
  scene, opening, raising, wind, throw to go, and online who can join; a scene brings its
  own surface, kubb set and sounds) live on the match options only: the solo card, the
  practice MENU (scene) and the lobby.
  Turn and throw settings (stand, spin; arc, tilt) live on the throw controls and the
  engine keeps their scope. The solo card and the lobby show your name as one row, You
  (`youRow` in `src/ui/settings.js`), with SETTINGS where a guest changes it: a pick in
  Settings is the device's name everywhere (`Game.setPlayerName`, heard through `Game.onPlayerName`; the pitch
  sends it to the room), and a pick in MENU shows in the card's row. The solo card no
  longer saves a name in `solo`, and its old `solo.name` is dropped unread.
- **Your name, signed in** (web 1.81.0; Jamie, 2026-12-10: the name picker "is only for
  anonymous players that do not have an account"). `src/game/profile.js` holds the
  signed-in player's profile name (the card's, typed or made): asked of the api once a
  page while accounts are on (`loadProfile`, never waited on by a match; on `/settings/`
  waited for at most 1.5 s so the page does not turn), and told again by the Account rows
  on every change (`accountSection`'s `onAccount`: signing in or out, a saved profile, a
  deleted account). With a profile, every place this page shows your own name shows the
  profile's, as plain text with "From your profile." and no CHANGE, word buttons or
  SHUFFLE: the solo card's and the welcome card's You row and the lobby's "You are"
  (`youRow`'s `profile`; the lobby and the welcome card take the name the pitch got from
  the card, `Pitch.cardName`), Settings (no name row) and the share card (below). A
  match against the computer is played under it (`playedName`: a made name always, a
  typed one when the newest engine's `names.typed` takes it, from engine 3.0.1; else the
  device's), and so it is recorded and shown in the badge moment under it. Changing it is
  the profile's EDIT. The device's generated name (`kubb:name`) is never changed by any of this:
  it is the guest's name and is there again on signing out.
- **Faces beside names** (web 1.85.0, Throwing Wood 3.0, while `socialOn("pitches")`).
  Wherever a player acts, a small picture stands before their name
  (`src/ui/art.js` `faceImg`): a signed-in member's card avatar, a bot's level avatar
  (`bot-beginner`, `bot-club`, `bot-pro`: renders of the engine's pieces in the level's
  scene and ring, tools/art/art.json `bots`, drawn by `npm run art` into
  `public/art/bots/`), or a guest's grey mark (the Park king, greyed). The places: the
  lobby's rows (the avatar replaces the "<Scene> king" words) and its Watching line, the
  watch card's, the welcome card's people, the header's name and the whose-turn line
  (`who(need).face`, `Pitch.actorFace`; not on your own turn's pill), hollers, the Crowd
  line, the moment row and the winner card (the winning side's). `Pitch.faceOf` reads
  the member's card, and a match keeps every player's from START (`takeFaces`, by
  `match.players` id), so one who drops keeps theirs to the winner card.
- **Account names on a pitch** (web 1.83.0; Jamie, 2026-12-10: "All account holders use
  their username"). A member with a card (PROTOCOL.md 3b) is shown by the card's name
  everywhere the pitch names them (`Pitch.cardNameOf`, in `shownNames`: the lobby, the
  player sheet, the welcome's people, the crowd, the turn lines, hollers), when the
  page's engine takes it (a made name, or `names.typed`), never by the classic stand-in
  their `me.name` may carry. START names each signed-in player by their card
  (`withCardNames`, kept by `checkedLineup`); a match on an engine before 3.0 still takes
  the stand-in (`lineupFor`). This page's own card follows Settings: a profile made,
  saved or signed out of while on a pitch asks for a fresh card and joins again with it
  (`Pitch.profileChanged`, from `onProfile`), and a card that comes after the join's
  short wait does the same (`Pitch.cardCame`); the lobby's and the welcome card's You row
  follow (`setProfile`). A pitch's link preview shows the host's typed name (pitch server
  30 sends it from the host's card) and a side of one's typed name when the match's start
  carries it, each held to the outline and the never-fine words
  (`backend/typed-shown.mjs`).
- **One level: the computer's** (the owner, 2026-11-21, with engine 0.13;
  `src/game/throw-level.js`). From engine 0.13 a level is the computer's standard only:
  every person throws on one meter, the bars going by the throw's distance (the engine's
  docs/notes/throw.md "The person's meter"), so nobody is asked for their own level. The
  device's stored level (prefs `level`) is still read and passed as before (practice's
  `level`, a player's `level` in a start, `setLevel` before each of a person's throws,
  `me.level` on a pitch), never reset: it changes nothing on 0.13 (the 0.9 engine where it
  counted is no longer carried). A device that never chose one throws at Club. The
  computer's level is a match option, Computer level (Beginner, Club, Pro; the web offers
  no Kid, "Kid matches" below): the solo
  card's row (prefs `solo.computer`, passed as `computer` and on the computer's player),
  and on a pitch the host's row (engine 0.9 on). A device's older choices move across
  once: the device level is the `level` pref, else the solo card's old Level, else Club;
  the solo card's old Level becomes its Computer level.
- **The scene, first** (docs/SCENES.md; engine 0.14). The engine owns the scenes and
  decides each one's surface and set, one unit since engine 1.10.0: Park (`day`), Beach
  (`beach`), Camping (`night`), Tournament (`tournament`, the USA set), Court (`court`,
  the `foam` mat), Snow (`snow`, the Minnesota set), Black & White (`bw`, grass), Techno
  (`neon`, the `grid` floor) and Mars (`mars`).
  Every options card is scene first and builds its rows from `pitch.optionRows({ scene
})` (`optionRows` in `src/net/lobby.js`): the Scene as picture tiles with the engine's
  names (`src/ui/scene-tiles.js`), no Surface or Kubbs row (no scene leaves a choice), then Computer level, Opening, Raising, Wind and Throw to go (`ROW_ORDER` in `src/ui/cards.js`:
  the engine's rows, the design's order). Throw to go is left out while the match would be a
  Kid match (`togoUsed`: the engine never throws for who goes first there, and its rows do
  not say so; in the lobby of a pitch on 1.13 whose document says Kid while a computer
  plays). Picking a scene takes its rows and defaults
  (`throughScene`). The Backyard lobby (prefs `solo`, watching the computer takes it; web
  1.91.0: the scene plate with CHANGE SCENE, which opens the scene sheet; "The game's home"),
  the card that makes a pitch
  (the grouped tiles, its first step; `src/ui/make-pitch.js`), the lobby (a scene plate
  every player sees, read only: the scene is the pitch's) and MENU on the practice pitch (prefs
  `practiceScene`; a change starts the practice again in it) all use it. Every
  `newMatch`, `newPractice` and `setOptions` names the scene, and the page draws what the
  view says (`scene`, `surface`, `set`); kept options go through the scene and may come
  back changed (`soloSaved`). The pitch behind the card or lobby is started again in the
  pick (`Game.showScene`); a match draws its view's `scene` through the `Stage`. `?scene=`
  sets it off a pitch. An id the page does not draw is Park.
- **Kid matches** (engine 0.15 to 1.13, the engine's docs/notes/kid-mode.md). Kid mode is
  gone from Throwing Wood (Jamie, 2026-12-09: "remove kid mode from throwing wood
  entirely"; engine 2.1.1 has none): the web offers Kid nowhere, no KID MODE on the home
  menu and no Kid on any Computer level row, and `?kid=1` is `?solo=1`
  (`src/game/kid-mode.js`: `withoutKid` takes Kid out of a 1.13 row, and a kept Kid level
  shows as Beginner, `levelShown`, on the solo card, watch and a new pitch). A match KID
  MODE kept unfinished on a device is let go without a word, never offered for RESUME
  (`kidStart`, its first snapshot's `opts.rules`).
  The App Store's iPhone app (2.0, engine 1.13) still plays Kid, and the web still plays
  with it: on a pitch on 1.13 whose 2.0 host chose Kid (docs/MULTIPLAYER.md "Kid
  matches") the engine does the rest (three base kubbs a side, the Kid line, the king
  stood back up, no punishment kubbs, a helicopter counts, the wide meter). The page draws
  the Kid line from `aim.kidY` and `minimap.kidY` (dots across the pitch and an orange cone
  at each end, `drawKidCones` in `src/render/world.js`; on the minimap the same dots and
  cones), the hand-off says "Kid match · throw from the cones" (the king shot: "Kid match ·
  the king from your line"; `handoffKid`), STAND's caption speaks of the Kid line, and the
  flag after a throw follows the ruling's codes (`flagFor` in `src/game/rulings.js`): OUT
  TWICE: PLACED (`placed`), and a counted helicopter shows what it knocked down
  (`helicopterCounts`). A king stood back up is the engine's own flag since 0.17.0, read
  as it comes: KING BACK UP, or the kubbs it felled ("1 DOWN"). A computer player in a Kid
  match is the Kid computer, and the lobby's seats read Kid (docs/MULTIPLAYER.md
  "Computer players"). Such a match counts only its start and end.
  The page waits at most 1.5 s for `/versions.json` after the engine has loaded; until it
  answers, and offline, a social switch reads as the device last saw it.
- **Ground impacts and the spin** (engine 0.14; `src/render/impacts.js`). The game asks
  the engine for ground impacts once per engine (`Engine.setImpacts`): Techno rings at
  each `timeline.impacts` entry when playback reaches its `t` (still, fading, with reduced
  motion; none nearer the camera than 2.2 m), Beach puffs sand and Minnesota sprays snow.
  A piece turning faster than the frames can show (a kubb's twist past 30 degrees a frame,
  fully past 50; end over end twice that) is drawn with four solid in-between poses under
  its own, faded (`spinAmount`, `Stage.observe`; world.js `drawSpin`): at full SPIN a
  kubb turns about 56 to 66 degrees a frame and a square section looks the same every
  quarter turn, so it seemed to stand or turn back. Slow motion turns less a frame and is
  drawn plain.
- **The header** (the 1.0 design; `hud.js`, `headerLine`, `headerName`): one plate at the
  top left. Over the name, in the label's capitals, "Turn 4 · baton 2 of 6" ("kubb 1 of 3"
  throwing kubbs in; a kubb rethrown counted in its own round, "rethrow 1 of 1", from the
  rail's `rethrow`, since engine 0.17.0), with what the thrower aims at when it is not
  the base kubbs ("· 2 field kubbs", "· at the king"), and "· computer · Pro" while a
  computer player throws (engine 0.17, `need.setup.thrower.cpu`); practice: "Batons · 5 base kubbs", "Kubbs · target 2.3
  m". The name in sentence case (the engine's rail says it in capitals; the header takes
  the team's and the thrower's names from the need). Then the kubbs standing in each half
  as two numbers on the team colours, A marigold and B violet (the need's `standing`,
  field and base kubbs together: the engine gives no base-only count), with the spoken
  label "Kubbs standing: Mighty Maple 5, Computer 5", and MENU as a word inside the plate
  (`hud.menuSlot`). Under a card that dims the pitch it is not shown (a status cue dims
  nothing). Its width is fixed for the layout
  (`layout.js` `headerBox`, `--rail-w`): a tall screen's safe width, a wide one's 40%
  (260 to 400 px); the minimap hangs under its right end, and the page's measured height
  (`--rail-h`, `railH`) moves both. Nothing of the aim's controls (the tray, SKIP, the
  coach, the caption, the meter) shows round a card that dims the pitch. The counts in words (`railCount`) are the engine's Playdate "BASE 5" made
  plain. Practice's tray is a joined pair, BATONS | KUBBS, the one in use pressed, then
  RESET, at the top right.

## The 1.0 system

The Throwing Wood 1.0 design (the owner's review of 2026-11-21) on the game's own
screens; docs/SYSTEM.md has its numbers and words in one place for the iPhone, which
matches them.

- **Tokens** (`public/style.css` and `public/game.css`; the canvas's `INK` in
  `src/render/palette.js`): ink `#16130f` (the canvas's `#17140f` went), paper, baton,
  wood for title bands only, muted for helper text, marigold the one go colour; a 3 px
  ink line, radius 6 on controls and 8 on cards, shadow 3 on controls and 5 on cards;
  chips 2 px with no shadow. A scene's skin keeps its own go colour (`--accent`) at 7:1.
- **Type**: Londrina Solid Black for titles (sentence case), buttons, prompts and flags
  (capitals), never a body sentence; Inter for the rest; row labels Inter bold 14
  capitals at 0.06em; nothing under 14 px in `#ui`.
- **Three buttons** (`button(label, fn, kind)` in `src/ui/dom.js`): go (`"go"`,
  marigold, last in its row), plain (`""`, paper) and quiet (`"quiet"`, underlined
  display capitals with the full 44 px target) for leaving: HOME, RESIGN, NOT NOW, JUST
  WATCH, WATCH INSTEAD, CLOSE.
- **The segmented bar** (`segBar` in `src/ui/seg.js`): every two to four way choice, one
  joined bar, the chosen part ink with paper type, the others white; a radio group that
  is one Tab stop, the arrow keys (and Home, End) moving the choice inside it; its focus
  ring round the whole bar and the part ringed inside.
- **Focus and touch**: a 3 px ink ring 2 px off every control; Escape closes an open card
  (the menu, Settings back to the menu, the share, sheet, embed and report cards, the
  how-to), and an open plate of the tray; every control 44 px tall, 48 on a touchscreen,
  the steppers and quiet links included, the tray's plates 58 by 48 (web 3.1.8).
- **The play screens** (stage 3; docs/SYSTEM.md "Play screens"): the tray ("The tray"
  under "The throw"), the minimap under the header's right end with Team A's kubbs
  circles and Team B's squares, the meter's striped and solid marks and the distance tab,
  the verdict (the off word first, inverted, 18 px, with an arrow: down for SHORT and
  LOW, up for LONG and HIGH, left and right for PULLED, a wavy line for SHAKY, a clock
  hand for SLOW; the on-target words small after it; said once to a screen reader, the
  off word first), SKIP a plain button of normal size, the hand-off and the computer's
  turn ("Match flow"), and the coach as one ink chip. Stand-ins over the canvas
  (`hud.js` `proxies`) give the keyboard and a screen reader the design's order: the
  header, the prompt and distance, the meter, the tray, the minimap as one image with a
  spoken summary.

## Names

No name is typed anywhere on the web (the owner, 2026-11-21; the engine's docs/NAMES.md,
section 10). Every player and team name is a generated one, made from the engine's word
lists through its `names.*` calls (the engine's docs/SESSION.md "Names"). A name is kept
and sent as its text. The one exception is 3.0's typed names, below, behind `social.typedNames`
(built dark, on since web 1.80.0, 2026-12-10).

- **The device's name** (`loadName` in `src/game/player-name.js`, prefs `name`). The
  first run rolls one: `names.roll` with a seed from the browser's own randomness
  (`crypto.getRandomValues`, `randomSeed` in `src/game/names.js`), kept at once. On every
  load the kept text is checked with `names.valid`: one that is not a generated player
  name (`ok`; a default such as "Player 1" is not one) is replaced by a rolled name and
  never shown. A once-generated name that lost a word for safety keeps the word still in
  its list (`names.roll` with both words as locks). `saveName` keeps only a generated
  name. The solo card's old `solo.name` is dropped unread.
- **Typed names** (3.0, Jamie, 2026-12-10; only while `socialOn("typedNames")`, off in
  `/versions.json` until the privacy words go up). A signed-in player may type the name
  on their card (the profile's card editor, `openCardEditor` in `src/ui/account.js`), and
  a lasting pitch's maker its name (the making card, `src/ui/make-pitch.js`; a Quick
  Pitch's name is always the scene's words). Both use one field, `typedNameField` in
  `src/ui/typed-name.js`, a plain field with no picker beside it (web 3.0.7, the
  SignIn and MakePitch boards; empty on a first profile and a new pitch); as it is typed, the engine's `names.typed` (`Names.typed`, engine
  3.0) says what is wrong with its shape in the api's own words (`TYPED_WORDS.why`,
  held equal to `backend/api/typed-names.mjs` by `tests/ui/typed-name.test.mjs`). The
  family-friendly check is the api's, on SAVE or MAKE THE PITCH (API.md "Typed names"): a
  `400 bad-name` carries `why`, up to three `suggestions` (shown as chips that fill the
  box) and `picker` (true: the api could not judge it; the field says so in the why's
  words: on the making card "Names cannot be checked right now. Leave it empty and the
  pitch goes by its tag."). `ApiError.body` keeps those fields; `makeError` passes them on.
  The device's name stays generated: a typed card name is the card's alone, never saved
  as the `name` pref. On a pitch the page sends the typed name only when `typedSafe`
  (`src/net/pitch-names.js`): the next match is on 3.0 and every other member carries
  3.0; otherwise `names.classic` sends `names.fallback`'s classic name (a typed player
  name maps to a fixed classic one), which a 2.1 or 1.13 check takes. The pitch server
  keeps a typed `me.name` only when it is the member's signed card's name, on a 3.0
  pitch (PROTOCOL.md "Typed names").
- **The name picker** (`namePicker` and `nameRow` in `src/ui/name-row.js`; web 1.54.0,
  the canvas's Names board, option A, Jamie, 2026-12-09: "Names nobody types"). Nobody
  types a name: it is words from the engine's lists, which are the safety policy. The
  picker (Settings' name row, MENU's SETTINGS, `/settings/`, and the profile): the name as
  it reads (the display face at 24 px); a button per word showing the word, with what it
  is over it ("Describing word", "Tree", "Team word"; a team's "The" is text), which opens
  a sheet of every word that slot can take with the other words as they are
  (`names.choices` with `whole`, so pairs on the never list are never offered), grouped by
  theme: Classic first, then each of `names.themes`' (the same words as `/names-words.json`,
  from this page's own engine, so it works offline; an engine without themes shows the
  classic words alone). Choosing a word leaves the others alone. Under the words "Or take
  one of these": four different whole names (`names.spin`, a whole new name each, never
  the one shown), and SHUFFLE THESE right under them, which changes only those four.
  Nothing to hold. The host's team names are the one other place a name is picked: the
  row is the name and CHANGE, which opens the picker over the card with CANCEL and SAVE.
  A guest's own name changes only in Settings (Jamie, 2026-12-10): on a pitch (the lobby's
  "You are", the welcome card's "You'll play as"; web 1.82.0), on the solo card and on the
  share card (web 1.86.1) it is plain text with SETTINGS and "Change your name in
  Settings.", no CHANGE (`youRow(key, { change: false, settings })`, `guestName`). The picker
  is a labelled group (`role="group"`, `aria-label` "Your name"); a word button says
  "Tree: Birch. Choose another"; a taken name is pressed among the four; a change is
  announced through an `aria-live` line ("Your name: Mighty Maple"); the sheet opens on the
  word shown, Escape and DONE close it, and focus goes back to the word. `data-test`:
  `<key>`, `<key>-text`, `<key>-word-<slot>`, `<key>-sheet`, `<key>-choice` (with
  `data-word`), `<key>-sheet-done`, `<key>-suggest-<i>`, `<key>-shuffle`; a row's
  `<key>-change`, `<key>-pick-card`, `<key>-pick-cancel`, `<key>-pick-save` (the picker
  inside is `<key>-pick`). SPIN, SURPRISE ME, HOLD, HELD, "Words from" and the steppers
  went in 1.54.0 (`src/ui/name-reels.js` is gone).
- **Fit.** The longest name in characters is not the widest, so every name from
  `names.all` (4,133 player and 6,530 team names in 0.13.3) is measured in the game's own
  fonts by `tests/game/names-fit-client.test.mjs`: the row's text (Londrina Solid 24 px)
  within `NAME_FIT.text` (200 px; the widest is "Sumac Lawnmowers", 189 px), which
  `.name-text` keeps as its least width; each word on its button (700 15px Inter, the
  widest "Lawnmowers", 98 px) within `NAME_FIT.word` (120 px) with its padding; the
  lobby's team title; and the header, whose name breaks between words, so each word must
  fit the narrowest header's name beside the two numbers and MENU (a phone held upright:
  104 px; the widest, "Lawnmowers", is 102 px in Londrina Solid at 20 px). The row spans the card's width under its label, so it has
  that room on a 390 px phone.
- **A team of several** plays under a team name the host picks in the lobby. When a side
  first has two players the host rolls one (`Pitch.rollTeamNames`) and writes it into
  the document's own top-level `teamNames` (`setTeamName` in `src/net/lobby.js`: the
  engine's reducers keep a key they do not know; it has no reducer for it yet). The host
  sees a name row under the side's heading ("Plays as"); everyone else sees the name.
  START puts it on the side (`opts.teams[side].name`, rolled then if missing). A side of
  one plays under its player's name (the engine's `matchOptions`).
- **Two members with one name** are told apart in the lobby only: the second shows
  "Mighty Maple II", the third "III" (`apartNames`, by the order the pitch lists members).
  Never by changing a name: the wire, the device and the match keep the name as it is.
- **The display check** (a client is not proof: docs/MULTIPLAYER.md "Names"). The web
  reads no snapshot's fields to judge names: the engine does (`names.check` and its
  strict doors, since 0.13.4; the engine's docs/SESSION.md "Names"). A name not passed
  is shown as the default for its place: "Player n" for a member (n their place on their
  side, as the engine's lineup numbers a player with no name; a watcher, their place on
  the pitch), "Team A" / "Team B" for a team.
  - **The lobby** (`Pitch.docNames`): `names.check({ document, members })` on every new
    document or members list; the members' names (`nameOf`, `lobbyNameOf`, the status
    pill, shouts, the watching card), the document's `teamNames` (`teamNameOf`) and the
    match header's players (`headerName`, the winner card's "who played") are shown
    only at the places it passes.
  - **A pitch's snapshot** (entering, joining part way, every resync, the sealed page,
    back from a replay): `Pitch.enterMatch` asks `names.check({ snap })` first, and
    every adopt goes through `Pitch.adoptSnap`, which is `Game.adopt` over
    `Engine.restoreChecked` (`restore` with `{ snap, names: "check" }`): a refusal
    (`NamesRefused`) changes nothing and the page shows "Cannot show this match" with
    "This match has a name the game did not make, so it cannot be shown." and HOME. The
    score sheet of a finished pitch match restores through the same door.
  - **A kept replay** (watch, the sealed page, the embed): `replayProblem` asks
    `names.check({ replay })` with the whole kept replay, and `Engine.replayLoad` always
    passes `names: "check"`, so a replay that skipped it is refused too.
  - The engine's refusals carry `from` (the raw path, which a forged snapshot can fill
    with its own text) and `place`; neither is shown to a player.
  - `names.valid` stays the check for a single name: the name row, the share card's
    starting name (`nameFromMatch`), the host's own lineup before START
    (`checkedLineup`). This browser's own snapshots (none kept on the web) would use the
    plain `restore`. Stored documents and replays are never rewritten.
- Watching the computer keeps its North and South: that match never leaves the device
  but as a private record.
- **Themed words and the 1.13 engine** (`src/net/pitch-names.js`; the engine's
  docs/NAMES.md "Older clients"). A name from the picker can hold a word 2.1 added, which
  the App Store's 2.0 iPhone (engine 1.13.10) cannot read: it refuses a match whose
  snapshot holds one and shows such a member as "Player n". So a pitch gets the name in
  classic words (`names.fallback` on the newest engine, `Names.classic`: the same name on
  every client) unless it is known to be all 2.1: open, the next match's engine 2.1 or
  newer (`roomEngine`), and every other member carrying 2.1 or newer (`carriedBy`). The
  join's `me.name` is always the classic name; each lobby pass (`lobbyEngine`, then
  `Pitch.sayName`) sends the name the pitch may take now, so a 2.0 iPhone arriving turns
  it back. A host starting a match on an engine before 2.1 puts every lineup name and
  team name in classic words (`classicLineup`), whatever a member last sent; a team name
  the host picks goes the same way (`setTeamName`). The device keeps its own name: only
  what is sent changes. A classic name is its own fallback, so a classic name sends
  as it is. `tests/net/pitch-names.test.mjs` checks each themed name's fallback
  against 1.13's own `names.valid`.

## Accounts

Throwing Wood 2.1's accounts (the plan's "Accounts"; Jamie, 2026-12-08), built dark and
on for everyone on the web since web 1.45.0 (Jamie, 2026-12-09), with /privacy/ ("If you
make an account") and /support/ saying what an account keeps. All of it shows only while
`socialOn("accounts")` (`src/net/social.js`), which is the site's
`/versions.json` `social.accounts` being exactly `true` (docs/VERSIONS.md). The page asks
for that file once at start (never in the embed); until it answers, and on any failure,
every social part is off. On 127.0.0.1 and localhost, `?social=accounts` (or
`?social=accounts,pitches`) turns parts on for a test. Accounts are optional: every mode
works as before without one.

- **The account's actions** (`accountModel` in `src/ui/account.js`, headless since web
  3.1.2; You and Settings draw it): the profile, badges and pitches on the You tab;
  Settings' Account section has "Signed in as <email>.", the Newsletter row (On, Off),
  DOWNLOAD MY DATA (the api's export as `throwing-wood-account.json`), SIGN OUT, SIGN OUT
  EVERYWHERE and Delete account. Signed out, the tabs' Sign in opens the sign-in sheet.
  With no profile yet You shows MAKE YOUR PROFILE. DELETE ACCOUNT and SIGN OUT EVERYWHERE ask first (`confirmSheet` in
  `src/ui/you.js`, the Confirms board): a title, what goes and what stays, CANCEL (quiet,
  the default) and the act (plain, never marigold). Delete: "Delete your account?",
  "Your name, profile, badges and pitches go for good.", "Games you played stay in the
  other players' logs under your tag, <tag>.", "This can't be undone.", DELETE ACCOUNT.
  Everywhere: "Sign out everywhere?", "Every phone and browser signed in as you signs
  out. Your games and badges stay.", SIGN OUT EVERYWHERE.
- **The sign-in sheet** (`openSignIn`, the SignIn board's steps 1 and 2): "Sign in", "We
  send a six-digit code to your email. No player ever sees your email.", Email, one
  unticked "Send me the newsletter" box, and Cloudflare Turnstile; NOT NOW and SEND CODE.
  Nothing about age is asked (Jamie, 2026-12-11). SEND CODE stays off until the address
  looks right and the check has passed
  (`canSend` in `src/net/account.js`). The Turnstile script (`src/net/turnstile.js`) is
  loaded only when the sheet opens, with the page's `config.turnstile`: the real site key
  in the deploy build, Cloudflare's always-pass test key in every other (`turnstileKey`
  in `src/site/site.mjs`). Then "Check your email", "We sent a code to <email>. Type it
  here, or tap the link in the email.", the six-digit code, "The code works for 15
  minutes." with "Send a new one" beside it, BACK and SIGN IN. A wrong code: "That code
  didn't work. Check the newest email." with "Send a new code" under it.
- **Your profile** (`openCardEditor`, the SignIn board's step 3; "profile", never "card",
  since web 1.52.0), after a first sign-in and from the profile's EDIT: "Your profile",
  "This is what other players see.", then Your name (while `socialOn("typedNames")` a
  field, empty on a first sign-in: "Your real name or a nickname. We check every name is
  kind.", the api's refusal "Pick another name. That one isn't kind." with its chips;
  with typed names off the name picker, `nameBuilder`, "Names" above), Your king (the
  28 avatars as round tiles in one row that scrolls sideways, `src/ui/king-picker.js`;
  "<Avatar>. 28 to pick from, swipe for more."; a card kept as a scene's id shows picked
  as that scene's king) and City (you can skip it) (web 1.65.0, API.md "city optional":
  the api's search, `/api/places`, with REMOVE); LATER and SAVE (PUT `account/card`),
  plain until an avatar is picked and the name passes. With no city, Pitches near me asks
  for the device's location. A saved card's generated name becomes the device's name
  too; a typed name stays the card's alone.
- **`/signin/`** (`src/ui/signin.js`): the mail's link is `/signin/#t=<token>`; the token
  leaves the address bar as soon as it is read, the page shows "Sign in as <email>?"
  (GET `account/link`), and SIGN IN (POST `account/verify`) sets the cookie and goes home,
  through the card editor on a first sign-in. With accounts off it says signing in is not
  open and asks the api nothing.

### Tags

Every player, lasting pitch and kept game has a tag (3.0, backend/api/API.md "Tags"):
`#` and 8 characters of `23456789ABCDEFGHJKMNPQRSTVWXYZ` (`#K7QM3RXT`). The api carries it
with its `#` and a page shows it as it comes; an address carries the 8 characters
(`src/net/tags.js`, which writes out the engine's `names.tagRules`).

- **The tag line** (`src/ui/tag-line.js`): small under a name, with COPY. On your
  profile in Settings (`account.tag`), the pitch's card (`pitch.tag`; a Quick Pitch has none), each line of THIS PITCH'S GAMES and
  the replay's bar (the replay answer's `tag`; never in an embed). The lobby shows a
  player's tag in their card's line and the pitch's in its head (web 3.1.4), without COPY.
- **`/t/<TAG>`** (`src/ui/tag-page.js`, served from `/tag/index.html` by the viewer
  request function, a game page on play.): GET `tag/<TAG>`, then the player (name,
  avatar, country, badges, the pitches they play on most), the pitch (its card, JOIN to
  `/p/<code>` only for an Open one; an Invite only pitch shows no code) or the game (who
  won, its players by name and tag, its pitch by name and tag, WATCH while the replay is
  kept, which plays it on the page over a Game made then). Nothing found is "Nothing has
  that tag." with Find by tag; a slow-down or a failure is one sentence.
- **Find by tag** (`src/ui/find-tag.js`): on the tag page; on the home the one field takes
  a tag (Pick a pitch, above). It takes the tag with or without `#`, in any case; a
  wrong one says so without asking the api.
- **Sharing a game** shares `https://play.throwingwood.com/t/<TAG>` when the game has a
  tag (THIS PITCH'S GAMES' SHARE, the replay's and winner card's link, a shared match's
  link card); else `/p/<code>#<n>` as before. `/p/` and `/e/` links keep working.

The account's calls (`accountApi`) go to the page's own `/api` with
`credentials: "same-origin"`, the only api calls that carry a cookie
(`__Host-tw_session`, HttpOnly, set by the api). The contract is backend/api/API.md
"Accounts". Turnstile's origin is in the site's CSP for scripts and frames, never in the
embed's or `/handoff/`'s (`src/site/csp.mjs`). `tests/net/social.test.mjs`,
`tests/net/account.test.mjs` and `tests/game/accounts-client.test.mjs` (a fake api and a
fake Turnstile, all on this machine) hold it.

## You, other players and the pitch card

Web 3.0.7 builds the 3.0 polish's Profile, Settings, SignIn, Identity (Player),
Badges, PitchCard, Confirms, MakePitch and YourPitches boards. The sheets share one
frame (`youSheet` in `src/ui/you.js`): a small kicker at the left ("Pitch", "Player"),
DONE (or BACK) at the right as a quiet word, the head, a body that scrolls, and a foot
with the one go button. The words are `YOU_TEXT` (`src/ui/you.js`), `ACCOUNT_TEXT`
(`src/ui/account.js`), `SETTINGS_TEXT` (`src/ui/settings.js`), `PITCH_CARD_TEXT`
(`src/ui/pitch-card.js`) and `MAKE_WORDS` (`src/ui/make-pitch.js`); tests pin them.

- **Your profile's top** (`profileTop`): "What players see" and EDIT, the avatar, the
  name, "<Avatar> · <city>" (the avatar's name, "Camping king"; the city's name and
  region when set, no country; nothing when not), the tag with COPY and SHARE at the
  right (SHARE shares `/t/<TAG>`, else copies it: "Your profile's link is copied.").
- **Badges** (`badgeShelf`): "Badges", "<n> of <all> · newest first", a row of the
  earned badges (at most 8, newest first), each opening the board on that badge, and ALL;
  none: "No badges yet. Win a game to earn your first one." The board (`openBadges`,
  `src/ui/badges-board.js`): "<n> of <all> badges · <m> of <all> levels", Next up, the
  All / Earned bar, the grid; a badge's sheet shows its levels with "Got it <day>" or
  "<count> of <goal>" and a marigold bar.
- **Pitches on your profile** (web 3.0.8; Jamie, 2026-12-11): "Pitches you play on most"
  and the count, 3 of `GET account/pitches` (`playedMost`: your games there most first,
  then the latest game), the name the row's width and "<n> games" at its right
  (`profileNote`), the line "Beach · made it · last game today", "Snow · yesterday" or
  "Park · following · Wednesday", then SEE ALL <n>, which opens Your
  pitches. None: "No pitches yet. Pitches you make and play on show here."
- **Your pitches** (`openYourPitches`, the YourPitches board): "Your pitches", "<n>
  pitches. The ones you made come first.", then Made by you, Played on and Following,
  each with its count; a pitch is in one group only (made beats played, played beats
  following). Each group shows 10, then SHOW <n> MORE. Lines: made, "<Scene> · Last game
  <day> · <Mode> · PIN" (or "No games yet"; "Fades in <n> days without a game" in ink
  within 14 days of fading; "Faded"); played, "<Scene> · You played <n> · <day>";
  following, "<Scene> · Last game <day>". Rows carry no buttons: a row opens the card.
- **Another player** (`openPlayer`, the Identity board's Player page), from their tag (GET
  `tag/<TAG>`): their face, name, "<Avatar> · <city>", "<n> games with you", the tag
  with COPY; their earned badges ("<n> · newest first", "No badges yet. Every game counts
  toward one."), opening the board on Earned with no progress; and "Plays on" (at most 3
  from the api, "<Scene> · made it · <n> games · you play here too"), each opening the
  pitch's card. Opened by a played-here row or the maker row on a pitch card, a face or name
  on a pitch's end card, the lobby's VIEW PROFILE (a member with a tag; one without still gets the card's sheet), and
  rows on the tag page. "Nobody has that tag." or "Couldn't load this player. Check the
  connection and try again." with TRY AGAIN.
- **The pitch card** (`openPitchCard`, the one way in for every caller: Pick a pitch, the
  lobby's head, Your pitches, profile rows, a Player page). It is a page of its own, full screen on a phone and a computer, with the
  board's head ("Pitch" and DONE) and its own history entry: the browser's back and DONE
  both return to what opened it (Pick a pitch at the same scroll and filter). Who played
  here (SEE ALL) is a page under it with BACK, its own history entry too. A picker or a
  confirm opened from it stands over it: one stacking order, page < sheet < confirm
  (`--layer-page`, `--layer-sheet`, `--layer-confirm` in `public/game.css`). From `GET pitch/<code>`
  (maker, you, on and players inside `pitch`) with `GET pitch/<code>/players?sort=games`
  and, signed in, `GET account/watch`. The head: the scene's picture (`src/ui/scene-picture.js`), the name (else
  the tag: a pitch known by its tag shows it once), "<Scene> · <Invite|Open|Nearby>" and
  a lock before PIN when it has one, the tag with COPY under a name and SHARE (none for a
  Quick Pitch), then "<n> games · last one <day> · <n> on now" ("you played <n>" in the
  second place on a pitch you did not make; "nobody on now"). Made by (not your own): the
  maker's face, name and "made it <when>", opening their page. Played here: the count,
  the top 4 (you as "You"), "<n> games" each, SEE ALL <n> to a page of all of them (Most
  games, Last played; 20 at a time, SHOW <n> MORE; "Made it" on the maker's row); none:
  "Nobody signed in has played here yet." No Played here on a Quick Pitch. **Following**
  (signed in only, Jamie, 2026-12-11: "you can only follow a pitch if you have an
  account"): "Following" / "Find it under Following." with UNFOLLOW, or "Follow this
  pitch" / "Find it under Following on Pick a pitch." with FOLLOW (PUT or DELETE
  `account/watch/<code>`; "You follow 50 pitches, the most there can be. Unfollow one
  first."). A guest sees neither and nothing in its place; your own pitch and a Quick
  Pitch have none. The owner's band, in wood: "You made this pitch", "Scene: <Scene>",
  "A new scene starts with the next game." with CHANGE SCENE (a pitch made with 3.0),
  "PIN <digits>" "Only you see it.", "Who can find it and the PIN were set when you made
  it. A pitch fades after 90 days without a game." and PULL UP STAKES, which asks first:
  "Pull up stakes at <name>?", "The pitch, its link and its tag stop working. Nobody can
  join or watch.", "The <n> games played here stay in each player's game log.", CANCEL
  and PULL UP STAKES. The foot: OPEN (the go button). Faded: "This pitch has faded.",
  "Nobody played here for 90 days." and, for its maker, OPEN AGAIN (`POST
pitch/<code>/open-again`).
- **Make a pitch** (the MakePitch board): "NEW PITCH", "Make your pitch", "Who can find it
  and the PIN are set for good. The scene can change later.", the nine scenes as one
  grid of flat pictures with names, "<Scene> · <Group>. <words>" under it, Name (you can
  skip it) ("Like Lakeside Lawn"; "Leave it empty and the pitch goes by its tag. We check
  every name is kind."), Who can find it (Invite, Open, Nearby, one size each, one line
  under the bar), the place for Nearby, PIN to get in (Off / On, then four boxes:
  "Anyone new needs the link and the PIN to play or watch, like a lock on the gate."),
  CANCEL and MAKE THE PITCH. A guest's card is the scene grid and START A QUICK PITCH,
  with SIGN IN for a lasting one.

## Finding a game

The house pitches, Playing now, pitches near me, a pitch's place and Watch a pitch, and
protocol revision 3 with the player's card, behind `socialOn("pitches")`: docs/MULTIPLAYER.md
"Finding a game". The home's part is Pick a pitch (`src/ui/pick-pitch.js`, "The game's
home" above), whose list is `GET /api/pitches/list`; the lobby's is `src/ui/pitch-place.js` (`Lobby.setFinding`); the calls and words
are `src/net/finding.js` (`FIND_WORDS`). The card token and the place and watch calls go to
the page's own `/api` with the sign-in cookie, as the account's do.

## Badges

Throwing Wood 2.1's badges (the plan's "Badges"; Jamie, 2026-12-08), built dark: shown only
while both `socialOn("badges")` and `socialOn("accounts")` are on (`?social=accounts,badges`
on this machine), and only for a match on an engine with badges (2.1 and later,
`engineHasBadges` in `src/game/badge-flow.js`). Never for a Kid match, a 1.13 match, a
replay or an observer.

- **The badge moment** (`src/ui/badge-moment.js`, `runBadgeMoment`): since web 3.0.4
  (the 3.0 polish's MatchEnd board) nothing stands over the end of a match: the end card
  shows at once and the levels this game earned fill its badge row when the facts are in
  (`badgesOnCard` in `src/game/badge-flow.js`); a tap on one opens it. Before, each
  player's card turned over in turn before the winner card. The game's header and controls hide under it as under a
  card. A local browser test not about badges plays without it (the `testMoment` pref,
  `tests/game/browser.mjs`). Each card is the Badges board's
  moment: NEW LEVEL (NEW LEVELS for more than one; BADGES on a guest's), the player's
  small king and name, the new level's coin at 120 px, "Double · Club", on your own card
  "Your 20th double. The bar starts again toward Pro." (a badge's words on anyone
  else's), the bar to the next level ("25 of 150 to Pro"), the match's other changes in
  the engine's words ("Triple, Club"), and on your own card ALSO CLOSER: the two badges
  this match did not move that are nearest their next level (`alsoCloser`). ALL BADGES
  (yours, signed in) opens the Badges board on the new level's badge. Computer seats sit
  out. A guest's own card is drawn plain with SIGN IN TO KEEP THESE across it, a plain
  button (another guest's card is faded): it opens the sign-in sheet, then keeps the match
  (a pitch's by claiming its seat, a solo match by sending it again with the cookie).
- **The Badges board** (`src/ui/badges-board.js`, the design's Badges board, 2.1.2): every
  badge from the engine's `badges.list`, with the api's counts and when each level came
  (`account/badges` `earned`). A badge's **coin** is its picture at its level
  (`badgeImg`, 52 px in a list, 62 on the profile, 120 in the moment, 148 alone); one not
  yet started is the Beginner picture in grey with a dashed ring. Three **pips** under it
  ink in one per level, and the **bar** measures from this level to the next only ("12 of
  20 to Club"); a Pro badge says its total and "all three levels" instead. The profile
  (Settings' account rows) has the BADGES row: "8 of 63 levels", the four badges whose
  newest level came last (name and level), and ALL BADGES. ALL BADGES opens the sheet:
  "8 of 63 levels · 7 of 21 badges started", each family (the engine's order and names)
  with a row per badge (coin, name, pips, bar, the way to the next); a row opens the one
  badge: its coin, name and words, pips, its level, the big bar with "25 doubles" and "50
  more to Pro", and a row per level, "Beginner · 1 double", "Reached 21 Nov" or "Not yet".
  BADGES goes back; DONE or Escape closes. What each badge counts ("doubles", "wins") is
  the web's `BADGE_UNITS` until the engine carries it; a badge it does not name shows its
  numbers alone. The apps take the same words.
- **Win streak** (engine 2.1.2, in Best of five's place: Jamie, 2026-12-09): "Win
  matches in a row.", levels at 3, 5 and 10, counted by the api over every match it keeps
  for the account, oldest first (a loss or a resign ends a run). One match cannot tell
  whether a run goes on, so the moment never adds a match to it (`NOT_ADDED` in
  `src/net/badges.js`); the api's count shows on the profile. A 2.0 host's best of on
  1.13 still gives its series to the facts; no badge reads it.
- **What is new is worked out here.** The engine's `badges.facts` over the match's start
  and log (about four seconds, so in a Web Worker: `src/engine/badges-worker.js`, the
  `badgesUrl` bundle, which takes badges calls only), then `badges.diff` between the
  levels before and after (`badgeMoment` in `src/net/badges.js`). Your own counts come
  from `GET /api/account/badges`; another player's from the badges on their card
  (PROTOCOL.md section 3b). Throws and Matches are counted on top locally; badges only
  the api can count (Together, Rhythm) show when the api has them.
- **Keeping a pitch's match.** A signed-in player whose seat the pitch named no account
  for (it joined without a card, or with `pitches` off) claims the seat
  quietly: `POST /api/account/claim` with a proof made from the member key it holds for
  the pitch (`seatProof`, WebCrypto), asked again while the api says `not-yet`
  (backend/api/API.md "Claiming a match").
- **A solo match** is sent with `credentials: "same-origin"` while badges are on, so a
  signed-in player's device match earns Throws and Matches (API.md "game").
- **No adornment**: the avatar is drawn alone, and the badge moment says nothing of the
  api's `adornment` or a card's `adorn` (Jamie, 2026-12-09: "Approved: drop the king
  adornment (crown, cape, gold crown) from avatars in 2.1.2"). Settings' account rows show the avatar and the BADGES row (the Badges board above).
- **Avatars and badge icons** (`src/ui/art.js`): renders of the engine's own pieces and
  scenes (Jamie, 2026-12-09), drawn by `npm run art` (`tools/render-art.mjs`, the list
  in `tools/art/art.json`) into `public/art/` at 64, 128, 256 and 512 px, round with
  their ring built in, with `manifest.json` (each id, its files and their sha256, the
  engine) for every client and `src/ui/art-list.json`, the web's short list. `check`
  redraws them and fails on any difference. An avatar id is `<scene>-<piece>`
  (`neon-kubb-b` the one team-B kubb); a card's `king` is an avatar id or, from before the
  28, a scene id, shown as that scene's king (`avatarId`). The picker sets each scene's
  king, kubb and baton to a row, Techno last with its two kubbs side by side. Sizes: the home chip 32 css
  px, Settings' account row 64, the picker's tiles 96, the badge moment's king 32, and a
  badge's coin 52, 62, 120 or 148 (the Badges board); the `<img>` picks the file by `srcset`. A badge icon is
  `<badge>-<level>` (`badgeImg`), Beginner on Park, Club on the Tournament, Pro on Mars.

`tests/net/badges.test.mjs`, `tests/ui/badges-board.test.mjs` and
`tests/game/badges-client.test.mjs` (a fake api, all on this machine) hold it; the api's side is `tests/api/badges.test.mjs`.

## Chips

Chips (3.0; Jamie, 2026-12-13) are what a signed-in player earns by playing: the api
pays them (backend/api/API.md "Chips") and the web only shows them, in a Chips section
under the badges' shelf on your profile (`src/ui/chips.js`, the calls
`src/net/chips.js`). Built dark: shown while `/versions.json`'s `social.chips` is on, or
to an account the api's answer marks `preview`. The section shows the balance, today's
five baseline kubbs (each match that earns knocks one down; all five down, nothing more is
paid until midnight in the player's zone), the run of wins from two, and the five newest
payments with what each was for. Every signed-in call that asks for chips, and a match
sent with the cookie (`sendGame`), carries the browser's time zone as
`x-throwing-wood-tz`. `tests/ui/chips.test.mjs` holds it; the api's side is
`tests/api/chips.test.mjs`.

## Gifts

The gift card (web 3.2.12; backend/api/API.md "Gifts" and "The gift screen"): the home
(`bootHome` in `src/main.js`) asks `account/news` (`src/net/news.js`) once a load once
the account is heard, and shows the gifts not yet seen in one card over the home
(`src/ui/look/gift.jsx`) once the chips call has answered (so the Locker's tab, and the
go button, are known) and nothing else is over it (`whenQuiet`: the opening, another
dialog, Your games). One gift of chips, one emote, or several in a list; LATER and the
one go button, OPEN THE SHOP (the Locker on its shop, `openLockerTab`'s `shop`) or SEE
IT IN THE LOCKER (the Locker on the emote's own card, `openLockerTab`'s `show`, once
the catalog and the player's emotes are in; its close leaves the Locker, the focus on
the emote in Your emotes). Either, Escape or a tap on the dim marks every gift shown
seen. Focus moves to the go button and Tab stays in the card; it goes back where it was.
`tests/ui/gift.test.mjs` and `tests/game/gifts-client.test.mjs` hold it.

On a signed-in solo finish the client stores the pending recording with its
`forAccount` before waiting for the badge baseline. The POST waits for that read
so the preview cannot count the game twice. A failed recording retries for that
account alone. On a pitch the client starts the baseline with the match log.
Only a positive `reward.amount` on the recording response puts chips on the end
card. A ledger entry from another match cannot supply that amount.

The badge row's facts (`badges.facts`, the match played again in the badges worker:
about 45 ms of a laptop's time an action, five seconds for a 110-action match) are begun
the moment the match ends (`factsAhead`, web 3.2.7), while the POST is in flight; the
moment uses them once the baseline and the POST are in. Before, they were begun only
after the POST answered, so the row waited for the api's own replay of the match (about
85 ms an action on the reel function, API.md "Badges") and then for this one. The row
still shows only for a match the api kept.

## Kept answers

Web 3.1.11 (the owner, 2026-12-14: "there is noticable lag from when I open a page before
the API responses fill in… seems slower than it should be and also seems like no
caching"): the read calls a tab opens on are kept (`src/net/read-cache.js`, one cache a
page, `reads()`), so the home, You, Badges and the Locker draw what they last heard at
once and ask again behind it (stale while revalidate). Kept: the account (`account`),
chips, badges, the account's pitches, its emotes and the first page of each Pick a pitch
filter (not a search or Near me). An answer is fresh for 20 seconds (asked again after;
one kept from an earlier page is asked again once whatever its age, since another tab may
have signed in), shown at most a day old, kept in memory and in `localStorage`
(`tw.read:<call>`) under the account's id (`tw.read.scope`), each entry a
`@preact/signals` signal.

- A caller opts in with `{ cached: true, onFresh }` (`accountApi.me`, `chipsApi.mine`,
  `badgesApi.mine`, `findingApi.myPitches`, `emotesApi.mine`); without it a call waits
  for the api as before and only refreshes what is kept (the badge moment, a pitch's
  own emotes). `onFresh` hears an answer that differs from the one shown, and the tab
  redraws with it.
- Every write the page sends to its `/api` with the cookie (`onWrite` in
  `src/net/api.js`) forgets the kept answers but the account's (which a write that
  answers with the account replaces): chips after a purchase or a match sent, a pitch
  after it is followed or made, are asked for afresh. SIGN OUT and Delete account forget
  everything; so does a 401, and an account answer naming someone else (or nobody).
- The home asks for the You and Badges tabs' answers once it has drawn and the browser
  is idle, one after the other, so those tabs open full.

`tests/net/read-cache.test.mjs` holds it.

## Emotes

Emotes (3.0; Jamie, 2026-12-14; the design and contract are docs/EMOTES.md) replace the
Holler. Built dark: shown while `/versions.json`'s `social.emotes` is on, or to an account
whose chips answer (`GET account/chips`) says `preview: true` (remembered on the device
as the pref `emotesPreview`, cleared on signing out). On a pitch they also need the
`accounts` and `pitches` switches. `src/net/emotes.js` is the catalog, the calls and the
rules (`emotesOn`, `quickEight`, `collectionOrder`, `marketOrder`, `toggleFav`, `placeOf`,
`replayEmoteDelayMs`); `src/ui/emotes.js` draws them (`EmoteBar`, `EmotePlaces`,
`lockerModel`, `emotePreview`, `mostUsedSection`, `emoteArt`, `listShell`);
`src/game/emote-sound.js` plays their sounds (`EmoteSounds`).

- **The tile.** Every emote in a list (the picker, Collection, Shop, Most used) is
  `emoteArt`: the catalog's tail-free collection bubble in the emote's tier's outline
  (`listShell(cat, e)`: `tierShells[tier].list` from `bubbleShellsByTier`, Club marigold
  and Pro violet; Beginner, the flags and an empty favorite's place the plain
  `shells.list` from `bubbleShells.collection`; an older catalog without it gives the
  spectator bubble, and no catalog `LIST_SHELL`) with the still over it, both in one
  164:124 box. The box is drawn 1.15 times its cell and moved so the bubble's middle
  (56, 62 of the artboard) sits at the cell's middle; the art that spills right and up
  stays short of the next bubble, and a grid's band clips what reaches its edge. The
  pitch's places keep the sender bubbles, in the same tier outline.
- **The catalog** (`/art/emotes/catalog.json`) is fetched once a page and the last good
  one kept: another `schemaVersion`, an empty list or a failed fetch keeps what the page
  had; an entry with a bad id, number or path is left out, and an id the page does not
  know is ignored wherever it arrives. Each emote's animation (an APNG) is fetched once,
  when first needed, and kept as a Blob; each play gets a fresh `blob:` address so it
  starts from its first frame. The still shows at once and the animation takes its place
  when it has loaded. Only the player's quick eight are fetched ahead, with their stills
  and the list bubble, so the picker opens drawn.
- **The button** ("Emotes", the catalog's `button.png`, 52 by 46 with the art at 40 by 36) stands where HOLLER was, for a signed-in player or watcher of a match on a pitch
  joined at revision 3 with a card, and (web 3.0.28) in a match against bots, practice
  and watching the computer ("Off a pitch" below). It stays through this browser's own
  aim: it is its own element over the pitch, so a press on it or in the picker never
  reaches the canvas the throw listens on, and its keys and the picker's never reach the
  window's (Space and Enter never throw or skip); a key pressed for the game and let go
  over them (an arrow held to aim) is let go for the game too. The picker never touches `game.modal`,
  so the aim does not freeze. It hides only while something covers the pitch
  (`coveredByCard`: a dim card, a sheet, the menu, the badge moment, a replay), never for
  the end card, and rests 2 seconds after a send (a ring runs down). A guest has no
  button and sees everyone's emotes.
- **Between games**: a pitch's end card (`.end-scrim`, no dim) leaves the pitch above
  it, so the button, its picker and the places sit over it (`z-index` 5 while it is up);
  a near or crowd emote that would fall on the card is lifted just above it, and a near
  one that would fall on the ARC or TILT/SPIN plates during your aim goes just above
  them (`EmotePlaces.fit`). A member sends there as in a match; the pitch tallies it and this
  browser keeps none for the replay. The lobby is left out: its card dims the pitch and
  covers all of it on a phone, so there is no place to play one.
- **The picker** (`data-test=emote-picker`, a dialog named "Emotes"): a small grass panel
  under the button, at its left, else above it, else beside it, else right of the
  controls at the screen's left (a phone held sideways), the first that fits and keeps
  clear of the throw's controls (`placePicker`, `KEEP_CLEAR`: the plates, the tray, SKIP,
  the camera bar), kept inside the screen; `min(352px, 100vw - 24px)` wide, 8px inside, a 4 by 2 grid
  (`data-test=emote-quick`) of the quick eight (`quickEight`: the favorites, or the free
  eight until the account answer is in or none are chosen) and nothing else, no title or
  words. Each tile is a button named for its emote. A tap sends `{ t: "emote", id }`,
  plays it here at once, closes the picker and rests the button. A tap outside it or
  Escape closes it; focus starts on the first tile, and a send or Escape gives it back
  to the button. A refusal says nothing; `not-owned` or `no-card` asks for a new card
  and joins again, at most once in 10 seconds.
- **Where one plays** (`EmotePlaces`, 164 by 124, the catalog's shell in the emote's
  tier's outline under the emote): the near place, low on the left, for the side at the
  bottom of this view (your own; a watcher's is Team A in the wide view, else the
  thrower's); the far place, at the top in the middle, for the other side, kept below
  the header and its pills when it would land on them (web 3.1.22); the crowd's,
  at the right at 87.5%, for a watcher. Each shows the sender's name over it (CROWD ·
  NAME for a watcher), never your own. A newer emote at a place replaces the older; each
  plays 2.5 seconds, once. With reduced motion the still shows instead, with no fade.
  The places never take a touch.
- **The sound** (`EmoteSounds`, on the game's `Sound` and its Web Audio context, so it
  follows the sound setting and MUTE and is unlocked by the same first gesture): the
  sound index (`/art/emotes/sound-index.json`, `readSoundIndex`) is fetched once a page
  while sound is on and used only when it fits the catalog (docs/EMOTES.md "Sound"); each
  emote's WAV is fetched once with its animation (`catalog.soundOf`, checked against its
  length and SHA-256, and the quick eight's ahead while sound is on), decoded and kept. It
  starts when the animation's first frame shows (the still's, with reduced motion), only if
  decoded by then, once. The near and far places play at full volume, the crowd's at half
  (`emoteSoundTune`); a crowd emote that arrives while a crowd sound plays shows and makes
  no sound; a newer emote at the near or far place fades the older one's out over 12 ms.
  The picker, Collection, Shop and Most used never play one.
- **Join and rejoin**: a revision 3 join says `"emotes": 1` while emotes are on, and a
  watcher sends its card too. Emotes turning on or off (the preview learnt) rejoins; a
  purchase in the shop asks for a new card and rejoins.
- **No more Holler**: with emotes on, HOLLER, the lobby's hollers, the moment row, MUTE
  HOLLERS and Settings' Hollers row are gone, and a `shout` cast that arrives is not
  shown. Emotes heard in the lobby are not shown, and the web sends none there.
- **Off a pitch** (web 3.0.28, `LocalEmotes` in `src/game/local-emotes.js`, docs/EMOTES.md
  "Off a pitch"): solo, the Backyard's matches against bots, practice and watching the
  computer have the same button and picker for a signed-in player while emotes and
  accounts are on, with the account's favorites (`GET account/emotes`). A send plays here
  only, with its sound: at the near place when you play, the crowd's when you watch. For
  now nothing is sent or counted and the bots do not answer. The solo end card's REPLAY
  carries the match's emotes (`keptFor`); its record and share do not.
- **The Emotes sheet** (your profile's Emotes row, under Chips, while emotes are shown):
  the head holds the balance with the chip icon, two tabs (Collection, Shop; the
  segmented bar) and one status line. Tabs rather than one long page because a phone's
  Collection runs many rows and would bury the Shop.
  - **Collection** (`data-test=emote-collection`): "Favorites" with "n of 8", "You send
    these in a match. Tap one to take it off.", then the favorites in their order, four
    across (`data-test=emote-favs`), with a faded empty bubble (`data-test=emote-slot`)
    for each place not chosen; a line; "More of yours", "Tap one to make it a
    favorite.", then everything else owned in the catalog's order, four across
    (`data-test=emote-owned`), or "Get more in the Shop." The favorites start as the
    quick eight, so the first tap takes one off. A tap toggles (`aria-pressed`): eight at
    most, the newest added last; at eight it says "You have eight favorites. Take one off
    first." and saves nothing. The last one stays ("Keep at least one favorite."): an
    empty list means "not chosen" to the api and the picker, which would show the free
    eight again. Each change is saved with `PUT account/emotes/fav`, one at a time, the
    newest list last.
  - **Shop** (`data-test=emote-market`, web 3.1.9): every emote not owned, in sections
    Beginner, Club, Pro, Flags (the catalog's order inside each), tiles three across on a
    phone and as many 168 px tiles as fit on a wide screen. A tile is the emote large on
    its bubble on a grass band, the name (cut short with an ellipsis) and the chip icon
    with the price; one the balance cannot pay for has its price dimmed (`data-short`)
    and still opens. A tap opens the emote's card (`data-test=emote-buy`, a centered
    `Card`): the emote large, played once with its sound, REPLAY (a round button) to play
    it again, the name, the price and BUY. BUY buys it, asking nothing more; the card then
    says Owned and the tile leaves the Shop. Short of chips the card says `Need 1,300 more`
    and has no BUY. A refusal says "Need more chips" (`409 chips`), "Shop closed" (`403
chips-off`) or "That did not work. Try again." in the card. Every emote owned: "You
    have every emote. Nice!"
- **Most used**: the top three as tiles, three across, with their names and counts ("41
  times") on your profile and
  another player's (`account.emotes`, `player.emotes`), and "Most used here" on a pitch's
  card and a pitch's tag page (`pitch.emotes`). Hidden when there are none.
- **In a replay** (`/p/` after the match and `/e/` embeds): the answer's `emotes` play at
  their places, `d` after action `s` has played (0 is the start), divided by the replay's
  speed and never more than 3 seconds; BACK and NEXT start them again from the action
  shown. No sender's name is shown. Their sounds play as on the pitch, at normal pitch at
  every speed, and BACK stops what plays. The `/e/` embed and a tag page's WATCH have a
  `Sound` of their own for emotes only (`knocks: false`), unlocked by a press in the
  replay. The replay a winner card opens at once is built
  here (`replayHere`), with the emotes this browser saw kept beside its log
  (`keepEmote`).

`tests/net/emotes.test.mjs`, `tests/net/emote-sound.test.mjs`,
`tests/ui/emote-shop.test.mjs`, `tests/ui/emotes-anytime.test.mjs`,
`tests/site/emotes.test.mjs`, `tests/game/emotes-client.test.mjs` and
`tests/game/emotes-local.test.mjs` hold it.

## Replays

A finished match on a shared pitch can be watched again (Jamie, 2026-11-16: "When a game
is finished playing on a pitch I'd like the URL to allow people to come and watch a
replay of the match."). A replay is not a video: the match is set out again from its
`newMatch` options and every committed action goes through the engine in order
(the engine's `session/replay.lua`), the same throws with the same physics, on the match's
own engine (`match.engine`, carried in the replay). One made on an engine the site no
longer carries is not played: "This match was made on an older version of the game and
can no longer be replayed." (`docs/ENGINES.md` "Looking back at a match"). What the pitch keeps is `docs/MULTIPLAYER.md` "The document"; the api keeps
the finished match's replay (`backend/api/API.md`, `GET /api/replay?pitch=<code>`), and
the page that played it builds one from the actions it holds without asking.

- **The engine.** `engine.replayLoad(data)` sets the replay out from its `setup` (the `newMatch` options),
  or from `start`, the match's first snapshot, for one kept after it was played, in a session that belongs
  to nobody: no side and not the computer. While it is loaded `apply` and `setControl`
  are refused ("a replay is read only") and frames run the aim but never throw.
  `replayStep()` takes the next logged action (`{ ok, recording, need, action, replay }`),
  `replayBack()` goes to the start of the previous turn (the start of the match from the
  first), `replayRewind()` to the start, `replayInfo()` is
  `{ i, total, turn, thrown, throws, differs, done, held }` (`held`: the computer's swing
  has reached its release and waits for the log), `replayEnd()` lets go of it. Each
  action's hash is compared with the one the players' browsers committed; one that
  disagrees (an old match after a physics change) or an action this engine refuses marks
  the replay `differs` and it plays on, a refused action passed over.
- **The player.** `new ReplayPlayer({ game, root, data, home, close, menu, onEnd })`
  drives a `Game` it is handed and puts its own bar in `root`; `startReplay({ code, url,
data, ... })` fetches a replay by its pitch code and plays it. It needs nothing of the
  pitch page's lobby, pitch session or menu (`menu` is optional, for its View item), so an
  embed can mount it on a page of its own. It takes over the Game's seat (one that may
  never act), its cards (`game.noCards`), its view and its loop (`game.driver`, called
  every tick, and `game.timeScale`), and gives every one back on `destroy()`. Given
  `engine` (the match's own, from the page's registry: `startReplay` takes `engines`,
  the pitch and the embed look it up), the Game draws from that engine while the replay
  plays (`game.useEngine`) and from its own again after.
- **The pace.** The match's own, without the zen pauses: 1.2 s after a throw lands before
  the next, 0.8 s after a raise or a punishment kubb, and the computer's swing plays out to
  its release (at most 6 s) before its logged throw goes. 1X, 2X and 4X scale all of it
  (`replayTune` in `src/replay/player.js`).
- **The bar.** THE REPLAY with "TURN 4 · THROW 2 OF 37", BACK (the start of the previous
  turn), PLAY / PAUSE, NEXT THROW (when paused, plays exactly one throw and holds), 1X 2X
  4X, the view (WIDE VIEW by default, THROWER'S VIEW; V and MENU's View too, remembered as
  `watchView`), SHEET, and BACK TO THE PITCH where there is a pitch to go back to. Space
  plays and pauses. The score sheet stands beside the pitch from 900 px wide and opens
  over it below that; on a phone the bar spans the width. The status pill names who acts
  (COMPUTER THROWS, HANNA THROWS, TEAM B RAISES); HOLLER and advice are hidden.
- **The end.** The winner card with REPLAY AGAIN (the lead), SCORE SHEET, BACK TO THE
  PITCH and HOME. A replay that differs, or that did not end on the result, shows the
  match's own last snapshot instead, with "This replay may differ from the match as
  played."

### A pitch's games and Your games

Every match on a pitch is a game of its own with its own replay (Jamie, 2026-12-04:
"play again should create another game record on that same pitch"; stats
are per game, never across a pitch). The api keeps each game's replay and lists the
pitch's finished games on every replay answer (`games`; `GET /api/replay?pitch=<code>&n=<n>`
for one game, `backend/api/API.md` "replay"). A game's link is the pitch's with its
number as the fragment, `https://play.throwingwood.com/p/<code>#<n>` (Jamie's
convention; `src/replay/games.js`). A fragment never reaches a server, so a game's link
previews as the pitch; the page opens game n's replay once the lobby is up
(`Pitch.openHashGame`), and the embed takes `/e/<code>#<n>` the same way.

- **The lobby's pitch menu** (its Last game row, GAMES) **and the watch card** list the
  pitch's games once it has two, in place of WATCH THE LAST MATCH: "Game 2 · Lucky Larch won · 18 turns" with WATCH and SHARE (its
  link) each (`src/ui/games-list.js`). A game's replay carries its own link, embed and
  score sheet.
- **Your games** (web 3.0.4, the 3.0 polish's Games board; `src/ui/your-games.js`,
  words in `GAMES_TEXT`): who you played and where, at `#games` on the game's home (YOUR
  GAMES at the foot of Pick a pitch, pushed in over the list since web 3.0.9; BACK goes
  back to the list). Signed in it is the api's log (`GET
account/games`, API.md "Your games"), newest first, 20 a page with SHOW 20 MORE: each
  row the pitch's scene picture and name (else its tag; "Backyard" for a game on this
  device), the people ("Won with Kai · vs Jo, Noor", "Lost vs Sam", "Played vs Sam" while
  a result is not verified, "Watched · Ana vs Lukas") and the day (Today, Yesterday, a
  weekday this week, else "2 Dec"). A tap opens the one game (`GET tag/<TAG>`): the pitch
  (a tap opens its card; FOLLOW, signed in, for one you do not follow), "You won", "Today
  at 7:40 PM · 2 v 2 · king down on turn 11.", the players by team ("You", "14 games with
  you", a chevron to their profile; none for a guest, a bot or a deleted account, which
  shows its tag), REPLAY (only when the answer keeps a `replay`: a Backyard game has none,
  and a pitch game's is gone once `expired`), SHARE (the game's tag link) and PLAY HERE
  AGAIN (the pitch's lobby). A log that did not load says "Your games did not load. Try
  again in a moment." with TRY AGAIN quiet, not the empty log's line. A faded pitch's picture is faded, with no FOLLOW and no PLAY HERE AGAIN. No
  games: one line and the Backyard row with PLAY. A guest sees this device's games of
  today (`src/net/guest-games.js`, the `guestGames` pref, at most 8, a game on a pitch
  opening its replay) and one wood strip, "Sign in to keep your games." with SIGN IN; on sign-in they
  are sent once for the account (a device game's record again, a pitch seat by its
  claim) and forgotten. `kubb:onlineGames` (`src/net/history.js`) is still kept for the
  replays and the pitch's games, but no longer listed.

## The embed

`/e/<code>` (`src/site/pages.mjs` `embed`, mode `embed`; `bootEmbed` in `src/main.js`,
`startEmbed` in `src/embed/embed.js`). The pitch pages function writes the pitch's state
into the page as `<script type="application/json" id="kubb-pitch">`
(`{ code, state, teams, turn, final }`); without it the embed asks the api for a
kept replay (`GET /api/replay`) and shows "No match here" when there is none.

- **A kept replay** is a `ReplayPlayer` with `embedded: true` on a `Game` with no sound
  and no menu: the wide view (not remembered), no score sheet beside it (SHEET opens it),
  no BACK TO THE PITCH or HOME, REPLAY AGAIN at the end. It starts held. An
  `IntersectionObserver` on the page holds it below half in view (`embedTune.visible`)
  and lets go above; `hold()` never undoes a pause the viewer chose.
- **Cards.** In play: "Match in progress" with WATCH ON KUBB.THINGELSTAD.XYZ. Waiting:
  "Waiting for players", in a rematch's lobby too, though the last match is kept.
  Finished with nothing kept, or with only an earlier match kept (the state block's
  `match`, `{ n, hash }`, is checked against the replay): the final score. Unknown: "No match here". Each links to
  `/p/<code>` in a new tab; none loads the engine.
- **Attribution.** "Kubb: Throwing Wood ↗" in the corner, to `/p/<code>`, `target=_blank`
  `rel=noopener`.
- The page fills its frame, at least 300×188.
- **The snippet.** EMBED on the winner card and the replay bar opens it with COPY
  (`src/ui/embed.js`, `embedSnippet(code)`).

## Highlight reels (gone)

The web made highlight reels, videos of a finished match's best throws rendered on the
server, until web 3.0.23. They went in web 3.0.24 (Jamie, 2026-12-14: "We are going
to remove reels entirely and just focus on replay on the web. No more making videos.";
docs/CHECKS.md "What went with the reels"): the reel card, its buttons (MAKE A HIGHLIGHT
REEL, WATCH THE REEL, HIGHLIGHT REEL on an old shared match) and the page's `og:video`.
A finished match has its replay, its link, its embed and its score sheet.

## Sharing a match

A match against the computer has no pitch, so its link needs the match shared first:
sent once, checked by the server playing it again, and kept as a sealed pitch under a
new code (docs/CHECKS.md "Sharing a match against the computer", `backend/api/API.md`
`share`). The button and card are `Share` in `src/ui/share.js`; the name rules, the message
and the card's states are a pure reducer in `src/net/share.js` (`shareStart`,
`shareStep`, `shareView`), tested in `tests/net/share-client.test.mjs`.

- **Where.** SHARE on the winner card of a solo match (`startSolo` in
  `src/main.js`), when the page has an api address and the match is one of side A
  against the computer on B with its whole trail (`shareable`). Not when watching the
  computer against itself (nobody played), not in
  practice. A rematch starts a new `Share`; the old match's is dropped with its card.
- **The share card** (words: docs/CHECKS.md "The share card", `SHARE_WORDS`). What sharing
  does, the name row ("Names"), what the other side is called, and that the score sheet shows
  the day and time the match was played (the start carries it, to the minute, and it is
  kept). Then GET THE LINK and NOT NOW. Nothing
  is sent before SHARE. NOT NOW (BACK once sent), Escape and a press outside close it.
- **The name.** Signed in with a profile, no name row: the profile's name as plain text
  with "From your profile.", typed or made (web 1.84.0: the share goes with the sign-in
  cookie, and the api vouches for the sharer's own card name, the one typed name the
  share check takes: backend/api/API.md "share"). On an engine before 3.0.1, which takes
  no typed name, the engine's made name for it (`names.classic`, `profileShareName`)
  with "Shared matches use names the game makes, so your profile name shows as this one." Else the name row
  starts with the name the match was played under (the
  device's generated name; when that is not a generated name, the device's name now:
  `nameFromMatch`). It offers only generated names, which is what the server's check takes
  (`nameProblem`, as `nameAllowed` in `backend/reels/check.mjs`: a generated player name or
  a default), so SHARE is never faded for the name; should the server refuse one (a page
  that sends its own), the line is "Pick a name for your side."
- **The message.** One `share` message: `client: "web"` (checked by the server, never
  stored), `engine` (the engine's version), `start` and `log` as the engine's
  `renameStart` gives them with side A renamed to the name picked (team and player), and `end` (`winner` from
  the `over` need, `throws` the log's throws). No hashes, member id or clock of the
  browser's. It goes as one HTTPS call (`POST /api/share`, `askShare`), and waits up to 45 s for the answer: the server plays the match first.
- **Too long, known here.** Past the server's ceilings (256 KB, 1000 actions, a 16 KB
  start), or plainly past the engine's log budget as the finished document would hold it
  (each action with its hash, and the last snapshot, against `LOG_BUDGET`), the card says
  "This match is too long to share." without sending. Short of that the server decides.
- **Answers.** `shared` with a code: the share card closes and the link card opens
  (`openShareCard` with `link`: the game's tag page, `https://play.throwingwood.com/t/<TAG>`,
  when it has one, else `https://play.throwingwood.com/p/<code>`, and COPY LINK). Closed
  while checking, the link card opens on the next press. From then on SHARE opens the
  link card; the share card is not shown again. A share is idempotent on the server (the same start and log
  are answered the same code, free), so TRY AGAIN after a lost answer gives one link.
- **Refusals** (`code: null` with a why): `engine`, `name`, `does-not-replay`, `too-long`,
  `busy` and `unavailable` each have a line, and an error `too-many` too; `too-big` reads as
  too long and `bad-message` as does-not-replay. None offers TRY AGAIN. Opened again,
  `name`, `busy`, `unavailable` and `too-many` start over at the name; the others stay. The error
  `failed`: "This match could not be shared." with TRY AGAIN once, then "Not this time".
  No connection: "No connection." with TRY AGAIN as often as pressed.
- **A sealed pitch.** On `/p/<code>` the page checks its configured replay api before
  joining. A failed lookup offers TRY AGAIN on the same link. For a shared match,
  `Pitch.showSealed` uses the kept replay to show the finished match
  as a browser arriving after a pitch's end sees it: the result, who played, WATCH
  REPLAY, EMBED and SCORE SHEET, no lobby, seats or rematch. BACK
  TO THE PITCH from the replay puts the finished match back. The room never moves on. `/e/<code>` needs nothing new: the embed reads only the
  replay. An observer's link (`?observe=1`) to a code with no live pitch gets the same
  view for any kept match (`Pitch.nothingToWatch`), with JOIN THIS PITCH when the match
  is not sealed (docs/OBSERVER.md).

## Closing the tab mid-match

Since web 1.44.0 (the owner, 2026-12-05): closing or reloading the tab while this page's
person plays a match that is not over (a match against the computer, or a seat on a
shared pitch) asks first, through `beforeunload`, in the browser's own words
(`src/game/leave-guard.js`, `inPlay`). Never on home, practice, the lobby, a finished
match, watching the computer, a watcher's seat or a replay. A way out chosen in the game
(HOME, RELOAD, TRY AGAIN, the other role's link, PLAY THE COMPUTER from a pitch) goes
through the guard's `goTo` and `reload` and is not asked again. Browsers ask only after
the page has had a tap or a key, which any match has.

## A match against the computer is kept

Since QA, 2026-11-22 (the iPhone app keeps its own the same way, its docs/MATCH.md): a
match against the computer is kept on the device after every action
(`src/game/solo-save.js`, the `soloMatch` pref): its identity (`id`, the match's seed and
start), its start, every action and the hash after it, the snapshot after the last, the
turn, the scene and whether the engine says it is over. Reopening `/p/<code>?solo=1`,
PLAY NOW, or reloading with one in progress shows "Your match is waiting" ("A match
against the computer is kept on this device (Park, turn 4). Carry on where you left
off, or start a new one.") with NEW MATCH and RESUME (go). RESUME adopts the snapshot
through the engine's strict door with the match's own trail in place and its hash
checked before the view is entered (`Game.resumeMatch`, `adopt`), so the match is still
recorded once, whole, when it ends; a save that is refused, on another engine
major.minor or not whole is dropped and the card is the options card. A whole save made
on an engine older than every one the page carries is told once first, the old replay's
sentence said of a match to continue (`OLD_SAVE_WORDS`, `keptSave` in
`src/game/solo-save.js`; the owner's rule that old data is refused cleanly, never
silently): "Cannot continue this match", "This match was made on an older version of the
game and can no longer be continued.", and OK opens the normal start (PLAY NOW's first
match or the options card). The save is dropped as it is read, so a reload does not tell
it again. A kept match that
is over (the page went during its last throw) is never offered: the next load shows its
winner card, which records it. Storage that is blocked or full skips the save and play
goes on.

**One slot a device, the newest wins.** A match claims the slot when it starts or is
resumed, and after that writes only while the slot is its own, its own tab's (a save
names the tab that wrote it, a random id a page load) or empty. A match in
another tab that finds the slot taken stops being kept and is told once ("Kept in
another tab": "A newer match against the computer, in another tab, is the one kept on
this device now. This match plays on, but a reload will not bring it back.", BACK TO THE
MATCH); if the slot empties again it is kept again. A tab holds a Web Lock on the match
it plays (`src/game/match-lock.js`, `kubb:solo:<id>`), so another tab never offers a
match live elsewhere for RESUME, nor sends its record; a closed tab lets its locks go.

**The record waits apart.** When a match ends its record message is kept under its id
(`soloPending`), the try counted before it is sent, and the match leaves the slot if the
slot is still its own; the api keeping it drops the entry. One that is not kept (a
failed send, a tab closed mid-send) is sent again by a later load in the background,
once, unless its match is locked by a live tab; a second failure drops it with a console
warning. Every step checks the id, so a REMATCH made while the last record is still on
its way keeps its own save.

What can overlap, and what holds (each tested in `tests/game/client.test.mjs` or
`tests/game/solo-save.test.mjs`):

| Overlap                                                                                | What holds                                                                           |
| -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| a record on its way, and REMATCH, NEW MATCH or a new START                             | the record settles only its own pending entry; the new match's save is untouched     |
| a record on its way, and the tab closing or going HOME                                 | the entry stays with its try counted; a later load sends it once more, then drops it |
| a record waiting, and a later load in another tab while the match's tab still shows it | the waiting record is skipped while its match is locked                              |
| the save after each action, and a newer match in another tab                           | the newer match's claim wins; the older tab stops writing and is told once           |
| RESUME in one tab, and the same match live in another                                  | not offered while it is locked there                                                 |
| a reload during the winning throw                                                      | the save says over; its winner card records it once, whole                           |
| watching the computer starting its next match                                          | nothing: watching keeps no save and sends its record as before                       |
| a share request from the winner card                                                   | nothing: they read the match's trail, never the save or the waiting record           |

## Score sheet

MENU, SCORE SHEET during a match (solo, watch or a shared pitch; not practice), or SCORE
SHEET on the winner card, opens a card titled "Score sheet": "The match so far." or "The
whole match.", a link "How to read it" to the Planet Kubb Notation page
(thingelstad.xyz/things/planet-kubb-score/, `?ref=kubb-sheet`), the game file the
engine writes (`engine.sheet()`, `Session:sheet()` in the engine's session/session.lua: the core's
score sheet as it stands), SHOW POSITIONS / HIDE POSITIONS, COPY, DOWNLOAD and BACK.

- Positions are hidden by default; the toggle shows them. From engine 0.13.1 the file is
  Planet Kubb Notation 2 (`[Notation "2"]` first) and its positions are lines of their
  own under a turn: `@a` or `@b` with where the pitch's kubbs stood in the half under
  attack, and `*a` or `*b` with where each baton's felled kubbs were (`-` for a baton
  that felled none), in the notation's frame in metres. A match on an older engine
  writes them as `(@ ...)` comments on the turn line. The engine's `shown` leaves either
  out. COPY and DOWNLOAD always take the whole file, positions included: COPY says
  "Copied the game file." (or "Could not copy. The file is selected to copy."), DOWNLOAD
  saves the game file under its notation file name (a `.txt`) and says "Saved <file name>.".
- The text is monospaced and wraps, in a box that scrolls on its own, so it reads at
  phone width without sideways scrolling.
- Modal like the report card; Escape, BACK or a tap outside closes it. The game goes on
  underneath (watching the computer keeps playing).
- The file's header says `[Location "throwingwood.com"]` (`LOCATION` in
  `src/net/sync.js`, passed to the engine's `setClient` at the start), as the iPhone
  app's does; the Playdate game keeps the engine's own "Playdate". It is in no
  snapshot or hash.
- **The match's length** (QA, 2026-11-22; its clock, Codex on #117). The engine takes a
  match's finish from the `at` of the action that ends it (`{ year, month, day, hour,
min }`, the start's shape; session.lua `applyThrow` and `resign`) and subtracts the
  fields with no time zone (`notation.minutesBetween`); without one it writes the finish
  as the start, `[Duration "0m"]`. So the start and the stamps are on one basis
  (`src/game/clock.js`): the start is the host's local wall clock, as the Start line
  shows it, with the host's UTC offset at that moment beside it (`start.utcOffset`,
  minutes east of UTC; the engine keeps the start table whole, `startStamp`, used by
  solo, watch and a pitch's START alike), and a resign's `at` is the sender's UTC clock
  on that offset (`stampOn`), part of the action, so every browser applies the same stamp
  and a resigner two time zones away, or a daylight-saving change mid-match, still gives
  the true length. A start without the offset (made before) gets no stamp, and a stamp
  before the start or past `MAX_MINUTES` (12 hours) is not made. Since engine 0.18.0
  every action is stamped (its docs/SESSION.md "Actions" `at`): `Game.stamp` is the one
  place, passed as `at` on every `frame` (so the throws the engine makes, a person's and
  the computer's, carry it) and put on the raise, punish and resign actions the page
  makes; every browser takes the stamp from the action, so all write the same End and
  Duration. A finished match with no stamp has no End or Duration at all and the winner
  card's `minutes` is nil: the winner card shows a length from 1 min to `MAX_MINUTES`,
  and the sheet shown still leaves out an older match's untrue `0m` (the record keeps the
  engine's file). What the engine could still do: carry the start's UTC instant as a
  field of its own and take `at` as a UTC instant, so it reckons the length itself.

## Recording

Every solo and watch match is recorded when it ends (a winner or a resignation), the way
a shared pitch's are (`backend/api/API.md` "Records"): `recordMatch` in
`src/net/record.js` sends one `game` message with the mode, the build, the options, the
match's first snapshot, every action and the engine's hash after each, how it ended and
the game file. Once a match (`game.trail.recorded`), including from a hidden tab while
watching; a failure is a console warning and nothing else. No user agent, address or
member id. Practice is not recorded. It goes as `POST /api/game`. A build without an api address records nothing.

## Reports

MENU, FEEDBACK (SEND FEEDBACK until the 1.0 design; shown in every mode whenever the build has an api address) closes
the menu and opens the "Send feedback" card. It starts with a choice, two real radio
inputs drawn as the site's segmented buttons in a fieldset with a hidden legend (arrow
keys move between them): "A throw looked wrong" and "Something else". The first is chosen
when this game has a last throw to report (`state.lastThrow`), otherwise the second.

- **A throw looked wrong**: "What happened?" and "What should have happened?" (1000
  characters each; SEND with both blank asks for one), the pitch picture to paint on, and the
  sentence "This sends what you typed with this game as it stands (its options, names and
  throws), so the throw can be played again and tested. It is kept privately and not
  published." Sent as `kind: "throw"` with `happened`, `should` and `paint`.
- **Something else**: "What would you like to tell us?" with "A problem, an idea,
  something you liked or did not. Anything." under it, one box of 2000 characters (SEND
  with it blank asks for it), and the same sentence without "so the throw can be played
  again and tested". Sent as `kind: "feedback"` with `text` (trimmed) and neither answer;
  the game context goes with it just the same, and `paint` when there is a picture.

What was typed in the other kind stays in its box while the player switches, but only the
chosen kind is sent. SEND and CANCEL (Escape cancels). SEND shows "Sending...", then
"Sent, thank you." with BACK TO THE PITCH, or "The report was not sent." ("Your feedback
was not sent." for the other kind) with the reason, and what was typed stays to send
again. There is no contact field and no reply.

**The paint** (`src/ui/paint.js` over `src/net/paint.js`). Whenever the game has a pitch,
both kinds show it from above, under "If it helps, paint where it happened on the pitch."
(optional): the lines and stakes, the king and every kubb and baton at its real place and
size, standing ones solid with a ring and lying ones paler, drawn from the last throw's
rest (the baton included, after a hand-off) or else the pitch as it stands. It is upright
(the far baseline at the top) or turned on its side, whichever draws it bigger in the
card. A finger or the mouse paints on it with a translucent brush (13 px at the size it
was first drawn, held in metres after that); UNDO takes the last stroke off and CLEAR all
of them. Painting never scrolls the card (`touch-action: none` and the touch's default
held on the picture only); scrolling outside it still works. Sent as `paint`, in the
report's own frame and metres (backend/api/API.md "report"), at most 32 strokes and 800
points; past that it says "That is as much paint as one report can carry." No piece is
picked any more, so new clients send no `selectedPieces` (older ones still may). The paint
is never cut to fit, and a painted report's `pieces` are the ones its picture showed, never dropped, so the strokes lie on what the player saw. `npm run reports:show` prints the pieces under the paint and a text
map of the pitch with it.
For a long practice session, a trimmed throw report keeps an opaque checkpoint
of the pitch before the reported throw. The report reader restores it and applies
the last throw, including collisions with previously thrown wood.

- **The game while it is open**: modal, as under the menu. Nothing typed or pressed
  reaches the pitch, and a throw this browser is aiming waits (the dial and the circle
  hold). A throw already playing back finishes, the computer's turn goes on, a shared
  pitch carries on with everyone else, and watching the computer keeps playing, its next
  match included.
- **What is sent** is read when the card opens, so a throw that plays on underneath does
  not replace the one reported. `game.trail` (src/game/game.js) is kept for it: a match's
  snapshot at its start (or at its last adopt) and every action applied in this browser
  since, with the snapshots before and after the last one; practice's options and every
  throw, RESET, BATONS/KUBBS (`drill`) and surface change since the pitch was set out. With them go the
  mode, the build (`config.version`, `commit`, the hashed Lua bundle's name, and
  the vendored engine's version, also at the top as `engine`), the viewport, the browser's clock, the turn
  and phase, the last throw's action and result, the pieces where they stand, and on a
  shared pitch the room code, `v` and the match's `n` and `seq`. Never the user agent or
  a member id: a match's players carry their member id as `key`, so `captureReport`
  swaps every member id for `member1`, `member2`, ... throughout (the snapshot strings
  too, the same way everywhere, so it still replays). It copies the history when the
  card opens, so what is played while it is open is not in the report. `reportMessage` holds it to 64 KB, dropping the history, then the
  pieces, then the snapshot after (listed in `r.dropped`); never what was typed.
- `tests/net/reports.test.mjs` covers both kinds' payloads, the server's checks and the
  replay; `client.test.mjs` sends a throw report from a solo match, practice and
  watching, and feedback from practice, against the api in `tools/pitch-dev.mjs`.

## Swing feel

Measured with `swingInPage` (`tests/game/browser.mjs`: one pointer event each animation
frame, as a browser delivers a real drag), back to the middle of the power band at 450 deg/s,
on the Club level, practice plan (power band 112..128 degrees back, release at 90):

| Swing                                           | Result                               |
| ----------------------------------------------- | ------------------------------------ |
| Even flick at 700, 900, 1000 deg/s              | SLOW (a MISS)                        |
| Even flick at 1050 to 1150 deg/s and up         | ON, STEADY                           |
| Slowing into the release (sine), from 1150      | ON                                   |
| Speeding up into the release, from 1150 to 1250 | ON                                   |
| 2800 deg/s                                      | ON (speed is capped, never too fast) |
| +-3 degrees of jitter each frame                | STEADY                               |
| Release 15 degrees early or late                | RELEASE ON                           |
| Release 30 degrees early / late                 | LOW / HIGH                           |
| Held still at the release for up to 0.7 s       | registers at the stop, ON            |
| Wound 20 degrees short of / past the band       | SHORT / LONG                         |
| Back down to six slowly (150 deg/s)             | nothing thrown                       |

The back and stop angles register exactly. At the core's `fullFlickDps` of 1500 a natural
flick of about 1000 deg/s read SLOW, so the engine's `pointer` tune (`tune/pointer.lua`) sets it to 1200 for the web.

The Playwright mouse and CDP touch need two animation frames a step (a round trip each),
so `client.test.mjs` doubles the flick speed to make up for the 30 Hz stepping.

## Installed and offline

play.throwingwood.com is an installable web app that plays with no network (the
owner, 2026-12-04: "Now we can setup the PWA including for offline play"). The game's
host alone is the app; throwingwood.com's reading pages are not.

- **The manifest** (`/manifest.webmanifest`, `manifest()` in `src/site/pwa.mjs`): id and
  scope `/`, the launcher as `start_url` (`/` on the game's host, `/play/` in a local
  build), standalone, any orientation, the pages' green as the theme and the paper as
  the background, icons at 192 and 512 and a maskable 512 (`public/icons/`), the same picture as the
  apple-touch-icon: the iPhone app's default icon, Park, copied to `art/app-icon.png`
  and scaled by `npm run images`. It is also what a Trusted Web Activity for
  Google Play would be built from; nothing for Play is here yet.
- **The head** (`pwaHead`): the launcher and the game pages (`/practice/`, `/pitch/`,
  `/settings/`) name the manifest and carry Safari's Home Screen tags (title "Throwing
  Wood", standalone). The embed never does: it is in another site's frame.
- **Registering** (`public/js/pwa.js`): `/sw.js` on play.throwingwood.com only. On
  127.0.0.1 and localhost only when the `testSw` pref is `"on"`, so a local build being
  worked on is never served from a cache. Offline, Pick a pitch dims its list and
  says so; the Backyard still plays.
- **The worker** (`src/sw/service-worker.js`, written to `dist/sw.js` by the build with
  its `BUILD` filled in by `swSource`): one cache per build, `kubb-<version>`, where the
  version hashes every page and file it caches, beside one that outlives builds,
  `emotes-v1`, for the emotes' content-addressed art (docs/EMOTES.md "Kept on the
  device"). Install fetches the four pages
  (`precachePages`) and every file they load (`precacheFiles`: the client, its CSS, the
  neighbours' worker, the wasm, each carried engine's Lua bundle, the styles, fonts,
  sounds, icons, the home's scripts and the 28 avatars at 128 px, about 350 KB of
  them) and fails whole if one fails,
  or if a game page is not this build's (it must name `BUILD.main`, the client it
  caches: during a deploy, or before CloudFront's copies are invalidated, an older page
  can answer), or if a file named without a hash (`/game.css`, `/style.css`, the fonts,
  sounds and art) is not this build's bytes (`BUILD.sums`, the first 16 hex digits of
  each one's SHA-256: web 3.1.12, after an installed app kept an older `/game.css` beside
  a newer client and drew the Shop unstyled); the browser installs it on a later visit. The deploy publishes `sw.js`
  last, with the markers (`MARKERS` in `tools/delivery-plan.mjs`).
  It takes over at once (`skipWaiting`, `clients.claim`) and deletes every older
  `kubb-` cache.
  - A page: the network first, so a device online always gets the deployed game; the
    cached page if the network fails or takes longer than 4 seconds (`NETWORK_MS`).
    `/p/<code>` falls back to the pitch page. A page not cached gets a short "You are
    offline" page with a link to the launcher.
  - A cached file: from the cache. A hashed `/assets/` file not cached (a page newer
    than the worker) is fetched and kept.
  - An avatar or badge icon (`/art/`, `src/ui/art.js`) not cached: fetched and kept,
    then served from the cache; with no network, the same picture at any size already
    kept. Badge icons are kept the first time each is shown, never at install.
  - Never from the cache: `/api/`, `version.json` (so `src/net/freshness.js` still
    sees a deploy), `versions.json`, `revision.json`, `sw.js` itself, other origins
    (the pitch server), range requests.
- **Updating.** Every deploy writes a new `sw.js` (`cacheControl` gives it a page's
  `max-age=0`); the browser finds it on the next visit, installs it whole, and it
  replaces the older cache. A tab still open on the older build keeps working: the
  older hashed assets stay published (`tools/deploy.mjs`), and freshness offers the
  reload as before.
- **Offline play.** Practice, a match against the computer (`?solo=1`) and watching the
  computer (`?watch=1`) play from the cache; a finished match's record waits in
  `pending` and is sent on a later visit (`src/game/solo-save.js`). A shared pitch or
  observing one with `navigator.onLine` false shows "You are offline" with PLAY THE
  COMPUTER, PRACTICE and TRY AGAIN (`offlinePitch` in `src/main.js`). The settings hand-off (`src/net/handoff.js`) neither
  asks nor marks itself done while offline.
- **Installing** (the owner, 2026-12-04: "Quiet install button on launcher"): the
  game's home alone has a way in (`[data-install]`, `public/js/pwa.js`). Where the browser
  offers to install (`beforeinstallprompt`: Chrome, Edge, Android) an INSTALL button
  asks it, once, and stands in for the browser's own banner; on iPhone and iPad, which
  never offer, the line "tap Share, then Add to Home Screen". Nothing once installed
  (`display-mode: standalone`), and nothing in a match.
- Tests: `tests/site/pwa.test.mjs` (the manifest, which pages name it, how the files
  are served, the built worker's list) and `tests/game/offline-client.test.mjs` (in
  Chromium: install, the server stopped, each mode offline, a new build's cache).

## Version and freshness

Two versions: the web game's own (`version` in `package.json`, 1.25.0) and the version of
each kubb-engine it vendors (`vendor/engine/engine.json`, and `vendor/engines/<mm>/` for
any older one it still plays, none since web 1.21.0; read in Lua as `engineVersion`).
The game file's "Scored by" is "Throwing Wood web <web version>" (`setClient`); records,
reports and the `with` rider carry the engine's version as `engine` / `e`.
Room joins also announce `me.engine` (the room's engine, marked `+engines`) and
`me.engines` (all the page carries), START checks the members and writes `match.engine`
on the room's engine, and `room.mayPlay` gates team and CPU control of a running match
(`docs/ENGINES.md` "Playing together").
The version policy (`LENIENT_ENGINES` is false) and version refusal cards are in docs/MULTIPLAYER.md "Engines".

- **The label** (`src/site/release.js`): every app shows its own version with the Kubb
  Engine's beside it, `<app version> (<engine version>)` (Jamie, 2026-11-20). On the web
  that is `package.json`'s version and the full version of the newest engine the page
  carries: `1.26.0 (1.13.0)`. Nothing but that engine's version is in the parentheses, and
  the web commit never shows. The release is `{ version, web, engine, also, text, detail }`
  (`text` the label; `also` the older engines and `detail` their "Also plays ..." line,
  `[]` and null while the site carries one engine, `docs/ENGINES.md`, kept in
  `/version.json` in that shape because the iPhone and TV apps read it; the page shows
  neither). The build (`tools/build.mjs`
  `releaseOf`) reads the version from `package.json`, the web commit from `GITHUB_SHA` in
  CI or `git rev-parse HEAD`, and the engines from the vendored set; it puts the release
  in the game pages' config (`config.release`) and writes it as `/version.json`.
- **Shown** small, in the shared type tokens: "Version 1.26.0 (1.13.0)" at the foot of
  every reading page (beside the link to the engine page), and the label at the foot of
  MENU in the game.
- **Exact identity** is the web commit: freshness (below) compares it, and a feedback
  report carries the label (`build.label`) beside `build.version`, `build.commit` and the
  Lua bundle it played on.
- **Never on the wire or in a match.** The pitch's `me`, an action's `c: "web"`, the
  lobby document, `meta`, a kept replay, an embed and a share name only the engine a match
  was played on, never the app's version, so a web player and an iPhone player look the
  same there.
- **Freshness** (`src/net/freshness.js`): the client fetches `/version.json` with
  `cache: "no-store"` when the page becomes visible again (at most once a minute) and
  every 10 minutes while it is visible. When the deployed web commit is not the one the
  page was built from, `src/ui/update.js` shows a small notice, "A new version is out",
  with RELOAD and LATER (under MENU on a wide screen, just above the dial on a tall
  one, beneath any card). It never reloads on its own. On a shared pitch with a match
  on it offers no RELOAD ("reload after this match") until the match is over. When the
  deploy changed the engines the site plays (`enginesChanged`: one dropped or added), the
  notice says "A new version is out: reload to keep playing with friends", and a lobby
  whose players share no engine asks at once rather than at the next ten minutes
  (docs/VERSIONS.md). `/versions.json`, what is current for the iPhone app, is a
  different file (docs/VERSIONS.md).
- **Never cached**: `tools/delivery-plan.mjs` publishes `version.json` with
  `Cache-Control: no-store, max-age=0` (the site's cache policy has `MinTTL` 0, so
  CloudFront keeps none of it), after every page, beside `revision.json`; `tools/deploy.mjs`
  checks the live bytes and that the header says no-store.

## Tests and screenshots

- `tests/game/plan-client.test.mjs` (Playwright): dragging ARC lands between the old
  15-degree steps and its header follows; TILT takes a value off its ticks, reaches 20
  either way and an arrow moves it a tick, SPIN (KUBBS) 3; a kubb's spin is the next
  kubb's; ARC open is the side view until it closes and a TILT drag peeks; the plates
  open one at a time and close on Escape, a tap outside (which still aims) and their
  band; the keyboard reaches each plate, Enter opens it with its control focused, the
  arrows step it and Escape gives the focus back, in the design's Tab order; and in every
  layout (a wide screen with the clock right and left, a tall phone with the clock and
  with the linear meter right and left, a phone on its side with the meter right and
  left, a 390 x 664 window) the column is where and as big as `layout.js` plans, at the
  edge away from the meter, and each plate, closed and open, overlaps neither the meter,
  the minimap nor the header, the minimap does not move while one is open, and each
  control's hit area is at least 44 px across its drag.
- `tests/game/settings-client.test.mjs` (Playwright): `/settings/` from the web game's
  page replaces a device's typed name with a generated one and shows no text field, has
  no match option and no level of your own, keeps the device's older level, and what it
  sets is what the game reads; the first run rolls a name, SHUFFLE rolls a whole new one
  with no KEEP or picker, a stepper steps its word and keeps the other, the keyboard
  reaches every control of the row in order and a pick is announced; a segmented bar is
  one Tab stop with the arrow keys, Home and End inside, the chosen part ink with paper
  type and the ring 3 px of ink 2 px off; MENU's grid, Settings with the device's rows and
  DONE back to the menu, the practice pitch's Scene only in practice, Raising
  in a match by hand; the solo card's name row is the match's name, and a pick in MENU's
  Settings is the next card's; the lobby's "You are" row and the room hears a pick.
  `tests/render/scenes-0.15.test.mjs` is every scene and the fallback, the Kid line,
  the spin threshold, rings timed from impacts (and impacts changing no hash), the Kid
  words and flags, the spoken rest, and the cards' rows from the engine per scene.
  `tests/game/player-name.test.mjs` is the first run, the typed name replaced, saveName,
  the display check, the "II" rule and `prefsDevice`.
- `tests/game/design-client.test.mjs` (Playwright): Play the computer's order (the name
  row, Throw, Scene, Computer level, Opening, Raising, Wind, Throw to go; no Surface or
  Kubbs row on any scene, Black & White included, and a kept set plays Classic), HOME quiet at the left and START go at the right; the header's words,
  numbers, colours and spoken label, MENU in its plate, and hidden under a dimming card;
  the winner card's buttons; and on each card nothing under 14 px, every control 44 px
  tall (48 on a touchscreen) and one go.
- `tests/game/names-fit-client.test.mjs` (Playwright): every name from `names.all`,
  measured in the game's fonts, fits the name row, its steppers, the lobby and the header.
- `tests/game/names-client.test.mjs` (Playwright, the local pitch server): a page that
  sends a typed name is "Player 1" to everyone and still plays; two members with one
  name are "Mighty Maple" and "Mighty Maple II"; the host's team name for a side of
  several is seen by all and carried by the match; a forged snapshot's match is not
  shown, and a start naming a typed name is refused `bad-name`.
- `tests/game/levels-client.test.mjs` (Playwright): a device from before keeps its
  level, passed as before though nothing shows or sets it; the solo card's Computer level
  sets the computer, and neither the card, its You row nor MENU has a level of your own;
  on a pitch the host sets the computer's
  level, a watcher reads it, and the match starts with it. `tests/game/throw-level.test.mjs`
  is the move across, `tests/game/plan-sliders.test.mjs` the controls' values and marks.
- `tests/game/stand-client.test.mjs` (Playwright): no WALK; a drag on STAND (mouse on a
  desktop, a finger on a portrait phone) puts the thrower at `groundAt` and the engine
  clamps it at the corners, with the caption shown, the circle kept and nothing thrown; a
  tap and a drag on the pitch aim and never walk; after STAND the linear meter's stroke
  throws from STAND's place; the arrow keys step 0.25 m and A still walks.
  `tests/game/stand-pad.test.mjs` is the pure map and words.
- `tests/game/labels-client.test.mjs` (Playwright): BATONS | KUBBS shows the one in use
  and the rail agrees; the menu's row labels, and Sound On/Off mutes.
- `node --test tests/game/` (part of `npm run check`): `layout.test.mjs` is pure;
  `client.test.mjs` builds `dist/`, serves it through `tools/preview.mjs` on a free
  127.0.0.1 port and drives Playwright's Chromium: practice loads with no console errors; a
  mouse swing throws and returns to aiming; dragging the circle changes the engine's aim; a
  solo match plays our throws, the computer's WATCH turn and a hand-off back; watching the
  computer throws for both sides with no card, keeps going with `document.hidden` faked,
  and starts the next match by itself after the winner card; watching starts in the wide
  view, switches by the button and V (remembered over a reload), keeps one camera through
  both teams' throws and plays to a winner, while a solo match has no switch; a portrait
  phone (isMobile, touch) throws by touch; the linear meter registers the same back and
  stop as the clock by mouse and by touch, the menu's Meter switches and remembers, and a
  phone on its side keeps the linear meter at either edge (MENU or the rail 10 px off its
  body, a tap on its lane does not throw, a stroke high in the meter's half throws with
  POWER ON and ARC ON); a stroke in the linear meter's throw zone throws with
  POWER ON and ARC ON by touch (portrait) and mouse, and a tap there still moves the
  circle; a finger's drag from the circle or from elsewhere on the pitch moves it half the
  finger's travel; a touch outside the clock's ring throws on a portrait phone, and a tap out there
  still moves the circle; with Throw side, Left the
  linear meter (portrait and desktop) and the clock (desktop) lay out clear of the plan's
  sliders and buttons, the rail, MENU and the practice tray and throw, and Settings' Throw side switches
  and remembers. `tests/render/linear.test.mjs` is the meter's geometry (both sides),
  `tests/render/dial.test.mjs` the dial's (its finger track too), and `layout.test.mjs`
  checks both sides and the finger track's room, and on a phone on its side that the
  panel's bar clears the kubb being raised and the punishment half's near baseline (and
  lifts the scene on a window too short for it). `multiplayer.test.mjs` runs `tools/pitch-dev.mjs`
  on a free port too and plays a shared pitch (docs/MULTIPLAYER.md "Tests"). Both are
  skipped with a notice when Chromium is not installed (`npx playwright install chromium`).
- `window.__kubb` (engine, game, sound, cards, menu, config, and on a shared pitch `pitch`)
  exists only on 127.0.0.1 or localhost (since web 1.8.0 `?test=1` turns nothing on
  anywhere else, the production site included). There too, `?pitchserver=ws://...`
  points a pitch at another pitch server and `?api=http://...` the page at another api.
- No test saves screenshots unless asked: `KUBB_MP_SHOTS=<dir>` makes the multiplayer
  test save the lobby's, `KUBB_NUDGE_SHOTS=<dir>` the nudge's and `KUBB_SEAT_SHOTS=<dir>`
  the computer seats' (a folder under `build/`, which is gitignored, is the place).
  `node tools/render-shots.mjs` writes the renderer gallery's pictures, at 1280 x 768
  and 390 x 844, to `build/render-shots/`.

## Not done yet

- Portrait zoom crops the outer kubbs of the far baseline; the pan follows the target.
- `public/game.css` is linked by a plain path, not a hashed asset name.

## Grip comparisons for future playtests

Use forehand as the reference for baton shots and backhand as the reference for
standard kubb drilling. An experienced player may use a backhand baton from
an advantage line to reach a very close target with more end-over-end turnover.
Use that shot to calibrate the contact angle. For kubbs, compare a backhand
drill with a beginner's sideways forehand toss into the same group. Record the
first contact, bounce and final resting place.
