# A shared pitch

What happens on `/p/<code>` (without `?solo=1`): the lobby, then a match played by
everyone on the link, each on their own screen. The contract is docs/DESIGN.md 4.3; the
pitch server and its wire are `backend/pitch-server/PROTOCOL.md` (docs/PITCH-SERVER.md);
the calls that are not live (replays, shares, reports, records) are the api,
`backend/api/API.md`; the Game's seam is docs/CLIENT.md. This is the client as built.

| File                              | What it does                                                                                          |
| --------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `src/net/pitch.js`                | `Pitch`, the controller: joins the pitch, runs the lobby, drives the Game, sends aim and hollers.     |
| `src/net/pitch-client.js`         | `PitchClient`, the socket: join and resume, lobby writes, actions in flight, casts, reconnects.       |
| `src/net/aim.js`                  | The aim on the wire: the sender's rate and the watcher's buffer, drawn 100 ms behind between samples. |
| `src/net/api.js`                  | The HTTPS api's one call (`apiCall`), its address from the page's `kubb-config`.                      |
| `src/game/pacing.js`              | The match's online pacing, one named tune (see "Pace").                                               |
| `src/net/lobby.js`                | Wrappers over the engine's `pitch.*` document reducers (what `update(fn)` runs), and `setTeamName`.   |
| `src/net/seats.js`                | Cached wrappers over the engine's seat and actor rules.                                               |
| `src/net/room-engine.js`          | The bridge: `engine.call("pitch.<name>", args).value` on the newest engine or a named one.            |
| `src/ui/lobby.js`                 | `Lobby`, the lobby card.                                                                              |
| `src/ui/welcome.js`               | The welcome card a device new to the game sees before the lobby ("The welcome", below).               |
| `tools/pitch-dev.mjs`             | The pitch core and the api on this machine, for `npm run dev` and the tests (see Tests).              |
| `tests/net/pitch-client.test.mjs` | The socket against the pitch core: resume, retries, every socket dropped, refusals, two clients.      |
| `tests/net/aim.test.mjs`          | The aim maths.                                                                                        |
| `tests/game/multiplayer.test.mjs` | Playwright: real browsers against the local pitch server (see Tests).                                 |
| `tests/game/pitch-e2e.test.mjs`   | Playwright: two players and an observer complete a turn; the observer's dial moves between samples.   |

## The welcome

A device that has never played (no throw of its own kept: `firstVisit`, the `throwsMade`
pref the nudge counts) arriving on someone else's pitch sees one card before the lobby
(`src/ui/welcome.js`, its words in `WELCOME_WORDS`). Since web 3.0.4 it is the 3.0
polish's Join board, "Signed out: play as a guest": BACK (home), the pitch first (its
scene's picture, its name, else its tag, a Quick Pitch "Quick Pitch", and one line,
`arrivingLine`: "Beach · 🔒 PIN · Sam playing", the scene's name, a lock for a PIN, then
who is on a side), "Jump in as a guest?", the device's generated name with its face and
"A name we picked for you." (nothing is typed), PLAY AS GUEST (the go button: the lobby),
SIGN IN outlined with "Sign in to keep this game, earn badges and follow <pitch>." under
it, and the quiet JUST WATCH (the same link with `?observe=1`, docs/OBSERVER.md) and HOW
TO THROW (the how-to, then the welcome again) at the foot. Signed in, the title is "Jump
in?", the name is the profile's ("Your profile's name."), the go button PLAY and there is
no SIGN IN. SIGN IN opens the sign-in sheet and, once signed in, joins with the account.
The page has joined the pitch underneath, so the host sees the name (on the Watching line
while the card is up: a player with no side). JUST WATCH sends `leave` for that player
member before it opens the link as an observer, so the visitor stays one member
(`Pitch.switchRole`; JOIN THIS PITCH does the same the other way); PLAY AS GUEST keeps the
member it is. The host who made the pitch (`room.isHost()` at `v` 0) goes straight to the
lobby, and a device that has played before never sees it; the first visit's automatic HOW
TO THROW is not shown on a pitch link to a new device (the welcome offers it). Arriving
mid-match, the match takes the screen; PLAY AS GUEST then only closes the card.

**Join with a code** (web 1.58.0, the Arriving board; `openJoinCode` in
`src/ui/welcome.js`): a pitch's "No such pitch" card opens one sheet
that takes the whole code as the host read it out ("k7q2 xbm4 9hft": spaces, dashes and
capitals left out) or a pasted link (the code after `/p/`, whatever comes with it), shows
"Pitch K7Q2XBM49HFT" as soon as it reads as one, and JOIN opens that pitch; anything else
says "No pitch with that code. Check the letters, or paste the whole link." under the
field and keeps the letters (`readCode`), as JOIN ANOTHER. Since web 1.91.0 the home has no
sheet: Pick a pitch's one field takes the code, a link or a `#tag` ("Finding a game").

## The lobby

Arriving on the link joins the pitch (`config.pitchUrl`, `/ws?pitch=<code>`) under this
browser's member id (`kubb.member` in localStorage) as a `player` with
`me = { name, level, throw, engine, engines }`. `engine` is the
vendored engine's major.minor (`"1.4"`), read from `pitch.constants`. `throw` is the
device's throw level (engine 1.3 on: `"easy"` or `"hard"`, left out for Standard).

The lobby card (web 1.90.0, the 3.0 polish's Lobby, LobbySheets and Pickers boards;
`src/ui/lobby.js`, its sheets `src/ui/lobby-sheets.js`) shows, top to bottom:

- **The head is the pitch**: its scene's picture (a button: it opens the pitch's card,
  `src/ui/pitch-card.js`, where FOLLOW, the place and Played here live, while the pitch
  has a lasting record), its name in the display face, else its tag (an unnamed pitch;
  the code is never on screen), and one line of facts: `Beach · Nearby · 🔒 PIN` (the
  scene, the record's mode Invite, Open or Nearby, then a lock before "PIN" when it has
  one). A house pitch reads `Park · House · Beginner`; a Quick Pitch is titled "Quick
  Pitch" over `Park · today only`, and a guest reads "Sign in to make a pitch that
  lasts." under it. The owner of a lasting pitch has CHANGE SCENE (quiet) under the line
  ("The owner changes the scene" under "Finding a game"). Under the head a named pitch's tag as a chip with COPY, and
  **SHARE** at the right (beside the title when there is no tag row):
  `navigator.share` where there is one, else the clipboard (LINK COPIED, COPY FAILED).
  The record (`GET /api/pitch/<code>`) is now asked for everyone on a pitch page, signed
  in or not, for the mode, the PIN and whether it is a Quick Pitch.
- **You** (a hairline over it): the capitals YOU over your face and name, your throw at
  the right as a bar, **Easy | Std | Hard** (the `throw` pref, sent at once as
  `me.throw`, null for Standard; shown only while the room engine has `THROW_LEVELS`).
  Signed in, the profile's name, with no CHANGE. A guest's made name carries
  ` · guest`, and SHUFFLE (quiet) until they take a seat (the Names board); in a seat
  the name changes in Settings.
