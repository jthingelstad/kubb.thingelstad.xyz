# The 1.0 system on the web game: numbers and words

The Throwing Wood 1.0 design (the owner's review of 2026-11-21) as built on the web game's
own screens, in one place, so the iPhone app can match it number for number and word for
word (its rule that layout numbers match the web's still holds). Where each lives in the
code is named; the code is the authority when the two differ. docs/CLIENT.md "The 1.0
system" says how it works.

## Tokens

| Token      | Value                      | Where                                                  |
| ---------- | -------------------------- | ------------------------------------------------------ |
| ink        | `#16130f`                  | `public/style.css` `--ink`; canvas `INK` (palette.js)  |
| paper      | `#f7f0de`                  | cards, plain buttons                                   |
| baton      | `#fbf6ea`                  | insides: a boxed name row, tiles                       |
| field      | `#ffffff`                  | the unchosen parts of a segmented bar, steppers        |
| wood       | `#ecd09a`                  | plate title bands only                                 |
| muted      | `#5b4a2c`                  | helper text, the header's line, captions               |
| marigold   | `#f2b705`                  | the one go button a screen; Team A                     |
| violet     | `#8e44ad`                  | Team B (white type); `#6c3483` in Camping and Techno   |
| line       | 3 px                       | every card and control                                 |
| chip line  | 2 px, no shadow            | chips, the header's numbers                            |
| radius     | 6 px controls, 8 px cards  |                                                        |
| shadow     | 3 px controls, 5 px cards  |                                                        |
| focus ring | 3 px ink, 2 px off         | every control; round a whole segmented bar             |
| touch      | 44 px, 48 on a touchscreen | every control; the tray's plates are 86 by 60 at least |
| dim        | ink at 45%                 | the pitch under a card (the header is not shown there) |

## Type

| Use                        | Face and size                                                                 |
| -------------------------- | ----------------------------------------------------------------------------- |
| card title (sentence case) | Londrina Solid Black, 32 to 42 px (`.card h2`)                                |
| button (capitals)          | Londrina Solid Black 20 px; small 17 px; START and a go across the card 26 px |
| a name in the name row     | Londrina Solid Black 24 px                                                    |
| the header's name          | Londrina Solid Black 20 px                                                    |
| row label, kicker          | Inter 700 14 px, capitals, 0.06em                                             |
| segment, stepper word      | Inter 700 15 px                                                               |
| body                       | Inter 15 to 17 px                                                             |
| floor                      | 14 px, everywhere in `#ui`                                                    |

## Controls

- **Buttons** (`src/ui/dom.js` `button(label, fn, kind)`): go `"go"` (marigold, last in
  its row; across the card when it is the card's main action: `"go wide"`), plain `""`,
  quiet `"quiet"` (no line, no shadow, underlined 2 px 4 px under, the full 44/48 px).
- **Fewer boxes** (web 1.53.0; the canvas's "Decided, 9 Dec"): outlines are for things
  you can press. A group is rows with a hairline between them (`--hairline`, ink at 20%,
  2 px), or a band (a team's label), never a card inside a card: the lobby's teams are
  two columns with a hairline between them (one over the other, across, on a narrow
  card with seats), its rows, "You are" and START's foot have hairlines; tags (HOST,
  BOT, Kid) are a tint with no line; the profile's king has no frame; Playing now's and
  the watch card's rows have hairlines. `tests/ui/fewer-boxes.test.mjs` holds it.
- **Segmented bar** (`src/ui/seg.js`): 3 px ink round the bar, radius 6, 2 px ink between
  parts, each part at least 52 px wide with 12 px each side; chosen ink with paper type.
  One Tab stop; arrow keys, Home and End move the choice and pick.
- **Name row** (`src/ui/name-row.js`): the name and CHANGE on one line, the name at least
  `NAME_FIT.text` 200 px wide.
- **Name picker** (`src/ui/name-row.js`, 2.1.2, the Names board's option A): a button per
  word (ink with paper type, Inter 700 15 px, at least `NAME_FIT.word` 120 px, the line
  round it, radius 6) with what it is over it (Inter 700 14 px, muted); four names to take
  (paper, the line round each; the one taken ink with paper type), two a row on a phone;
  SHUFFLE THESE a small plain button under them. The word sheet: the words by theme, a
  hairline between themes, each word a button like a name to take. Every control 44 px,
  48 to a finger.
- **Scene tiles** (`src/ui/scene-tiles.js` `sceneTiles`; nine on 1.8, seven on older carried engines): they
  wrap, centred. On a screen under 600 px wide **three a row**, 6 px apart, the row
  reaching 6 px into the card's padding on each side (a tile is a third of the card's
  inner width plus 12 px, less 12 px: 107 px wide on a 390 px phone, its name 101 px inside the line), with the final row centred. At 600 px and up the nine scenes keep three rows of three, 8 px apart; older seven-scene catalogues use rows of four and three.
  Each is the game's own postcard of the pitch in that scene (a low camera from behind
  the near baseline, eye 0.6, -5.2, 1.5 m, looking at 0, 9, 0.9 m, focal length 330 in the
  400 by 240 frame) at 96 by 56 (2x), scaled to the tile's width, on the scene's own
  ground and set; its name under it in Inter 700 14 capitals (no letter spacing; -0.01em
  on a phone, so TOURNAMENT fits), two lines where it needs them (BLACK & WHITE). At
  least 48 px tall. Chosen: the name ink with paper type and the tile's 3 px shadow.
- **Scene picker** (`openScenePicker`; the 3.0 Pickers board, web 3.0.10): "Pick a
  scene", the nine tiles three by three as on Make a pitch (`flat`: each scene's
  picture, its name under it, a marigold ring on the one picked), one line under them
  ("Snow · Demanding. A pitch that is different at the end of the match from the start.";
  `SCENE_INFO`), and DONE across the card. Escape or a tap outside closes it with no
  change. Every scene picker is this one (Jamie, 2026-12-11): a pitch's card, the lobby's
  Change scene, the Backyard and practice's MENU (web 3.0.11).
- **Scene plate** (`scenePlate`): the scene's picture (96 by 56), its name (Inter 700 18)
  and "Demanding · changes as you play" (14 px, muted), CHANGE at the right when it may be
  changed: the solo card's first row, the lobby's "The match" for every player (no CHANGE:
  the scene is the pitch's, picked when it is made), practice's MENU Scene row.
- **Making a pitch** (`src/ui/make-pitch.js`, `.make-pitch`): the scene picker's card
  (640 px at most) with three steps under it, each under a 2 px hairline: Scene (the
  grouped tiles and the Name row with SHUFFLE), Who can find it (the segmented bar, its
  note, and the place for Open, nearby), PIN to get in (optional); MAKE THE PITCH across
  the card and CANCEL in the foot. A guest's card (a Quick Pitch, 3.0) has Scene, then a
  Quick Pitch step (its note and a small SIGN IN) in place of the other two.
- **Header** (`src/game/hud.js`, `public/game.css` `.hud-rail`): one plate 10 px under the
  safe top and 12 px in from the left; padding 5 px (12 px at the left); a grid of the line
  across the top, then the name, the two numbers (chips at least 32 px wide, 6 px apart,
  Inter 700 16) and MENU (2 px line, no shadow); 6 px between them. Since stage 3 its width
  is fixed for the layout (`layout.js` `headerBox`, the game sets `--rail-w`), so the
  minimap under its right end never moves: tall, the whole safe width less 12 px each side;
  wide, 40% of the width, 260 to 400 px, and where it can 24 px short of the screen's centre
  (practice: the same where its corner row leaves room, down to 218). 78 px tall with a
  mouse, 82 px to a finger (`railBox` 92 with the 10 px over it); the page measures it and
  the layout follows (`railH`).

## Screens

- **One stacking order** (`public/game.css` `--layer-page`, `--layer-sheet`,
  `--layer-confirm`): a page (the Backyard) under every sheet; every sheet and picker on
  one layer, so the one opened last stands over the one that opened it (CHANGE SCENE's
  picker over a pitch's card, Badges over a profile); a confirm above them all. A new
  sheet takes `var(--layer-sheet)`, never a number of its own.
- **A scene's picture** is one thing everywhere (`src/ui/scene-picture.js`,
  docs/SCENES.md "A scene's picture"): the scene's drawn postcard, cut to the box.
- **Pick a pitch** (web 1.91.0, the game's home; the 3.0 polish boards; the head laid
  out again in web 3.0.14): the title at the left and your face (34 px) with your whole
  name, or a plain "Sign in", at the right, no box; then one row of the field with a
  magnifier, NEW PITCH (the head's one button) and a plain 44 px gear to Settings; the filter pills on one scrolling row, 2 px ink border, the picked one ink
  with paper type; the list as rows of 56 px scene pictures with the name (or a tag chip)
  over its line, and one action at the right: JOIN (go), WATCH (quiet) or a chevron. The
  Backyard row is first under All, its PLAY the screen's one go button. No logo; your face opens the profile;
  YOUR GAMES, install and the version at the foot. No shadow but on the go button and the
  sheets; nothing under 14 px.
- **The Backyard** (the lobby of you and bots): BACK, the scene plate with its name and
  CHANGE SCENE, then YOU (your face, name and the throw, a pick), TEAM A and TEAM B with a row
  for each bot (its face, "<Level> Bot", the Level pick), ADD A BOT (to the team with fewer
  players, Team A when even), SIDES (1, 2, 3, 6), the
  game line ("2-4-6 · raise by hand · wind off") with OPTIONS, and PLAY go across the
  foot. On a wide screen (`WIDE_QUERY`) the options show in place of the line. Every pick
  opens a sheet from the foot: a kicker in capitals, a title, choice rows with a tick, and
  DONE quiet. 1 v 1 is "you vs <Level> Bot". The lobby of a pitch has the same rows from
  `pitch.optionRows`, the Scene as a plate every player sees.
- **Menu**: SETTINGS, SCORE SHEET, HOW TO THROW, FEEDBACK as a two by two grid of plain
  buttons, 12 px apart; Raising (a match by hand); BACK TO THE MATCH go across the card
  (BACK TO THE PITCH in practice); RESIGN quiet at the left, HOME quiet at the right; the
  version under them.
- **Settings**: "Settings", "Kept on this device. The match options are on each match's
  card.", YOUR NAME with the steppers, a rule, Sound, Meter, Meter side (and their notes),
  then the version at the left and DONE go at the right.
- **End card** (web 3.0.4, the 3.0 polish's MatchEnd board): at the foot of the
  pitch, the pitch undimmed above it; the head (the pitch's name, Inter 15 bold muted, FOLLOW
  quiet at the right), the result in the display face, one sentence of how (Inter 16),
  the two sides' faces (40 px) and names with "vs", one row of earned badge levels or a
  guest's wood strip, then SHARE and REPLAY quiet and PLAY AGAIN go (on a pitch too; LOBBY
  quiet for a player on a pitch). HOME and SCORE SHEET are on MENU.
- **Winner** (watching the bots, a replay's end, a shared match): the kicker, "<name>
  wins", how, the stats; NEXT MATCH or REPLAY AGAIN go across the card; SCORE SHEET; HOME
  quiet at the foot.
- **Your games** (web 3.0.4, the Games board): BACK, "Your games"; rows of the scene's
  picture (as Pick a pitch's), the pitch in the display face, the people in Inter 15 and the day at
  the right; one game: the pitch head, the result, the line, Team A and Team B with 40 px
  faces (3 px ink) and chevrons, REPLAY (when the game keeps one) and SHARE outlined with
  no shadow, SHARE alone across when there is no REPLAY, PLAY HERE AGAIN go; a log that did
  not load: the line and TRY AGAIN quiet; a guest's wood strip (`#ecd09a`) with SIGN IN.
- **Share this match** (a finished pitch's SHARE, and a shared match's once it has its
  link): the link and COPY LINK, then EMBED on a pitch, BACK quiet.
- **Raise and punishment panel**: the automatic choices plain at the left (AUTO, AUTO
  ALL, REST OF GAME; BY HAND, REST OF GAME), the confirming action at the right (PLACE IT
  go; END 1 and END 2 for the keyboard).
- **Welcome** (a pitch link, a device new to the game; web 3.0.4, the Join board):
  BACK, the pitch (its picture 88 by 56, its name in the display face, the line with a
  lock before PIN), "Jump in as a guest?", the face and the picked name with "A name we
  picked for you.", PLAY AS GUEST go across the card, SIGN IN outlined with its one line,
  JUST WATCH and HOW TO THROW quiet at the foot.
- **PIN** (the Join board): BACK, the pitch as on the welcome, PIN (capitals) over four
  50 by 58 boxes, "Ask <host> for it.", a 3 by 4 pad of 56 px keys (3 px ink; DELETE),
  JOIN go dimmed until four digits are in; a wrong PIN shakes the boxes.
- **Share a pitch** (the lobby's SHARE): "Share <pitch>", the message and link in a white
  box, "Let the link skip the PIN" for the owner with its note, SHARE go, CLOSE quiet.
- **A dead link**: BACK, the scene's picture faded, "This pitch is gone.", the line, the
  Backyard and two pitches as Pick a pitch's rows, PICK A PITCH outlined (OPEN AGAIN go
  for its maker).
- **Lobby** (web 3.1.4, the redesign's LWait to LTablet; `src/ui/lobby.jsx`, `.lb-*` in
  `game.css`): two 48 px round buttons at the top (BACK, the pitch menu); the name in
  the pop face at 40 and the facts in an ink pill (Inter 14 bold on paper); one paper
  box (the line width of ink, 14 px corners, a 5 px ink shadow) of two columns, Us and
  Them, each a column of seat cards (116 px high at least: a 56 px face ringed in the
  side's colour, the name, one muted line; an open seat dashed with a "+"); the box's
  foot, "This game: ..." and "Watching: ...", as text buttons; the note and PLAY (the
  look's BigButton, xl) or READY at the foot. Wide (1100 by 600 and up) the box is 760
  px with two seats a row a side. Every other part is the look's centred Card
  (`src/ui/look/parts.jsx`), never a sheet from the bottom: rows of a title, a muted
  line and a capitals word at the right; segmented bars for options; REMOVE and SIT OUT
  as quiet text buttons.

## Computer seats (engine 0.17)

While the social switch `bots` is on (docs/VERSIONS.md), every "computer" a player reads
here says "bot" instead (`src/ui/bot-words.js` holds the pairs); with it off, the words
below are the words shown.

The owner, 2026-11-22: "In online play we should be able to add computer players to the
match, with a specified level. I may have three friends and we want to play a team of
three computers (two at club and one at pro). Or we want to play 2 v 2 where Tyler and I
each have a pro computer player as a partner." A team holds people and computer players
together, six at most, each computer at its own level (the engine's docs/PITCH.md
"Computer seats"). The lobby's parts (`src/ui/lobby.jsx` `Seat` and its cards, `game.css` `.lb-seat`):

- **Adding a bot** (web 3.1.4): the host taps an open seat; its card's "Or add a bot"
  is a row of three, Beginner, Club and Pro, and a tap seats one last in that side's
  throwing order at that level, with no name of its own (`pitch.addComputer`, engine
  3.0.3): the lineup names it, "Club Bot" (docs/MULTIPLAYER.md "Bot names"). A side
  holds six, people and seats together; with no open seat the host raises Sides first.
- **A bot's seat**: the bot's face in its own circle, "Club Bot" and its level; a tap
  opens its card (the host's Level bar, DONE, REMOVE BOT; everyone else the name and the
  level's line). Moving a seat up, down or to the other side is not in the lobby (the
  engine's `moveComputer` stays): remove it and add one on the other side.
- **Spoken**: the line is one group, `Club Bot, Pro, 2 of 3 in Team A` (its place among
  the team's players); an open seat `Them: Tap to fill`. Each
  change the host makes is said once, in the lobby's own status line for a screen
  reader: `Club Bot joins Team A at Club.`, `Club Bot now plays at Pro.`, `Jo Berg moves
to Team B.`, `Club Bot is off the team.`
- **A name** shows only where `names.check({ document, members })` passes the seat's
  `computers.<id>.name`, else `Computer`.
- **A Kid pitch** (a 2.0 host's, on 1.13: the Computer setting Kid; the web offers none): every seat reads **Kid** in place of its
  level (the host's bar is replaced by the word; the seat keeps its own level, which
  comes back when Kid is switched off), and the team's panel says `Kid match: every
computer plays as Kid.` (Inter 14, muted).
- **The sides**: side by side in one box, Us at the left (web 3.1.4). Two sides of six
  on a phone upright scroll with the screen; PLAY is at its foot.
- **The Computer row** (the level of the computer on an empty side): `An empty side plays
as` with Beginner, Club, Pro, shown only while a side has nobody and no seat. With
  no empty side, a computer seat on the pitch and a document that says Kid (a 2.0 host's)
  it is `Kid match` with **Off | On**, there to turn it off (Off sets it back to Club); with no empty side and no seat
  it is not shown (no computer plays).
- **START**'s refusals are `startCheck`'s own sentences (`why` `person`, `size`,
  `level`), in the lobby's note where the engine's version refusals go: a pitch of
  computers only is refused with the engine's `text`.

In the match (`src/net/pitch.js` `who`, `src/game/hud.js`, `src/ui/cards.js`):

- **The header's line** ends `· computer · Pro` while a computer player throws (`Turn 4
· baton 2 of 6 · computer · Pro`, in the line's capitals), from `need.setup.thrower.cpu`
  and `.level`.
- **The status pill**: `BOLD BIRCH THROWS · COMPUTER · PRO` (a side the computer plays
  whole still says `COMPUTER THROWS`).
- **The hand-off**: a second line under the cue's one line, `Bold Birch throws first · computer · Pro` (Inter 16, muted), when the engine's
  `card.handoff.throwerCpu` says the turn opens with a computer player.
- A computer player's throw has no controls for anyone: it is the host's browser's
  (`control.cpu`), drawn for everyone else as the action arrives.

## Play screens (stage 3)

The aim, the meter, the verdict, the hand-off and the computer's turn (the build list's
items 5 to 10 and 13). `src/game/layout.js` (`layoutFor`, `trayAt`, `headerBox`,
`minimapBox`) has every number; `tests/game/layout.test.mjs` pins them.

- **The tray** (`src/game/tray.js`, `layout.js` `trayAt`, `game.css` `.plans`, `.plate`):
  ARC, TILT (SPIN for a kubb) and STAND, top to bottom, three plates of one size: **86 by
  60** on a phone (a screen whose short side is under 520 px, upright or turned), **104 by
  70** wider; **8 px** between them; a 3 px line, radius 6, a 3 px shadow, the baton fill.
  Each plate is its value on a wood band (Londrina Solid Black 17 px, 22 px line, a 3 px
  line under it: `ARC 22°`, `TILT 7R`, `SPIN 1.3L`, `STAND`) over a 70 by 32 picture: the
  planned arc dashed, rising with the loft; the baton leaning by the tilt (a kubb with an
  arrow round it for spin); the line from above with the ring where the thrower stands.
  The column stands **12 px** inside the safe area at the screen's edge away from the
  meter: upright the left edge (the right with Meter side, Left), wide the left edge with
  the meter at the right and the right edge with it at the left, mouse and touch alike. Its
  foot is **10 px** above the meter's box's foot; upright beside the clock it stands above
  the clock's face (6 px off it; on a touchscreen above the finger track, 1.55 radii) where
  its inner edge is, and above the prompt. Where a short screen leaves too little room
  under the header, the column comes down to 6 px over the safe bottom (never upright),
  then its plates grow shorter, never under 48 px to a finger (44 with a mouse).
- **An open plate**: a tap on a plate opens it, one at a time; it grows up from its place
  (the column's foot stays) into its control: ARC to **256** tall on a phone, **300**
  wider, its width the plate's; TILT or SPIN to **84** tall; STAND to **150** on a phone,
  **180** wider; TILT and STAND also in toward the middle to **200** on a phone, **240**
  wider, never nearer the screen's centre than **24 px**, and short of the minimap where it
  stands lower beside the column. Each grows only as far as the room under the tray's
  ceiling (the header, the minimap or a corner's plates over the column, 8 px under them)
  leaves with the other two showing; where that is under **100 px** it covers them, from
  the column's foot. ARC open is the side view, until it closes. Its band closes it; so do
  Escape (the focus goes back to the plate), a press anywhere outside the tray, and
  opening another. The keys still set arc, tilt and stance (R/F, Q/E, A/D/W/S, Shift
  peeks); the arrows on a closed plate step it.
- **The minimap** (`render/minimap.js`): a plate's look, a 3 px ink line, radius 6, a 3
  px ink shadow; it hangs from its box's top, **8 px** under the header, its right edge
  with the header's, in every layout (tall: min(78 px, 19%) wide; wide: 8.5% of the
  width, 56 to 118 px, at most 16% of the height; twice as tall less a twentieth), but
  one: a big wide window (the owner, 2026-11-27, of the iPhone app on an iPad on its side:
  "The map of the pitch should be all the way to the left and under the other control.
  It is in the way in landscape on iPad."; `layout.js` `edgeMap`, the app's
  `WideLayout.edgeMap`) puts it at the tray's edge, its outer side in line with the
  column's (**12 px** inside the safe area), the same **8 px** under the header row, above
  the tray, whose ceiling is then **8 px** under the map. Only where that leaves the tray its
  full plates on its own foot and ARC its whole open height (300) with the other two
  showing, and where the map meets nothing (the meter, its prompt or tab, the header row's
  plates) inside the safe area: a tablet on its side, a 1280 x 800 window and bigger. Every
  phone on its side, a short or narrow window (1280 x 768 among them) and every tall canvas
  keep it under the header's right end, exactly as before. Team A's
  kubbs are circles, Team B's squares, as well as marigold and violet; the king a square
  with a crown.
- **The meter's marks** (`render/dial.js`, `render/linear.js`, every scene): the power band
  striped (its colour in stripes on paper, one every 7.5% of the clock's radius, half
  inked; the deep colour the same across the ring or lane), the release band solid, both
  with heavy ink end-marks (1.8 times the meter's line) at both edges; on the clock's finger
  track the power band is dashed. The overpowered zone is cross-hatched, so the stripes
  are the power band's alone.
- **The distance**: beside the prompt (WIND BACK, DRAW BACK, FLICK!) an inverted tab with
  the throw's distance (the plan's distance, stance to circle), to the tenth under 5 m,
  `1.5 M`, and to the nearest metre from there, `8 M` (since web 1.0.0; the iPhone's
  `MeterWords.distance` should match): on the clock the pair centred over it, 0.3 of the plate's height apart; on the
  linear meter on the prompt tab's free end.
- **The verdict** (`hud.js` `verdictChips`, `VERDICT_ICON`): the off word first, inverted,
  Inter 900 **18 px**, radius 6, with a 14 px arrow in its own colour: down for SHORT and
  LOW, up for LONG and HIGH, left and right for PULLED LEFT and PULLED RIGHT, a wavy line for
  SHAKY, a clock hand for SLOW; the on-target words as small chips after it (14 px). A
  screen reader hears it once, the off word first (`verdictSpeech`). Since web 0.17.0 (the
  owner, 2026-11-22: "the display stays on the screen for a while keeping the player from
  being able to aim at times"):
  - **It never stops an aim.** It takes no touches (`#ui .hud` has `pointer-events:
none`: a press where it is drawn aims as if it were not there), and the first aim
    input takes it away at once (`Game.aimInput`): a press anywhere on the pitch, the
    target ring or the meter, a tray plate opened, a slider or STAND moved, an aim key.
    Untouched it stays **3.5 s** from the throw coming to rest (`game.js`
    `tune.flagFor`, 6 s before), about 2.7 s of the next aim after the pitch's 0.8 s
    rest. (Before, a stroke on the meter cut it to 0.3 s and nothing else did.)
  - **Where it stands** (`layout.js` `verdictBox`, `game.css` `.center-placed .center`):
    upright, the band under the header from the minimap's top (header foot + 8), from
    12 px inside the safe left to **8 px** short of the minimap, as tall as its chips
    wrap to (132 px at most: the flag and two rows); a tray column whose top is within
    132 px of the band's top keeps it 8 px off the column's inner edge (a short Safari
    window with its banner, 402 x 665, lifts the tray to 222 px, so the box starts at
    106); the Kid or advantage line's chip under the header moves it **34 px** down, and
    a shared pitch's status pill **50**. On a wide screen, the header's own row (its top
    with the header's, 10 px under the safe top), from 8 px past the header's end to 12
    px inside the safe right, or 8 px short of a meter at the right edge that reaches
    the row (104 px); centred on the screen where that leaves it 160 px either side of
    the middle; **44 px** lower under the status pill. The corner's row (`cornerRow`:
    practice's BATONS | KUBBS and RESET, 232 px, or the watch view's tray, 95) is kept
    clear too: upright the box starts 8 px under it; wide it stops 8 px short of it
    where that leaves 260 px, else it starts 8 px under it (QA, 2026-12-05: on a phone
    the chips were under that row). Everything aimed at is below it:
    upright the thrower's view is fitted with the far baseline at 41% of the height
    ("The thrower's view upright", below), a wide screen's aim view has the far
    baseline at about 40%.
  - **Its shape**: upright a column, the flag over its chips; in a box under
    **260 px** wide (beside the tray) the compact chips: the flag 26 px, an off word
    15 px, an on-target chip 12 px (`.verdict-compact`), so the tallest verdict (three
    off words and a chip) keeps to 144 px. On a wide screen a row, the flag first and
    its chips wrapping beside it (`.verdict-row`), about 60 to 80 px tall.
  - Measured (`tests/game/feedback-client.test.mjs` sweeps these with three off words):
    402 x 665 with the clock, box 106 to 306 across, from 100 down to 198 (four on-target
    chips) or 244 (three off words), the target ring from 264; 390 x 844, 12 to 296, 100
    to 211, the ring from 338; 844 x 390, 358 to 832, 10 to 70 (91 with three off
    words), the ring from 147; 1280 x 800, 420 to 860, 10 to 74, the ring from 305. In a
    Kid match upright (the line's chip showing) the box starts at 134.
- **The thrower's view upright** (`layout.js` `worldFit`, `tune.anchorY`, `anchorAt`):
  the picture is 1.3 times the width-fit scale, panned after the target, and placed so
  the far baseline stands at **41%** of the canvas's height whoever throws from where:
  its frame y is read from each throw's aim camera (`Game.farFrameY`, `farFrameOf`, held
  to 40 to 180 frame px; 96 for a throw from the baseline). Before web 0.17.0 frame y 112
  stood at 33%, so the far baseline was at 30% (41% from a Kid match's line, the thrower
  2 m forward). What it costs below: the near half under the clock shows a little less
  of the pitch (the centre line goes from about 60% to 71% of a 665 px window); nothing
  is aimed there. On its side and on a desktop the renderer's own fit stands (the far
  baseline is already at about 40%).
- **SKIP**: a plain button of normal size (20 px, 44/48 tall): wide at the top right corner
  (moved in beside a linear meter that reaches the header row); upright the bottom corner
  away from the meter (the right beside the clock, the left beside a linear meter at the
  right).
- **The hand-off** (`src/ui/cards.js` `cue`, `cueCard`, `src/ui/handoff-words.js`): a
  status cue, never a card to tap through (since web 1.33.0; the owner, 2026-12-04: no
  confirmation cards in play). A short plate at most 380 px wide in the verdict's box
  (`layout.js` `verdictBox`: off the header, the minimap, the tray and the meter): the
  title (Londrina 28 px), one line (Inter 16 px). No button, no dim, no turn number, no
  map; taps pass through it to the pitch, it says itself to a screen reader (role
  status) and fades after 2.5 s (`tune.cueMs`), or at once on the player's first press
  or key. The same cue for the settle before a raise or punishment by hand, the pass
  inside a team, the throw to go, and someone else's turn on a shared pitch.
- **The computer's turn**: no card. The header, the meter at half strength and its prompt
  as a WATCH tab on the computer's team colour (marigold with ink type, violet with paper
  type) on the tabbed meter; on the heads-up display (`render/throw-hud.js`) WATCH is its
  words, light on a dark edge at full strength like the rest (web 1.87.1, QA: violet type
  on the faded display was lost on Snow); no WATCH pill. The same for any turn this player
  watches.
- **The coach** (`src/game/coach.js`, `hud.js` `showCoach`): one inverted ink chip
  (radius 6, Inter 800 15 px capitals) 8 px over the prompt, the SLOW lead on its own line
  inside it; centred over the clock's prompt (moved over, not squeezed, by an open plate
  beside it; on a wide screen kept to the clock's own column, 8 px either side); beside a
  wide screen's linear meter it hangs 8 px under the tab, as before.

## The raise view

The raise screen's camera (`src/game/scenes.js` `raiseCamera`, `tune`) looks across the
lying kubb from the defender's side. Since web 0.17.0 it stands twice as far off (the
owner, 2026-11-22: "When raising kubbs the camera view is too close. We need to see
about twice as much to know how to raise them."): **2.3 m** back from the kubb across
its length and **2.1 m** up (1.15 and 1.05 before), looking at a point **0.24 m** toward
the camera from the kubb (0.12), the same lens (focal 520 on the 400 x 240 frame). The
angle down is the same, so twice the ground shows in every direction round the kubb: its
neighbours, the lines near it and often the king. A tall canvas still zooms the frame
1.8 times across (`game.js` `tune.raiseZoom`), its middle at 42% of the height; a wide
one takes the renderer's fit. The kubb is drawn half as big as before:

| window                  | kubb drawn (long x across) | touch target with the 24 px slop |
| ----------------------- | -------------------------- | -------------------------------- |
| 390 x 844 (upright)     | 45 x 29 px                 | 93 x 77 px                       |
| 402 x 665 (upright)     | 46 x 30 px                 | 94 x 78 px                       |
| 844 x 390 (on its side) | 42 x 27 px                 | 90 x 75 px                       |
| 1280 x 800              | 82 x 53 px                 | 130 x 101 px                     |

The target is the drawn kubb plus **24 px** all round (`raise-touch.js` `tune.margin`),
never under 44 px across; the drag that tips it all the way is 1.1 times its drawn
length, never under 90 px. The end numbers (17 px circles) stand **4 px** past their
footprint's outer edge on the screen (`tune.labelR0`, `labelGap`), so however small the
kubb is drawn they never sit on the footprint; a tap within 40 px of one takes that end.
Since web 1.5.2 (engine 1.4.1's held raise camera stands close over the lying group, and
draws a kubb 20 to 40 px long, where both numbers' 40 px reaches cover it) a tap goes, in
order, to a number's own circle (its 17 px and 2 more), then to the drawn kubb itself (the
end drawn nearer the tap), then to a number within 40 px, then to the kubb's 24 px slop
(`raise-touch.js` `pickEnd`, the iPhone app's `raisePick`).
On a phone on its side the panel's bar (80 px) stays under both numbers and the
punishment half's near baseline (`tests/game/layout.test.mjs`). The punishment view is
unchanged: it already shows the whole half the kubb may go in.

## Watching a raise

Since web 0.17.0 (the owner, 2026-11-22: "When you hit auto to raise kubbs you should
watch the computer raise them."), every raise the player does not make by hand is shown
on the raise view (above), each kubb tipped up onto the end it stands on with the same
tip the hand's drag draws, one after another (`src/game/lift.js`, the Game's `lift`
phase):

- **Watched now**: every raise that comes as a `raise` action with its raise need, the
  clip drawn from the need's own poses (the engine's, in the raise view's frame): AUTO,
  AUTO ALL, REST OF GAME and MENU's Raising: Automatic in a match that raises by hand
  (the page sends the actions itself); any `raise` another browser sends on a shared
  pitch (the other player's, by hand or not, or the computer's seat there); and a
  replay's raises (its log's actions, each with the need before it). A raise made by
  hand here is not shown again.
- **The engine's own raises** (since web 0.19.0, engine 0.16.0): the kubbs the engine
  raises itself between a turn's last kubb thrown in and its first baton (a match
  started with Raising: Automatic, the computer's own raises, watching the computer) and
  a punishment kubb it places come with no need and no action. The engine hands them out
  on the next throw need, `setup.settled = { raised, punished, list }`, `list` in the
  order done: `{ kind: "raise", id, side, which, lying, standing, displaced, crowded }`
  or `{ kind: "punish", id, side, pose }`. `lift.js` `settledClips` makes a clip of each
  in that order: a raised kubb lies at `lying` and tips onto end `which` (1 the kubb's
  +axis end, 2 the -axis end, as core/raising has them; there are no footprints, so the
  tip goes along its own axis) and then stands, sliding to `standing` if the engine stood
  it elsewhere; a punishment kubb lies at `pose` and is stood up there (it is not on the
  pitch before its turn). The list's kubbs before the one tipping stand, the ones after
  it still lie. The poses are the raiser's view frame, drawn as given on the raise view
  (`raiseCamera` of the lying pose): never compared with the pitch and never turned.
  - **What is drawn round them** (since engine 0.17.0, web 0.21.0). Each entry carries
    its own surroundings, `others` (`{ id, pose }`: every other kubb on the pitch as it
    stood while that kubb was raised, the list's own among them, those done standing
    and those to come lying) and `king`, in the entry's frame, as `raiseInfo` gives them
    for a raise by hand (`punishInfo` for a punishment kubb). An entry is drawn as the
    raise-by-hand view draws its need: the kubb from `lying` to `standing` with `others`
    and `king` round it, entry by entry (`settledClips`). Nothing is taken from the
    throw need's items, compared or turned. (On 0.16 the list carried only its own kubbs,
    so the thrower's view drew them with the king alone.)
  - **The seat** (since engine 1.0.0, web 1.0.0). Without the engine's pitch
    (`world.tune.ground` off) a standing kubb leans a little in the turf (up to 2 degrees
    on grass, 3 on sand, 1.5 on snow, none on Techno's grid; the engine's
    docs/notes/physics.md "The seat"), and the items the page draws carry it. The web has
    the pitch on (engine 1.8 and later), where a kubb stands plumb, so every entry's
    `seat` is absent today; the code below still handles one.
    Each entry's `seat` (`{ qw, qx, qy, qz }`, absent where it stands plumb) is the
    orientation it stands at in the next throw's world, in the entry's frame: the clip's
    kubb is plumb at the top of its tip and leans into its seat as it slides home
    (`lift.js` `seated`, a normalised blend over the same ease, its height set so it
    rests on its lowest edge, up to 2 mm higher than plumb), so its last frame is the
    next throw's pose exactly. A kubb an earlier entry raised stands at its seat among a
    later entry's `others` when the two share a raiser. The other standing kubbs of
    `others` are drawn plumb (their poses carry no orientation), as is a raise from an
    action (`actionClip`, AUTO and the rest) and one by hand: those take their seat on
    the next throw, behind the cut from the raise camera to the throw's.
  - After a restore there is none: the kubbs already stand. Watching the computer keeps
    its zen pause, which comes after the clips (the next throw need is entered when they
    end).
- **The pace** (`lift.js` `tune`, `liftPace`; `pacing.js` `autoRaiseWait`): the first
  kubb of a turn's automatic raise lies **0.4 s** on the raise view, then each kubb takes
  a beat of **0.5 s** (its tip **70%** of the beat, eased, then it stands; a kubb a
  crowded raise moved slides to its spot in half the rest), shorter when there are many
  so the whole raise is **4 s** at most (beat = min(0.5, 3.6 / kubbs), never under
  0.18). The engine's own raises play the same way, 0.4 s first. Before web 0.17.0 each
  automatic raise stood the kubb at once after 0.7 s.
- **Skipping.** A tap anywhere or any key (not Tab or Shift) ends it at once, and the
  rest of that turn's automatic raises stand with no wait and no tip.
- **Never holding the match.** The action is applied, and sent, before its clip plays:
  the engine's actions and their order are what they were. Actions that arrive during a
  clip wait behind it as they do behind a throw's playback: a shared pitch holds its own
  queue while the phase is `lift` (`Pitch.drain`), so each action is still applied by
  the Game and checked against its committed hash when its turn comes, and each one
  waiting makes the clip run 2 times faster more (1 + 2 x waiting, `Game.backlog`), so a
  shared pitch's other browsers never fall behind. A hidden tab shows none (its steps are quiet), and the
  watching pace (zen) adds its own pause after.
- **Reduced motion**: no tip: each kubb lies for half its beat, then stands where the
  engine put it, still one at a time.

## The drive (engine 0.16)

The owner, after playing 0.15: "We need a way to throw low and hard into a group." and
"When throwing at a close Kubb players do not even have the baton flip." Engine 0.16's ARC
reaches down through flat to a downward drive (the engine's docs/notes/throw.md "The
drive"); the web lets a player reach it and see it.

- **ARC's range** is `aim.controls.arc` every frame it is drawn: `min` is the throw's
  floor (0 at a kubb a metre away, 0.3 at 1.5 m, 5 at 2 m, about 12.3 at 4 m, 15 from
  about 5 m; it moves with the circle and the stance), `max` 165, `knee` 15 (half past 5),
  where the drive begins. The value is never under `min`.
- **The track** (`src/game/plan-sliders.js` `valueAt`, `fractionOf`, `driveShare`): two
  straight scales joined at the knee. The part under the knee takes `drive.share` **30%**
  of the track when the floor is 0, times (knee - floor) / knee: **29%** at 1.5 m, **20%**
  at 2 m, **5%** at 4 m, **none** once the floor is the knee (8 m: nothing under it is
  offered, and the track is the floor to 165 in a line). A linear track would give the
  whole drive 9% of ARC, too little for a thumb. A kubb's ARC (no knee) and TILT and SPIN
  are linear as before. The keys keep the engine's numbers: R/F and the arrow keys a
  `tick` (5) of release from the value, PageUp and PageDown a `step` (15), Home the floor,
  End 165.
- **The marks**: one every 5 degrees of the clock's release from the first over the floor,
  a full one every 15 (counted from 0, not from the floor), the long heavy one at 90 (3
  o'clock); the knee a heavy mark across the lane (3 px, the lane's width); none in the
  drive part. The drive part is tinted with the wood colour at 55% in 4 px diagonal
  stripes 8 px apart, its top the knee's 3 px ink line, and named **DRIVE** up the lane
  (Londrina 900, 10 px, read bottom to top, 0.04em) wherever the part is at least 44 px
  tall (a container query): 1.5 m upright and on the desktop; not on a phone on its side
  (about 52 px of a 180 px track at 1.5 m: the word, 36 px, is hidden under 44) nor at
  4 m (a sliver).
- **The words**: a release under the knee is a drive. The plate's band and the open
  slider's head read **`DRIVE 3°`**, **`DRIVE −5°`** (the launch loft, a true minus when
  the baton leaves the hand going down), else `ARC 22°` as before. Spoken: plate
  `Arc, 3 degrees, drive`, `Arc, 5 degrees down, drive`; slider `Arc 5 degrees down,
drive`. The aria range is the floor and 165, rounded.
- **The closed plate's picture** (70 by 32): a drive is a dashed line from the hand high
  at the left (6, 10) falling into a kubb at the right (a 6 by 14 rect at 60, 16), its
  curve's control at y = 10 - loft x 0.9 (loft kept to -15 to 7), so a downward drive
  falls from the start; above the knee the rising arc as before.
- **The caption** (while ARC is held, through the peek): a baton's
  **`A HIGHER ARC DROPS IN STEEPER. A LOWER ARC DRIVES IN HARDER.`**, and while the plan is
  a drive **`A DRIVE GOES IN LOW AND HARD, WITH NO FLIP.`**; a kubb's stays `A HIGHER ARC
DROPS IN STEEPER. A LOWER ONE SKIDS IN.` (a thrown kubb has no drive).
- **The stripes**: a drive is planned hard, so its stripes are far round: a
  backswing of about 95 at 1.5 m on the default, 131 at 4 m, and 140 (the engine's
  `driveBackMaxDeg`) at the floor.
- **The side view, the peek and the main view's dotted line** draw `aim.arc` as given,
  through the camera: the flight leaves the hand at about 0.49 m and falls all the way to
  the kubb's face at 1.5 m (the engine's 23 points). Nothing in the page assumes the arc
  rises first (`arcInAir` cuts the last 0.45 m along the ground, whatever the height).
- **No flip**: a close drive's baton leaves the hand tipped forward about 17 degrees and
  holds it to the kubb's face (0.2 s at 1.5 m), so the spin drawing (`spinAmount`) is 0
  through its flight: no in-between poses, no ghost.
- **The meter at a drive**: the power band moves out with the planned speed. At 4 m on
  the default (release 13.6) it is 125.2 to 136.4; at the floor it is 134.4 to 145.6 (4 m,
  release 12.3) and 133.5 to 146.5 (1.5 m, release 0.3: the engine's `driveBackMaxDeg`
  140 in the middle). The overpowered zone starts at 150 (11 o'clock, `overDeg`) or at
  the band's top if that were further (`overFrom`), so at the floor the two stand 3.5
  degrees apart and never overlap, and neither reaches 12 o'clock: on the clock and the
  linear meter, either side, upright and wide (the screenshots of 2026-11-22). A drive's
  release band reaches under 0 (6 o'clock) onto the backswing's side, -24 to 25 at 1.5 m
  at the floor; it is drawn there as it is.

## Scenes, the Kid line, rings and the spin (engine 0.14 and 0.15)

docs/SCENES.md has the looks; these are the numbers a second client matches.

- **Black & White's tokens** (`MONO_SKIN` in `src/render/mono.js`): ink `#000000`, paper,
  field, baton, wood and the plates `#ffffff`; the go button black with white type
  (`--accent`, `--on-accent`); Team A white (circles on the minimap) and Team B black
  (squares); the meter's bands black, told apart by their shapes alone (the power band
  striped, the release band solid, the overpowered zone cross-hatched). The dim under a
  card is a 50% checker of black 2 px squares, never a grey. On the pitch every grey is
  an 8 by 8 dither pattern drawn at half a frame px a bit: grass the Playdate's tufts,
  sand a stipple, snow a sparkle; Team A's band a checker, Team B's black.
- **Team B in the dark scenes** (`DARK_VIOLET` in `src/render/palette.js`): Camping and
  Techno draw Team B's controls in `#6c3483` (deep `#4a2259`), not the day's `#8e44ad`,
  so white type on it holds 7:1 (8.55:1; 7.93:1 with the paper `#fbf6ea`): the header's
  chip, the minimap's squares, the WATCH tab and the lobby's team head. The pieces on the
  pitch keep the day's violet. Every other scene keeps `#8e44ad` (5.87:1, over 4.5:1).
- **The Kid line** (`src/render/world.js`): dots 5 cm long, 9 cm apart, across the pitch
  at `kidY` in the line colour (drawn once, as the advantage line, where the two meet);
  a cone at each end 2.85 m from the middle, 30 cm tall, orange `#ff7a1f` with a white
  band and the ink line (Black & White: white with black). On the minimap ten dots and
  two small cones off the sidelines (`HUD.kidCone`).
- **Rings** (`src/render/impacts.js`, Techno): from 6 cm to 0.22 m + 0.17 m per m/s of
  the strike's `speed`, at most 0.95 m, over 0.75 s of the throw's clock, easing out and
  fading; a 1.4 CSS px core and two glows (7 px at 16%, 3.5 px at 30%) in the piece's
  side's light (A `#ffc94a`, B `#cf8bff`, the king `#ff5c9d`, a baton `#8fefff`); not
  drawn nearer the camera than 2.2 m. Reduced motion: held at 45% of the last radius,
  fading. **Puffs** (Beach, Snow): strikes from 1.4 m/s, 0.55 s, three inked discs of
  4.5 cm (times the strike's weight), never over 11 CSS px a disc.
- **The spin** (`spinAmount` in `src/render/scenes.js`): a piece's turn since the frame
  shown before, split into its twist about the long axis and its swing; drawn as a spin
  from a 30 degree twist a frame (fully at 50; a baton's twist never) or a 60 degree swing
  (fully at 100): four solid in-between poses under its own pose, which fades to 45% at
  full spin (not in Black & White).

## Emotes (3.0)

Numbers in `emoteTune` (`src/net/emotes.js`) and `public/game.css`; docs/CLIENT.md
"Emotes".

| What             | Number                                                                 |
| ---------------- | ---------------------------------------------------------------------- |
| a play           | 2.5 s, once (the catalog's `playback`); the still under reduced motion |
| the button       | 52 by 46 px, the art 40 by 36; rests 2 s after a send                  |
| the picker       | a panel `min(352px, 100vw - 24px)` wide, 8 px inside, 4 by 2, gap 4 px |
| a list tile      | 164:124, drawn 1.15 times its cell, the bubble's middle at the cell's  |
| Collection       | 4 a row, favorites then the rest owned; an empty place at 35%          |
| Shop             | cards 3 a row, gap 8 px; a short price at 45%                          |
| a place          | 164 by 124 px (the catalog's artboard), the shell under the emote      |
| far              | top, centred, 84 px under the safe top                                 |
| near             | left, 6 px inside the meter's room, 18% up from the safe bottom        |
| crowd            | right, inside the meter's room, 41% down, at 87.5%                     |
| favorites        | 1 to 8, the newest added last                                          |
| most used        | the top 3, tiles 3 a row                                               |
| a replay's emote | `d` divided by the replay's speed, 3 s at most                         |
| a refused card   | a new card asked at most once in 10 s                                  |

## Words

| Where          | Words                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| header line    | `Turn 4 · baton 2 of 6`, `· 2 field kubbs`, `· at the king`; practice `Batons · 5 base kubbs`, `Kubbs · target 2.3 m` (shown in capitals)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| header numbers | spoken `Kubbs standing: Mighty Maple 5, Computer 5` (field and base kubbs in each half)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| scene names    | the engine's (its Scene row and `scenes()`; `sceneName` in `src/render/scenes.js` holds the same): Park, Beach, Camping, Tournament, Court, Snow, Black & White, Techno, Mars (ids `day`, `beach`, `night`, `tournament`, `court`, `snow`, `bw`, `neon`, `mars`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| computer level | Beginner, Club, Pro (the engine's values; the row's label "Computer level")                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Kid match      | hand-off kicker `Kid match · throw from the cones`, the king shot `Kid match · the king from your line`, a raise `Kid match` (`KID_LINES`); flags KING BACK UP, OUT TWICE: PLACED, and a counted helicopter's own `1 DOWN` or `MISS`; STAND `MIDDLE, ON THE KID LINE`, `Stand anywhere from behind your line up to the Kid line.`; the rail `KID LINE  2.0 M` (the engine's)                                                                                                                                                                                                                                                                                                                                                                                  |
| menu           | SETTINGS, SCORE SHEET, HOW TO THROW, FEEDBACK, Raising (By hand, Automatic), BACK TO THE MATCH, BACK TO THE PITCH, RESIGN, HOME                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| settings       | `SETTINGS_TEXT` in `src/ui/settings.js`: Settings, Kept on this device. Game options are in each game's lobby., Your name for now, SHUFFLE, This device, DONE                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| accounts       | ACCOUNT_TEXT in `src/ui/account.js` and SIGNIN_TEXT in `src/ui/signin.js` (shown only while accounts are on): Earn badges, SIGN IN, Sign in, Email, Send me the newsletter, NOT NOW, SEND CODE, Check your email, The code works for 15 minutes., Send a new one, Send a new code, BACK, Your profile, This is what other players see., Your name, Your king, City (you can skip it), REMOVE, LATER, SAVE, EDIT, MAKE YOUR PROFILE, Account, Newsletter, SIGN OUT, SIGN OUT EVERYWHERE, DOWNLOAD MY DATA, DELETE ACCOUNT, CANCEL; the api's refusals in `ACCOUNT_WORDS` (`src/net/account.js`)                                                                                                                                                                |
| chips          | CHIPS_TEXT in `src/ui/chips.js` (shown only while chips are): Chips, `1,240 chips`, Your next 5 matches today earn chips., `3 more matches earn chips today.`, All five down. More at midnight., `3 wins in a row`, `Won against Club Bot`, `Played a player`, `Matches badge, Club`, Play a match to earn your first chips.                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| emotes         | `EMOTES_TEXT` in `src/ui/emotes.js` (shown only while emotes are): Emotes, EMOTES, `1,200 chips`, `12 of 80 yours`, Collection, Shop, Favorites, `5 of 8`, You send these in a match. Tap one to take it off., More of yours, Tap one to make it a favorite., Get more in the Shop., You have eight favorites. Take one off first., Keep at least one favorite., Beginner, Club, Pro, Flags, BUY, `Buy Timber for 1,000 chips?`, It's yours for good., `Timber is yours! Find it in Collection.`, You have every emote. Nice!, Not enough chips yet. Play a match to earn more., The shop is not open yet., That did not work. Try again., Most used, Most used here, `41 times`, `CROWD · WES ELMER`                                                         |
| winner         | end card `END_TEXT` in `src/ui/end-card.js`: PLAY AGAIN (on a pitch too), REPLAY, SHARE, FOLLOW; the older card NEXT MATCH, SCORE SHEET, HOME, STOP THE BOTS                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| share card     | Share this match, COPY LINK, Copied the link., Could not copy. The link is shown to copy., EMBED, BACK                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| name row       | NAME_TEXT in `src/ui/name-row.js`: CHANGE, CANCEL, SAVE, DONE, Tap a word to choose another., Or take one of these, SHUFFLE THESE, Classic, Describing word, Tree, Team word, Choose a describing word, Choose a tree, Choose a team word, `Tree: Birch. Choose another`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| pick a pitch   | `PICK_WORDS` in `src/net/pitch-list.js` and the filters `FILTERS`; the Backyard `BACKYARD_WORDS` and `BOT_ROWS` in `src/ui/backyard.js`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| welcome        | `WELCOME_WORDS` in `src/ui/welcome.js`, `PIN_WORDS` in `src/ui/pin.js`, `SHARE_TEXT` in `src/ui/share-pitch.js`, `GONE_TEXT` in `src/ui/gone-pitch.js`; Your games `GAMES_TEXT` in `src/ui/your-games.js`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| you            | `YOU_TEXT` in `src/ui/you.js` (your profile's top, badges and pitches, Your pitches, another player's page, the confirms): What players see, EDIT, SHARE, Badges, `8 of 27 · newest first`, ALL, Pitches you play on most, `4 games`, SEE ALL 5, Plays on, `14 games with you`, Your pitches, Made by you, Played on, Following, SHOW 4 MORE, `Fades in 9 days without a game`, DONE, BACK                                                                                                                                                                                                                                                                                                                                                                    |
| pitch card     | `PITCH_CARD_TEXT` in `src/ui/pitch-card.js`: Pitch, DONE, OPEN, OPEN AGAIN, SHARE, `27 games · last one today · 2 on now`, Made by, Played here, SEE ALL 28, Following, FOLLOW, UNFOLLOW, You made this pitch, CHANGE SCENE, `PIN 4071`, Only you see it., PULL UP STAKES, This pitch has faded.                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| make a pitch   | `MAKE_WORDS` in `src/ui/make-pitch.js`: NEW PITCH, Make your pitch, Scene, Name (you can skip it), Who can find it, Invite, Open, Nearby, PIN to get in, Off, On, CANCEL, MAKE THE PITCH, START A QUICK PITCH                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| lobby          | `LOBBY_TEXT`, `BOT_PLAYS` in `src/ui/lobby-words.js`: Back, Pitch menu, PLAY, READY, Us, Them, Tap a seat to play, `2 seats open: tap to fill`, `Them: Club Bot plays`, `Mighty Maple starts the game`, `2 friends ready`, Tap to fill, Tap to sit, you, host, guest, ready, away, `Easy throw`, This game, Watching, Fill this seat, SIT HERE, INVITE BY LINK, Or tell them the tag, Or add a bot, VIEW PROFILE, MOVE TO THEM, REMOVE FROM PITCH, REMOVE BOT, Level, DONE, Your throw, NEW NAME, SIT OUT, No profile yet., Share, Options, EDIT, VIEW, Change scene, PIN, Shuffle teams, Last game, GAMES, REPLAY, This pitch, For the next game only, Sides, `2 v 2`, Quick Pitch, today only; Computer row `An empty side plays as`, `Kid match` (Off, On) |
| computer seat  | header line `· computer · Pro`; pill `BOLD BIRCH THROWS · COMPUTER · PRO`; hand-off `Bold Birch throws first · computer · Pro`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| tray           | ARC 22°, DRIVE 3°, DRIVE −5°, TILT 7R, TILT 0, SPIN 1.3L, STAND; spoken Arc, 22 degrees; Arc, 5 degrees down, drive; Tilt, 7 degrees right; Tilt, none; Stand, middle, on the line; the group Throw set-up; DRIVE under ARC's knee                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| meter          | the distance tab `8 M`; WATCH on the thrower's team colour                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| verdict        | SHORT, LONG, LOW, HIGH, SLOW, SHAKY, PULLED LEFT, PULLED RIGHT (off, with arrows); POWER ON, ARC ON, STEADY, STRAIGHT; spoken `Short. Miss. Arc on, steady, straight. 50 cm away.` (the rest text last, when shown)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| hand-off       | Your turn, `Lucky Larch’s turn`; `HANDOFF_LINES` in `src/ui/handoff-words.js`: `Six batons. Two field kubbs to clear first.`, `Six batons. Aim for the base kubbs.`, `Six batons. Go for the king.`, `Throw three kubbs into the other half.`, `Stand your kubbs up.`, `Place one punishment kubb.`; no button (a cue, web 1.33.0)                                                                                                                                                                                                                                                                                                                                                                                                                            |
| coach          | The king is in the way (the one throw teaches on its own display since web 1.26.0)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| stand-ins      | prompt `Wind back, 8 metres`; meter `Throw meter. Pull back into the stripes, let go to swing, and tap as the knob crosses the solid mark.` (or `Throw meter, shown for watching only.`); minimap `Map of the pitch: Mighty Maple 5 kubbs standing, Computer 4. The target is 8 metres out.`                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| link preview   | `<host> is waiting for players · Kubb: Throwing Wood`; card `CHEERFUL CEDAR` over `IS WAITING FOR PLAYERS`; `IN PLAY · TURN 7 · TAP TO WATCH`; `<WINNER> WON · 9 TURNS · TAP TO WATCH` (with a replay)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
