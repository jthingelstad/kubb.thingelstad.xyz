# Scenes

A scene is how a match looks, and since Kubb Engine 0.14 also where it is played: the
engine owns the scenes (its docs/SESSION.md "Scenes", docs/notes/scenes.md) and decides
each one's surface, kubb set and physical conditions. A scene, its surface and its set
are one unit (the owner, 2026-12-01; engine 1.10.0), and so are its sounds ("Unique
sounds, like sets, is part of the plan"). Engine 1.13 lists nine scenes in three rows.

| Row       | Scene                     | Ground and set         | What the player sees                                                  |
| --------- | ------------------------- | ---------------------- | --------------------------------------------------------------------- |
| Everyday  | Park (`day`)              | Grass, Classic         | A park on a summer day: clouds, a kite, trees, a bench and a picnic.  |
| Everyday  | Beach (`beach`)           | Sand, Classic          | Surf, umbrellas, a lifeguard's chair, a sandcastle and gulls.         |
| Everyday  | Camping (`night`)         | Grass, glowing Classic | A moonlit clearing in the pines by a campfire, on a flat grass pitch. |
| Demanding | Tournament (`tournament`) | Grass, USA             | Live neighbouring pitches on mown grass, canopies and club flags.     |
| Demanding | Court (`court`)           | Foam, Classic          | A foam court in a sports hall, a live court either side of it.        |
| Demanding | Snow (`snow`)             | Snow, Minnesota        | A winter park: snowbanks, birches, a warming hut and a sled.          |
| Unreal    | Black & White (`bw`)      | Grass, Classic         | Black ink, white ground, dithered hills and ink-line clouds.          |
| Unreal    | Techno (`neon`)           | Grid, neon Classic     | A dark arena floor: a wire ridge, a red and blue wall, light pylons.  |
| Unreal    | Mars (`mars`)             | Regolith, NASA         | Rocks, a rover following the throw, a lander, a dome and Earth.       |

Camping and Techno draw their own sets over the engine's Classic (the glowing set, the
neon solids), as they always have. Night, Neon and every new look are our own designs: no
name, logo, typeface or likeness from a film, a game, a brand or a championship. Techno
takes its qualities from the owner's private stills (near-black space, one glowing
colour per side, light from edges and rims, lingering light, haze), never their designs.

## A scene is a look, the engine's choice of ground

