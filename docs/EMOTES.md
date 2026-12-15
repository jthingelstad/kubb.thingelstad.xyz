# Emotes (Throwing Wood 3.0)

Emotes replace the Holler (the owner, 2026-12-14). A player signed in to an account sends a
short animated reaction from the pitch; everyone on the pitch sees it, and it is kept in the
game's replay at the moment it was sent. Emotes are bought with chips, which are only ever
earned by playing (`backend/api/API.md` "Chips"). This file is the design and the contract
the api, the pitch server and every client build to; the wire and the calls are written out
in full in `backend/pitch-server/PROTOCOL.md` and `backend/api/API.md` as each part lands.

## What a player gets

- **Guests see emotes and cannot send them.** Sending needs an account. A signed-in watcher
  may send them too.
- **The eight free emotes**: every account owns the catalog's `defaultAvailable` eight from
  the start.
- **Emotes** (from the player's profile), the balance at the top and two tabs:
  - **Collection**: the eight favorites first, in their order, with an empty place for each
    one not chosen, then everything else the player owns. A tap makes an emote a favorite
    or takes it off; with eight already it says to take one off first, and the last one
    stays (an empty list means not chosen, which is the free eight).
  - **Shop** (web 3.1.9): every emote the player does not own, as large tiles under
    Beginner, Club, Pro and Flags, each the emote large over its price (no name since web
    3.1.12; the name is on the card and in the tile's label). A tap opens the emote's
    card: it plays once with its sound (REPLAY plays it again), with its price and one BUY,
    and the emote is theirs: the chips fly off the price as the balance counts down, the
    card says Yours!, then closes and the emote flies to the Collection, where it is
    marked NEW until the page is left (web 3.1.25; docs/CLIENT.md "Moments"). One the player cannot pay for yet shows
    its price dimmed, and its card says how many chips are still needed, with no BUY.
    Prices by the art's tier: Beginner 250, Club 1,000, Pro 2,500. Flags have no tier: any
    player may wave any flag, 250 each.
- **The picker** (the emote button, the blank bubble `button.png`, named "Emotes"): the
  player's eight favorites, four by two, and nothing else. One tap sends and closes it.
  Until any are chosen the favorites are the eight free emotes.
- **Every emote in a list sits on its bubble**: the picker, the Collection, the Shop and
  Most used draw each still on the tail-free collection bubble (below), never bare.
- **Most used**: a profile shows the player's three most used emotes, and a pitch its three
  most used ("Most used here"), counted for all time.
- **In the replay**: emotes play again when the throw before them has played, after the same
  delay (scaled by the replay's speed, never more than 3 seconds).
- **No more Holler.** A 3.0 client neither sends hollers nor shows them. The pitch server
  keeps relaying hollers between older apps until they are gone.

## The catalog

`public/art/emotes/catalog.json` (`schemaVersion` 1) is the one list, served at
`/art/emotes/catalog.json`; asset paths are relative to it and content-addressed. Each emote
has a stable `id` and a stable number `n` (1 up, given in roster order, never reused or
renumbered: a new emote takes the next number), its `tier` (`beginner`, `club`, `pro`, or
none for the `flags` collection), `defaultAvailable`, the animation (`asset`, an APNG,
2.5 seconds, 492 by 372) and a `still`. A client ignores an id it does not know and keeps its
last good catalog when a newer one fails to load. `art/emotes/` holds the source, the tools
that draw them and the review pages (`art/emotes/README.md`).

The emote's own `tier` fixes its outline everywhere. Beginner uses the original black
(`#211a12`), Club marigold (`#f2b705`) and Pro violet (`#8e44ad`). Untiered flags use
black. Ownership, sender and game level have no effect on color. Only the existing
stroke changes. Keep the cream fill, size, shadow and blank send button unchanged.

Resolve `catalog.bubbleShellsByTier?.[emote.tier]?.[role] ?? catalog.bubbleShells[role]`.
The optional tier map lets older catalogs and untiered flags use the original bubbles.
Use `collection` for the tail-free picker, shop, grid and detail views: every emote in a
list is drawn on it, never bare. In play the role selects the tail (`opponent` top, `you`
bottom, `spectator` side). Draw the bubble behind the still or animation at the same size
and origin. If an older catalog lacks a collection shell, a list uses the spectator
bubble instead.

### Sound

Every emote has a sound, a 2.5 second mono WAV (48 kHz, 16-bit PCM, pauses included) made
for one drawing of its animation. `public/art/emotes/sound-index.json` (`schemaVersion` 1),
served at `art/emotes/sound-index.json` relative to the catalog (`/art/emotes/sound-index.json`),
lists them; `art/emotes/README.md` "Emote sound standard" says how they are made.

- **The checks.** Use the index only when its `schemaVersion` is 1, its `catalogRevision`
  is the catalog's and its `format` is `wav`; otherwise play every emote silent. For an
  emote, use `emotes[id]` only when its `animationRevision` equals the catalog emote's
  `revision`. Resolve `asset` (`sounds/<id>.<hash>.wav`) relative to the index, and check
  the bytes against `byteLength` and `sha256` before decoding. Any mismatch or failure
  plays that emote silent, never with a stale sound, and never holds back the animation.
- **When.** The sound plays with the animation on the pitch, once, from frame zero (the
  first frame drawn, after the animation has loaded), whenever the game's own sound is on.
  No setting of its own. Sound off: nothing plays and nothing is fetched; turning it off
  stops what plays. With reduced motion it plays when the still shows.
- **Fetching.** A client fetches an emote's sound with its animation the first time it plays
  (the quick eight's ahead with their animations, while sound is on) and keeps it as it
  keeps the animation. A sound not decoded by the time the animation starts is not played
  for that showing; never delay the picture for it.
- **Volume.** The seated players' emotes (the near and far places: yours and the opponents')
  at full volume, the crowd's (watchers) at half. One crowd sound at a time: a crowd emote
  that arrives while a crowd sound plays shows its animation and makes no sound. A new
  emote at the near or far place replaces that place's sound, the old fading out over 12 ms.
- **Lists are silent**: the picker, the Collection, the Shop's grid, Most used and the
  profile. The Shop's card, opened by a tap on one emote, plays that emote's sound with its
  animation (by the game's sound setting; with reduced motion the still stays and the
  sound plays).
- **Replays** (the replay page and the `/e/` embed) play each kept emote's sound at its
  moment when sound is on, at normal pitch at every speed (2x and 4x too; the animation also
  plays at its own speed). Nothing for the emotes that BACK or NEXT THROW skip past, and a
  rewind stops what plays. The embed has no sound setting: it plays emote sounds after a
  press in the frame (which lets the browser start audio), and nothing else.

### Kept on the device

(Jamie, 2026-12-15: "only kind of re-download when there's a change in art or a new emote
added", with a progress bar on the loading screen.) Every game page but the embed runs the
preload (`src/net/preload.js`) at start:

- **The ready set**, about 15 MB the first time: the catalog, the sound index (while the
  game's sound is on), every still, every bubble, the button and the chip icons, and the
  free eight's animations and sounds. Its progress, by bytes, goes out as the
  `kubb:preload` event (the latest on `window.__kubbPreload`); the opening
  (`public/js/opening.js`) draws it as a thin line under its words and holds its last
  frame until the set is in, at most 6 seconds more. A tap skips; every failure counts as
  done, so a device offline starts as before. The favorites follow when the account's
  answer comes (`prefetchQuick`).
- **The Wi-Fi fill**: then every other animation (and sound), one at a time, only on
  Wi-Fi or a cable as the browser says, never with Save-Data, and where the browser does
  not say (Safari) only on a computer (`mayFill`); and only with the service worker
  keeping what is fetched.
- **Kept across deploys**: the service worker keeps content-addressed animations, sounds
  and stills in `emotes-v1`, a cache of its own that a new build leaves alone (a build's
  own cache, `kubb-<version>`, goes with the build). A file is fetched once, and again
  only under a new name, when its art changes. Each catalog read prunes the cache to the
  files it and the index name (`pruneArt`; the sounds only with the index in hand).

### Where the art lives

The catalog, the sound index, the stills, the bubbles, the button and the chip icons are
in git and go out with the site's deploy. The animations (107 MB for the first 72, and every
redraw would add a full copy to the history) and the sounds (17 MB) are not: they live in
the site bucket under the same content-addressed names,
`art/emotes/animations/<id>.<hash>.png` and `art/emotes/sounds/<id>.<hash>.wav`, served for
a year and never deleted, so a client holding an older catalog or index still finds its
files.

- `node tools/emotes.mjs publish` (as cloud-engineer) uploads every animation the catalog
  names and every sound the index names that the bucket lacks, from
  `public/art/emotes/animations/` and `public/art/emotes/sounds/` (ignored by git; the art
  builders write there). Run it before merging a catalog or index that names new ones: the
  deploy refuses either when its files are not in the bucket.
- `npm run emotes:pull` fetches them from the live site for local play;
  `node tools/emotes.mjs check` says whether every one is live (reads only).
- **A new emote needs no App Store build**: draw and build it and its sound, publish its
  animation and sound, then merge the catalog, the sound index and its still (the site and the api deploy) and deploy the pitch
  server. The apps read the served catalog and fetch art by its address; none of them
  carries the art.

The api and the pitch server each carry a generated copy of what they need (ids, numbers,
tiers), checked against the catalog by `npm run check`.

## Ownership and buying (the api)

- An account's emotes are one row, `acct#<id>/emotes`: `{ owned: [<id>], fav: [<id>], rev }`.
  `owned` lists the bought ones (the free eight are implied); `fav` is at most eight owned
  ids, in order.
- `GET /api/account/emotes`: `{ catalogRevision, owned, fav, prices, balance, used }`, where
  `owned` includes the free eight, `fav` is `[]` until the player chooses any, and `used`
  is the player's counts.
- `POST /api/account/emotes/buy` `{ id }`: one atomic write that checks the chips row's
  balance, takes the price off, adds the emote to `owned` and writes a ledger row
  `chips#<at>#e#<id>` with the negative amount, and answers `{ bought, ...the GET answer }`.
  Buying one already owned (a free one too) charges nothing and answers as a success with
  `bought: false`. An unknown id is `400 bad-emote`, too few chips `409 chips`, and
  `403 chips-off` while the shop is shut (the `social.chips` switch off and the account's
  tag not a preview tag).
- `PUT /api/account/emotes/fav` `{ fav: [<id>] }`: at most eight, each owned, none twice;
  else `400 bad-fav`.
- **The card carries what you own.** The card token (API.md "The card token") adds `e`, the
  owned emotes as a bit set over `n`, base64url: emote `n` is bit `(n - 1) & 7` (least
  significant first) of byte `(n - 1) >> 3`, at most 64 bytes, and the free eight need no
  bit. The pitch server's `card.mjs` makes and reads it (`emoteBits`, `ownsEmote`). After a
  purchase the client asks for a new card and joins again, so the pitch knows. (The api sets
  the free eight's bits too, and as many bytes as the highest emote owned needs.)
- **Counting.** The api counts from what the pitch server sends: the `emotes` of each kept
  game and the `tally` of emotes sent between games (riding a `keep`, or a push of its own,
  topic `tally`). A player's counts are in
  `acct#<id>/emote-use`, a pitch's beside its pitch record (`pitch#<code>/emote-use`, only
  for a pitch with a record), each counted once a push however often it is sent. A profile
  answer and a pitch card answer carry `emotes: [{ id, count }]`, the top three (`count`,
  not `n`, which is an emote's number in the catalog). The api logs no line that says who
  sent what.
- The account's export carries its emotes and counts; leaving deletes them.

## On the pitch (the pitch server)

The wire is PROTOCOL.md section 5, "emote" (server 36).

- A revision 3 join may say `"emotes": 1`. Only such connections are sent emote frames, so an
  older app never meets one.
- A member with a card sends `{ "t": "emote", "id": "<id>" }`, player or watcher. The pitch
  refuses (an `error` with `re: "emote"`) an id not in its catalog copy (`unknown-emote`), a
  member without a card (`no-card`), an emote the card's `e` does not own (`not-owned`; the
  free eight always pass) and more than one every 2 seconds a connection (`rate`). Each
  refused emote is answered. The catalog copy is `backend/pitch-server/emotes.json`, written
  from the catalog by `tools/pitch-emotes.mjs` and held to it by `npm run check`.
- It relays `{ "t": "emote", "m": "<member id>", "id": "<id>" }` to every other connection
  that said `emotes: 1`, players and watchers, unthinned. The sender shows its own at once.
- **Kept with the game.** While a match runs the pitch keeps each emote it relays:
  `{ s, d, by, seat, id }`, where `s` is the `seq` of the last stored action before it (0
  before the first), `d` the milliseconds after that action (or the start), `by` the side
  (`"A"`, `"B"`) or `"w"` for a watcher, and `seat` the sender's place on that side (none for
  a watcher). At most 300 a match; past that they are relayed and not kept. The `keep` push
  carries them as `emotes`, beside `log` and never inside it, so the engine's replay, the
  verified result and the golden hashes are untouched. Each entry also carries the sender's
  `acct`, for counting: the api strips it before anything is served, as it keeps `accounts`.
- Emotes sent while no match runs are added to a `tally`, `{ "<acct>": { "<id>": count } }`.
  It rides the pitch's next `keep`. With no `keep` in time it goes as a push of its own, topic
  `tally`, a minute after its first count, or at once when it holds 256 (account, emote)
  pairs. Both go through the outbox, so a tally is sent until the api takes it. (The `lobby`
  push is not retried, so a tally does not ride it.) A match that keeps no replay (abandoned,
  replaced while running, or too long to keep) adds its kept emotes to the tally instead.

## In the client

The web is the reference (docs/CLIENT.md "Emotes" has the detail; the Apple apps copy
docs/MULTIPLAYER.md "What the iPhone app mirrors").

- The button and the picker show only when the switch is on (or the account is a preview
  one) and the player is signed in; the shop is reached from the profile. A guest sees
  others' emotes and has no button.
- The button is where HOLLER was, in every match the player is in, nearly anytime (the
  owner, 2026-12-14: "I should be able to send emotes pretty much anytime in the game"),
  and rests 2 seconds after a send. It stays through the player's own aim (web 3.0.28): a
  tap on it or in the picker never starts, moves or releases the throw, never freezes the
  aim, and its keys stay with it (Space and Enter never throw). It hides only while a card
  covers the pitch (a dim card, a sheet, the menu, a badge moment, a replay). The picker is
  a small panel beside the button holding the eight favorites, four by two, placed clear of
  the throw's controls (the light bar, STAND, ARC, TILT/SPIN): one tap sends and closes, a
  tap outside or Escape closes. A refusal is quiet; `not-owned` and `no-card` ask for a new
  card and join again, at most once in 10 seconds.
- **Between games** (web 3.0.28): the end card leaves the pitch in view above it, so the
  button stays there and a member sends and sees emotes after a match, at the sender's
  place (the crowd's for a watcher or a member with no seat). The pitch tallies them and
  keeps none (above). The lobby is left out: it is a card over a dimmed pitch, the whole
  screen on a phone, with no place on the pitch to play one, so emotes heard in the lobby
  are not shown and the web sends none there.
- An emote plays at the sender's place: the near bubble for the side at the bottom of this
  view (the player's own; for a watcher Team A in the wide view, else the thrower's), the
  far for the other, the crowd's for a watcher (the catalog's `bubbleShells` and
  `bubbleRect`; `art/emotes/review/match.html` shows the three), with the sender's name
  over it, never the player's own. A newer emote at the same place replaces the older.
  Each plays 2.5 seconds, once; with reduced motion the still shows instead.
- The animations are large (about 1.6 MB each), so a client fetches one when it is first
  needed, shows its still at once and swaps in the animation when it has loaded, and keeps
  what it has fetched. It fetches ahead only the player's own quick eight.
- Sound: "Sound" above (`src/game/emote-sound.js`).
- A replay plays the kept `emotes` from the replay answer (API.md "replay" adds `emotes`
  beside `replay`) at their place, `d` after action `s` has played, divided by the replay's
  speed and capped at 3 seconds, `/e/` embeds too, with no sender's name. The replay a
  winner card offers at once is the one this browser saw, so it carries the emotes seen
  here, kept the pitch's way (`keepEmote`: `s`, `d` from this browser's clock, `by`, at
  most 300); one the browser joined part way through comes from the api.
- The profile's Emotes sheet has two tabs, Collection (favorites, four across, then the
  rest owned, four across) and Shop (tiles grouped by tier, three across on a phone, more
  on a wide screen; a tap opens the emote's card with BUY).

## Off a pitch (for now)

A match against bots (the Backyard), practice and watching the computer have no pitch
server, and since web 3.0.28 they have the same button, picker and favorites
(`GET /account/emotes`) for a signed-in player with emotes on
(`src/game/local-emotes.js`). A guest has no button there either.

- An emote plays here only, with its sound by the same rules: at the near place when the
  player plays (solo and practice), with the crowd when they only watch.
- **For now** it is sent nowhere and counted nowhere: not in Most used, not in a tally. The
  bots do not answer.
- The REPLAY on a solo match's end card carries the match's emotes, kept as a pitch keeps
  them (`s`, `d` from this browser's clock, `by` `"A"` or `"w"`, at most 300, none after
  the match is over). The match's record (`src/net/record.js`) and its share
  (`POST /api/share`, sealed by the reel function, docs/CHECKS.md) do not: carrying them
  would need the api's record and share checks and the apps' contract to take an `emotes`
  field, and it would send them off the device, which "for now" leaves out.

## The switch

Behind `social.emotes` in `/versions.json`, off, with the same preview tag list as chips
(`src/chips/chips.json`). Chips, the shop and emotes turn on together when 3.0 ships.