- **Team A** (marigold band) and **Team B** (violet band), boxes with the count at the
  right of the band (`5 of 6`), up to six a side, people and bots in throwing order, one
  44 px line each: face, name (a guest's ` · guest`), `host` (muted) on the host's line,
  and the person's throw at the right (`Easy`, `Std`, `Hard`). A bot's line is its face
  and name ("Club Bot", "Club Bot 2") with **Level** (underlined) at the right for the
  host. A member who is away is drawn faded. A side of several shows the name it plays
  as on one line under the band ("Plays as Mighty Stakes", the host's CHANGE quiet).
  Under the list **JOIN A** or **JOIN B** (not on your own side) and the host's **ADD
  BOT**, side by side, gone when the team is full. An empty side says "The bot plays
  this side." when the other has someone, else "Nobody yet."
- **Watching**: one line, "Watching Lea Moss, Tom Reyes and 4 more ›" (everyone on
  the pitch on neither team but you), which opens the list; SIT OUT (quiet) beside it
  while you are seated. "Nobody" when nobody watches.
- **The hollers** (READY!, ONE MORE?, GOOD GAME!, HANG ON) in one row that scrolls
  sideways. A holler shows for 4 s on its sender's line; your own on your You row while
  you have no seat; a watcher's under the Watching line, "Lea Moss: GOOD GAME!".
- **This game** (a hairline over it): "This game" over its line, `2-4-6 · raise by hand ·
wind off` (`· throw for first` when on, `· empty side: Club Bot` while a side is
  empty), and the host's **OPTIONS**. The host sets the options game by game (and they
  are remembered as `kubb:pitchOptions` for their next pitch); the scene, who can find
  the pitch and its PIN are the pitch's, fixed when it is made. On a phone OPTIONS (and the line, for anyone)
  opens the options in a sheet; on a wide screen they are open under the line.
- Tonight's running score, THIS PITCH'S GAMES and REPLAY, the last match's line, as
  before, after This game.
- **BACK** (quiet) at the left and **PLAY** (go) at the right for the host, allowed with
  at least one player or bot seat on one team (a PLAY the engine's `startCheck` refuses
  says the engine's own sentence, its `text`, in the lobby's note); everyone else reads
  "Waiting for <host> to start." The row stays in reach at the bottom while the card
  scrolls.

On a screen at least 1100 px wide and 600 px tall the lobby is two columns, one screen
high: the head, you, the teams side by side, Watching and the hollers at the left; This
game with its options open, tonight's score and the pitch's games at the right; the notes
and PLAY across the foot. Each column scrolls on its own. On anything narrower the same
pieces stand in one column (`.lobby-main`, `.lobby-side`, `.lobby-tail` are `display:
contents` there). The watch card keeps one column.

**The sheets** (the LobbySheets and Pickers boards): short sheets from the bottom over
the lobby, which stays dimmed and inert under them. Each has a kicker and one quiet word
at the top (CLOSE, DONE or CANCEL), a title, its body, and for the host a wood band at
the foot, "You are the host" over its quiet words. Escape and a tap outside close it.

- **A player** (any face or name in the lobby, a watcher's row): kicker "Player", CLOSE;
  the face at 64, the name, "<Scene> king · <city>", the tag chip; "Top badges", three
  coins with name and level; **VIEW PROFILE** (plain, the whole width: the whole
  profile, `src/ui/player-sheet.js` opened full); **MUTE HOLLERS** (quiet; not on your
  own). A guest: "<name> · guest", "No profile yet.", MUTE HOLLERS. The host's band:
  **MOVE TO TEAM B** (or A; a seated player, as their own JOIN would: the engine's
  `joinTeam` written by the host) and **REMOVE FROM PITCH** (the pitch's `kick`, asked
  first).
- **A bot**: kicker "Bot", CLOSE; its face and "Club Bot"; for the host the capitals
  LEVEL over **Beginner | Club | Pro**, the level's line under it, and **REMOVE BOT**;
  everyone else reads the name and the line. The lines: Beginner "Tosses its kubbs and
  misses plenty.", Club "Hits its share and drops its kubbs in loose groups.", Pro
  "Rarely misses. Drops tight groups."
- **Who is watching**: kicker the pitch's title, DONE; "Watching · 6"; a row each (face,
  name, a guest's ` · guest`, a chevron) that opens that player's sheet. No kick on the
  list: the host's REMOVE FROM PITCH in the player's sheet takes a watcher off.
- **Add a bot** (ADD BOT, the host's): kicker "Team B", CANCEL; "Add a bot"; three rows,
  Beginner Bot "Tosses its kubbs and misses plenty. Good for learning.", Club Bot "Hits
  its share and drops its kubbs in loose groups.", Pro Bot "Rarely misses. Drops tight
  groups. Bring your best."; a tick on the last level picked (Club at first). One tap
  seats that bot last on the team and closes. **Level** on a bot's line opens the same
  rows under the bot's name.
- **This game** (OPTIONS): kicker the pitch's title, DONE; "This game"; the host's rows
  as capitals over a full bar: FIRST TURNS **2, 4, 6 | 6 batons** ("The first team throws
  2 batons, the next 4, then 6 each." or "Every turn is 6 batons, the first one too."),
  RAISE KUBBS **By hand | Auto**, WIND **Off | Light | Strong**, THROW FOR FIRST **On |
  Off** ("A throw at the king picks who goes first." or "Team A throws first."), and while
  a side is empty AN EMPTY SIDE PLAYS AS. Everyone else reads the same rows as words
  ("Wind ...... Off") and "<host> (host) sets these." The throw is each player's own,
  in their You row, never here.
- **Change scene** (CHANGE SCENE, the owner's): kicker the pitch's title, DONE; "Change
  scene"; the nine tiles, the picked one ringed in marigold, and "Beach · Starts with the
  next game." A tap picks (the pitch behind shows it), DONE keeps it (PUT
  `pitch/<code>/scene`), a tap outside or Escape puts it back.
- **Remove a player** (REMOVE FROM PITCH): a card, kicker the pitch's title, "Remove
  <name>?", the sentence as before, CANCEL (quiet, left) and REMOVE FROM PITCH (plain,
  never marigold).

**Making a pitch** (web 1.74.0; Jamie, 2026-12-10: "the pitch and the game are
different. The pitch is the scene, its mode, a possible PIN code. Those are not
changeable. A game (progressive open, auto Kubb raise) are per game and changeable by
the players."). The maker of a new pitch (its host at `v` 0, not a house pitch, not an
observer) sees one card over the pitch before its lobby (`src/ui/make-pitch.js`), with
the kicker NEW PITCH, the title "Make your pitch" and the line "Pick these once. They
stay with the pitch. The game's options are in the lobby." In order:

1. **Scene**: the nine tiles in their three labelled rows and the picked scene's line,
   as the scene picker draws them; the pitch behind the card shows each pick. The first
   pick is the host's last scene (`kubb:pitchOptions`), else Park. Under them, for a
   lasting pitch while typed names are on, **Name (optional)**: a box to type one, with
   "Leave it empty and the pitch goes by its tag." under it. Nothing is spun (Jamie,
   2026-12-10: "the pitches should either be known by their tag, or a name given to them.
   Never the name generator."). A Quick Pitch has no name: it goes by its tag.
2. **Who can find it**: Invite only (the default), Open, or Open, nearby (offered only
   with the pitches switch on), with its note under it (the lobby's words). Open, nearby
   needs a signed-in maker and where the pitch is: USE MY LOCATION, or "Or pick a town"
   (the city search), and "Its spot is kept to about 1 km. Others see only how far away
   it is." Signed out, it says "Sign in to put this pitch in Pitches near me." and MAKE
   waits.
3. **PIN to get in (optional)**: four numbers, or empty for none, with "Leave it empty
   and anyone with the link gets in. With four numbers here, anyone new needs the link
   and the PIN." Offered only over
   revision 3 (the pitches switch on): revision 2 cannot set a PIN.

**Two kinds of pitch** (3.0; Jamie, 2026-12-10). With accounts on, a signed-in maker
makes a **lasting pitch**: every step above. A guest is never stopped at a sign-in wall:
their card makes a **Quick Pitch** (Jamie, 2026-12-10: "lets officially call ephemeral
pitches "Quick Pitch". Drop the couch term."), the
scene and its name only, then "Quick Pitch" with "For the friends you send the link to.
It ends a day after everyone leaves. Sign in to make a pitch that lasts: open to others,
nearby, or with a PIN." and SIGN IN. A Quick Pitch is Invite only, never
listed, with no place and no PIN. SIGN IN opens the sign-in sheet; signed in, the card
comes back with every step, on the scene picked; closed, it says "Not signed in. You can
still start a Quick Pitch." With accounts off there is no sign-in and the card asks
every step it can, as in web 1.74.0. How long a Quick Pitch lasts is the pitch server's
(24 hours after the last person leaves, PROTOCOL.md 4d).

**The pitch record** (web 1.76.0; API.md "The pitch record", PROTOCOL.md 4d). START A
PITCH links go to `/p/?make=1` (the home's buttons, Playing now's, a join error's), and
with the `pitches` and `accounts` switches on and engine 3.0 the card comes **before** the
page joins anything. MAKE THE PITCH sends `POST /api/pitches`: signed in, `{ name, scene,
mode, point? (nearby only), pin? }`; a guest, `{ name, scene, quick: true }` (with names
off the name is spun from the scene's words, as the api takes only the engine's names).
The api answers the pitch and its 12-letter code; the page takes that code as its address
(`/p/<code>`, `make` and `open` dropped) and joins it, its first join carrying the PIN like
anyone's. The pitch server writes the scene, who can find it and the name into the first
lobby from the record; the maker's page, its host, then writes the game's options and
`setPitch` with the same three fields, which settles the scene's surface, set and wind and
changes nothing the record holds. A refusal (`bad-name`, `bad-point`, `slow-down`,
`signed-out`, any other) is said in the card, which stays. On a pitch the api made
(`fixed`: this page made it, or the server refused a change `fixed`, said as "This pitch
keeps the name and scene it was made with.") the page sends no `pin` frame and no scene or
name change. The page writes the record's tag with `setPitch` too, so the lobby shows it
at once. The web does not ask `GET /api/pitch/<code>` on a join (a
pitch from before 3.0 would log a 404 on every join); `findingApi().pitchRecord` is the
call, and a code with no record answers 404, from CloudFront as HTML, so the status
decides. A write that changes a game option from anyone but the host is refused
`not-host`, said as "Only the host can change that." A faded pitch's join is refused `faded` with its name and scene: the card "This
pitch has faded." on its scene, under its name, "No games here for 90 days.
Its games are kept, but no new game starts here. Start a pitch of your own.", START A
PITCH and HOME. With a switch off, or a link without `make=1` to a pitch nobody has
written, the card is shown over the new pitch and writes the document as below.

MAKE THE PITCH (go) and CANCEL (home). MAKE lists the place first (Open, nearby: PUT
`pitch/<code>/place` with `listed: true` and the maker's proof); a refusal is said in
the card, which stays, and nothing is written. Then it writes the document and sends the
PIN, and the lobby opens. On engine 3.0 (web 1.75.0; feature `pitchFixed`) the document
is the game's options by `setOptions`, which takes no scene, then the pitch's own fields
by `pitch.setPitch { scene, open, name }`, `open` written both ways; on an older engine
the scene goes in `setOptions`, then `setAccess` and `pitchName`. Both land where 1.13
reads them (`settings.scene`, `open`, `pitchName`), so the 2.0 apps see the same pitch. A
3.0 client never sends `setAccess`, and the host's later option writes send the scene
only to an older engine (`gameOptions` in `src/net/lobby.js`). A reload
before MAKE shows the card again. Nothing on the card changes afterwards: the lobby shows
the scene, Who can find it and the PIN read only, for the host too, and a host who took
over keeps what the pitch was made with. Local tests not about it make a pitch as before
(the `testMakePitch` pref).

**The throw to go** (engine 1.4) is on by default, though the engine's own default is
off: the host writes `settings.togo` "on" (or "off" when their last pitch had it off)
with `setOptions` when it makes the pitch, and, once a document, into a pitch with no
`settings.togo` that has not started while the room engine has the row (a pitch made
by an older host). A room on 1.0 has no row and never gets the setting.

Teams change only between matches. A member who leaves the pitch for good is taken off their team by the host's browser.

## Computer players

The owner, 2026-11-22: "In online play we should be able to add computer players to the
match, with a specified level. I may have three friends and we want to play a team of
three computers (two at club and one at pro). Or we want to play 2 v 2 where Tyler and I
each have a pro computer player as a partner." Since engine 0.17 (its docs/PITCH.md
"Computer seats", docs/SESSION.md "Computer players") a team holds people, computers or
both, six at most together, each computer at its own level. The numbers and words are
docs/SYSTEM.md "Computer seats".

- **The seat.** A computer player sits in its team's list in its place in the throwing
  order by a seat id no member can have (`"cpu:1"`), its record in the document's
  top-level `computers` (`{ level }`; `name` only on a seat from before engine 3.0.3).
  The host's ADD COMPUTER writes `pitch.addComputer` (at Club, with no name or seed), the
  seat's level bar `setComputerLevel` (Beginner, Club, Pro), ↑ ↓ and TO A / TO B
  `moveComputer` (a place in the order, or last on the other team) and REMOVE
  `removeComputer`, through `src/net/lobby.js` like every lobby write. Everyone else
  reads the row, "Club Bot" (the level is in the name, so no bot mark) or, for a
  generated name, "Bold Birch · bot · Pro". A row whose id `isSeat` says is a seat is
  drawn from `computers`, never looked up as a member.
- **Bot names (engine 3.0.3).** A seat's name is the lineup's:
  `pitch.lineup({ doc, members, engine })` with every member on the pitch, watchers too, as the pitch has them
  (not `speakAs`'s copy), on the next match's engine (`Pitch.lobbyLineup`). When every
  member announces `me.features: ["botNames"]` with an `engine` naming 3.0.3 or later, a
  seat with no kept name is named by its level, "Club Bot", "Club Bot 2" for the second
  of a level on a side; otherwise a generated name rolled from its seat number (what 3.0.0
  to 3.0.2 take); on 1.13 or 2.1, "Computer". The lobby shows that name and START plays
  it (`checkedLineup` keeps a bot name on a seat only). The web announces it on join and
  on every `me` through `pitch.announce` ("3.0.3+engines"). A match against the bot
  alone (solo, a pitch's empty side) still names that side "Computer", which the share
  check and older engines require; the page shows it as "Club Bot" (`shownSide`).
- **Kid matches.** Kid mode is gone from Throwing Wood (Jamie, 2026-12-09: "remove kid
  mode from throwing wood entirely"; docs/CLIENT.md "Kid matches"): the web offers no
  Kid on a pitch, on any engine. The empty side's row is Beginner, Club and Pro
  (`withoutKid` over `pitch.optionRows`, which takes Kid out of 1.13's row; 2.1's has
  none), there is no "Kid match" switch to turn on, and a host's kept Kid goes into a new
  pitch as Beginner (`levelShown`). Engine 2.1 never plays a Kid match on a pitch
  (`setOptions` takes none, an older document's Kid reads as Club).
  The App Store's iPhone app (2.0) still plays Kid on a pitch on 1.13, and nothing it
  does changes (Jamie's rule: never break 2.0). The pitch server takes its Kid match like
  any other and never refuses one (backend/pitch-server/PROTOCOL.md "Kid matches"). On
  such a pitch the Computer setting is the match's: Kid there with any computer in the
  match makes a Kid match, every computer plays as the Kid computer, and the seats read
  Kid (each keeps its own level, which comes back when Kid is switched off). The web
  joins and plays it on 1.13 as ever; a web host of a document that already says Kid
  (with no empty side and a seat on the pitch) sees a "Kid match" Off / On switch only
  to turn it off.
- **START.** `lineup` has each seat in its place (`cpu: true`, its level); a side of
  computers only is not empty. `startCheck` refuses a lineup with no person, a team over
  six or a seat's bad level, with `why` and a sentence, `text`, which the lobby shows.
  The match header's `players` keep `cpu` and `level` on computer players, and a team of
  several (people, computers or both) plays under the host's team name.
- **Who throws.** The team's throwing order decides every throw, so a computer partner
  takes its share of the batons, and the kubbs go round a team with a computer in it
  turn by turn. A computer player's throw is the host's browser's (`control.cpu`, the
  engine's `need.cpu`): no person ever gets controls for it, and everyone else sees it
  arrive as the host's action. A host change mid-throw gives the new host's browser
  `control.cpu`: it adopts the pitch's snapshot and throws (`refreshSeat`).
- **What the rules give the team.** A team with a person on it raises and places
  punishment kubbs by its people (any of them connected); a team of computers does it
  itself, at its strongest player's level, and the raises are watched from the next
  throw need's `setup.settled` (docs/SYSTEM.md "Watching a raise").
- **What is shown.** The header's line ends "· computer · Pro" while a computer player
  throws, the status pill says "BOLD BIRCH THROWS · COMPUTER · PRO", and the hand-off
  (and the watched turn's banner) adds "Bold Birch throws first · computer · Pro" when
  the turn opens with one (`card.handoff.throwerCpu`). The winner card, the score sheet
  (`[Throw Levels]` names each computer player with its level), the replay, the embed
  and the share card name computer players by their generated names: the
  engine's, from the match.
- **Open games.** `openListing`'s `seats` is the twelve places less the seats.

## The document

One shared lobby document per pitch, written with compare-and-set (`set {v, doc}`: the
server takes it only at the version this browser read; `PitchClient.update(fn)` runs `fn`
again on the newer document when another write landed first). Only the reducers in
kubb-engine's `pitch/lobby.lua` write it, through `src/net/lobby.js`:

```js
{
  v: 1,
  teams:    { A: [memberId | seatId, ...], B: [...] },  // throwing order, 0 to 6 each
  computers: { seatId: { level, name } },      // engine 0.17: only while a seat exists
  teamNames: { A, B },                         // the host's team names (setTeamName)
  pitchName: "Driftwood Cove",                 // 2.1: the pitch's own name (below)
  options:  { surface, opening, raising, wind, set },
  settings: { computer, scene },               // engine 0.9: the computer's level, the scene
  open:     false | true,                      // listed under Open games
  started:  false | true,
  n:        0,                                 // matches started on this pitch
  match:    null | {                           // the header only
    n,                                         // this match's number
    players: { A: [{ id, name, cpu?, level? }], B: [...] },  // frozen at START
    cpu:     "A" | "B" | null,                 // the computer's side
    host,                                      // who started it
    engine,                                    // the match's engine, major.minor ("0.9")
  }
}
```

The match itself is not in the document. The pitch server holds it: its number `n`, the
actions committed `seq`, the hash after the last `h`, its log of actions, the snapshot
the last action carried, and `meta` (below). Every `joined` and `state` frame carries the
document and the match's head together.

Unknown top-level keys survive every reducer, including START and REMATCH. Empty
objects, empty arrays and nulls stay distinct across the bridge. A snapshot is carried as
the text the engine gave: it is never `JSON.parse`d and written back (that would turn
`3.0` into `3` and change the hash).

A pitch nobody has written is `v: 0` with no document; it reads as a fresh lobby. Before
opening the live socket, the page asks its configured api whether the code is a sealed
match against the computer (`GET /api/replay`, docs/CLIENT.md "Sharing a match").
A shared result opens in place. A failed lookup offers TRY AGAIN on the same link.
A socket-only setup joins directly.

**`meta`**, sent once with START and kept by the server beside the log: what a replay
needs besides the actions, in the engine's own replay shape (`replayOf`, `isReplay`):

```js
{
  v: (1, setup, engine, version, players, cpu);
}
```

`setup` is the engine's `newMatch` options, `engine` the match's major.minor ("0.9",
which picks the engine a replay plays on), `version` the full version the host started it
on ("0.9.0", for the records), `players` and `cpu` as in the header. The server adds `n`, `h0` (the hash at START) and
the log `[{ a, h, ts }]`; the api keeps `{ ...meta, n, h0, log, hash, snap }` once the
match is over (API.md). Nothing about `meta` is read by the server.

**Open games**: while the document says `open`, the host's browser tells the pitch what
to list, `open { open: { seats: 12, state } }` from `openListing` (`state` is `waiting`,
`playing` or `over`; the server counts the players itself), sent when it changes; `open:
null` when the host makes it invite only. A new host sends it afresh. The web game's list
reads the pitch server's `GET /open` (`public/js/open-games.js`).

**START** (the host): the lineup is the lobby's teams with each member's name and level,
each name checked ("Names" below); a side of several plays under the document's
`teamNames` (rolled now if missing), a side of one under its player's name; an empty
side is the computer. The host's browser makes the match (`engine.newMatch` with
a random seed, each player's `key` = their member id) on the room's engine
(`docs/ENGINES.md` "Playing together": that engine's `pitch.startCheck` and
`pitch.startMatch` receive the current members as `pitch.speakAs` gives them), then sends
one `start { v, doc, n, h, snap, meta }`: the document with `started: true`, `n + 1` and
the header, and beside it the snapshot, its hash and `meta`. The server takes it only at
`v` (a write that crossed it means another try from the top, at most three). Team A
throws first.

## Names

Every name on a pitch is a generated one (docs/CLIENT.md "Names"; the engine's
docs/NAMES.md section 6). A client offers only generated names, but a client is not
proof, so each boundary checks:

| Where a name enters                                                                       | Who checks                                                                                                                                                   | When it fails                                                                                 |
| ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------- |
| a member's `me.name` (join, `me`, waking)                                                 | the pitch server (`checkedMe`, `backend/pitch-server/core.mjs`)                                                                                              | dropped, never refused: the member stays, with no name, shown to all as "Player n"            |
| the document's `teamNames`, the header's players, a start's `meta` (players, setup teams) | the pitch server (`badNames`, on `set` and `start`)                                                                                                          | refused `bad-name`: an honest page never sends one                                            |
| any name a page shows                                                                     | the engine, for the page: `names.check({ document, members })` (`Pitch.docNames`)                                                                            | the default for its place, "Player n" or "Team A"/"Team B"                                    |
| a match's snapshot (drawn by the engine)                                                  | the engine, for the page: `names.check({ snap })` on entering, and `restore` with `names: "check"` on every adopt (entering, joining part way, every resync) | the match is not shown: "This match has a name the game did not make, so it cannot be shown." |

"Player n" is the engine's own name for a player with none: n is their place on their
side, as `lineup` numbers them, so the lobby, the host's START and every page agree.

**Words added in a patch.** Adding words to the lists is an engine patch, so a page on the
newest patch can make a name from a word an older client's engine lacks, and that client
refused the match. Since engine 1.13.11 the site serves the newest engine's words at
`/names-words.json` (docs/VERSIONS.md "/names-words.json"), the same words the pitch server
checks with, and an app gives them to its engine (`names.extend`), so its checks take every
name the web makes. The web needs none: its engine is the newest.

**What a client that sends a typed name sees** (an old build, or anyone sending their own
messages; no older iPhone build can join a web pitch since the site carries only the
newest engine): the pitch takes its join, drops the name, and every page, its own
included, shows it as "Player 1" (its place on its side; a watcher, its place on the
pitch). Its own name row, if it has one, still shows what it sent: that text goes
nowhere. It can sit on a side and play; START puts it in the match as "Player n". If it
writes a team name or starts a match naming a typed name, the pitch refuses the write
(`error bad-name`). Others never see its text.

**Typed names (3.0).** A signed-in player's typed name comes only from their signed card,
and only on a pitch made through the api's record (PROTOCOL.md "Typed names"): the pitch
server keeps that one typed `me.name` and no other, shows it to revision 3 connections
alone (revision 2 sees "Player n"), and takes it in a write or start only on a 3.0 match.
A page sends it only when `typedSafe` says every other member carries 3.0; otherwise it
sends `names.fallback`'s classic name (docs/CLIENT.md "Names", "Typed names"). Team names
and computer seats are never typed.

**Two members with one name** are told apart in the lobby only: the second (by the
pitch's join order) shows "II", the third "III" (`apartNames`); the name itself is
never changed.

**Themed words (engine 2.1).** 2.1's lists add themed words the App Store's 2.0 iPhone
(engine 1.13.10, no `names.extend`) cannot read. A web page sends its name in classic
words (`names.fallback`) unless the pitch is open, its next match's engine is 2.1 or newer
and every other member carries 2.1 or newer, and a host starting a match on 1.13 puts
every name in it in classic words (docs/CLIENT.md "Names", "Themed words and the 1.13
engine"). The pitch server, which checks with the newest words, takes either.

**The pitch's own name** (3.0; only while `socialOn("accounts")`). A pitch is known by a
name its maker typed or by its tag, never a spun one (Jamie, 2026-12-10: "Never the name
generator"). The typed name is the record's, written into the document's top-level
`pitchName` by the pitch server and the maker's `setPitch`, with the tag as `pitchTag`.
The lobby's title is the name, with the tag under it, or with no name the tag alone; there
is no SPIN AGAIN. A name the game spun (2.1 to 3.0's makers, still in old documents and
records) is never shown: `pitchNameShown` in `src/net/pitch-names.js` takes only what the
engine's `pitch.checkName` says is typed, and the api answers a spun name as null
(`backend/pitch-shown.mjs`), so those pitches go by their tags with no migration. The
lists (Playing now, your pitches, the tag page, the pitch card) show `pitchTitle`: the
name, else the tag. A house pitch shows its fixed name (`pitch.houseNames`, from
`house.level`). The document was
chosen over the api's place (PUT `/api/pitch/<code>/place`, which needs a signed-in maker
and a town): it is the simplest store that every pitch has, an unknown top-level key every
engine's reducers keep (1.13's too, checked by `tests/net/pitch-names.test.mjs`), so a 2.0
iPhone carries it through its writes and never shows it.

## Engines

Room reducers, seat decisions and sync decisions are kubb-engine's `pitch.*`
calls over the same JSON bridge as the session (`kubbCall`). The engine's `docs/PITCH.md`
is their API; its 8,851 recorded vector steps cover the rules. There is no second
JavaScript implementation. `useRoomEngine` reads the newest engine's constants once
during boot; tools that use these wrappers initialize it too. A page carries older
engines beside it: since the owner's rule of 2026-12-08 (`docs/ENGINES.md`) the engine a
new minor replaces stays live until a person retires it, and each live older engine,
once loaded, is registered with the room's logic too (`useOlderEngine`), so its calls
name its major.minor ("Engine 1.4 on a mixed pitch" and "On a mixed pitch" below describe
how the page plays one). Today the page carries the newest, 2.1, and 1.13 live beside it
for the App Store's 2.0 apps (web 1.45.0). A pitch plays
on the room's engine, the newest every player and the host carry: with an App Store
iPhone a minor behind, the live older one; among web tabs, the newest. Practice, solo
and watch start on the newest. A player on a client older than every live engine leaves
no engine in common: both the host and that player are told "This pitch needs the
newest version of the game", and START is off.

Every web build from PR #40 sends its engine’s major.minor in join presence; from
engine 0.8.1 the page sends the room's engine marked `+engines` and every engine it
carries (`docs/ENGINES.md` "Playing together"). `LENIENT_ENGINES` is false. START
checks the host and seated players. When they share no engine the lobby says who and
what to do and START is off. A running match must also name its engine, and is played
only on it. Equal major.minor versions can play across patch releases.

Before taking control of a running match, every member calls `pitch.mayPlay`, including
watchers who could become host and run the computer. A refusal gives no team or CPU
control and hides the player's resignation action. The house-style card says:

- Pitch newer: "This pitch is playing on a newer version of Throwing Wood. Reload to
  join." with RELOAD and WATCH.
- This client newer: "This pitch is playing on an older version of Throwing Wood. Ask
  the host to reload." with WATCH.

A guest on a team in the lobby checks the host's announced engine too. A host whose
START is refused sees which players need to reload; no match is committed.

### Engine 1.4 on a mixed pitch

The site carries 2.1 and, live beside it, 1.13 (`docs/ENGINES.md`): a pitch with a 2.0
iPhone on it plays 1.13, and a player on any other minor has no engine in common with the
web, so START is off and that player is told to update. A pitch with a player on a live
older engine is played on it, and every control is keyed on the match's engine, so what
follows is how the page plays a 1.4 or 1.0 room when it carries that engine.
1.4's controls are
1.5's too, so a 1.4 match looks as a 1.5 one does but for the blind throw to go and
engine 1.5's checks ("On a mixed pitch", below). The
lobby is drawn from the room engine's `MATCH_OPTIONS` and constants, so on a 1.0 room
there is no Throw to go row, no Throw row and no throw words in the roster, and the
host writes no `togo`. The match then runs on the 1.0 engine on every web page: no
throw to go, no view from one side (`setView` is a 1.4 call; on 1.0 the pitch turns at
a change of ends as before), raises one kubb after another with the client's own raise
camera and `{ type: "raise", choice }`, punishment kubbs without `frame`, and no throw
level (the `throw` the page announces is ignored). Nothing of 1.4 shows broken: each
control is there only when the match's engine gives it.

## Checked move by move

Since web 1.8.0 a match on engine 1.5 is checked move by move on every page: no member
has to trust another's browser (the engine's docs/SESSION.md and docs/PITCH.md, "... you
do not have to trust"; the pitch's member keys, revision 2, make the sender of each
action one the pitch has authenticated). Feature-detected (`engine.has("applyFrom")`,
`pitch.features`), never by version: `Pitch.trusted()` in `src/net/pitch.js`.

- **Every incoming action through `applyFrom`** (`drain`, `Game.applyRemote` with
  `{ from, ctx }`): `from` is the act frame's `m`, `ctx.host` the host as of that frame
  (the socket stamps each act with `this.host` as it reads it, host frames coming in the
  same order; an act replayed in a resume carries `hosts`, every host of the match),
  `check: true`. A throw for the other side, a resignation for a team the sender is not
  on, an action from someone who plays neither side, the computer's throw from anyone
  but a host when it is not the engine's own, and a person's throw or baton to go the
  dial cannot make are refused before anything changes. The action goes in as it came:
  nothing on the way builds or copies an action field by field (the pitch client, the
  recorder, reports, shares and replays pass the engine's action through as JSON), so
  1.5's `launch.tip` arrives with every throw. The hash is still compared after.
- **A head is never taken on trust.** Offered a head (a full `joined` or `state`, a
  gap, a hash that differs), the page asks `pitch.decide` with `verify` (it says
  `"rebuild"` where it said `"adopt"`) and makes the match again with `rebuild` from the
  start and the log the socket keeps (`PitchClient.log`: the `log` pages after a full
  state, or START and every `act`), with every host of the match, and the head
  `{ h, snap }` (`rebuildMatch`). Until the log is in nothing is drawn of the match and
  nothing is sent (`rebuildWait`; asked for again every 5 s, four times, then out of
  step). `ok`: in step on the rebuilt state, which goes through the strict door
  (`restore` with `names: "check"` and `strict: true`), and the log is whole here, so
  the replay at the end needs no api. A head whose snapshot is not the rebuilt one (a
  made-up "Team A won" uploaded beside an honest action) is never adopted: the rebuilt
  match is (`head-refused` in the page's log).
- **Long match heads.** If a committed snapshot exceeds the pitch's 64 KiB snapshot
  limit, a match engine with `snapshotTransfer` can compact the score sheet in the
  outgoing head. Saved snapshots and action hashes still use the canonical form.
  The receiving engine expands the sheet for name checks, restore and comparison
  against the rebuilt head. The pitch server and API store the head as opaque text.
- **Out of step.** An incoming action refused, or a rebuild that stops short (an action
  of the log refused, a hash that is not the engine's, a start that is not a match's
  first), and the match cannot go on as it is: the page stays on the last good state,
  sends nothing more for it (no control, `onAction` sends nothing), applies nothing more,
  never resyncs into the head, and shows one calm card (`src/ui/out-of-step.js`, the
  words below). WAIT closes it and the line over the pitch keeps saying it; the host's
  card offers TAKE OFF for the member whose action was refused, NEW MATCH (back to the
  lobby) and LEAVE THE PITCH. A new match clears it.
- **The blind throw to go.** When the match's engine has `togoBlind`
  (`pitch.features(mm).togoBlind`; every player runs the match's major.minor) and the
  throw to go is on, the host adds `togoBlind: true` to the match's options, so it is in
  the start and every member's engine plays commit and reveal. A release holds the baton
  (`frame` answers `held`); `Game.sealHeld` seals it with a fresh 16-byte salt from
  `crypto.getRandomValues` (`randomSalt`), sends the `togoCommit` and keeps the reveal
  with the match (`blindKept`, and on the device, before the commitment is sent, in
  localStorage `kubb.blind.<code>` with the match's number: `Pitch.keepBlind`); once every person's side has committed,
  `Game.blindStep` applies the reveal here and sends it, and a commitment the match lost
  (the pitch took the other side's in its seq first, and the match was made again from
  the log) is applied and sent again. "WAITING FOR <TEAM>" while a side owes its
  baton, as before. Solo and a 1.4 match keep the open, single-step form. A page reloaded
  between its commitment and its reveal takes the reveal back (`restoreBlind`) and
  sends it once the match is made again from the log.
- **The host's TAKE OFF.** In the lobby, the host's own control on every other member's
  row (`member-kick`), a question first ("Take off this pitch?"), then the pitch's
  `kick`; from the out-of-step card too. The member taken off sees "Taken off this
  pitch".

The words, kept in one place for the iPhone app to match (`OUT_OF_STEP_WORDS` and
`KICK_WORDS` in `src/ui/out-of-step.js`):

| Where                   | Words                                                                                                                                  |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| The card's title        | Out of step                                                                                                                            |
| A player's card         | This match is out of step. Wait for the host, or leave the pitch.                                                                      |
| The host's card         | This match is out of step. You can take a player off this pitch, start a new match, or leave.                                          |
| Buttons                 | WAIT, LEAVE THE PITCH; the host's TAKE OFF <NAME>, NEW MATCH, LEAVE THE PITCH                                                          |
| The line over the pitch | THIS MATCH IS OUT OF STEP.                                                                                                             |
| The lobby's control     | TAKE OFF (read as "Take <name> off this pitch")                                                                                        |
| Its question            | Take off this pitch? / <Name> leaves this pitch and cannot join it again. Anyone else can still join with the link. / TAKE OFF, CANCEL |

### On a mixed pitch

A match on 1.4 or 1.0 (a pitch with an iPhone build on one of them) has none of 1.5's
calls, so the page does what those engines allow:

- **Protected**: who sent an action. Before it is applied, `senderMay` in
  `src/net/seats.js` asks the match's own engine's `pitch.mayAct` with only the sender
  connected ("a person of that side, or a host"; a resignation only for the sender's
  own side; the computer's throw a host's), and a refusal is out of step, as on 1.5. The
  pitch itself refuses an act from a member who plays no side and keeps a member's
  place to its key.
- **Not protected**: a throw the dial cannot make (no live check: a player can send any
  throw inside the engine's crash bounds for their own side); the computer's throw from
  the host (no check that it is the engine's own); a host standing in for a side whose
  player is connected; the head a newcomer or a resync is given, which is adopted as it
  comes (there is no `rebuild`: only the strict door's names check stands in front of
  it, so a made-up finished match can be shown); and the throw to go is open, so the
  second thrower's browser has the first baton before it throws.

## Staying in step

The browser that acts applies the action to its own engine, then sends it at once:

```js
pitch.act({ n, seq, a: action, h: hash, snap, over, c: "web" });
```

`seq` is the action's number in the match (the last one held + 1), `h` the engine's hash
after it, `snap` the snapshot after it (the server keeps the newest, for anyone who
arrives later), `over` true on the action that ends the match, `c` the client. The
client gives it an `id` and keeps it in flight until the server answers `ok { re: id }`.
**Nothing waits for `ok`**: the next throw, the winner card and every control go on at
once. A retry after a reconnect sends the same `id`; the server answers a duplicate `ok`
with `dup: true` and does nothing more, so an action is never committed twice. The log is
never sent again: the server already has every action it said `ok` to.

Two browsers acting at once cannot both land: the server takes `seq` only as the next
one. The loser gets `refused { why: "seq" }` and the whole pitch; its client drops that
action and every later one in flight, and the game adopts the pitch's snapshot.

Every other browser gets each action as `act { m, n, seq, a, h, over, ts }` in order and
plays it (`game.applyRemote`, watching the same throw), then compares its hash with `h`.
A hash that differs asks for the whole pitch again (`resync`); on engine 1.5 the match
is then made again from its log and an action the engine refuses is "out of step"
("Checked move by move", above); on an older engine the pitch's snapshot is adopted. Actions that arrive while a throw is still playing
back wait in a queue and play one after another; a throw also waits for its own aim to
be drawn (see "Aim").

**Sizes**, measured: a throw's action is at most 445 B as JSON, raises and punishment
kubbs a few dozen bytes; snapshots up to about 13 KB; all far under the server's frame
limit (PROTOCOL.md).

## Reconnecting

`PitchClient` reconnects by itself for as long as the page is open, and nothing a player
did is lost or doubled:

- **When**: a socket that closes or errors is tried again at a random wait under 300 ms
  (so a deploy that drops every socket at once does not bring them all back in the same
  instant), then 1 s, doubling to 10 s, each with a quarter of jitter either way. The
  page coming back online or becoming visible tries at once.
- **Dead sockets**: after 20 s with nothing heard the client sends the literal `ping`;
  no answer in 10 s and it connects again. A lobby write with no answer in 10 s is
  `uncertain` and it connects again to find out.
- **Resume**: the join carries `n` and `seq`, the last action this browser holds (its own
  that are still in flight not counted). The server answers `joined` with the whole
  document and either the actions after that point (`match.full: false`, `acts`), or the
  whole match with its snapshot (`match.full: true`) when it cannot. Resumed actions that
  are this browser's own in-flight ids count as their `ok`; every other one plays as it
  would have live. Then the actions still in flight are sent again (a duplicate is
  answered `dup`). Live or after a drop, this browser's actions go one at a time: each
  waits for the answer to the one before, so none goes on top of a predecessor the
  pitch refuses (someone else committed that seq first), and a long backlog stays
  under the server's message limit (at most 15 a second after the first 20). Told
  `rate` all the same, the client sends the one out again a second later. When the
  full snapshot lacks this browser's own unanswered actions, which follow on from its
  head, the page keeps them played rather than taking the snapshot (`Pitch.ownAhead`).
- **Gaps**: every stamped frame moves the pitch's sequence `s` on by one; a jump (a frame
  missed) sends `resync` and waits for the whole pitch (`state`).
- **What a player sees**: RECONNECTING under the status pill (and in the lobby and the
  observer's card) from the first drop until `joined`; the match stays on screen and
  playable. An action made while away is held and goes when the socket is back. After 8 s
  never connected the page says so.
- **For good**: `replaced` (the same member opened the pitch elsewhere: close code 4001),
  and a first join refused as `full`, `no-pitch`, `bad-member`, `bad-role`,
  `already-joined` or `bad-message`, end the reconnects with a plain card.

## Who acts

`pitch.*` seat calls through `src/net/seats.js`, from the match's players, the computer's
side, the room's host and who is connected now (`ctx.connected` is an array of ids):

- **A throw** is for the member whose player the engine names (`need.setup.thrower.key`).
  If they are not connected, the first connected member of that team in throwing order
  takes it (it is still that player's throw on the sheet); failing that, the host.
- **A raise or a punishment kubb** is for any connected member of the defending team,
  else the host. Two at once: the compare-and-set settles it. On 1.4 a raise names its
  kubb and end (`{ type: "raise", kubb, which }`, any lying kubb in any order); a raise
  the engine refuses with `not lying` (a team-mate stood that kubb first) redraws the
  raise from the need. A punishment kubb carries the need's `frame`.
- **The throw to go** (engine 1.4): each side's baton is its first player's member's,
  then a team-mate's, then the host's (`seats.actorsFor`). While the need is a `togo`
  need every browser calls `controlFor { ctx, me, need }` and passes its `togo` list to
  `setControl`, so a host throws only its own side's baton. Both batons are blind: a
  browser that has thrown, or has none to throw, shows "WAITING FOR <TEAM>" and nothing
  of a baton already in; the last baton's action brings the combined recording, played
  on every page, then the verdict ("MIGHTY MAPLE GOES FIRST", or "A TIE: THROW AGAIN" /
  "BOTH HIT THE KING: THROW AGAIN" and the second round). Both sides release at once,
  so both commits can be for the same seq: the pitch takes the first and refuses the
  other (`refused`). The refused browser keeps its baton's action, takes the pitch's
  state (`resync`), and, while the need still owes that side's baton in that round,
  applies the same action again and commits it as the next seq. Its baton is not lost
  and its player does not throw twice.
- **The computer** is the host's browser's (`control.cpu`), and only its. The others hold
  the computer's throw until the action arrives.
- The engine's control for a browser (`engine.setControl`) is its own team's side, plus
  every human side and the computer for the host, who stands in for anyone. `seat.mayAct`
  decides need by need. Seats are recomputed when members connect or go, when the host
  changes, and five times a second, never during a playback. A host who takes over the
  computer mid-throw restarts its think from the current snapshot.

**The host is the server's**: the pitch server names the host in every `joined` and
`state` and moves it with `host` frames. When the host has been disconnected for 15 s the
server hands it to the earliest-joined connected player; an observer is never host. While
a match runs only a player of that match takes it (with none connected the match waits),
and the host it passed from is host again as soon as it joins again with its key (since
version 11 of the Worker, `backend/pitch-server/PROTOCOL.md` section 4). A host who plays
no side (the Apple TV) may act only while some side is the computer's, holds a computer
player or has none of its people connected; otherwise the pitch refuses its action
`why: "sender"`, which no honest client meets, since the seats give the host a person's
turn only when nobody of that team is connected. The browser never claims.

The controller keeps the same context object until the members, host or match change.
Seat and actor wrappers cache by context, need and member: repeated render-loop reads
never cross the room bridge. Name cleanup and open-listing reads are cached too.

Each player sees the match from their own end (engine 1.4 `setView`, the side this
browser plays): their team's throws from behind, their team-mates' alongside, and the
other team's from the end camera, so the pitch never turns at a change of ends. A
browser with no side, an observer and a watcher keep the wide view. A throw this
browser aims for the other side (the host standing in for a player who left) is seen
from the thrower's end (`setView` with that side), because the aim calls (`setTarget`,
`setStance`) take the thrower's frame; the view goes back to the player's own end
after it. Since web 1.5.2 (engine 1.4.1, whose held raise camera stands over the lying
group from the raiser's side) a raise by hand this browser makes for the other side is
seen from that side too, as the iPhone app's is. From engine 1.4.1 the end camera is a
person's eyes on the player's own baseline, turning part of the way toward the baton as
it flies (the engine's docs/SESSION.md "A view from one side"); with
prefers-reduced-motion the page holds the recording's first frame's camera, fitted to
the whole throw, for all of it (`src/game/held-end.js`, the app's `Playback.heldEnd`).

Whose turn it is shows by name: the status pill says YOUR THROW (marigold), MIGHTY MAPLE THROWS,
COMPUTER THROWS, YOUR RAISE, TEAM B PLACES A KUBB and so on, and the hand-off cue says
"Your turn" or the name's ("Mighty Maple’s turn"; the 1.0 design's short card with one
line, docs/CLIENT.md "Match flow"). A card for someone else's turn has a WATCH button and
closes itself.
A throw taken for an absent teammate says YOUR THROW FOR <NAME>.
When the member whose turn it is has gone (QA, 2026-11-22), everyone else's line under
the status pill says so and what happens next, from the same seats (`Pitch.awayLine`,
its words `AWAY_WORDS`): "HAPPY HAZEL IS AWAY. WAITING FOR THEM TO COME BACK." while
nobody connected may act for them (the host is away too; the pitch hands the host on
after 15 s), "HAPPY HAZEL IS AWAY. GENTLE GINKGO THROWS FOR THEM." (RAISES, PLACES for a
raise or a punishment kubb), or "... YOU THROW FOR THEM." to the one who stands in. It
clears when they are back; RECONNECTING, a browser's own drop, comes first.

## Being there

- **Aim** (`src/net/aim.js`; the iPhone follows the same numbers). While it is this
  browser's throw, the engine's `aimState()` is sampled 15 times a second and cast as
  `{ t: "aim", s, k, c }` when it changed (`k` counts this browser's samples and starts
  again when the page reloads, so a watcher drops a lower `k` only when it is also stamped
  earlier; `c` is its clock), through the stroke and the release: the release's own frame, the aim as it
  stood just before the throw went, goes at once with `all: true`, which the server
  never thins (observers' casts are thinned to about 10 a second otherwise). A shout
  spends a slot too, so the two stay under the server's 16 casts a second.
  The watcher keeps each sample with the server's `ts` and draws the aim 100 ms behind
  the newest the network could have brought: the clock offset is the smallest
  `arrival - ts` over the last 40 samples, and the render time is `now - offset - 100`.
  Between the two samples around it the continuous fields (`x`, `y`, `tx`, `ty`,
  `release`, `tilt`, `spin`, `back`, `mix`) go in a straight line and `arm` the short
  way round (a jump of half a turn or more is not drawn between); the rest are the
  earlier sample's. Never between two throws (`seq`) or two senders. Past the newest it
  holds the newest. A throw arriving from elsewhere waits until its aim has been drawn:
  `min(250, ts + offset + 100 - now)` ms, or not at all when the last aim is more than
  1.5 s older than the throw.
- **The hand-off while watching**: someone else's turn is the same status cue as one's
  own (docs/CLIENT.md "Match flow"), not a modal: no dimming, the thrower's aim drawn
  under it, fading after 2.5 s. It says whose turn and the one line.
- **Pace** (`src/game/pacing.js`, one tune): the pitch rests 0.8 s after a throw lands
  (`restAfterThrow`) and an automatic raise's first kubb lies 0.4 s (`autoRaiseWait`),
  then each is watched for half a second, 4 s at most (`src/game/lift.js` `liftPace`;
  0.7 s a kubb before web 0.17.0, when raises were not watched). The rest is the value
  from before the pitch server, and online play keeps it (the owner, 2026-11-21).
- **HOLLER** (`src/ui/holler.js` over `src/net/hollers.js`; 2.1.2, the Hollers board):
  three parts, none of them ever over the throw.
  - **The moment row**: when a throw lands, everyone but the next thrower gets three
    hollers that fit what it did, and MORE, for 4 s under a bar that runs down; a tap
    sends one and the row goes. The kicker names the thrower ("BRAVE BIRCH KNOCKED ONE
    DOWN"). The kinds come from the throw's result: the king fell (`king`), a kubb thrown
    in (`tight`), two or more down (`double`), one down (`kubb`), a miss (`miss`); a
    helicopter, a ruling or the throw to go gets none (`momentKind`). MORE opens the sheet.
  - **The sheet**: HOLLER under the rail opens one sheet from the bottom with the 12
    emoji on top and each group's phrases in a row (CHEERS, GROANS, CALLS, BANTER; no
    tabs). One tap sends it and closes the sheet; CLOSE, Escape or a press outside closes
    it. There is no HOLLER while this browser aims, so the sheet never has to keep clear
    of the meter.
  - **Pops**: a holler pops at the top from its sender's name for 2.6 s (four at most),
    an emoji floating up as it fades, on every screen including the sender's. Hollers
    heard while this browser aims wait until the throw is let go.
  - **Between games**, the lobby has its own four (READY!, ONE MORE?, GOOD GAME!, HANG
    ON), each shown on its sender's row for 4 s.
  - **The crowd** (`CrowdLine`; PROTOCOL.md section 5 "cast", item 18): a watcher
    (`?observe=1`) at revision 3 gets HOLLER, the sheet and the moment row too, at most
    one holler each 2 s (`crowdGapMs`). Everyone's screen shows a watcher's holler in
    the Crowd line at the head of the pops ("Jolly Pine: HOLY COW! · Witty Elm 🎉 · 2
    watching", the newest two for 6 s), never as a pop over the players' names. A pitch
    whose `CROWD_HOLLERS` is off refuses the cast `observer`, and that watcher's HOLLER
    goes for the visit. A watcher at revision 2 has no HOLLER.
  - **MUTE HOLLERS** on a person's sheet (tap a player) stops their hollers on this
    screen only, for this visit; they are not told. **Hollers** in Settings (On or Off,
    kept on the device) turns them all off here: no HOLLER, no row, nothing shown.

  A phrase is the cast `{ t: "shout", w }`, an emoji `{ t: "shout", e }` with no `w`,
  each with `all: true`, so the observer feed's thinning never drops it (at most one each
  0.7 s from a browser, spending the aim's slot). A receiver draws only an exact member of
  the list (the sheet's, the lobby's, or a retired word an older app still sends) and
  drops anything else without a word, so no text a player could write ever reaches a
  screen. A watcher casts a shout only (the crowd, above). The list is `src/net/hollers.json`, served at
  `/hollers.json` (docs/VERSIONS.md "/hollers.json"), and is under "What the iPhone app
  mirrors".

## Finding a game

Throwing Wood 2.1's "Finding a game" (the plan's section; Jamie, 2026-12-08), built dark:
all of it is on only while `socialOn("pitches")` (`src/net/social.js`, the site's
`/versions.json` `social.pitches` being exactly `true`; docs/VERSIONS.md). Off, the web
joins with protocol revision 2 and shows the open games list exactly as before. On
127.0.0.1 and localhost, `?social=pitches` (with `accounts` for the signed-in parts) turns
it on for a test. The pieces are `src/net/finding.js` (GET /open read row by row, the
api's calls, the card token and the maker's proof), `src/ui/playing-now.js` (the home) and
`src/ui/pitch-place.js` (the place and FOLLOW panel; since web 1.90.0 the lobby no longer
mounts it: its head and the pitch's card carry what it said). "Bot" is their word (Jamie, 2026-12-08); the rest of
the game says "computer" until that rename is made everywhere.

- **Pick a pitch** (web 1.91.0, the 3.0 polish boards; docs/CLIENT.md "The game's home"):
  the home is one list, `GET /api/pitches/list` (backend/api/API.md), with the Backyard
  first, one field and ten filters. It took the home's place for Playing now, Your
  pitches, Pitches near me and Join with a code; the bullets below on those lists are
  what they were and what `src/ui/playing-now.js` still holds, no longer on the home. A
  row opens the pitch's card; follow is on the card only.
- **Revision 3 and cards** (PROTOCOL.md section 3b). A pitch joins with `rev: 3`. A
  signed-in player with a card asks the api for a card token first (POST
  `account/card-token`, waited for at most 3 s), keeps it in memory only, asks again
  when it has under five minutes left (`cardKeeper`), and shows it as `card` on every
  join; its `me.name` is the card's name. `joined`'s answer is kept as the client's
  `cardStatus`: a card that ran out (`why: "expired"`) is asked for again once and the
  player joins again on a new socket (`rejoin()`); any other refusal leaves them a
  guest. Another member's card shows on its roster row: its avatar before the name (web
  1.85.0: the picture, no longer "<Scene> king" in words), " · <country>" and a
  signed-in mark (✓); a guest's row has the grey guest mark. A computer seat carries the
  BOT mark and its level's bot avatar.
- **Tap a player** (2.1.2, the Player board; `src/ui/player-sheet.js`). Every name on the
  lobby's rosters is a button. A member with a card opens a sheet from the bottom: their
  avatar, name, "<avatar's name> · <city>, <country>" (the card's `city` while the pitch
  server's `CARD_CITY` is on, else the country alone; never where they are now), "Team B ·
  31 levels of badges" and their five highest badges (coin and pips, from the card's
  `badges`), CLOSE and VIEW PROFILE. VIEW PROFILE is their whole profile: the avatar on a
  wood band, PLAYER and DONE, and every badge's coin by name with "31 of 63 levels", no
  progress bars (those are your own). A guest's sheet: a grey dashed avatar, "Guest · no
  profile yet". A computer seat's: "Club Bot", "Plays like a club player". KICK is never
  on the sheet (it stays on the row). `cardOf` (`src/net/finding.js`) reads the city and
  badges as strictly as the rest of the card. Not shown yet: "Playing since" and "You and
  <name>: 4 games, you won 3", which no answer carries today.
- **House pitches** (PROTOCOL.md 4b). Playing now lists the three houses first, Beginner,
  Club and Pro, each by the engine's name (`pitch.houseNames`) with how many are on it
  now; OPEN goes to the copy GET /open's `house` names. A join that would wait there is
  answered `{ t: "house", go }`: the client stops, and the page opens `/p/<go>` with the
  same query, saying nothing for the move (`Pitch.toHouseCopy`). A house pitch has no
  place to set and no host takes anyone off.
- **Playing now** (the game's home, `#online`, in place of the open games list; the
  reading page keeps its list). Join: open games waiting for players, with the bots'
  level, the seats free and the host's country when the server sends one; JOIN opens
  the pitch. Watch: games under way with the score so far; WATCH opens them as an
  observer (`?observe=1`, docs/OBSERVER.md). GET /open is asked every 30 s while the page
  is in view; a section the server did not send is not shown.
- **Pitches near me** (GET `pitches/near`). By the device's location (`src/net/where.js`,
  rounded to 0.01 degree) once the player presses USE MY LOCATION, or at once when the
  browser already allows it for the site; else, signed in, by the card's city (Jamie,
  2026-12-09: a player's city stays a city, a pitch is "location based using
  coordinates"). With neither, a line and USE MY LOCATION. Each listed pitch shows its
  name, distance, regulars and games, with OPEN.
- **A pitch's place** (the lobby, under the link). Anyone sees its place's name when it
  has one (GET `pitch/<code>/place`). A place is made only with Open, nearby, when the
  pitch is made ("Making a pitch" above): the pitch's name, its scene and where it is
  (USE MY LOCATION, or a town from the city search, sent as the town's point; kept to
  about 1 km, told only to its maker), listed. It is sent with the maker's proof, sha256
  of `throwing-wood maker <code> <member key>`, made on the device from the member key it
  holds (`makerProof`); the key is never sent. The api takes it only from the maker
  (`403 not-maker`, shown in words). The lobby has no place editor (web 1.74.0).
- **Who can find it** (web 1.57.0; the canvas's Lobby board, Jamie, 2026-12-09: one
  visibility choice in place of Who can join and Listed). In About this pitch, with the
  pitches switch on: **Invite only** (the document invite only, the place unlisted),
  **Open** (the document open, on Playing now; the place unlisted) or **Open, nearby**
  (open, and the place listed for Pitches near me). Chosen when the pitch is made and
  shown read only to everyone, the host too (web 1.74.0); since web 1.90.0 the lobby's head
  line says it (`Invite`, `Open`, `Nearby`). The value reads from both halves
  (`visibilityOf` in `src/ui/pitch-place.js`): invite only whenever the document is. A
  house pitch has no row: it is always open.
- **Follow a pitch** (signed in; the words since web 1.52.0, Jamie, 2026-12-09: "watch"
  means watching live, "follow" means alerts). Every pitch a signed-in player plays on is
  followed for them, but the house pitches (API.md "Watching on its own": the api's routes
  and records keep the name `watch`); UNFOLLOW or FOLLOWING stops one for good. FOLLOW (on
  the pitch's card only since web 1.90.0; the lobby's head picture opens it) puts the pitch on the account's list (PUT `account/watch/<code>`);
  the card then says "Following" with UNFOLLOW (web 3.0.7). Only a signed-in player
  follows (Jamie, 2026-12-11: "you can only follow a pitch if you have an account"): a
  guest's card shows neither, with no sign-in prompt in its place, and the api answers
  401 to `PUT account/watch/<code>` without a session. Your pitches lists them under
  Following. There is
  one alert, "<Pitch> is playing" (the api's push). The web gets no pushes yet (the iPhone
  and iPad first), and says so plainly.
- **Your pitches** (signed in; web 1.77.0, Throwing Wood 3.0; since web 3.0.7 the
  YourPitches board): the pitches the player made, plays on and follows (`GET
/api/account/pitches`, at most 50; faded pitches leave it), from the profile's SEE ALL,
  in three groups, Made by you, Played on and Following, 10 each then SHOW <n> MORE. Rows
  carry no buttons: a row opens the pitch's card, where OPEN, UNFOLLOW, CHANGE SCENE and
  PULL UP STAKES are. A signed-out player sees no list.
- **A pitch's card** (web 1.77.0, rebuilt in web 3.0.7 to the 3.0 polish's PitchCard
  board, `src/ui/pitch-card.js`; docs/CLIENT.md "You, other players and the pitch card"
  has its words), a page of its own with a history entry (back and DONE return to Pick a
  pitch at its scroll and filter; who played here is a page under it), built from `GET /api/pitch/<code>` and `GET
/api/pitch/<code>/players`: the scene's picture, the name, "<Scene> · <Mode>", the
  facts, Made by, Played here (top 4, SEE ALL), Following (signed in) and OPEN. The
  owner alone (`mine`) sees the band: the scene with CHANGE SCENE, the PIN's digits
  ("Only you see it.") and PULL UP STAKES, which asks first ("Pull up stakes at
  <name>?") with CANCEL the default and PULL UP STAKES plain; then `DELETE
/api/pitch/<code>`, and the card says the pitch has faded (OPEN AGAIN for its maker)
  and the list lets it go at once. A 404 is no record, whatever its body.
- **The owner changes the scene** (web 1.89.0, pitch server 32; Jamie, 2026-12-11: "the
  owner of a pitch should be able to change its scene."): CHANGE SCENE on the owner's
  pitch card, and CHANGE SCENE under the lobby's head line for the owner between games
  (`mine` from `GET /api/pitch/<code>`, asked on arriving). The card opens the scene
  picker, the lobby the Change scene sheet (web 1.90.0, the Pickers board); then `PUT /api/pitch/<code>/scene`; the lobby then sends the pitch server `{
"t": "record" }`, and the new scene comes as the pitch's own `doc`. A match being
  played keeps its scene; the next game uses the new one (PROTOCOL.md "The pitch
  record"). Everyone else sees the scene read only, as before. A lobby whose scene is
  not the owner's record's yet asks the pitch to read it once a visit.
- **Pitches on a profile** (web 1.77.0): your own profile (Settings' Account rows) shows
  PITCHES YOU PLAY ON MOST, your top three by your games there (`plays` on
  account/pitches). Another player's whole profile (VIEW PROFILE) shows PLAYS MOST ON,
  from their card's `pitches` (pitch server 25: Open and Open, nearby pitches only, up to
  three, names only; API.md "The card token"). A card without it shows no row.
- **The States board's lines** (web 1.52.0; the iPhone says the same words): Playing now
  shows three grey rows until the first answer; "Nobody is on a pitch right now. The house
  pitches always have bots." with START A PITCH when nobody is on a pitch to join or
  watch; "You're offline. Practice and bots still work." offline; "Couldn't load
  pitches." with TRY AGAIN when a load fails, the last good list kept and dimmed with its
  time; "No pitches near you yet. Start one and make it Open, nearby." under Pitches near
  me. A join refused says: `no-pitch` "No pitch with that code. It may have closed: a
  pitch closes 30 days after its last game."; `full` "This pitch is full. Watch it: a
  watcher can take a seat when one opens." with WATCH; `kicked` "The host took you off
  this pitch." with HOME alone; `update` "Update needed", "This pitch plays on a newer
  Throwing Wood." with RELOAD (UPDATE on the iPhone).
- **"<Level> Bot"** (web 1.52.0): the side the game plays is named by its level, "Club
  Bot wins", wherever a page shows it (`botName` in `src/ui/bot-words.js`). The match
  itself still names that side "Computer" (the engine's default, which names.check takes,
  and what records, replays and the pitch server keep): only the words a page shows
  change.

`tests/net/finding.test.mjs` (the reader, the proof against the api's, the keeper, and
revision 3 and the house redirect against the pitch core) and
`tests/game/finding-client.test.mjs` (the home, a house pitch, a card seen by another
player, WATCH, a pitch made Open, nearby by location and found near, a refused listing,
and a host who took over finding nothing to change) hold it; `tools/pitch-dev.mjs` takes the Worker's switches as `env`.

### The PIN

2.1.2's PIN (the Pin board; PROTOCOL.md section 4c, dark until the pitch server's
`PITCH_PIN` is on): an optional lock on a pitch, like a meeting passcode. The long link
still finds the pitch; with a PIN, someone new needs the link and the PIN to play or watch.
`src/ui/pin.js` draws it; `PitchClient` carries it.

- **The maker sets it** when the pitch is made ("Making a pitch" above): four numbers,
  or none. It goes as `{ t: "pin", pin }` (`PitchClient.setPin`) once the document is
  written. The lobby's place block shows it read only, under Who can find it ("PIN to get
  in", `pinRow`, web 1.74.0): No PIN in plain type ("Anyone with the link gets in."), or •••• with SHOW
  and HIDE on the device that set it ("Anyone new needs the link and this PIN."). The
  digits stay in this page's memory only (never stored), and are forgotten when another
  member sets a new one (a 2.0 app's host still may) or the page comes back from a drop.
  Every other player reads "This pitch has a PIN. Ask the host."; a host without the
  digits (took over, another device, a reload) reads "This pitch has a PIN. Only the
  device that set it can show it." Never on a house pitch.
- **Arriving** (`pinGate`, the 3.0 polish's Join board, "The PIN, when the link has
  none"): a join refused `pin` makes no member, and the page stands a card over itself:
  BACK, the pitch's picture, name and line (as the welcome's), "PIN" over four boxes,
  "Ask Mighty Maple for it.", a number pad on a touchscreen (1 to 9, 0 and DELETE; a
  computer types), JOIN (lit when all four are in) and JUST WATCH quiet. JOIN joins again
  on the same socket with the PIN (`joinWithPin`; past three on one socket, a new socket).
  Wrong: the boxes shake (still under reduced motion) and "That is not it." shows, the
  digits staying. Five wrong from one place: "Too many tries. Try again in 10 minutes.",
  JOIN off until then. JUST WATCH is the observer link, which asks for the PIN too. A
  member already on the pitch is never asked.
- **A link that skips the PIN** (web 3.0.4, the Join board's "The owner shares"):
  SHARE in the lobby opens "Share <pitch>" (`src/ui/share-pitch.js`): the message "Come
  throw some wood on <pitch>." with the link, and for the pitch's owner who knows the
  digits (the record's `pinCode`, or the PIN this device set) "Let the link skip the
  PIN", on by default: "Anyone with this link gets in. Turn it off to make them ask you
  for the PIN." On, the link sent is `/p/<code>#pin=4821`; the link shown never carries
  the digits. Anyone else sees no box and "They will need the PIN from <maker>."; a pitch
  with no PIN has neither. SHARE hands the message and link to the device's share sheet,
  else copies them. A page opened with `#pin=NNNN` takes the digits, removes the fragment
  from the address at once (`history.replaceState`) and answers the first `pin` refusal
  with them, once; a wrong one shows the gate as above. The fragment never reaches a
  server, and the link's preview never shows the PIN or the code.
- **A dead link** (web 3.0.4, the Join board's "A dead link"; `src/ui/gone-pitch.js`):
  a pitch the pitch server no longer has (`no-pitch`, 30 days with no game), whose record
  faded, or a Quick Pitch from another day shows BACK, the pitch's scene faded, "This
  pitch is gone.", one line ("Nobody played on it for 30 days, so its stakes came up.",
  "No games here for 90 days, so its stakes came up." for a faded record (the api fades
  a pitch 90 days after its last game, making or reopening), "A
  Quick Pitch lasts a day, so its stakes came up."), "Here are pitches with a game on.",
  the Backyard row with PLAY, the first two of `GET pitches/list` with JOIN or WATCH, and
  PICK A PITCH (home). The maker of a faded pitch sees OPEN AGAIN as the go button in
  place of the list (`POST pitch/<code>/open-again`, API.md), and the page loads again.
  A bad code is still "No such pitch".
- **Playing now** shows a lock and "PIN" on a listed pitch whose entry has `pin: true`;
  its JOIN opens the link, whose welcome asks for the PIN.

## The edges

- **Late arrival**: a browser that arrives during a match gets the whole match in its
  `joined` (the snapshot after the last action) and adopts it at once, watches, and is
  told so for a few seconds ("THE MATCH IS UNDER WAY: YOU ARE WATCHING. PICK A SIDE FOR
  THE NEXT ONE."), unless the match is already over: one that arrives after the end sees
  the winner card with no such line (`renderNet`). It can pick a team in the lobby after the match. A member with no side
  watches with the watcher's view: the wide view and the free camera (docs/OBSERVER.md).
- **Observers** (`/p/<code>?observe=1`, WATCH on the open games list): join with
  `role: "observer"` under a member id of their own. They never take a side, the computer
  or the host (the server never makes one host), never write the document and cannot
  cast, so they have no HOLLER; between matches they see their own card, not the lobby.
  Listed under Watching like anyone on neither team. An observer arriving at a pitch with
  no player connected, or refused `no-pitch` (the pitch server keeps no pitch for the
  code), leaves at once and looks at the api's answer for the code (asked before the
  join): a kept match, shared (sealed) or a finished pitch's since wiped, is shown as a
  finished match (the result, WATCH REPLAY; JOIN THIS PITCH too when not sealed); only a
  code with nothing kept says "No game here". docs/OBSERVER.md.
- **Someone leaves**: their throws fall to a connected teammate, else the host.
- **A link that lasts** (the pitch server, PROTOCOL.md section 4a): a group keeps one
  link for weeks. The pitch is kept 30 days after its last change. A player who arrives
  an hour or more after the last player went, with no match running, finds the lobby, not
  last time's winner card: the pitch writes `backToLobby` and `pruneTeams` itself (`by:
null`), so the teams hold only who is on and the computer seats, and a PLAY AGAIN nobody
  stayed for is dropped. A match none of whose players has been on for 10 minutes is
  ended by the pitch (no replay is kept) and everyone on goes to the lobby. Both clients
  take these as any other document: no client change.
- **The host goes**: the server hands the host on after 15 s (above). The new host runs
  the computer from then on and answers PLAY AGAIN.
- **Every socket drops at once** (a deploy, a network change): every browser shows
  RECONNECTING, comes back within a second or so at a random time, resumes from its last
  action, and its actions in flight are sent again and answered once.
- **Full pitch**, a bad code, or the pitch open in another tab of the same browser
  (`replaced`, USE IT HERE reloads): a plain card with a way on. A build with no pitch
  server offers PLAY THE COMPUTER.
- **The end**: the action that ends the match goes with `over: true`; there is nothing
  else to send. Everyone gets the end card at once (it never waits on `ok`; docs/CLIENT.md
  "The end card"), with REPLAY played from the actions this browser holds. PLAY AGAIN
  (NEXT GAME from web 1.56.0 to 1.92, PLAY AGAIN before) is every player's
  (engine 1.13.1; before, the host's REMATCH): it writes `backToLobby` with the match's
  winner and `again: true`, and the host's browser, seeing `again` between matches,
  starts the next match with the same teams and options at once (`startAgain`, once a
  match number). LOBBY, every player's too, goes back to the lobby without starting, to
  change teams or options. An observer reads that the players can play again. HOME is on
  MENU.
- **No Games setting** (web 1.56.0; the canvas's "A pitch over time", Jamie,
  2026-12-09: "a pitch lasts as long as people play"). Every START is one game; the web's
  lobby has no Games row (`HIDDEN_ROWS`, and `optionRows` without `pitch`), the host's
  kept best-of length is no longer written into a new pitch, and the end card's go
  button is PLAY AGAIN on a pitch as against a bot (the MatchEnd board; NEXT GAME on a
  pitch from web 1.56.0 to 1.92) with no series line. The pitch keeps the evening's running score instead:
  "Tonight: Team A 2 · Team B 1" under the lobby's title and on the watch card, from the
  pitch's games (`games` on the api's replay answer: each line's `v` is when the match
  ended, and only a verified result counts). An evening is a run of games with at most
  an hour between one's end and the next's, so a new evening starts at nothing after an
  hour with nothing played; "tonight" is the last run while its last game ended under an
  hour ago (`evenings`, `tonight` in `src/replay/games.js`). THIS PITCH'S GAMES (in place of
  WATCH THE LAST MATCH, from one game) opens "<Pitch>'s games" over the card: its scene and
  its availability when known (today only for a Quick Pitch, otherwise the record’s fadesAt), then the games by evening, newest first, each evening headed "TONIGHT · TEAM A 2 · TEAM B 1" or
  its day's, each game with REPLAY and SHARE, and STREAK on the game that ends a run of
  three or more wins by one side.
- **A 2.0 host's best of** (engine 1.13.1, the engine's docs/PITCH.md "Best of and play
  again"): an App Store 2.0 app hosting can still make a pitch on engine 1.13 a best of 3,
  5 or 7 (its own Games row). The engine's series plays on underneath exactly as before
  (each game its own match, the opening alternating, the document's `series` counting
  each game, NEXT GAME continuing it), so the 2.0 apps see no change; the web shows its
  games one by one, like any other, with no series line. A 1.13.0 iPhone app keeps the
  keys, plays each game as a match and its REMATCH counts no result.
- **The record**: the pitch server pushes the log, `meta` and the
  final snapshot to the api, which keeps the replay (API.md); the page looks for it there
  (`GET /api/replay`) for the embed and anyone who arrives later. Someone who
  arrives at a finished pitch gets the winner card with the teams and WATCH REPLAY as its
  lead, if the api kept one. After a rematch the lobby offers REPLAY (WATCH THE LAST MATCH before web 1.59.0) until
  the next one ends. A match in play is never offered. A pitch left empty for 30 days
  is wiped on the pitch server while the api keeps its replay a year: whoever opens the
  link after that gets a new lobby that offers REPLAY; an observer's link
  shows that match itself (Observers, above).
- **Watching a replay** (`Pitch.watch`): the pitch stays joined but news waits while the
  replay plays (`ReplayPlayer`, docs/CLIENT.md "Replays"); BACK TO THE PITCH returns to
  where it was and catches up with the pitch. The replay is read only: its seat may never
  act.
- **Resign** (the menu) is for players only, not for those watching.

## What the iPhone app mirrors

The iPhone app (`../throwingwood-ios`, its docs/ONLINE.md) speaks the same wire and must
keep these the same, or the two disagree on screen:

- A scene's picture (web 3.0.5, docs/SCENES.md "A scene's picture"): one picture per
  scene, the drawn postcard of the bare pitch, on every screen that shows a scene (the
  pitch list's rows, By scene, the Backyard, a pitch's card, every scene picker, Make a
  pitch, the lobby), never flat colour blocks. A picker opened from a sheet or card
  stands over it.
- The message flow above: `join` with `n` and `seq`; `set` for lobby writes; `start` with
  `doc`, `n`, `h`, `snap` and `meta { v: 1, setup, engine, version, players, cpu }`; `act` with
  `id`, `n`, `seq`, `a`, `h`, `snap` (and `over` on the last), resent with the same `id`
  after a reconnect and never waited for; `open` with `{ seats, state }`; `resync` on a
  gap in `s` or a hash that differs; no `keep`, no host claims.
- The lobby (web 1.90.0, "The lobby": the 3.0 polish's Lobby, LobbySheets and Pickers
  boards; the words are `LOBBY_TEXT` in `src/ui/lobby.js` and `LOBBY_SHEET_TEXT` and
  `BOT_PLAYS` in `src/ui/lobby-sheets.js`). In order: the head (the scene's picture,
  which opens the pitch's card; the name, else the tag, never the code; one line
  `<Scene> · <Invite|Open|Nearby>` with ` · 🔒 PIN`, a house pitch's `Park · House ·
<Level>`, a Quick Pitch's "Quick Pitch" over `<Scene> · today only` and, to a guest,
  "Sign in to make a pitch that lasts."; the owner's CHANGE SCENE; the tag chip with
  COPY; SHARE). YOU over your face and name, `Easy | Std | Hard` at the right; a guest's
  ` · guest` and SHUFFLE until seated. Team boxes with the band and `5 of 6`, one 44 px
  line a player: face, name, `host`, throw (`Easy`, `Std`, `Hard`); a bot "Club Bot",
  "Club Bot 2", with the host's **Level**; JOIN and ADD BOT side by side under each,
  gone when full. "Watching" with two names, "and <n> more" and a chevron, opening the
  list; SIT OUT. The hollers in one sideways row (a watcher's under the Watching line,
  by name). "This game" over
  `2-4-6 · raise by hand · wind off` and the host's OPTIONS. BACK quiet, PLAY go. No
  connection dots, country, signed-in tick, TAKE OFF, bot reordering or TO A/B on the
  rows, and no About this pitch panel (FOLLOW is on the pitch's card).
- The lobby's sheets: every face and name opens a short sheet ("Player" or "Bot",
  CLOSE): a player's face 64, name, "<Scene> king · <city>", tag, "Top badges" (three,
  by level: other players' badges carry no earned date), VIEW PROFILE (the whole
  profile), MUTE HOLLERS; a guest's "· guest" and "No profile yet."; the host's wood band
  "You are the host" with MOVE TO TEAM <side> (a seated player only, written as
  `joinTeam` for that member) and REMOVE FROM PITCH (asked first: "Remove <name>?",
  CANCEL quiet at the left, REMOVE FROM PITCH plain). A bot's: the host's LEVEL bar
  (Beginner, Club, Pro), the level's line, REMOVE BOT; others the name and the line.
  Watching: "Watching · <n>", a row a player with a chevron, no kick. Add a bot: kicker
  the team, CANCEL, "Add a bot", three rows (`<Level> Bot` and its line, with Beginner's
  "Good for learning." and Pro's "Bring your best."), a tick on the last level picked;
  one tap seats it. Level on a bot's line: the same rows under its name. This game:
  FIRST TURNS (`2, 4, 6`, `6 batons`), RAISE KUBBS (`By hand`, `Auto`), WIND, THROW FOR
  FIRST, each with its note, and AN EMPTY SIDE PLAYS AS while a side is empty; others
  read the rows as words and "<host> (host) sets these." Change scene: the one scene picker
  (web 3.0.11), the nine three by three, the picked one ringed in marigold, its line,
  DONE keeps it, Escape or a tap outside puts it back; "The next game uses it." after. The shadow is only on PLAY and the sheets; nothing under 14 px.
- The pitch record (web 1.76.0, "The pitch record" under "The lobby"): START A PITCH shows
  the making card before any join; MAKE THE PITCH is `POST /api/pitches` (lasting signed
  in, a Quick Pitch as a guest), then the page joins the api's code with the PIN on its first
  join, and the host writes the game's options and `setPitch` with the record's fields.
  On a 3.0 pitch: no `pin` frame, no scene or name change; only the host
  changes game options (`not-host`). A `faded` join refusal shows "This pitch has
  faded." with its name and scene. A 404 from `GET /api/pitch/<code>` is no record,
  whatever its body.
- Your name, signed in (web 1.81.0; docs/CLIENT.md "Your name, signed in" and "Settings"):
  with a profile, the name everywhere the player's own name shows is the profile's, as
  plain text with "From your profile." and no CHANGE, word buttons or SHUFFLE: the solo
  card's You row, the lobby's "You are", the welcome card's "You'll play as", Settings
  (no name row), and the share card (the profile's name, typed or made: web 1.84.0, the
  api vouches for the sharer's own card name). A
  match against the computer starts with the profile's name when the engine's
  `names.typed` takes it (3.0.1 on), else the device's. Settings keeps its title and
  the device's rows alone (web 3.0.8: the profile is its own page, below). Signed out, or with no profile yet, all of it is as before, and the device's generated
  name is the guest's name again. Every other member with a card is shown by the card's
  name, and START names each by it (web 1.83.0; docs/CLIENT.md "Account names on a
  pitch"), and a profile changed in Settings while on a pitch joins again with the new
  card.
- **Your profile and Settings, two pages** (web 3.0.8; Jamie, 2026-12-11: "your profile
  and the game settings should be two diff things. And then I should be able to easily
  see my profile and login and such on the list of pitches"; this replaces the Profile
  and Settings boards where they differ). Pick a pitch's head is two rows
  since web 3.0.14 (below). The gear opens Settings for every player, signed in
  or not. The face opens **Your profile**, a page of its own on the list's paper (no
  game behind it, not a sheet), "Profile" and BACK in its head, back to the list: the
  face, name, tag with COPY, the avatar's line and the city, the badges with ALL, the
  pitches you play on most (your games there most first, then the newest; the name has
  the row's width and "<n> games" sits at the right; SEE ALL for Your pitches), then
  who is signed in, the newsletter, SIGN OUT, SIGN OUT EVERYWHERE, DOWNLOAD MY DATA and
  DELETE ACCOUNT. Nothing from Settings is on it. Signing out or deleting closes it. SIGN
  IN opens the sign-in sheet over the list; a first sign-in goes on to the profile page
  with the card editor over it. **Settings** is the device's alone: the throw, sound,
  haptics, hollers and the rest, with the guest's name for now only when signed out.
  The iPhone, iPad and Apple TV mirror this: the profile and Settings as two screens (on
  the TV, the profile from the face's button and Settings from the gear).
- **Pick a pitch's head, two rows** (web 3.0.14; Jamie, 2026-12-11: "Settings and Profile don't need boxes around them... a better option I think would be to put 'New Pitch' as a button to the right of the search box... Settings could go there too and leave the profile by itself at the top"). Row 1: "Pick a pitch" on
  the left, on one line, and the profile alone on the right with no box: the face and the
  whole name, flowing without truncation (an ellipsis only on a very long name); signed
  out a plain "Sign in" text link in the same place, also with no box. Row 2: the search
  field, NEW PITCH as the head's one button (the only boxed control), then the Settings
  gear as a plain icon with no box and a 44 point target. At 390 points wide the title
  stays on one line and row 2 fits without wrapping, NEW PITCH in full; a field narrower
  than 220 points drops its magnifier so "Name, #tag or code" fits whole (web 3.0.16). The iPhone and
  iPad mirror it: the name and face (or Sign in) at the title's right with no button
  shape, NEW PITCH and the gear beside the search field, not in the toolbar.
- **The sign-in sheet asks nothing about age** (web 3.0.12; Jamie, 2026-12-11: "we got
  rid of kid mode specifically for this. none of my other products have this, it was
  only added because we had kid mode. Remove it. No notice needed."). The sheet is the
  email, one "Send me the newsletter" box that starts unticked ("Fine, we'll leave this
  unchecked."), the check on the web, then NOT NOW and SEND CODE; SEND CODE waits only
  for an address that looks right (and, on the web, the check). No 13+ box and no line
  in its place. The api ignores `over13`, so builds that still send it sign in as before.
- **Push, not sheets, for pages** (web 3.0.9; Jamie, 2026-12-11: "I really don't like
  this panel coming up from the bottom. The ui naturally feels like you should tap a
  pitch and it would slide left revealing the thing you tapped"). A pitch's card, a
  player's page, Your profile, Settings and Your games slide in from the right as the
  list moves left, and back slides them out, the list where it was. Sheets from the
  bottom are only for short pickers (a scene, a level) and confirms. The iPhone, iPad and
  Apple TV mirror this with NavigationStack pushes for those five pages, and sheets only
  for pickers and confirms. A house pitch's JOIN and the Backyard's PLAY still go
  straight into the game. A page closed by back takes anything opened over it with it.
- Typed names (3.0, behind `social.typedNames`; docs/CLIENT.md "Names", "Typed names"):
  the card editor and the making card (lasting pitches only) take a typed name in a
  plain field, empty to start (web 3.0.7: no picker or SHUFFLE beside it); the engine's `names.typed` checks its shape as it is typed, in the
  api's `TYPED_WORDS`; the api's `400 bad-name` gives `why`, up to three `suggestions`
  shown as chips that fill the box, and `picker` (true: the api could not judge it,
  said in the why's words). The device's name stays generated. On a pitch the typed name goes only
  when the next match is on 3.0 and every other member carries 3.0, else
  `names.fallback`'s classic name.
- **You, other players and the pitch card** (web 3.0.7; docs/CLIENT.md "You, other
  players and the pitch card" has every word and number): your profile (a page of its
  own since web 3.0.8, above; the top: "What players see", EDIT, avatar, name, "<Avatar> · <city>"
  with no country, the tag with COPY and SHARE to `/t/<TAG>`; Badges, 8 newest first and
  ALL; Pitches you play on most, 3 of `GET /api/account/pitches` and SEE ALL;
  Account), a guest's Settings is "Your name for now" with SHUFFLE (no word pickers) over
  This device; Your pitches is three groups (Made by you, Played on, Following; one group
  a pitch, made beats played beats following; 10 a group, then SHOW <n> MORE; "Fades in
  <n> days without a game" within 14 days); another player's page comes from `GET
/api/tag/<TAG>` (face, name, "<n> games with you", earned badges newest first, "Plays
  on", at most 3) and opens from VIEW PROFILE, Made by, every Played here row and a face on a pitch's
  end card; the
  pitch card from `GET /api/pitch/<code>` (maker, you, on and players inside `pitch`) and
  `GET /api/pitch/<code>/players?sort=games|last&cursor=` (top 4, SEE ALL, 20 a page),
  the owner's band (CHANGE SCENE, the PIN's digits, PULL UP STAKES asking first) and OPEN
  AGAIN on a faded pitch for its maker (`POST /api/pitch/<code>/open-again`). FOLLOW and
  UNFOLLOW live on the pitch card only, and only for a signed-in player: a guest sees
  neither and no sign-in prompt in its place (the api answers 401 without a session).
  DELETE ACCOUNT, SIGN OUT EVERYWHERE and PULL UP STAKES ask first with CANCEL the
  default and the act plain. The profile editor types the name while typed names are on
  (no picker), shows the 28 avatars in one sideways row and takes City (you can skip it);
  a signed-in player changes their name there only.
- The owner changes the scene (web 1.89.0): `PUT /api/pitch/<code>/scene` from the
  owner's card and lobby, then `{ "t": "record" }` to the pitch (server 32), which writes
  the new scene into the lobby once no match runs (API.md and PROTOCOL.md "The pitch
  record").
- Making a pitch (web 1.74.0, "Making a pitch" under "The lobby"): one card for the new
  pitch's maker, in this order: the scene (the grouped tiles, then Name (optional), typed
  or empty: nothing is spun since 2026-12-10),
  Who can find it (Invite only, Open, Open, nearby; nearby with USE MY LOCATION or a
  town, signed in), PIN to get in (optional); MAKE THE PITCH lists the place first, then
  writes the document and the PIN. In the lobby the scene plate (no CHANGE), Who can find
  it and the PIN are read only for everyone, the host too; the PIN's SHOW and HIDE only on
  the device that set it. The game's options stay the host's. A guest's card makes a
  Quick Pitch: the scene only, Invite only, no PIN, with SIGN IN for a lasting one (the
  card comes back with every step). The pitch server still takes `open` and `pin`
  changes from the App Store's 2.0 app. On engine 3.0 (web 1.75.0) the document is made
  with `setOptions` (the game's options, no scene) and `pitch.setPitch { scene, open,
name }`, read back with `pitch.pitchOf`; no `setAccess`, and no scene in a later
  `setOptions` (an older engine's pitch still names it).
- What a pitch says when a member is too old to share an engine (docs/VERSIONS.md "What a
  pitch says", `src/net/update-words.js`): the host hears who needs to update, everyone
  else that a player does, and nobody is named as at fault.
- The engines a client announces (docs/ENGINES.md, the owner, 2026-12-08): its newest
  and each older engine it keeps live, newest first, spoken down to the room's engine;
  a pitch plays the newest every player and the host carry. So an app that takes a new
  minor keeps the one before live too, until `onlinePlay` moves past it.
- Reconnects: first try at a random wait under 300 ms, then 1 s doubling to 10 s with a
  quarter of jitter; `ping` after 20 s idle, 10 s to answer.
- Aim: 15 samples a second at most, sent when changed, the release's frame with `all`;
  the watcher's offset (smallest `arrival - ts` over 40), 100 ms behind, the straight
  lines and the arm's short way, never across `seq` or a sender, a throw held at most
  250 ms for its aim.
- Pace: 0.8 s rest after a throw; an automatic raise's first kubb 0.4 s, then half a
  second a kubb, 4 s at most.
- Engine 1.4 (web 1.5.0): `me.throw` (`"easy"`, `"hard"`, absent for Standard) and the
  roster's "· Easy throw" words; the host's `settings.togo` "on" by default, written
  when the pitch is made and once into a pitch that lacks it before START, never on a
  1.0 room; the throw to go's control from `controlFor { ctx, me, need }`, "WAITING FOR
  <TEAM>" with nothing of the other baton shown, the recording played and the verdict
  words after; a baton to go refused for its seq applied again and committed after
  the resync; raises as `{ type: "raise", kubb, which }` (AUTO: `{ type: "raise",
kubb }`, the end the engine's), a `not lying` refusal redrawn;
  `{ type: "punish", x, y, frame }`; `setView` with the player's own side (the
  thrower's while standing in for the other side's throw, and since engine 1.4.1 the
  raiser's while raising for it). On a 1.0
  room none of these: the lobby rows come from the room engine, and the match is
  played as on 1.0.
- Engine 1.5 (web 1.8.0, "Checked move by move" above): every other member's action
  through `applyFrom { a, from: m, ctx: { host }, check: true }`, the host as of the
  act's frame (every host of the match for a resumed one); a refusal is out of step,
  never a resync. A head is verified with `pitch.decide { verify }` and `rebuild`, never
  restored, and a head whose snapshot is not the rebuilt one leaves the rebuilt match in
  place; restores of another member's snapshot are `{ names: "check", strict: true }`.
  The out-of-step card and the kick in exactly the words of the table there; the host's
  TAKE OFF on a member's row, asked first. The blind throw to go: `togoBlind: true` in
  the match's options when the match engine's `pitch.features` has it and the throw to go
  is on; a release that answers `held`, `togoSeal` with 16 bytes of `SecRandomCopyBytes`
  as 32 lowercase hex, the commitment sent, the reveal kept beside the match and sent
  once every person's side has committed (applied here too), a lost commitment applied
  and sent again. A 1.4 or 1.0 match: the sender checked with `pitch.mayAct` with only
  the sender connected (a resignation only for one's own side, the computer's throw a
  host's), and the rest as before.
- Names (engine 1.13.11, docs/VERSIONS.md "/names-words.json"): on an engine with feature
  `"servedNames"`, fetch `https://throwingwood.com/names-words.json` over HTTPS at launch
  and when the app comes back to the front with old words, and call
  `names.extend({ words: <the file's text> })` on each engine state before a lobby, a
  resync or a replay is checked (again for each new state). A failed fetch or `ok: false`
  keeps the bundled words and shows nothing. Names are still generated from the bundled
  words alone.
- Tags (3.0, docs/CLIENT.md "Tags", backend/api/API.md "Tags"): a tag line, small under
  its name with COPY, on the profile, the lobby's player sheet, the lobby under the
  pitch's name (the document's `pitchTag`, none on a Quick Pitch), the pitch's card and
  each kept game; Find by tag, and the tag's screen from `GET /api/tag/<TAG>`; a game
  is shared by its tag's link. A 404 from the lookup is nothing found, whatever its body.
- Badges (3.0, docs/VERSIONS.md "/badges.json" and its "What the Apple apps mirror"):
  every badge comes from `https://throwingwood.com/badges.json`, the engine's
  `badges.list` only when it cannot be had. Draw any badge it names, of any kind, with
  its own levels (three, or one: "Got it"), and its icon from the list's template when
  the app has no art for it. `level` `"one"` is rank 1. A TestFlight build sends
  `x-throwing-wood-channel: testflight` on its signed-in api calls.
- HOLLER: the list below, in this order, exactly (its one source is
  `src/net/hollers.json`, read by the sheet, the moment row, the lobby, the receiver and
  the tests, and served at `https://throwingwood.com/hollers.json`, docs/VERSIONS.md
  "/hollers.json"; read it from there). A phrase is sent as the cast
  `{ "t": "shout", "w": "<phrase>" }`, an emoji as `{ "t": "shout", "e": "<emoji>" }`
  with no `w`, with `all: true`, at most one each 0.7 s, spending the aim's slot. A
  receiver shows a `w` only when it is exactly one of the sheet's 21 phrases, the
  lobby's four or a retired word, and an `e` only when it is exactly one of the 12 emoji,
  and drops anything else silently: never draw text that is not on the list. A
  watcher sends only at revision 3, at most one each 2 s; a shout whose `m` is a watcher
  goes in the Crowd line, by name (item 18). An app on an older list (the iPhone's App Store 1.0.0 knows only NICE!,
  OOH!, TOK! and UNLUCKY) shows nothing for the others. The moment row's three for each
  kind are the file's `moments`; nothing sends a retired word.
- Protocol revision 2 (2026-11-28, `backend/pitch-server/PROTOCOL.md` section 3a and its
  numbered list in section 12, "What the iPhone app mirrors"), the only revision the
  pitch takes since 2026-12-01 (a join that does not say `rev: 2` is refused `update`):
  the web joins with `rev: 2`; keeps the member key the pitch mints, with its member id, per
  pitch (`pitchIdentity` in `src/net/pitch-client.js`: localStorage
  `kubb.pitch.<code>`, an observer's in sessionStorage) and sends it on every join; takes
  a member id of its own for each pitch with a 12-character code (and makes 12-character
  codes); gives up a refused kept id (`bad-key`) for a new one, once; ends as "Taken off
  this pitch" on `replaced` with `why: "kicked"`; says "Only the host changes the pitch
  during a match." for a lobby write refused `not-host`; and keeps the running match's
  start and log (`PitchClient.log`, from START and every `act`, or from the `log` pages
  after a full join or resync) for engine 1.5's `rebuild`; and takes `update` on a join as
  final ("Update to play online", RELOAD). The iPhone app mirrors all of it (every
  build since App Store build 359 joins with `rev: 2`); a build from before revision 2
  cannot join a pitch at all and is told to update. Every member has a key, so nobody
  who reads a member id can take that member's place.
- The host's comings and goings (version 11 of the Worker, PROTOCOL.md section 4 and its
  section 12, item 13): nothing new on the wire. The host may now change back to the
  member it passed from when that member returns (read `host` from `member`, `left` and
  `host` frames, as already done, and add it to the match's `hosts`); a sideless host's
  action can be refused `why: "sender"` (taken as any refusal); TAKE OFF is refused
  `bad-member` for the member the host passed from, so do not offer it there.
- The per-connection rates of version 11 of the Worker (PROTOCOL.md section 9 and its
  section 12, item 14): nothing to change. A `resync` is always answered, at most once a
  second per connection, so a second one soon after the first may wait up to a second
  for its `state`; a burst of `me` reaches the others as one `member` frame; a lobby
  write past 4 a second is refused `error rate` (`re: "set"`), as any write that did not
  land.
- Places (version 11 of the Worker, PROTOCOL.md section 3 "From one place" and its
  section 12, item 15): nothing to change. On an open pitch a ninth member from one
  address is refused `full` (an invite-only pitch has no such cap, so a house on one
  Wi-Fi always gets in); a new member id from the place of a member the host took off
  from another place is refused `replaced` with `why: "kicked"` (a kick in the host's own
  place binds the member id only).

  | Group  | Phrases                                                                           |
  | ------ | --------------------------------------------------------------------------------- |
  | Cheers | `NICE!`, `NICE STICK!`, `HOLY COW!`, `LIGHTS OUT!`, `YOU CAN DO IT!`, `NEXT ONE!` |
  | Groans | `OOH!`, `UNLUCKY`, `OH NO!`, `TICKLED IT!`, `SO CLOSE!`                           |
  | Calls  | `TOK!`, `DOUBLE!`, `WOODPILE!`, `IN THE BASKET!`, `EIGHT METER!`, `KING SHOT!`    |
  | Banter | `WOOD ON WOOD!`, `NO PRESSURE`, `WATCH THIS`, `TOO EASY`                          |
  | Lobby  | `READY!`, `ONE MORE?`, `GOOD GAME!`, `HANG ON`                                    |

  Retired, shown but never sent: `SHORT PORCH!`, `KNOCKERHEAD!`, `CHERRY PICKED!`.

  Emoji: 🎯 🔥 🎉 😮 😬 😅 😭 😏 😂 👀 👑 🪵

- **Pick a pitch and the Backyard** (web 1.91.0; docs/CLIENT.md "The game's home"). The
  home is "Pick a pitch": your face and name (signed out Sign in) by the title, NEW PITCH
  and the gear to Settings beside the field (web 3.0.14, above), no logo. One
  field, "Name, #tag or code": a `#tag` opens `/t/<TAG>`, a code or a pitch link joins, a
  word that is not a tag is a name search (no player names), and a word that could be a
  code joins only when the search finds nothing. Filters in this order: All, Playing now,
  Need players, Yours, Following, Played on, House, Near me, New, By scene (By scene sends
  `filter=all` with `scene`; Near me sends `lat` and `lon` rounded to 0.01). Signed out,
  Yours, Following and Played on say "Sign in to ..." with SIGN IN, without asking. The
  Backyard row is first, only under All with nothing typed: the scene's picture,
  "Backyard", "<Scene> · you vs <Level> Bot" (or "N v N with bots"), PLAY (starts at once
  with the last lineup) and the row (the Backyard lobby). Then the api's rows in its
  order, never reordered, 20 a page with "Show 20 more"; asked again every 30 s while the
  first page shows. A row: the scene picture, the name (else the house's name, else the
  tag), the line, and JOIN (a free seat, or a house), WATCH (full and a game on) or a
  chevron (the card); the rest of the row opens the card, but a house (`house` true, its
  `level`; no card) goes in. The line: the scene's name, a lock for a PIN, then by `why`:
  `house` "House · <Level> · N playing"; `friends` "<friend> playing"; `need` "needs N
  more · <Mode>"; `played` "you played here · <when>"; `busy` "N watching"; `yours`
  "fades in N days" (14 or fewer, from `fadesAt`) or "no games yet"; else "N games · last
  game <when>"; Near me adds "N km". Parts join with " · ". States: "Finding pitches…";
  "Can't reach the pitches right now. Your Backyard still works." with TRY AGAIN;
  offline, the list dims under "No signal. The other pitches come back when you are
  online."; an empty filter's one line then the api's `fallback` rows; "No
  pitch called "<q>"."; the foot: YOUR GAMES, install, the version. The Backyard lobby:
  the scene with CHANGE SCENE, your seat with your throw (Easy, Std, Hard; this game only), Team
  A and Team B with each bot's Level, ADD A BOT (to the team with fewer players, you
  counted on Team A, and Team A when they are even; 6 a team at most), SIDES 1, 2, 3, 6, the
  game line with OPTIONS, PLAY. 1 v 1 is the match against the computer as before; more a
  side names its bots "<Level> Bot", "<Level> Bot 2". A side of several keeps the engine's
  "Team A" in the match (a team name must be a generated one); the page shows its players
  joined instead, "Marta & Club Bot" (`sideNamesOf`: the header, the map's summary, the
  winner card).

- **The end of a game, Your games and joining from a link** (web 3.0.4, the 3.0
  polish's MatchEnd, Games and Join boards; docs/CLIENT.md "The end card" and "A pitch's
  games and Your games", "The welcome" and "The PIN" above). The end card: one card at the
  pitch's foot (head: the pitch's name or tag, "Quick Pitch · today only", "Backyard";
  FOLLOW quiet, signed in, only on a tap), "You win!" or "<name> wins", the one sentence
  ("You toppled the king on turn 9. Club Bot had 2 kubbs left."), faces and names with
  "vs" (yours first, each opening that player's profile), the earned levels' row or the
  guest strip ("Sign in and games like this earn badges.", SIGN IN), then SHARE and REPLAY
  quiet and PLAY AGAIN the go, on a pitch too (it writes `backToLobby` with `again: true`
  as NEXT GAME did; LOBBY quiet beside them); HOME and the score sheet on MENU; no badge
  moment over it. Your games: rows "Won with Kai · vs Jo, Noor", "Lost vs Sam", "Played vs
  Sam" (not verified), "Watched · Ana vs Lukas" (the teams split at the api's `split`), the day "Today", "Yesterday", "Tue", "2
  Dec"; one game "You won" over "Today at 7:40 PM · 2 v 2 · king down on turn 11." (too
  soon: "king down too soon on turn 11.", by a kubb: "king down by a kubb on turn 11.",
  "resigned on turn 11."), "N games with you", REPLAY (only while the tag's answer has a
  `replay`: never for a Backyard game, none once `expired`), SHARE, PLAY HERE AGAIN; a
  log that did not load says "Your games did not load. Try again in a moment." with TRY
  AGAIN, never the empty log's line; a guest's games of today kept on the device and sent
  once on sign-in. Joining: the welcome
  ("Jump in as a guest?", "A name we picked for you.", PLAY AS GUEST, SIGN IN with "Sign
  in to keep this game, earn badges and follow <pitch>."; signed in "Jump in?", PLAY), the
  PIN card ("Ask <host> for it.", "That is not it.", the boxes shake), the share sheet
  (the owner's "Let the link skip the PIN", on by default, puts `#pin=NNNN` after the
  link; an app opening such a link answers the first `pin` refusal with it, once, and
  never shows or keeps it), and the dead link ("This pitch is gone.", its one line by
  `no-pitch` ("30 days"), a faded record ("90 days") or a Quick Pitch, the Backyard and two pitches, PICK A PITCH;
  OPEN AGAIN for the maker of a faded pitch). The link's preview: the pitch's name as the
  title, "<host> invites you · <Scene>", the scene's ground; never the PIN or the code.

- **Emotes** (web 3.0.24, behind `social.emotes`; docs/EMOTES.md, docs/CLIENT.md
  "Emotes", the words `EMOTES_TEXT` in `src/ui/emotes.js`, the numbers in docs/SYSTEM.md
  "Emotes (3.0)"). Exactly these:
  - Shown while `social.emotes` is on, or when `GET account/chips` answers
    `preview: true` for the signed-in account (forgotten on signing out). With emotes on
    there is no Holler anywhere: no HOLLER, no lobby hollers, no moment row, no MUTE
    HOLLERS, no Hollers setting, and a `shout` cast is not drawn.
  - The catalog from `/art/emotes/catalog.json`, never built in: `schemaVersion` 1 only,
    the last good one kept, unknown ids ignored everywhere. The still at once, the APNG
    swapped in once loaded, fetched once and kept; only the quick eight fetched ahead.
  - A revision 3 join says `"emotes": 1`; a signed-in watcher sends its card too. After a
    purchase, or a `not-owned` or `no-card` refusal (at most once in 10 s), a new card and
    a new join. Every other refusal (`re: "emote"`) is quiet.
  - The button "Emotes" (`button.png`) where HOLLER was: a signed-in player or watcher, in
    a match and on its end card, and through your own aim (web 3.0.28: a tap on it or the
    picker never starts, moves or releases the throw or freezes the aim, and its keys never
    throw); hidden only while a card covers the pitch (not the end card), resting 2 s after
    a send. Not in the lobby, whose card covers the pitch. Guests: no button,
    everyone's emotes shown. The picker: a small panel by the button, 4 by 2, the quick
    eight (favorites, else the free eight) and nothing else. A tap sends
    `{ t: "emote", id }`, plays it at once at your near place and closes the picker; a tap
    outside closes it. The panel keeps clear of the throw's controls (the light bar,
    STAND, ARC, TILT/SPIN), sideways on a phone too.
  - Every emote in a list (picker, Collection, Shop, Most used) is drawn on the tail-free
    `bubble-collection` (the spectator bubble if the catalog has none), never bare. Every
    bubble, in a list or at a place, takes the emote's tier's outline from
    `bubbleShellsByTier` (Club, Pro), the plain one for Beginner and the flags.
  - Places: near (the side at the bottom of the view: yours; a watcher's is Team A in the
    wide view, else the thrower's), far (the other side), crowd (any watcher), with the
    shells `bubble-you`, `bubble-opponent`, `bubble-spectator`; the sender's name over it
    (`CROWD · NAME` for a watcher), never your own. A newer one at a place replaces the
    older; 2.5 s, once; the still under reduced motion. Emotes heard on the end card are
    shown at the sender's place (the crowd's for a watcher or a member with no seat);
    those heard in the lobby are not.
  - Off a pitch (web 3.0.28, docs/EMOTES.md "Off a pitch"): against bots, in practice and
    watching the computer, a signed-in player gets the same button and favorites; a send
    plays only on the device (near when playing, crowd when watching), is counted
    nowhere for now, and the bots do not answer.
  - The sound (docs/EMOTES.md "Sound"): `art/emotes/sound-index.json` beside the catalog,
    used only when `schemaVersion` 1, its `catalogRevision` the catalog's and each entry's
    `animationRevision` the emote's `revision`; the WAV checked by `byteLength` and
    `sha256`, fetched with the animation, kept. Once from frame zero while the game's sound
    is on, silent if not decoded by then; near and far at full volume, crowd at half, one
    crowd sound at a time (a newer one is silent), a newer one at near or far fades the
    older over 12 ms. Lists silent. Replays play them at normal pitch at every speed.
  - The Emotes sheet, from the profile's Emotes row (under Chips): the balance with the
    chip icon and two tabs, Collection and Shop. Collection: "Favorites" (`n of 8`), the
    favorites 4 across with an empty place for each not chosen, then "More of yours",
    everything else owned 4 across. A tap toggles a favorite (eight at most; at eight "You
    have eight favorites. Take one off first."; the last stays, "Keep at least one
    favorite."), saved with `PUT account/emotes/fav`, the newest list last. Shop: every emote not owned, cards 3 across under Beginner, Club,
    Pro, Flags, each with its name and a price bar (chip icon, price; dimmed when the
    balance is short). BUY asks once ("Buy Timber for 1,000 chips?", "It's yours for
    good."), then "Timber is yours! Find it in Collection."; `409 chips` "Not enough chips
    yet. Play a match to earn more.", `403 chips-off` "The shop is not open yet."
  - Most used: the top three as tiles with "N times" on your profile and another player's, "Most
    used here" on a pitch's card; nothing when empty.
  - A replay plays the answer's `emotes` at their places `d` ms after action `s` has played
    (0: the start), divided by the speed, 3 s at most, with no name; stepping back starts
    them again from the action shown.

## Tests

- `tests/net/pitch-client.test.mjs` runs `PitchClient` against the pitch core
  (`tools/pitch-dev.mjs`, in process): codes and addresses; lobby writes that cross;
  actions both ways without waiting for `ok`; a player away resumes exactly the actions
  missed; an `ok` lost and the action resent is answered once (`dup`); every socket
  dropped mid-play with an observer on, nothing lost or repeated; two acting at once
  (`refused`, the whole pitch); a jump in `s`; observers cannot cast and never become
  host; `replaced`; an observer refused at an unknown pitch; revision 2: the key kept per
  pitch and an impostor with the id joining as a member of its own, a kick, a non-host's
  write refused mid-match, the log kept as played and received whole, and a join without
  `rev: 2` refused `update`, which ends the client without reconnecting.
- `tests/net/aim.test.mjs`: the sender's rate and release frame, the straight lines and
  the arm's short way, the offset and the render time, never across a throw or a sender,
  how long a throw waits for its aim.
- `node --test tests/net/room-wrappers.test.mjs` covers the bridge's named arguments,
  `.value` results, null-to-undefined reducer no-ops, unknown top-level fields through
  every document reducer, version admission, opaque snapshots and seat caches. The
  engine's own vector tests cover the shared rules.
- `tests/game/room-version.test.mjs` checks advertised versions, refused START,
  untagged tabs, both refusal cards, reload, disabled team/CPU control and idle
  room-bridge call counts, on desktop and phone against the local pitch server.
- `tests/game/multiplayer.test.mjs` starts `tools/pitch-dev.mjs` and the preview on free
  127.0.0.1 ports and opens each player in their own browser context on one
  `/p/<code>?pitchserver=<ws>&api=<http>` (both honoured only on 127.0.0.1 and
  localhost; the preview's CSP allows any local port). It plays: two browsers on
  opposite teams, the guest reads the options and waits; the host throws, the guest
  watches the same throw (applied, not adopted) and ends on the same hash; the turn
  passes and the guest throws, the host watches it; a third browser arrives mid-match,
  adopts and watches; a shout arrives; the guest's socket drops and it comes back in
  step; a resignation gives everyone the winner card with PLAY AGAIN and LOBBY for every
  player, and a guest's LOBBY takes all three back to the lobby with the same teams; a finished pitch plays its match again
  from the api's kept replay. Skipped with a notice without Playwright's Chromium.
  `KUBB_MP_SHOTS=build/mp-shots` also saves screenshots.
- `tests/game/pitch-e2e.test.mjs`: two players and an observer in three browsers
  complete a turn in step, and the observer's dial is drawn between the aim samples, not
  only on them. `KUBB_E2E_PITCH=ws://127.0.0.1:8797 KUBB_E2E_API=http://127.0.0.1:8798/api`
  runs it against `wrangler dev` and the api stand-in (`npm run dev` starts both).
- `tests/game/names-client.test.mjs` ("Names"): a page sending a typed name is "Player 1"
  to everyone and plays; two with one name show "II"; the host's team name is seen by
  all and carried by the match; a forged snapshot is not shown and a start naming a typed
  name is refused. `tests/pitch-server/names.test.mjs`: the server's word lists are the
  engine's, its check agrees with `names.valid` on every name and thousands of near
  misses, and the drop and refusals.
- `tests/game/welcome-client.test.mjs`: a device new to the game sees the welcome, naming
  the host, with CHANGE, HOW TO THROW and back, and JOIN THE GAME into the lobby under
  the name picked; a device that has played, and a new host, go straight to the lobby;
  JUST WATCH reopens the link as an observer. The pitch tests' own browsers are devices
  that have played (`played` in `tests/game/browser.mjs`).
- `tests/net/computer-seats.test.mjs`: the seat wrappers (add, level, move within and
  across, remove, null to undefined), six a team counting seats, the owner's two
  lineups, the open listing's seats, START with no person refused in the engine's
  words, a Kid pitch, a refused seat name, and the words.
- `tests/game/computer-seats-client.test.mjs`: the owner's two examples in two and three
  browsers, played until every seat has thrown, a person has raised and (three people
  against two club and one pro) the computers' team has raised itself; no person is
  ever given a computer's throw; the header, pill and hand-off name the computer; then
  the host leaves mid-throw of a computer, the next host's browser throws it, and the old
  host comes back in step; the 2 v 2's winner card and score sheet name every player.
  The lobby: a seat added, re-levelled (said once; the keyboard kept), moved across and
  removed, six a team, START with no person, two full teams on a phone upright, a 2.0 host's Kid
  with seats on 1.13; and the pitch server's refusal of a typed seat name.
  `KUBB_SEAT_SHOTS=<dir>` saves the screenshots; `KUBB_E2E_PITCH=ws://127.0.0.1:8797
KUBB_E2E_API=http://127.0.0.1:8798/api` runs them against `npm run dev` (the Worker in
  workerd, whose host passes on after 15 s).
- Checked move by move (engine 1.5): `tests/net/trust.test.mjs` holds the engine's doors
  (a throw keeps `launch.tip`; applyFrom refuses the other side's throw, a stranger's, a
  bent one, one without its lean and a resignation for the other team, changing
  nothing; rebuild verifies an honest head and never a forged one; the strict door; the
  salt) and the pitch's side with a stand-in game and socket (a refusal is out of step,
  one card, no resync, nothing sent; the host's card and TAKE OFF; a forged head rebuilt
  and not adopted; a refused log out of step; a head waiting for its log; a wrong sender
  refused on a 1.4 match). `tests/game/trust-pitch.test.mjs` plays each refusal in real
  browsers on the local pitch server: a throw for the other side, a resignation for the
  other team and a throw bent on its way out of step where they land, an act from a
  member who plays no side refused by the pitch with nobody troubled, a forged head
  rebuilt by a member arriving mid-match, the host's TAKE OFF from the lobby and from
  the card, and a 1.4 pitch refusing a wrong sender. `tests/game/togo-pitch.test.mjs`
  plays the throw to go between two browsers on 1.5 (blind: commitments, then reveals)
  and on 1.4 (open), the race of two commitments for one seq, and a reload between a commitment and its
  reveal.
- `tests/game/room-engines.test.mjs` and `tests/net/room-engines.test.mjs`: one engine
  carried; a player on an older client is told on both sides and START stays off.
- `tests/game/live-engines.test.mjs` and `tests/net/live-engines.test.mjs`: a live older
  engine made at test time; a web tab and a peer announcing only it play on it, two web
  tabs play the newest, and the lobby says nothing of versions either way.

## Not done yet

- **A solo team** (a person with a computer partner on one device, no pitch). The engine
  plays it already (`newMatch` with `{ cpu: true, level }` entries and no `cpu` option;
  `setControl` is not needed). What the web would need: the solo card to take a lineup
  (a team list per side with ADD COMPUTER and the seat rows, from the lobby's parts but
  with no document: local state the card owns), `startSolo` to pass those teams instead
  of `cpu: "B"`, the Game's seat for one device acting for every person and the
  computer (`seat.sides` both, `cpu` true), and the solo hand-off and pass cues for a
  team of several on one device; the kept match and its resume card (`soloKept`) to
  keep the lineup. No engine change.

- A team picks its next thrower only as the engine's order names them; the engine's
  `thrower` action (choosing among `need.candidates`) has no control yet.
- A long match is played through only in part by the tests; a whole match between two
  browsers, and the host leaving mid-match, are not run automatically.