The match carries its scene as an id: the engine's `scene` option, shown as `view.scene`.
The scene can also supply obstacles, still air and gravity. Every options card names the scene
with every `newMatch`, `newPractice` and `setOptions`, and draws what the view says
(`scene`, `surface`, `set`). Engines since 1.8 refuse the retired Minnesota id. Other unknown ids fall back to Park; an id this client does not draw (a newer engine's) is drawn as Park too.

## One entry: the Stage

Every surface that draws a match draws it through one `Stage`
(`src/render/scenes.js`):

- the game, and with it its replay player and the embed (`Game.world` takes the
  scene from the session's view, `viewData.scene`)
- the highlight reel and its stills on the server (`backend/reels/render.mjs`)

```js
const stage = new Stage({ reduced, skin }); // skin: also skin the page
stage.use(view.scene); // "day" or an unknown id: the day
stage.watch(rec); // a throw starts playing
stage.observe(items, t); // a shown frame of it, at shown time t (and each piece's spin)
stage.tick(dt); // between throws
stage.draw(ctx, view, camera, scene, time); // drawWorld in the scene
```

`drawWorld` with no look is the pinned picture: a recording of four pictures is pinned
by hash (`tests/render/scene-day.test.mjs`). Since web 1.36.0 a Stage draws the day, and
any id this client does not draw, as Park (`src/render/park.js`): that pinned picture with
Park's scenery round it; `stage.useLook(null)` still draws the bare picture.

The share image of a pitch (`/og/`, `pitchCardImage` in `src/site/art.mjs`) is a
drawing from above of its own, on the scene's ground (`CARD_GROUNDS`).

## A scene's picture

Every screen that shows a scene shows the same picture of it (Jamie, 2026-12-11):
Pick a pitch's rows, By scene and the Backyard row, a pitch's card, every scene picker,
Make a pitch, the lobby's head, the welcome and Playing now. `src/ui/scene-picture.js`
draws each scene's postcard once a page (`src/render/postcard.js`: the bare pitch from
behind the near baseline, low, looking down to past the far end, on the scene's own
ground and set, 192 by 112 at 2x), one scene a frame, and every picture of that scene
shows it cut to its own box. Until it is drawn the picture is the scene's sky over its
ground (`.scene-pic` in `public/game.css`), never left as that. The Apple apps show
their own render of the same postcard wherever a scene is shown.

## Picking one: scene first

Every options card is the engine's card for the scene picked, `pitch.optionRows({ scene
})`: the Scene first as picture tiles (`src/ui/scene-tiles.js`; nine in rows of three, each the scene's
picture), no
Surface row and no Kubbs row (engine 1.10.0 leaves no scene a choice of either), then
Computer level, Opening, Raising and Wind. The pitch behind the card or lobby is started again in
the pick (`Game.showScene`), skin and ground.

- **Play the computer**: the solo card (prefs `solo`), so its view, its recording and a
  share of it carry the scene. Kept options go through the scene (`soloSaved`,
  `throughScene`): a sand surface kept on Park comes back grass.
- **Watch the computer**: the solo card's saved Scene.
- **Practice**: MENU's Scene row, a plate whose CHANGE opens the scene picker, kept as
  `practiceScene`. A change starts the practice again in it, on that scene's own surface.
- **A shared pitch**: a scene plate every player sees in the lobby (its picture, name,
  group and feeling); the host's CHANGE opens the scene picker, written with `setOptions`
  (with the scene named every time) into the room's `settings.scene`. House pitches stay
  on Park (Jamie, 2026-12-09): no CHANGE there. The host's pick is kept for their next
  pitch (`pitchOptions.scene`).
- **Scene first** (web 1.55.0; the canvas's Scenes board, Jamie, 2026-12-09): PLAY A BOT
  opens on the scene picker, the nine scenes in three labelled rows, Everyday,
  Demanding and Unreal, from easy to hard (the engine's `group`), with one line about the
  scene picked (`SCENE_INFO` in `src/ui/scene-tiles.js`), and PLAY SNOW (the scene's name)
  as its go button; the pitch behind shows each tile pressed, and CANCEL goes home. Then
  the solo card, the scene as a plate at its top with CHANGE. A `?scene=` link skips the
  picker. Playing now shows each row's scene as a picture: the house pitches on Park, and
  an open game's when GET /open names its `scene` (not yet: a pitch server change).
- **`?scene=beach`** (any id) picks one for practice, solo and watch over the saved one,
  for links and testing. Never a shared pitch's.

End to end: a solo match's start names its scene, the renderer's share check
(`backend/reels/check.mjs`) replays it unchanged into the sealed room's document and
replay, and the reel of that replay is drawn in it (`tests/reel/scene.test.mjs`). A
pitch's replay and embed play its match's views, which carry it. A pitch's share card
(`/og/`, `pitchCardImage` in `src/site/art.mjs`) takes the scene's ground
(`CARD_GROUNDS`).

## What a scene is made of

`sceneOf(id)` makes a scene's look, an object of three parts:

- **The look**: data and hooks `drawWorld` calls (`src/render/world.js` says when).
  Data: `groundOf` (the ground's colours by surface), `setOf` (the pieces' wood),
  `light` (the sun's direction and shadow), `paint` (the pieces' ink, and
  `litOf(item)` for a piece's own light), `clearing` (the rough round the pitch).
  Hooks, each `(ctx, cam, kx, B, ...)`, in drawing order: `sky`, `rough` (with a
  clearing), `beyond` (ground past the rough: the sea), `lightGround`, `lines`,
  `scenery` (what stands round the pitch, before every mark and piece), `beforePieces`,
  `baton`, `afterPieces`. Data besides: `reflect` (a glossy floor's reflections, from the
  ground's paint), `cone` (the Kid line's cones), `spinOpaque` (Black & White: a spinning
  piece's own pose is never faded). A hook left out is the day's.
- **The skin tokens** (`skin`): the colours of everything drawn over the pitch, for
  the canvas (`ui`, `hud`, `burst`, `aim`: `useSkin` in `src/render/palette.js`) and
  for the page (`css`: custom properties on the root, and `data-scene`). The accent
  plates (SLOW MOTION, GO buttons such as BACK TO THE PITCH, the status pill) take
  `--accent` and `--on-accent`. The team colours stay the same in every scene.
- **The effects** (`makeFx`, or `dust` for the stardust's numbers): an object with
  `clear`, `watch`, `observe`, `tick` and `draw`, fed by the throw being shown.
  Night has the stardust (`src/render/stardust.js`); neon wraps it as sparks and adds
  the ribbon (`NeonFx` in `src/render/neon.js`).

## What stands round a pitch

The cameras look down at the pitch: the aim view on a wide screen sees about 6 m past
the far baseline and little past the sidelines, the impact camera less. So what tells a
scene apart stands near: the sea 3 m past the far baseline, snowbanks a metre off the
sidelines and Tournament’s number card just outside the corner. The trees, the
neighbouring pitches and the canopy are for a tall screen's aim view, the wide view and
the throw's wider shots. Things are flat pictures standing at their place
(`src/render/scenery.js`: `standAt`, `pine`, `birch`, `cone`), scaled by
their distance, with the ink line (3 CSS px up close, never under 1). Anything nearer
the camera than the pitch's middle is left out, so the wide view never has a tree
between it and the pitch. (The Tournament had people too, players and watchers, until web
0.17.0: the owner, 2026-11-22, "Tournament mode should not have people. Just pitches
with live play.")

## Park, Techno and Camping's scenery (web 1.36.0)

The owner, 2026-12-04: "Park is too empty. Techno really needs more scenery to go with
the look." (the review, Claude Doc "Throwing Wood: making the nine scenes fuller"). All of
it is drawing only, outside the field, its variety from the renderer's own `hash`, and still
under reduced motion (pinned in `tests/render/scene-day.test.mjs`).

- **Park** (`src/render/park.js`, colours `PARK` in `palette.js`): a summer sky (drawn only
  over the horizon) with seven flat clouds drifting 0.35 degrees a second, a kite, and a
  small flock of birds every 46 s; a tree line of round-canopy trees 65 to 140 m off
  (`oaks` in `scenery.js`, one batch of four fills), four big shade trees nearer, and outside
  the sidelines a bench, a bin, a lamp post, a picnic blanket with a cooler and an open
  kubb box, a second bench and a worn path across the far left corner. No people.
- **Techno** (`src/render/arena.js`): a wireframe ridge of low mountains on a ring 260 m
  out, magenta at its crest to blue; a wall of light 0.42 m high round the floor
  (x ±6.5, y -4.5 to 12.5), red along Team A's half and blue along Team B's (turned with
  Team B's frame), left out only within 3 m of the camera; a pylon of light at each corner
  with rings that pulse and a ring going out on the floor; light trails running out along
  the far grid. All light is two strokes, wide and faint under thin and bright, with
  `lighter`; no canvas shadow blur.
- **Camping** (`src/render/woods.js`): three rows of pine silhouettes past the clearing's
  rim on a dark floor of their own, so the edge reads as a wood and not a cliff; the
  nearest row lit warm on the side facing the campfire within 8 m of it. The fire is
  decoration (Jamie, 2026-12-04; web 1.41.1): its light is a fixed point
  (`campfire().light`) for that warm side and the ground's baked warm wash, no piece casts
  a shadow from it, and only the flame's tip (`tip`) sways. A pine taller
  than the frame (`tallest`, 200 of its 240 units: a low watch camera beside the rim) is
  left out, so the rows behind it read as the wood.

The watch cameras (engine 1.13.2's side, near and target angles, the TV director's) sit
low and see past the sidelines: Park's benches, bin and lamp stand 4.5 to 7 m off the
pitch's side so they read as surroundings there, not as a wall at the edge of the frame.

Cost (`@napi-rs/canvas`, a level camera showing the most scenery, 1280x768): each adds
about a millisecond or less a frame over the scene without it; the aiming camera, which
looks down, about nothing.

The Tournament's neighbours are data drawn by one function, `drawNeighbours(ctx, cam,
kx, B, pitches)` (`NEIGHBOURS`, or a scene's own `neighbours`): each pitch's place and
its pieces in its own frame. Since web 0.16.0 they are live (below); since 0.17.0 they
have no people.

## The other six scenes' scenery (web 1.40.0)

The owner, 2026-12-04, of the review's suggestions for the six scenes it called full or
his call: "no do them all. I love the idea of court having a pitch on either side… both
live just like in tournament… it has the feel of an indoor Kubb court then." Drawing only,
outside the field, its variety from the renderer's own `hash`, still under reduced motion.

- **Court** (`src/render/court.js`): a sports hall three courts wide (walls at x ±15.5), a
  court either side of the player's at x -8 and +8 playing live computer matches as the
  Tournament's neighbours do ("The Court's live neighbours", below); a low net (1.1 m, a
  faint mesh, a top cord and three posts) between the player's boards and each
  neighbour's, left out on the camera's own side when the camera stands outside it;
  benches with kit bags and a water bottle along the side walls; club banners on both end
  walls (two colours, a band and a diamond, no words or emblems). Everything is symmetric
  about the pitch's centre, so it reads the same from either end.
- **Tournament** (`src/render/tournament.js` `tune.tents`, `flags`): three more canopies in
  club colours outside the grid (x -13 y 25.5, x ±18.5) and a line of ten club flags at y
  30, past the far row and clear of the sightline over the play, waving gently.
- **Beach** (`src/render/beach.js`): a lifeguard's chair past the far left corner (x -7.4,
  y 10.3), a sandcastle by the right sideline (x 4.3, y 5.4), and four gulls wheeling
  slowly over the water.
- **Snow** (`src/render/minnesota.js`): a log warming hut with smoke from its chimney (x
  -15, y 29), a red ice-fishing house farther off (x 19, y 36), a red sled by the right
  bank (x 4.7, y 7.3); the far row of trees 3 m farther back (y 17 to 26), so the
  whole-pitch view on a laptop shows their tops.
- **Mars** (`src/render/mars.js` `marsTune`): a pale small Earth low over Team B's end, a
  lander on its legs (x -16, y 38), a habitat dome with a lit band of windows (x 21, y 48),
  and a dust devil walking along the horizon 68 m out; all in permanent A coordinates,
  turned with the pitch as the mesas are.
- **Black & White** (`src/render/mono.js` `landTune`; the review left it to the owner): in
  the Playdate's own manner and nothing more, a line of low hills 110 m out dithered at 50%
  under a black ridge line, and seven clouds as an ink outline on the white sky. Pure
  1-bit, no motion. The Playdate's own renderer is unchanged.

**One list for both renderers.** `src/render/scenery-list.js` gathers every scene's
places and sizes from its file into one object; `tests/render/scenery-list.test.mjs`
holds it to `tests/fixtures/scenery.json` (`UPDATE_SCENERY=1` writes it again), and the
iPhone app copies that file into its test fixtures and holds its Swift tables to it, so a
place changed here fails there until the port follows.

## The Court's live neighbours

Since web 1.40.0 on engine 1.13.4 (each neighbour plays inside its own boards; before it
a baton could run through them): the same machinery as the Tournament's ("The
Tournament's live neighbours", below), opened with `{ scene: "court", layout: "row",
count: 2 }` (`NEIGHBOUR_SCENES` in `src/game/neighbours.js`), so the engine's row puts
pitch 1 at x -8 and pitch 2 at +8. `drawNeighbours` takes a style (`COURT_STYLE`): each
court's mat, halves, baseline boxes and lines, its boards from the engine's own
measurements (`BOARDS`), the far boards before its pieces and the near ones after. The
thrower's camera sees them along its sides; the wide view across the far one; the watch
cameras across both. Their knocks come through the same neighbour sounds, the pitch
beside at 8 m. Reduced motion, a failed worker and the reel draw `COURT_NEIGHBOURS`,
still.

## The Tournament's live neighbours

The pitches round the player's play real computer-against-computer matches, as scenery
(the owner, 2026-11-21: "a grid of pitches that are all live"; engine 0.15.1's
`neighbours.*`, its docs/SESSION.md "Neighbours", docs/CLIENTS.md "0.15.1 on top" and
docs/notes/tournament.md). Nothing in them touches the player's match, its engine, its
snapshot or its hashes.

- **A second engine in a Web Worker.** `src/engine/neighbours-worker.js` is its own
  esbuild entry, a same-origin hashed module (`/assets/neighbours-<hash>.js`, the
  pages' config `neighboursUrl`), started with `new Worker(url, { type: "module" })`.
  It loads wasmoon and the same Lua bundle and import shim as the page
  (`Engine.create` with `tune: null`: no `useTune`, no `setClient`) and sets
  `__kubbClock` to `performance.now`. Its messages are in
  `src/engine/neighbours-host.js`: `open`, `advance`, `view`, `close`, each answered
  once, in order, with the engine's own JSON text. The site's CSP needed nothing new:
  `worker-src 'self'` lets the module in, and under the same policy the worker
  compiles wasmoon by `'wasm-unsafe-eval'` and fetches the VM and the bundle from
  `'self'` (`tests/site/site.test.mjs` pins it).
- **When.** On entering a match, practice, replay or watch in the Tournament scene the
  Game (`sceneryTick`, gated by `neighboursWanted` in `src/game/neighbours.js`) opens
  `neighbours.open({ seed: <the match's seed>, scene: "tournament" })`: the ring of 8
  round the pitch (`layout: "grid"`) in every window and view. The engine's `"row"` is
  never asked for: with the thrower's camera it puts every neighbour outside the aim
  picture, so a phone on its side would show no tournament at all, and the wide view
  reads better across the grid's nearer side row too. A new match or a restored one
  with another seed opens it again. Leaving the scene or the match closes it and ends
  the worker. No worker is ever started for another scene,
  under a card (a card over an open field only stops its clock), with
  `prefers-reduced-motion` (the still `NEIGHBOURS` as before), or once the worker has
  failed.
- **The clock.** Once a frame the page posts the match clock (seconds since the field
  opened), stopped under a card, in a hidden tab (no frames, or the unattended timer's
  quiet ticks) and while a replay is paused, at real speed whatever the replay's speed.
  The worker answers with `neighbours.advance({ now, budgetMs: 2 })`'s events. The page
  never waits: one advance is in flight at a time (the clock keeps moving and the next
  ask carries it), a field not open within 20 s or an answer not back within 10 s ends
  the worker, and until the field is open, or after a failure, the still pitches are
  drawn.
- **The model** (`Field`): each pitch's items from the events; a `throw` plays its
  recording with `playRecording`, copied line for line from the engine's
  `tests/node/neighbours.test.mjs`, at `t = now - event.at`, its last poses kept as
  the items at its end (`tests/engine/neighbours.test.mjs` holds the page's model to
  `neighbours.view`). Team names are never drawn.
- **No people** (web 0.17.0; the owner, 2026-11-22: "Tournament mode should not have
  people. Just pitches with live play."). No thrower, no teams walking, no one at the
  kubbs, no cheer, and no one watching beside the pitches, in every
  view, the still pitches, the options tile, the share card and the reel. Without a
  thrower the baton is seen only once it is in the air (the recording's thrown piece),
  and the pieces never pop: on `raise` each kubb raised stands up over **0.6 s**, **0.15
  s** after the one before, from where it lay, and on `setup` a fresh pitch's kubbs and
  king stand up where they will stand over **0.5 s**, **0.07 s** apart (`Field.shownAt`,
  `riseOf`; drawing only, `itemsAt` stays the engine's model). The canopy stands between two columns beyond the grid’s far row (x 12, y 26).
- **Pitch numbers.** A small ivory card rests just outside the far-right corner in Team A’s frame. The player’s pitch is 1 and each neighbour carries its engine ID plus one. The numbers stay with their pitches as the camera changes ends.
- **Sounds** (web 0.17.0; "We should hear the sounds from the other pitches.";
  `src/game/neighbour-sound.js`, `Field.takeCues`, `Game.neighbourSounds`,
  `Sound.distant`). The game's own knock takes, cued on the match clock from each
  neighbour throw's recording, by its `hits` and `landing` (engine 0.16.0; web 0.19.0):
  each body struck knocks once, at its first contact's `t`; one that toppled at a share
  of the full knock by the hit's `strength` (0.35 + 0.65 x strength: a graze is quiet, a
  hard hit full; a king's half as loud again), one struck and left standing (a kubb, a
  stake) at 0.45 of that and at 1.05 the rate, a tap; the thrown piece's landing at
  `landing.t`, 0.55 as loud times its strength's share and played at 0.72 the rate, a
  thud; every neighbour knock at 0.9 the rate. Nothing is read from the poses (a body
  that toppled with no hit listed still knocks at its `toppleT`). Loudness by the distance d between the pitch origins: **0.22 at 8 m** (the
  pitch beside), falling as (8 / d)^1.5: 0.12 at 12 m (ahead), 0.09 at 14.4 m (the
  corners), 0.04 at 24 m (the far row), nothing under 0.02; the player's own knock is
  0.72, so the pitch beside is about 10 dB under it and a king there still under half of
  it. Left or right by where the pitch lies across the camera drawn (a stereo panner,
  at most 0.8 to a side; turned with the field in Team B's frame). At most **3** at
  once: a louder one replaces the faintest (faded in 20 ms), a fainter one is dropped. A
  cue that reaches the page more than 0.3 s late is dropped. Silent with the Sound off,
  in a hidden tab, under a card, while paused (the clock stops), under reduced motion
  (no field), in the embed (no sound), and for a quarter second either side of the
  player's own knock. Replays play sound, so their neighbours do too.
- **The frame.** Each pitch is drawn at its `offset`, in the frame of whatever the Game
  is drawing, decided in one place (`pitchFrameOf` in `src/game/neighbours.js`,
  `Game.pitchFrame`): the raise and punishment screens are the defender's frame
  (`need.side`) in every view, the engine giving their poses that way
  (`Session:raiseInfo`, `punishInfo`) and the wide view leaving a need as it is;
  otherwise the wide view is the world frame (session/wide.lua) and never turns; a throw
  being aimed or played back, with its hand-off, is its thrower's (`need.side`); between
  throws (the winner card over the pitch) it is the last throw's thrower's (the
  engine's `Session.frameSide`), which an adopted snapshot gives as its own `side`;
  practice is Team A's. Replays and watching go through the same function. In Team B's
  frame the whole field turns half about (0, 4): `(ox + x, oy + y)` is drawn at
  `(-(ox + x), 8 - (oy + y))`, axes turned with it (`fieldFor`).
  `tests/engine/pitch-frame.test.mjs` walks a match through both sides' throws and
  playbacks, raises, punishment kubbs, the end and a restored raise, in the thrower's
  view and the wide view, and checks the frame against the engine's own poses at each.
- **Far detail.** A live piece is its long axis drawn as a thick stroke in the wood's
  colour over a thin ink one, with the USA set's head on a kubb and the crown on the
  king (`posedPiece` in `src/render/tournament.js`): three strokes at most, no shadow,
  no faces, whatever way it lies or flies. A pitch whose middle is in front of the
  camera and wholly off the frame is not drawn. The engine's spacing stands (8 m across,
  12 m ahead).
- **Not here.** The reel renderer and its stills (`backend/reels/`) and the share cards
  keep the still neighbours: they build no worker, pass no `neighbours` and play no
  sound.
- **Where it shows.** The cameras look down at the player's pitch, so the field is
  mostly round the edges: the pitch ahead playing at the top of
  the thrower's view (upright; on its side only once the camera follows a throw), the pitch beside it across the top of the wide view on a wide window, and all
  of it once a watcher zooms the free camera out. That is on purpose: they are a
  tournament going on round you, not a second thing to watch.
- **Costs** (headless Chromium, an M-class Mac, watching in the wide view): drawing the
  eight live pitches adds 0.05 to 0.2 ms a frame over none (the still pitches cost
  about half that), the free camera zoomed out to show them all included, at 1280x800
  and at 390x844, in the wide view and the thrower's; the
  worker's answers average about 95 bytes (one a frame: about 6 KB a second at 60
  frames), the largest about 4.5 KB (a throw's recording), and the opening is 12 KB.

## Sounds

A scene's sounds are part of it (the owner, 2026-12-01: "Unique sounds, like sets, is
part of the plan"; `SCENE_SOUNDS` in `src/game/sound.js`). Every scene but two keeps the
wood: a recorded take at each piece's first touch and the king's C-G chord. The Court's
knock is the duller thud of wood on its foam mat: the take low-passed at 650 Hz, slower
and cut short in 0.11 s, a soft 96 Hz body under it, and the hall's early reflection
quieter. Techno's are made in Web Audio with no file, short, electronic and pitched:
wood on wood is a square and a detuned saw on a note of A minor pentatonic falling an
octave through a closing resonant filter; wood on its floor, from the engine's ground
impacts (at most 12 a throw, 50 ms apart), a low sine thump falling from 150 to 46 Hz
with a short high tick of the grid; the king falling, a square arpeggio stepping down
over a sine that dives to nothing. The Sound setting silences every one of them, and
with prefers-reduced-motion Techno's keep their pitch: no glide and no dive. The
highlight reel's sound is still the wood in every scene (`backend/reels/audio.mjs`).

## Ground impacts, the spin

Techno rings where a piece strikes the floor, Beach puffs sand and Minnesota sprays snow,
all from the engine's ground impacts (`setImpacts`, `timeline.impacts`), each started
when playback reaches its `t` and aged by the throw's own clock (slow motion included):
`src/render/impacts.js`. A ring grows to 0.22 m plus 0.17 m for each m/s the piece came
down at (0.95 m at most) over 0.75 s, in its side's light (the king's own, a baton's
cyan); none nearer the camera than 2.2 m. A puff is a small inked cloud, never more
than 11 CSS px a disc on the screen.

A fast-spinning kubb stays opaque at its current position. Four intermediate rotations
soften its face details inside its outline, including during fast computer playback.
A fast-tumbling baton or king keeps its four solid in-between poses under its own, faded (`spinAmount` and `Stage.observe` in `src/render/scenes.js`,
`drawSpin` in `world.js`): from 30 degrees a frame about its long axis (a square section
repeats every quarter turn), fully at 50; end over end from 60 to 100.

## Adding a scene

1. A file in `src/render/` with `make<Name>({ reduced })` returning the look (`night.js`
   and `beach.js` are the models), its colours and skin in `palette.js`. The engine must
   list its id first (core/scenes).
2. Its id in `MAKERS`, `SCENES` and `SCENE_NAMES` (`src/render/scenes.js`), and its ground
   in `CARD_GROUNDS` (`src/site/art.mjs`).
3. The tests: it draws and differs from the day, its type is 7:1 or better on its
   paper and its accent plates (`tests/render/scene-day.test.mjs`), and the day pin
   still holds.
4. Reduced motion (below), and its frame cost against the day's.

No name, logo, typeface or likeness from a film, a game or a brand.

## Reduced motion

With `prefers-reduced-motion`, a scene keeps its look and drops what moves on its
own: the night's stars do not twinkle and the stardust has no trail, a little spin
dust and small, short puffs; the neon has no ribbon and no hit flash, and few
sparks; Techno's rings do not grow (a ring fades where it struck); no snow falls in
Minnesota and puffs only shrink where they struck. The glows stay, still. The reel is
drawn in full.

## Contrast

WCAG contrast of the type, 7:1 or better everywhere (pinned for each skin's tokens in
`tests/render/scene-day.test.mjs`). Beach, Minnesota and Tournament keep the day's
controls, so the day's numbers are theirs:

| scene               | ink on paper | muted on paper | type on an accent plate   | MENU, lowest pair on the page |
| ------------------- | ------------ | -------------- | ------------------------- | ----------------------------- |
| day (and the three) | 16.29        | 7.51           | 10.18 (marigold)          | 7.51                          |
| night               | 14.98        | 9.55           | 10.61 (`#9cc8ff`)         | 9.55                          |
| neon                | 18.42        | 10.51          | 14.97 (`#5ff0ff`)         | 10.18                         |
| bw                  | 21.00        | 21.00          | 21.00 (black, white type) | 21.00                         |

The focus ring is 3 px of `--ink` 2 px off every control: 21:1 on Black & White's white,
as the day's on its paper. On the pitch the Kid line's cones are orange (`#ff7a1f`) with
a white band and the ink line, white with black in Black & White.

## Frame cost

The mean gap between frames while a throw plays in practice, a busy field, Chrome
headless under a 4x CPU throttle (`build/scratch/timing.mjs`, not committed;
2026-11-20, ms):

| window               | day  | night before | night now    | neon         |
| -------------------- | ---- | ------------ | ------------ | ------------ |
| desktop 1280x768, 1x | 19.5 | 34.6 to 35.9 | 28.4 to 29.7 | 22.1 to 23.9 |
| phone 844x390, 2x    | 20.5 | 36.6         | 26.8 to 30.3 |              |

Nearly all the night's extra is its sky, redrawn every frame while a throw's
camera turns (with every hook but the sky drawn, the night is the day's cost
within a millisecond or two). Two changes keep its look:

- the sky is drawn only in the rows it can show, down to the clearing's lowest
  corner, and not at all when the camera looks at the ground (most reel shots);
- its gradient is drawn as solid bands one colour level apart, which a slow
  canvas fills far faster than a gradient and the eye cannot tell apart.

(The phone's 34 ms first measured was on a busy machine; on a quiet one the same
code is 27 to 30.)

What is left is the milky haze's 28 wide glows (about 6 ms on the phone) and the
moon's halo (2 to 3 ms); the stars and the twinklers are a millisecond each. Three
ways to draw the same picture for less were tried and dropped, as each cost more
than it saved on the phone:

- the soft part of the sky (gradient, haze, halo) at half resolution, stretched;
- the haze and the halo alone at half size, added on;
- the soft sky drawn once and slid as the camera turns (a throw's camera turns about
  2 degrees and zooms several percent a frame, so it was drawn again nearly every
  frame).

What is left would change the look: fewer haze glows, or no haze and halo while the
camera turns fast.

### Drawing the physical pitch

When the running engine advertises `ground`, the game and reels sample the pitch at
0.5 m once a match: the pitch does not change during a match (engine 1.10.0; the owner,
2026-12-01: "The undulations and differences in the surface are much more meaningful
than impacting of cubes or like depressions as a result of footsteps."). `ground()` is
fetched when a match, practice, restore or replay is installed and drawn until the next
of those (`GROUND_REPLACES` in `src/engine/index.js`); a throw, a replay's step back and
a rewind keep it. Nothing in the client draws, stores or transfers changing ground: no
worn grass, craters, footprints or fine detail grids, and no `groundRevision` or
`groundDelta`. Since engine 1.11.0 every pitch is flat (`flat = true`, every height and
slope 0): Real Pitch is each surface's own contact and, on Park, Camping, the Tournament,
Snow, Black & White and Mars, its patches of harder and softer ground (`hard`, `thick`),
which give the ground its contours of tone on the plane (a flat pitch with no patches,
the Court, Techno and Beach, has no mesh). Only Tournament grass adds regular mowing
stripes to those contours. `src/render/terrain.js` reads only `hard` and `thick`: its
contours lie on the plane z = 0, its `height` is 0 everywhere, and a tap's ground is the
plane's (the height mesh and the slope term in the tone went in the clean-up of 2026-12-02,
every scene's ground pixel for pixel as before). Beach is loose sand, the same everywhere: the sea and the
wet strip past the far baseline are scenery. Snow's falling snow and the puffs and sprays
where pieces land are drawing only. The lines, target ring, thrower's mark and shadows
lie on the plane. Team B's view half-turns the fixed pitch by `(-x,
8-y)`; moving pieces and the camera arrive in their own display frame. The observer's
wide view and reels keep Team A's frame.

The Court's floor is a soft 25 mm foam mat (surface `foam`, shown as Foam; it was
`acrylic` until engine 1.10.0): matte, laid in metre tiles whose seams show, with
nothing on it that shines (`src/render/court.js`).
Court paints the two halves teal and blue, with centre grouping bands, metre ticks,
a 30 cm radius around the king and a marked throwing box behind each baseline.
The six stakes come from the normal items. The four low boards and the five seeded
rocks on Mars come from `pitch.obstacles`, with their engine-supplied half extents.
Their visible faces share the wood's depth sort. The minimap shows the two court
halves and the footprints of Mars rocks in the same frame as its pieces. Its
5 by 8 m crop leaves the outlying boards outside the map. Mars uses the NASA set, a dusty
red surface, long shadows and a rover outside the playing area. Its camera pans
and tilts toward the thrown piece, or the midpoint of both opening batons. It
faces pitch centre between throws and with Reduce Motion on. Snow draws the
winter scene and Minnesota-painted set. Each lobby presents its engine's option rows.
Dust lifts at each recorded Mars impact and falls back to the terrain in the scene’s gravity. Reduce Motion keeps it at the contact point.

`node dev/scene-pitches.mjs` draws seed 77 for Court and Mars from both ends, in
landscape and portrait, into `build/scene-previews/`. The fixture
`tests/fixtures/scene-pitches.json` contains only the two pitch data objects. They
were captured from the documented 1.8 `ground({step:0.5}).pitch` representation
at engine commit `181ca99` by describing the seeded court and regolith grounds (the
court's surface since named `foam`).
The fixture uses ground seed 77. A live match with match seed 77 derives a
different ground seed through the session. Add `--timing` to measure camera
frames in the local Chromium canvas with readback. The preview draws regulation
pieces at sampled height. It runs entirely on this
machine and uses the production Stage; it does not require a newer vendored engine.
