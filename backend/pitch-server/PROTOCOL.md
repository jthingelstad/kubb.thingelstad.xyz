# The pitch protocol

The wire protocol of a live pitch, as built in `core.mjs` beside this file. The web and
iPhone clients are written from it. The design and the reasons are
[`docs/PITCH-SERVER.md`](../../docs/PITCH-SERVER.md); where the two differ, this file is
what the server does. The Cloudflare Worker and Durable Objects that serve it are
`src/` beside this file (deploying and operating them: [`README.md`](README.md)). It is
the live server since 2026-11-21; the rooms server it replaced (`docs/ROOMS.md`) is
deleted.

This is **revision 2** of the protocol (2026-11-28), and since 2026-12-01 the only one
the pitch takes. Every `join` says `rev: 2`; a join that says nothing, or `rev: 1`, comes
from a build older than member keys and is refused `update` (section 3a, "Revision 1 is
gone"). What revision 2 brought is marked "revision 2" where it appears; what a client
must do, in one list, is section 12, "What the iPhone app mirrors".

**Revision 3** (2026-12-09, Throwing Wood 2.1, the social release) adds player cards
alone (section 3b): a join that says `rev: 3` may carry a signed-in player's card, and
its connection is shown the cards of the others. A revision 2 join (the 2.0 apps) is
answered, and is sent every frame, exactly as before cards, whoever else is on the pitch.
Since 2026-12-09 (Throwing Wood 2.1.2) revision 3 changes in place, additively, each part
behind its own switch on the Worker: a card's city (section 3b, `CARD_CITY`), the
crowd's hollers (section 5 "cast", `CROWD_HOLLERS`) and the optional PIN (section 4c,
`PITCH_PIN`). There
is no revision 4: only the web and development builds speak 3.

**Emotes** (server 36, 2026-12-14, Throwing Wood 3.0; docs/EMOTES.md) are revision 3's
too, with no switch on the Worker: a connection asks for them with `emotes: 1` on its
join (section 5 "emote"), a card may carry the emotes its player owns (section 3b, `e`),
and a connection that did not ask is sent every frame exactly as before.

**The card's build** (server 37, 2026-12-14): a card may say it was made for a TestFlight
app (section 3b, `ch`), and the `keep` push then says which seats played from one
(`beta`, section 10 "Pushes"), for the api's beta bonus on chips. Nothing a client sends or
is sent changes.

The pitch knows no Kubb. It keeps who is on the pitch, the host, one lobby document,
the current match's head and its action log, and relays casts. It never runs the
engine: clients run it and cross-check hashes, as they do today. The one thing it reads
is names (section 6a): it checks every name it can see against the engine's own word
lists.

## 1. Connecting

One WebSocket per pitch: `wss://<host>/ws?pitch=<code>` (the apps use
`wss://throwingwood-pitches.throwingwood.workers.dev`, the owner's call in section 11 of
the spec). A code is 8 to 24 of
`23456789abcdefghjkmnpqrstuvwxyz`. Clients make the codes: since revision 2 the web and
the iPhone app make 12 characters (about 59 bits), so a live pitch cannot be found by
trying codes (section 3a, "Who may watch"). Shorter codes, which older builds made, are
still taken: they are the addresses of kept replays and shared links too (the api, the
site and the pitch pages take 8 to 24), no current client makes one, and a short code
exposes only the pitch whose maker chose it. Every message both ways is one JSON object as one
text frame, with a type `t`. There is no splitting into parts: a frame may be as large
as the limits below (the iPhone's `maximumMessageSize` was raised from 32 KB to 256 KB
for this; a join with the full state is larger than 32 KB).

The upgrade is refused before it reaches the pitch with HTTP 426 (not a WebSocket
upgrade), 400 (no code, or not a code) or 403 (an `Origin` header that is not one of the
site's origins). A request with no `Origin` at all, as the iPhone app's
`URLSessionWebSocketTask` sends it, is let through: the Origin check keeps other web
pages out, not other programs.

Three limits refuse an upgrade too (section 9), each far above honest use: 429 when one
address has opened too many connections in the last minute, or, for a code nobody has
used yet, made too many new pitches in it; 503 when the pitch already holds as many
sockets as it takes. When it is full, a socket that has not joined within 5 s is closed
with code 4002 (`make way`) to make room, and a member's socket never is. The web and the
iPhone app take a refused upgrade or a close as a dropped socket and connect again with
their backoff, so a player who meets one sees the pitch reconnecting for a moment.

A literal text frame `ping` (not JSON) is answered `pong` by the runtime without waking
the pitch: use it as the keep-alive. `{ "t": "ping" }` is answered by the pitch with
`{ "t": "pong", "ts" }`, its clock in ms.

A connection must `join` before anything but `ping`. One connection is one member.

## 2. Stamps

- `s`, the pitch sequence. It goes up by one with every frame that changes the pitch
  for everyone: `member`, `left`, `host`, `doc`, `start` and `act`. Every connected
  member sees each of those exactly once, either as the frame or (for its own write) as
  its `ok`, so a jump in `s` means something was missed: send `resync`. `joined` and
  `state` carry the current `s`. `s` survives the pitch sleeping and restarting.
- `ts`, the server's clock in ms when it handled the message.
- A `cast` carries the current `s` (not a new one) and its own `ts`. Interpolate aim by
  `ts`, about 100 ms behind.

## 3. Members and roles

A member is a member id (8 to 40 of `A-Z a-z 0-9 _ -`) with a role, fixed for as long
as the member is on the pitch:

- `player`: may write the lobby, act, cast and host. Up to 16 (12 seats and 4 more in
  the lobby).
- `observer`: read only. Never acts, writes the document, casts or hosts. Gets every
  frame but a thinned cast feed. Up to 20 (an option; the cap is the owner's call). An
  observer's member id must be its own, never the device's player id.

A member view: `{ id, role, connected, joined, since, me }`. `joined` orders members (it
is the join time, made unique); `since` is when the member last connected or went away;
`me` is the member's own small object (name, level, engines; at most 512 bytes as JSON).
Its `name`, when it is not a generated name or a default, is dropped (section 6a).

When a role is full, the member of that role away longest gives up their place (never
the host, nor the host it passed from: section 4) and the others get `left`. With nobody away, the join is refused `full`.

The same member on a second connection replaces the first: the first gets
`error replaced` and is closed with code 4001. A member is the same member only with its
key (section 3a).

**From one place** (version 11 of the Worker). The object names the place each socket
comes from: the address Cloudflare gives the request (`CF-Connecting-IP`; an IPv6
address's /64, since one home or phone network is a /64 and its low bits change at
will), as HMAC-SHA256 under the Worker's `PUSH_SECRET` of the pitch's code and that
address (16 hex characters), so the same place has another name on every pitch, the same
name on one pitch however often it sleeps, the address itself is kept nowhere, and
nothing stored names it without the secret (a rotation of the secret renames every
place). On an **open** pitch (one its host has put on the open games list with `open`)
a place may have at most `membersPerPlace` (8) members, players and observers together:
a new member past it is refused `full`, so one address cannot take every place in a game
strangers are invited to. An **invite-only** pitch has no cap a place, only the role
limits: a house on one Wi-Fi (six a side, each on their own phone, an Apple TV hosting,
people watching: 13 members or more from one address) is the main way the game is
played, and always gets in. A member already on the pitch comes back from anywhere. A place's name
is in the `members` record and the `pitch` record only (section 10), like a key: never in
a frame, a push or a log line. Where no address is known (`wrangler dev`'s 127.0.0.1,
the tests) nothing is counted.

## 3a. Who a member is (revision 2)

In revision 1 a member id was its only credential: the client picked it, nothing proved
it, and every member and observer reads every id (the members list, `member`, `host`,
`m`). So anyone on a pitch could join with another's id and take its place, the host's
included, or join as it and send `leave`. Revision 2 makes the member id a public name
that is not a credential, by a key the pitch mints for every member:

- **Minted on the first join.** A `join` that makes a new member gets a `key` in its
  `joined`: 32 characters of `A-Z a-z 0-9 _ -` (192 random bits). It goes to
  that socket only: never in a member view, `member`, `state`, `log`, a push to AWS, the
  open games list or a log line. The pitch keeps it in its members record (SQLite, in the
  pitch's own Durable Object) for as long as the pitch lives.
- **Kept per pitch, shown on every join.** The client keeps the key with the member id,
  for that pitch only (the web: localStorage `kubb.pitch.<code>` for a player, so every
  tab of the browser is the same member; sessionStorage `kubb.pitch.watch.<code>` for an
  observer), and sends it as `key` on every later join and reconnect. `joined` echoes it
  (`key`) every time.
- **A member is joined only with its key.** A join for that member id without the key,
  or with another, is refused `bad-key` and changes nothing: the member is not replaced,
  not closed, and is not told. This holds after the member has left or given up its
  place (section 3): the id stays bound to the key (the pitch's `retired` list, at most
  64), so nobody takes its seat in the document by taking its id. Past 64 (anyone on
  the pitch can fill the list by joining and leaving) the oldest id with no place is
  forgotten first: an id that the lobby document's `teams` or match header
  (`match.players`) names, or that has been host of the current match, keeps its key, and
  is refused `bad-key` to a join that holds none even if its key is gone. Comparing keys
  takes the same time wherever they differ. No member is without a key.
- **Revision 1 is gone** (the owner, 2026-12-01: "Just drop backward compatibility").
  A join that says nothing, or `rev: 1`, is refused before anything else with
  `{ "t": "error", "code": "update", "message", "rev": 2 }`: nothing is made or changed,
  and the socket stays open for the client to stop on its own (the web and every iPhone
  build since revision 2 send `rev: 2`, so only builds from before 2026-11-28 meet it).
  A client shows it as "Update to play online". `rev` that is not an integer is
  `bad-message`; a revision above 2 is taken as 2.
- **What revision 1 left behind.** A member that a revision 1 join made before
  2026-12-01, still in a pitch's storage, has no key: when the pitch wakes it is given one
  that nobody holds, so its id can no longer be joined by anyone (`bad-key`; its client,
  if it is a revision 2 one, takes a new member id as on any `bad-key`). A socket that a
  revision 1 join opened (its attachment says no revision) is sent `error update` and
  closed with code 4003, reason `update`, when the object wakes; its member is away. A
  pitch nobody is on is wiped 30 days after its last change, so these go on their own.
- **A member id of its own on each pitch.** A revision 2 client should not use one id on
  every pitch: then a member id read on one pitch names the same device on the next, and
  someone could join a pitch under that id before its owner does (the owner, refused
  `bad-key`, would have to pick another). The web takes a new random id for each pitch
  whose code is 12 characters or longer (made since revision 2, so never joined under
  the device's id) and the device's id for a shorter one (it may have joined it before
  revision 2). On `bad-key` for its own kept id (the pitch was wiped and the code used
  again, or someone took the id first) it takes a new id, once, and joins again on the
  same socket.
- **The relayed sender is the member.** Every `act` and `cast` carries `m`, the member
  id of the socket it came on. With keys that is a member the pitch has authenticated,
  so the engine's `applyFrom` (engine 1.5) may take it as `from`.

### The pitch's rules

Four rules close the other attacks of the security review:

1. While a match runs (started and not over), only the host may `set` the lobby document
   (section 5 `set`).
2. Only a player of the running match, or the host, may `act` (section 5 `act`).
3. The host may `kick` a member (section 5 `kick`), which closes it and refuses it for
   the pitch's life.
4. An observer who is not yet a member watches only while a player is connected ("Who may
   watch", below).

### Who may watch

An observer's join to a code nobody has used is refused `no-pitch` ("Nobody is on this
pitch."), and since revision 2 so is an observer's join to a live pitch on which no player
is connected, with the very same frame: an observer cannot tell a code nobody has used from
a pitch nobody is playing. An observer who is already a member of the pitch (it joined
before, as after a deploy that drops every socket) is let back whoever is on. The object
counts a connection to a pitch with no player connected against the new-pitches limit
(section 9), as it counts one to a code nobody has used, so the 429 there tells them apart
no better.

What is left of the oracle, and why: a code is the only thing that lets anyone in, so a
code that is being played must answer a watcher; an observer probe still learns that a
code is being played right now, and a player's join still makes a pitch where there was
none (costing one of the 30 new pitches a minute an address may make). That is closed by
the codes themselves: at 12 characters a probe at the 120 connections a minute an address
may open finds one of a thousand live pitches once in about twelve million years (at
the iPhone's 10 characters, about 13 000 years). The trade-off is
the watcher who arrives while every player is away (between matches, a lost connection):
it is told what it would be told at an unused code, which the web and the iPhone app
already show as "No game here" (the web first offers a kept match from the api); it can
try again when a player is back. The object's first load of a pitch it has never held is
slower than a warm one, which cannot be hidden.

## 3b. Player cards (revision 3)

Accounts are optional (Jamie, 2026-12-08). A signed-in player has a card: a generated
name, one of the nine kings, a city. Everyone on a pitch with them sees the name, the
king and the country; the pitch learns the account only to name it to the api, never to
another player.

- **The card is the api's.** A signed-in client asks the api for one
  (`POST /api/account/card-token`, backend/api/API.md "The card token") and gets a token
  good for an hour: `tw1.<payload>.<mac>`, the payload the card's JSON
  `{ v: 1, acct, name, king, country, city: { name, region }, iat, exp }` (times in
  seconds; since 2.1.2 a card without a city has neither `country` nor `city`, and a
  member view's `card` then has no `country`) in base64url, the mac HMAC-SHA256 of `tw1.<payload>` under the card key, in
  base64url (`card.mjs`). The card key is the pitches stack's `throwing-wood/card-key`,
  the Worker's `CARD_KEY` (`deploy.sh` reads it as it reads `PUSH_SECRET`). The client
  treats the token as opaque, keeps it in memory, and asks for a new one when it has
  under five minutes left.
- **Shown on join.** `{ "t": "join", ..., "rev": 3, "card": "<token>" }`. The pitch
  checks it as it checks a key: the mac in constant time, `exp` after now and `iat` not
  more than 5 minutes ahead, the fields' shapes, and the name: a generated player name
  (section 6a), or (Throwing Wood 3.0) a typed name in its outline (section 6b); a default
  such as "Player 1" passes as neither. Every
  join sets the member's card again: a join with no card (a guest, a revision 2 join,
  whose `card` is never read) leaves the member with none.
- **A card that does not pass never refuses the join.** The member joins as a guest, and
  its `joined` says why: `card: { taken: false, why, message }`, `why` one of `expired`
  (ask for a new card and join again), `invalid` (not a card, or not signed with this
  pitch server's key), `name` (the name is neither generated nor a typed name's outline) and `off` (this pitch
  server has no card key). A card taken is `card: { taken: true }`. A join without a
  card gets no `card` field.
- **The king is the avatar** (2.1.2): a card's `king` is one of the 28 avatar ids
  (`<scene>-<piece>` with an optional `-b`, such as `neon-kubb-b`; the api holds it to
  `public/art/manifest.json`), or a scene id alone from a card saved before the avatars
  (that scene's king). The pitch checks only its shape; the mac proves the api chose it.
- **What others see.** To a revision 3 connection a member view carries
  `card: { name, king, country, signedIn: true }` when that member has a card (in
  `joined`, `state` and `member`). A revision 2 connection is never sent `card`: its
  frames are byte for byte what a pitch without cards sends it (one frame each, the same
  `s`). The account id (`acct`) is in no frame, no log line, the open games list nor the
  `/dev` view, nor is the city but in a revision 3 member view while `CARD_CITY` is on
  (below): the pitch keeps the card in its `members` record, like a key.
  A signed-in client sets its `me.name` to its card's name, so a revision 2 member sees
  the same name; the pitch does not write `me` itself. A typed name is the exception
  (section 6b): a revision 2 member never sees one.
- **The city** (2026-12-09, Throwing Wood 2.1.2; Jamie: showing a player's city is
  fine). While the Worker's `CARD_CITY` is exactly `"on"` (`off` on the deployed Workers
  until the web shows it), a revision 3 member view's `card` also carries the card's
  `city`, `{ name, region }` (`region` may be `""`), beside `country`, when the card has
  one: `card: { name, king, country, city: { name, region }, signedIn: true }`. It is
  additive: a client that does not read it is unchanged. A revision 2 connection never
  sees it (its frames stay byte for byte as above, the switch on or off).
- **Named to the api.** The `start` push carries `accounts`, each seat's account as the
  cards stood at the start, side by side in the order of the document's match header
  (`doc.match.players`): `{ "A": ["<acct>"], "B": [null, null] }` (null for a guest or a
  computer seat). The `keep` push carries the same. They are the start's: a card that
  changes or goes during the match changes nothing. Left out when no seat has an
  account (or the header names nobody), so a match of guests pushes exactly what it
  always did. `act` pushes carry none.
- One account may hold a card on two members of one pitch (two devices, both connected);
  the pitch does not stop it. Badges count a match once an account.
- **Your other device** (3.0). A player joining with a card whose account already has a
  player member here that is away (the browser or iPad it played on before) takes that
  member's place: the away member goes as one that gave up its place (`retired`, its key
  kept; the others get `left`), and if it was the host, or the host it passed from, the
  arriving member is host. A member seated in a running match is never taken. Logged
  `own-away`.
- **Badges on the card.** A card token may carry `adorn` (0 to 3) and `b`
  (`{ "<badge id>": [count, level] }`, at most 40; backend/api/API.md "The card token");
  a token is at most 1600 characters. A revision 3 member view's `card` then adds `adorn`
  and `badges`. A revision 2 connection sees neither.
- **Pitches on the card** (Throwing Wood 3.0). A card token may carry `p`, the names of
  up to three pitches the player plays on most (Open and Open, nearby pitches only;
  backend/api/API.md "The card token"). Each is as the api shows that pitch (from server 31;
  Jamie, 2026-12-10: a pitch goes by the name given to it or its tag): a typed name in
  the typed outline, its tag, or on an older card a pitch name the game makes; one that
  is none of these, or is shaped like a pitch code, is left off, and the card stands. A
  revision 3 member view's `card` then adds `pitches`. No code is ever on a card.
- **The player's tag on the card** (Throwing Wood 3.0, engine 3.0.2). A card token may
  carry `t`, the account's tag in its one form, `#` and 8 of `23456789ABCDEFGHJKMNPQRSTVWXYZ`
  (backend/api/API.md "Tags"); one in any other form is left off, and the card stands. A
  revision 3 member view's `card` then adds `tag`. The document never carries a player's
  tag.
- **The emotes on the card** (server 36, Throwing Wood 3.0). A card token may carry `e`,
  the emotes its player owns, as a bit set in base64url over each emote's catalog number
  `n` (`public/art/emotes/catalog.json`): emote `n` is bit `(n - 1) & 7`, least
  significant first, of byte `(n - 1) >> 3`; at most 64 bytes, `""` for none. The free
  eight need no bit. `card.mjs` makes and reads it (`emoteBits`, `ownsEmote`). An `e`
  that is not this shape is left off and the card stands; the member then owns only the
  free eight. `e` is never shown in a member view: the pitch reads it for `emote` alone
  (section 5).
- **The build on the card** (server 37). A card token may carry `ch: "testflight"`: the
  api made it for a call from a TestFlight app (backend/api/API.md "The card token").
  Any other value is left off and the card stands. `ch` is never shown in a member view
  or any frame: the pitch reads it at a match's start for the `keep` push's `beta` alone.
- **What a kept match tells the api for badges.** The `keep` push adds `host` (the
  starter's account, when signed in), `series` (`{ of, games }`, when the match is one of
  a series) and `seats`: per side, each seat's commitment to its member key,
  `sha256hex(sha256hex("throwing-wood seat <code> <n> <member key>"))`, null for a
  computer seat or a member with no key (backend/api/API.md "Claiming a match"). The
  member ids themselves never leave the pitch. Left out when no seat has a key.

## 4. The host

The first player on the pitch is its host. The host starts matches and keeps the open
listing; the clients' own rules give it the computer and absent players' turns.

- When the host's connection goes, the host is kept for `hostGraceMs` (15 s). If it is
  back by then, nothing changes.
- After that, the host passes to the earliest-joined connected player, and everyone
  gets `host`. With no player connected it waits, and passes to the next player who
  connects.
- **While a match runs** (started, its last action not yet `over`) the host passes only
  to a player of that match: the earliest-joined connected member the lobby document's
  match header names (`doc.match.players`, section 5 `act`). A member who plays no side
  (a stranger from the open games list, a watcher's phone) never takes it then: with no
  player of the match connected the match waits, its host away, and the host passes as
  above once one is back or the match is over (or, 10 minutes on, the pitch ends it:
  section 4a). A header that names nobody leaves every
  player eligible, as before.
- **The host it passed from hosts again.** A host that went away without `leave` (an
  Apple TV that sleeps, a phone in the background) and whose host passed on is the
  pitch's `hostHome`: when it joins again with its key it is host again at once, and
  everyone learns it from the `member` frame of its join (which carries `host`) or a
  `host` frame. Only the first such host is remembered, through any number of hands. A
  host that inherited it this way cannot `kick` that member (section 5 `kick`), and its
  id keeps its key whatever comes and goes (section 3a). A `hostHome` that sends `leave`
  is forgotten.
- A host who sends `leave` passes it at once (`left` carries the new host, or `null`
  when no player is on).
- Observers are never host. The pitch decides all this itself: there is no `claim`,
  and an observer never needs to leave and join again.

`member` and `left` frames carry `host`, so a client always knows it.

## 4a. A pitch that lasts

A pitch's link is meant to be kept: shared once in a group's chat and played over days
and weeks, any number of games, whoever is around (the owner, 2026-12-08: "30 days, 1
hour, 10 minutes"). Three rules make that work with the clients as they are:

- **Kept 30 days.** A pitch nobody is on is wiped 30 days after its last change
  (`idleMs`; it was 48 hours), still never while a push is pending. A code used after
  that is a new pitch, as before; the api keeps each game's replay a year.
- **A fresh lobby after an hour.** A player whose join finds no player on the pitch,
  and none on for an hour (`freshGapMs`, from the moment the last player's socket went:
  the `pitch` record's `playerGone`), and no match running, gets the lobby as the group
  comes back to it. Before its `joined`, the pitch writes the document once: the
  engine's `backToLobby` with no winner (the last match's winner card goes, `started`
  false, `match` null) and its `pruneTeams` with the members connected now and the
  joiner (last time's people off the teams; computer seats stay; a change of team
  clears a series' games, its length stays), and a pending `again` (a PLAY AGAIN nobody
  stayed for) dropped. Options, team names, computers, the access and `n` are kept. It
  is a new version by nobody (`by: null`), in the joiner's `joined` and as a `doc` frame
  to anyone else on (an observer who is a member). Members, keys and the host it passed
  from are kept: whoever comes back is themselves and picks a side again. An observer's
  join never does this, nor any join while a player is on.
- **A stuck match ends after 10 minutes.** A running match none of whose people (the
  match header's members; every player member when it names none) has been connected for
  10 minutes (`abandonMs`, from the latest of the match's start, its last action and
  each of them going away, a `leave` too: the `pitch` record's `matchLeft`) is ended by the pitch: it takes no more actions (`over`; an
  `act` for it is refused `why: "over"`), pushes no `keep` (it never finished; its
  actions were recorded as they came), and the document goes back to the lobby as
  above, with the members connected now. Its `doc` frame takes every client to the
  lobby (the web's `onDoc`, the iPhone app's `toLobby`, on a document not started), and
  a member who comes back later is given that lobby. With no match running the host
  passes as between matches, so whoever is on can start the next one (`n` goes on). The
  alarm wakes the pitch for it; a join checks it too. A host who plays no side (an Apple
  TV) does not hold such a match open.

The document is the clients', written through the engine's reducers; this is the one
write the pitch makes itself, and it knows only these fields of it (`teams`, `started`,
`match`, `again`, `series.games`). `tests/net/fresh-lobby.test.mjs` holds it to the
engine's own reducers on documents they made. (A house pitch's lobby, section 4b, is the
pitch's other write.)

## 4b. House pitches

Three houses, one each at Beginner, Club and Pro, always open with bots ready, so
there is always someone to play (the plan's "House pitches", Jamie, 2026-12-08). They
are **dark until release day**: only while the Worker's `HOUSE_PITCHES` is exactly `"on"`
(`off` on both deployed Workers and in `wrangler.jsonc`) is a house code a house pitch
(the core's option `house`, its level). Off, the three codes are pitches like any other,
exactly as they always were.

| Level      | Code           |
| ---------- | -------------- |
| `beginner` | `kubbhaus2beg` |
| `club`     | `kubbhaus2cub` |
| `pro`      | `kubbhaus2ace` |

The codes are fixed in `src/house.mjs` (`HOUSE_CODES_LOCAL` overrides them for
`wrangler dev` and the tests only) and are 12 characters, so every client takes a member
id of its own there (section 3a), never the device's. Each is the first of its house's
copies (below, "Nobody waits"). A client finds the one to open in GET /open's `house`
(section 5 "open"). Their names are the engine's (`pitch.houseNames`, engine
2.1): the pitch keeps a `name` field for them, null until the clients carry it.

- **The pitch makes the lobby.** A player's join to a house pitch with no match running
  finds the house's lobby (in its `joined`, a `doc` to anyone else on, by nobody: `by:
null`), written when the document is not one already: on the first use, or once on a
  code played before the switch went on (its teams and options kept). The lobby is the
  engine's own (its `lobbyOf` of nothing) with the bots at the house's level
  (`settings.computer`: an empty side is the computer's at that level, which every
  client since engine 0.17 plays), the throw to go on, `open: true`, and the mark
  `house: { level, name: null }`, a top-level key every engine keeps through every write
  (its `lobbyOf`; `tests/net/house-lobby.test.mjs`). The clients keep their own rule for
  a new pitch (they write their kept options only into a document at version 0), so they
  leave it as it is.

  ```json
  {
    "v": 1,
    "teams": { "A": [], "B": [] },
    "options": {},
    "settings": { "computer": "club", "togo": "on" },
    "open": true,
    "started": false,
    "n": 0,
    "match": null,
    "house": { "level": "club", "name": null }
  }
  ```

- **It stays at its level, open.** A `set` or `start` whose document drops the mark or
  changes its level, sets `settings.computer` or a computer seat (`computers[id].level`)
  to another level (Kid included), or makes the pitch invite only is refused
  `{ "t": "error", "code": "house", "re", "id" }`, and nothing is written. Every client
  takes an error to a lobby write as a write that did not land (the 2.0 iPhone's update
  throws, the web says "The pitch did not take that. Try again."). A side, the scene, a
  computer seat at the house's level and everything else are written as on any pitch.
  People first: a person takes a side, and the computer plays a side nobody has taken;
  a client from 2.1 may add seats at the level to even the teams at START (each seat's
  name and king are the engine's `names.bot`, drawn from the code and the match number).
- **Kept for good.** A house pitch is never idle-wiped (section 4a's 30 days), and the
  pitch sets no alarm for it. A match left stuck still ends after 10 minutes, and a
  fresh lobby after an hour keeps the house's fields.
- **The bots' throws** are the host's client's, on every pitch (the engine's
  `seats.controlFor`: `cpu` only for the host; docs/MULTIPLAYER.md "Computer seats").
  So handing them over is handing over the host, which the pitch already does (section
  4): at once when the host sends `leave`, 15 s after its socket goes, and while a match
  runs only to a player of that match. The client given the host takes the bots over by
  itself: the web's `refreshSeat`, and the App Store's iPhone app (2.0) likewise, whose
  `PitchController.refreshSeat` sees `control.cpu` turn true, restores the engine from its
  current snapshot when the need is the computer's and sets the control, after which its
  frame loop releases the computer's throw as a host-owned action (the pitch takes it:
  section 5 `act`, the host stands in while a side is the computer's). Nothing in this is
  new on the wire, so it is safe for every revision 2 client, on any pitch. Two rules are
  a house pitch's own, because its members are strangers who come and go:
  - **No host comes back.** The host it passed from (`hostHome`, section 4) is not kept:
    someone who wandered off does not take the host and the bots back from whoever has
    them now.
  - **A match its people left ends at once.** A running match none of whose people (the
    match header's members) is still a member (each sent `leave` or gave up their
    place) ends as a stuck match does (section 4a; logged `abandoned`), without
    the 10 minutes, so whoever waits in the lobby can play. A person who only dropped
    holds the match its 10 minutes, as anywhere.
- **Nobody is taken off.** People play together there and the bots fill the empty
  seats, but whoever holds the host does not choose who plays (Jamie, 2026-12-08):
  every `kick` on a house pitch, whatever it names, is refused
  `{ "t": "error", "code": "house", "re": "kick" }` and nothing changes (no `left`, and
  the pitch's `kicked` and `kickedPlaces` stay empty). A 2.0 host that sends one is
  shown an error to a frame the pitch never answers otherwise, and the member stays.
- **Open, as an open pitch is.** A place has at most 8 members there (section 3), and the
  core's `unknownPitch: "refuse"` does not shut it.
- **Listed for Playing now** while anyone is on it, whether a host has sent `open` or
  not (section 5 "open"). A 2.0 host, which sends `open` for an open document, also
  lists it in `games` within the day it was made, as any open game.

### Nobody waits

A house pitch stays shared, and nobody waits to play on one (Jamie, 2026-12-08). Each
house is a bounded set of copies, all with the house's rules and level: copy 1 is the
fixed code, copy k (2 to 50) the fixed code and two characters more, k written in the
codes' 31 characters (`src/house.mjs` `houseCopy`: the Beginner house's copy 2 is
`kubbhaus2beg24`, copy 3 `kubbhaus2beg25`). A copy is a house pitch in everything above:
kept for good (a copy nobody has used is no object at all, so the 150 cost nothing until
played), its lobby made at the first player's join. The Worker's `HOUSE_COPIES` (1 to 50) may set fewer, for the tests.

- **GET /open points at the copy to open.** Each `house` entry (section 5 "open") names
  the copy a newcomer should open, and its counts are that copy's: the first whose lobby
  has people waiting and a seat free (`players` under its `seats`), else the first nobody
  plays on (nobody on, or watchers only), else, every copy busy, the last.
- **A busy copy sends a newcomer on.** The list is up to 5 s old, so a match may start
  between it and the join. A revision 3 `join` as a player to a house copy that would
  make it wait is answered, to that socket only and unstamped,

  ```json
  { "t": "house", "go": "kubbhaus2cub25", "why": "playing" }
  ```

  and joins nothing: no member is made and the socket stays open and unjoined. `go` is
  the next copy of the same house; `why` is `playing` (a match runs there that is not
  theirs: the joiner is not one of the match header's people) or `full` (every player's
  place is held by someone connected; otherwise a place is given up as on any pitch,
  section 3). The client closes the socket and opens `go`, which may send it on again;
  the copies are tried in order, and the last one sends nobody on: there a join waits in
  the lobby, or is refused `full`, as on any pitch. A member of the running match comes
  back to it as ever, and an observer's join is never sent on: anyone may still watch a
  match under way. A 2.1 client joins `go` as it joined the first, with the same name,
  and shows nothing for the move.

- **Revision 2 is unchanged.** A revision 2 join is never sent on (it knows no `house`
  frame): it joins and waits as before. The 2.0 apps do not read GET /open's `house`, but
  they can still reach a house code, by a link someone shares or, when a 2.0 host has
  sent `open` there, from `games`; so a busy copy answers them as any pitch does.

## 4c. The PIN (revision 3)

An optional PIN on a pitch, like a meeting passcode: a lock, not a way in (2026-12-09,
Throwing Wood 2.1.2, the plan's "The PIN"). The long code and the links stay as they
are; a PIN keeps a link that has gone further than meant from letting anyone new in.
**Dark until the web uses it**: only while the Worker's `PITCH_PIN` is exactly `"on"`
(`off` on the deployed Workers and in `wrangler.jsonc`; the core's option `pin`). Off,
nothing below happens, and a PIN set while it was on is kept but asks nothing.

- **The host sets it.** `{ "t": "pin", "pin": "4071" }` (exactly four digits) or
  `{ "t": "pin", "pin": null }` to clear it. The host only (`not-host`; an observer gets
  `observer`), from a connection whose join said `rev: 3`; from a revision 2 connection,
  or with the switch off, it is the unknown message it always was (`bad-message`). Any
  other `pin` is `bad-message`. Never on a house pitch: refused `house`.
- **Only a hash is kept.** The pitch keeps a salted SHA-256 of the digits (a new salt at
  every change) in its `pitch` record, never the digits, and says them to nobody.
- **Who shows the digits** (the coordinator's call, 2026-12-09; every client the same).
  Only the device that set the PIN shows the digits (the Apple TV under its QR code,
  with SHOW PIN and HIDE PIN), from memory, for the life of that pitch in that app: a
  client stores no digits anywhere (no Keychain, no localStorage). Every other device,
  and the one that set it once it has restarted, shows "This pitch has a PIN. Ask the
  host." whenever `pin: true` says there is one; the TV included when a phone set it.
- **Who is told.** Every revision 3 connection (the setter too) gets
  `{ "t": "pin", "pin": true | false, "by": "<host>", "ts" }`, unstamped: it does not
  move `s`, and a revision 2 connection is never sent it. A revision 3 `joined` and
  `state` carry `pin: true` while the pitch has one (no field when it has none).
- **A new member carries it.** Every join that would make a new member, as player or
  observer, carries `pin`: `{ "t": "join", ..., "rev": 3, "pin": "4071" }`. Missing, it
  is refused `{ "t": "error", "code": "pin", "why": "needed", "message", "pitch" }`;
  wrong (or not four digits), `why: "wrong"`. Either way no member is made and nobody is
  told. `pitch` (on every `pin` refusal, `wait` too) is what the welcome card shows
  before the PIN, `{ "name", "scene", "host" }`: the document's `pitchName` when it is
  a name the game makes or a 3.0 pitch's record's (typed or not), else null; its scene
  (`settings.scene`, one of the nine, else `"day"`); the host's generated name, or their
  card's typed name on a 3.0 pitch (section 6b), else null. Nothing in it is more than the link's
  own preview shows. A
  member already on the pitch (its key, section 3a) is never asked, from any device or
  revision, and a change of PIN takes no one off. A member who left (`leave`, or gave up
  its place) is new again and is asked.
- **Five wrong tries wait.** Five wrong PINs from one place (the address, section 3; the
  connection where no address is known) and every join from there to this pitch is
  refused `why: "wait"` with `retry`, the ms left, for ten minutes, the right PIN too.
  A join with no PIN at all is not a try; the right PIN clears the count. The tries are
  kept in the `pitch` record (at most 64 places, the oldest forgotten first), so a sleep
  does not refill them, and are never in a frame, a push or a log line.
- **Revision 2 cannot ask.** A revision 2 join that would make a new member on a pitch
  with a PIN is refused `{ "t": "error", "code": "update", "rev": 3, "message" }`: the
  2.0 apps show "Update to play online" and stop. A revision 2 member already on the
  pitch comes and goes as before, and its frames are byte for byte what they were.
- **On the open games list.** A pitch with a PIN is still listed, with `pin: true` on
  its entry (section 5 "open"), so a client can show a lock and ask for the PIN first.

## 4d. The pitch record (Throwing Wood 3.0)

A 3.0 pitch is made before anyone joins it: the api's `POST pitches` keeps its record,
`pitch#<code>` (backend/api/API.md "The pitch record"), and answers the code. The pitch
reads that record and holds to it. Revision 3 grows; there is no revision 4, and a pitch
the api never made (a 2.0 app's, a link made before 3.0) is the 30-day room it was.

- **Read when the pitch opens.** Before a connection is taken, the object asks the api
  for the record by a signed push read (topic `record`, below "Pushes"), at most once in
  30 s and never while a player is on (unless a player asks, with `record`: section 5,
  server 32), and hands the answer to the core as a `record`
  event: `{ name, scene, open, fixed, quick, tag, opened, faded, pin }` (`tag` the
  pitch's, in the one form; a Quick Pitch's too from server 31). `fixed` is a pitch
  made by 3.0 (`POST pitches`); a place from before 3.0 has a record too, but only
  `faded` is held to. A successful null answer confirms a legacy room. On an error or timeout
  (3 s), the pitch uses the last confirmed answer. Without one the socket upgrade
  returns 503 with Retry-After and the next read is allowed after 3 s. House pitches
  and local development without a record service skip the read. The record is kept in the `pitch` record, so a sleep needs no new read.
- **The pitch writes its lobby.** The first player's join to a fixed pitch whose lobby
  is not written yet writes it, as the pitch's own write (`by: null`, section 4a), from
  the record: `settings.scene`, `open`, `pitchName` and, when the record has one,
  `pitchTag` (engine 3.0.2: what its `setPitch` writes once), the fields of the engine's
  `lobby.PITCH_FIELDS`. A lobby written before tags takes `pitchTag` at the next join. The pitch writes nothing else: the scene's surface, set and wind
  are the clients' (`setPitch`, the engine's CLIENTS.md). A lobby already written keeps
  its `open`; a scene or name that differs from the record is put back at the next join,
  and a pitch whose record has no name (made unnamed: it goes by its tag) has any
  `pitchName` taken out (server 31).
- **The owner may change the scene (server 32).** The pitch's owner changes its record's
  scene through the api (`PUT pitch/<code>/scene`, backend/api/API.md "The pitch
  record"; Jamie, 2026-12-11: "the owner of a pitch should be able to change its
  scene."). Its name, mode and PIN stay as made. The pitch takes the new scene when it
  next reads the record: at once when a player on it sends `record` (section 5; the
  owner's client does, after its change), when a match on it is over (its last action,
  or abandoned: so a change made from the pitch's card reaches the next game while
  others are on; from the same budget as `record`), else when it next opens with nobody
  on. Once
  it has read it, whenever no match runs and a player is on, a lobby whose
  `settings.scene` differs from the record's gets the record's, as the pitch's own write
  (`by: null`, a `doc` frame to everyone; nothing else in the document changes). A match
  being played keeps the scene it started on; the lobby takes the new one as soon as
  that match is over (its last action), so the next game is on it. A client sets
  nothing for it: it shows the scene the document has, as for any `doc`.
- **The scene and the name stay.** A `set` or `start` on a fixed pitch whose document
  changes the scene or the name (from server 31, a record with no name holds the
  document to none, though a name the game makes is still taken for the 3.0 iPhone
  builds that spun one, and taken out at the next join), or drops or changes a `pitchTag` the document holds, is
  refused `fixed` (its `re` and `id`), and nothing is written. A scene is a change only
  when it is neither the record's nor the one the document holds (server 32): so a write
  made while the record's new scene waits for the match to end (the document still on
  the old one) is taken, and a write carrying the new one is too. So is one that changes `open` from a revision 3 connection. A revision 2
  host's `setAccess` (the 2.0 apps' Invite only and Open) is still taken (the engine's
  CLIENTS.md 3.0.0), and changes only the document, never the record; a later write that
  keeps the document's `open` is taken from anyone.
- **The PIN is the record's.** A fixed pitch made with a PIN has its salted hash from
  the record (the api keeps the digits for the owner; the pitch never sees them), and
  section 4c's rules hold, the first join too: the maker's own client carries the PIN
  like anyone new. A `pin` frame on a fixed pitch is refused `fixed`: a 3.0 pitch's PIN
  is set when it is made. Like all of section 4c, only while `PITCH_PIN` is on.
- **A faded pitch answers so.** A pitch whose record has faded (90 days with no game, or
  its owner pulled up stakes) takes no join. Revision 3 is refused `faded`, with
  `message` "This pitch has faded." and `pitch`, `{ "name", "scene" }`, for the card that
  says so; revision 2 is refused `no-pitch`. Members on it when it fades are not put off;
  the next read happens only once nobody is on. Its games stay (replays, history).
- **A Quick Pitch** (`quick: true`; made with no sign-in, invite only, never listed, no
  owner, place or PIN) ends 24 hours after the last person leaves (`quickIdleMs`, not
  section 4a's 30 days), and its kept games stay. The api marks the record `opened` when
  the pitch is made (its `open` push); once wiped, the pitch finds it fresh with an
  `opened` record and answers `faded`.
- **The record waives `unknownPitch: "refuse"`**: a code the api made opens without
  `create`.
- **The game's options are the host's**, on every pitch, record or none, match or no
  match: a `set` or `start` from a player who is not host that changes a game option
  (`options`, the settings other than the pitch's own fields, the bot seats' levels and
  names, which side a bot sits on, the series' length) is refused `not-host`. Only keys
  both documents hold are compared, so an older engine that drops a key it does not know
  is not refused. Taking one's own seat, changing teams and a team's name stay anyone's.
- **A write on an older version** is answered `no` with the document before either
  check (`fixed`, `not-host` for an option), so the client retries it on the new one,
  as before.

## 5. Client to pitch

`id`, where a message has one, is the client's own: a string of 1 to 64 of
`A-Z a-z 0-9 _ -` (or, outside `act`, a safe integer). It comes back on the answer.

### join

```json
{
  "t": "join",
  "member": "<id>",
  "role": "player",
  "me": { "name": "Mighty Maple" },
  "v": 3,
  "n": 2,
  "seq": 41,
  "create": true,
  "rev": 2,
  "key": "<the member's key, when this client holds one>",
  "c": "web"
}
```

- `rev`: the revision this client speaks, an integer, and it must be 2 or more (a
  revision above the pitch's, 3, is taken as 3; `joined.rev` says which). Absent, null
  or 1 is refused `update` (section 3a).
- `card`: revision 3 only, a signed-in player's card (section 3b). Never read on a
  revision 2 join.
- `pin`: revision 3, the pitch's PIN, four digits as a string (section 4c). Read only
  when the join would make a new member and the pitch has a PIN.
- `emotes`: revision 3, exactly `1` when this client shows emotes (server 36, section 5
  "emote"); only then is the connection sent `emote` frames. Every join sets it again.
- `key`: the key the pitch gave this member on its first join (section 3a). Left out on
  that first join; a member is joined only with it.
- `c`: server 39, the app this member plays from, a client tag as an action's (`web`,
  `ios`, `android`, `tvos`, `visionos`). Kept with the member for the counts of the
  `start` and `keep` pushes (section 10 "Pushes", `apps` and `watching`) and nothing
  else: never in a frame. Every join sets it again; a value that is not a tag is
  dropped, never refused, and a join without one leaves the member with none.
- `role`: `player` (the default) or `observer`.
- `me`: merged into the member's fields (a `null` value removes a field). A `name` that
  fails the names check is dropped, never refused (section 6a).
- `v`: the lobby document version this client holds; when it is the current one the
  answer leaves the document out.
- `n`, `seq`: the match and the last action this client holds, to resume (section 7).
- `create`: only read when the pitch option `unknownPitch` is `refuse`: a join to a code
  nobody has used is refused `no-pitch` unless it says `create: true`.

An observer's join to a pitch nobody has used, or (not yet a member) to one on which no
player is connected, is refused `no-pitch`, and leaves nothing behind (section 3a, "Who may
watch"). A member the host took off is refused `replaced` with `why: "kicked"`; a member
joined without its key, `bad-key`; a join without `rev: 2`, `update`. A connection
joins a few times at most (`joinBurst` 4, then one in 10 s; section 9): past that a join
is answered `error rate` (`re: "join"`). Honest clients join once a socket, twice after
`bad-key`. Answered
`joined`; the others get `member`. A client given the whole match (`match.full`) gets the
match's log right after it (section 7a).

### me

`{ "t": "me", "me": { "level": "club" } }`: merged as in join, the name checked as in
join. Everyone (the sender too) gets `member`, with the member as the pitch keeps it.
Past `meRate` (2 a second, a burst of 4, per connection; section 9) the fields are still
merged and kept at once, but the `member` frame waits until one is due and then goes
once, with the fields as they are by then: a burst of `me` reaches the others as one
frame, a moment late, and is never refused or lost.

### set: a lobby write

```json
{ "t": "set", "id": "w7", "base": 3, "doc": { "teams": {}, "options": {} } }
```

Compare-and-set: written as version `base + 1` only when the pitch's version is `base`.
At most `setRate` writes a second from one connection (4, a burst of 12; section 9): past
it a `set` is answered `error rate` (`re: "set"`, its `id`) and nothing is written, as a
write refused.
A document whose `teamNames`, `computers` (a computer seat's `name`, engine 0.17) or
`match.players` holds a name that fails the names check is refused `bad-name` (section
6a).
Answered `ok` (`re: "set"`) with the others getting `doc`, or `no` with the current
document. The document is the lobby only: never the match's snapshot or log. At most
64 KB as JSON. Players only.

While a match runs (one has started and its last action has not come with `over`), only
the host may write: another player's `set` is answered `error not-host` (`re: "set"`, its
`id`), as a write refused, and nothing is written or relayed. At any time, a write from a
player who is not host that changes a game option is refused the same way (section 4d),
and a write that changes a 3.0 pitch's scene or name is refused `fixed`. Every client already takes it
so: the web's write fails and says "The pitch did not take that. Try again." (since
revision 2's web, "Only the host changes the pitch during a match."), the iPhone app's
`update` throws. Between matches every player writes, as before. No honest client writes
the lobby mid-match from another seat (the web and the iPhone app write their own seat
and the host's settings only in the lobby).

### start: a lobby write that starts the next match

```json
{
  "t": "start",
  "id": "go",
  "base": 4,
  "doc": { "started": true },
  "n": 3,
  "h": "<hash at the start>",
  "snap": "<the engine's first snapshot>",
  "meta": { "engine": "0.13", "setup": {}, "players": {}, "cpu": null }
}
```

The host only. `n` must be the next match number (the last match's plus one; 1 on a new
pitch). `base` as for `set`. `snap` is the engine's text, carried as given and never
parsed. `meta` is opaque to the pitch (at most 16 KB): put in it what a replay needs
besides the log (the engine's `setup`, the engine version, the players). The previous
match's log is dropped. Answered `ok` (`re: "start"`); the others get `start` with the
snapshot; a stale `base` is answered `no`. A start whose document (as for `set`) or
`meta` (`players`, `setup.teams`: a team's name, or on a side of one player that player's,
and each player's) holds a name that fails the names check is refused `bad-name` (section
6a). The snapshot is opaque and not read: the clients check its names through the engine
(`names.check`, and `restore` with `names: "check"`), and do not show a match whose
snapshot holds one that fails. A start past the pitch's budget of matches (section 9) is
answered `error rate` (`re: "start"`, its `id`) and starts nothing: the web stays in the
lobby, the iPhone app says "The pitch did not take that. Try again.". A start of a Kid
match is taken like any other ("Kid matches" below).

#### Kid matches

Kid mode is gone from Throwing Wood (Jamie, 2026-12-09: "remove kid mode from throwing
wood entirely"): engine 2.1.1 has none, and no client from 2.1 offers a Kid match on a
pitch or anywhere else. The App Store's iPhone app (2.0, engine 1.13) still can, on a
pitch on 1.13, and the pitch takes it as any match: it reads nothing about Kid, refuses
nothing for it, and never will, so 2.0 keeps playing what it plays today. The web joins
such a pitch and plays it on 1.13 as ever, and offers no Kid itself (docs/MULTIPLAYER.md
"Kid matches").

### act: commit one action

```json
{
  "t": "act",
  "id": "<unique>",
  "n": 3,
  "seq": 42,
  "a": {},
  "h": "<hash after>",
  "snap": "<snapshot after>",
  "over": true,
  "c": "web"
}
```

- `id`: the action's own id, unique within the match. Resend freely after a drop.
- `n`, `seq`: the match and its next sequence (the head's plus one).
- `a`: the action, a JSON object (at most 4 KB). `h`: the hash after it (a string of at
  most 128 characters, or a number). `snap`: the snapshot after it (at most 64 KB),
  kept as the head and never relayed. Engine 1.9 can use its compact score sheet
  in a snapshot sent here. It expands to the same canonical state on the match's
  engine. The snapshot and message size limits apply to the bytes sent.
- `over`: true on the action that ends the match. The pitch then takes no more actions
  for it and reports the kept replay.
- `c`: optional client tag (`web`, `ios`, `android`), kept in the record, and counted for
  a member whose join said no `c` (section 10 "Pushes", `apps`).

Decided in this order:

1. `id` already in this match's log: answered `ok` again with its stored `seq`, `s`
   and `ts` and `dup: true`. Not stored or relayed again, whatever `seq` it claims now.
2. Refused, with `why` and the head: `no-match` (no match started), `match` (`n` is not
   the current match), `over` (the match has ended, or the pitch ended it: section 4a), `seq` (not the head plus one: two
   players acted at once and the other was first, or this client is behind), `full`
   (the match has logged `actsMax` actions, or the pitch is over its action budget:
   section 9). Every client takes any refusal alike: back to the head, then `resync`.
   A refusal is not stored and costs no budget; nor does a duplicate.
3. Stored: the others get `act` (without the snapshot) and the sender `ok`.

`why: "sender"` (above) comes before `seq`: a stranger's action is refused whatever its
`seq`.

Only the match's players and the host: when the lobby document's match header names the
match's players (`doc.match.players`: `{ A: [{ id, cpu? }], B: [...] }`, as the web and the
iPhone app write it at START; a computer seat's id has a colon and is no member's), an
`act` from a member that is neither one of them nor the current host is refused with `why:
"sender"`, after `no-match`, `match` and `over` and before `seq`. The host acts for the
computer and for players who have gone. A host that is not one of them (an Apple TV that
hosts with no team) acts only while it may stand in for someone: while some side is the
computer's (an empty side), holds a computer player (`cpu: true`, an id with a colon), or
has none of its people connected (the engine's docs/SECURITY.md: refusing a host's action
for a side whose player is connected is the server's job). Otherwise its `act` is refused
`why: "sender"` too. The pitch does not look inside an action, so it cannot tell which
side one is for: a host who plays the match is let through as any player is, and the
engine's `applyFrom` takes a host's action for either side. A header that names no players that way (a host
whose client writes none; the web and the iPhone app always write it) leaves every player
able to act. Since a non-host
cannot rewrite the lobby during the match, the list is the one START wrote (or the host
since). The pitch does not know whose turn it is (that is the engine's, in the clients:
its `applyFrom`, from engine 1.5, checks the relayed `m` against the turn), and does not
look inside an action: a resignation or a throw is the same to it. Two players acting at once: the pitch handles one message at a time, so the
first is stored and relayed, and the second is refused with the new head; the loser has
already received the winner's `act`, so both hold the same log.

### cast: aim and shouts

```json
{ "t": "cast", "d": { "t": "aim", "s": {} }, "all": true }
```

`d` is opaque. Relayed at once to every other player. Observers get a thinned feed
(section 8), unless `all` is true (a shout, the last aim before a release), which
reaches them whatever the thinning. At most 2 KB a message and 16 a second (a burst of
24); over that, casts are dropped and the sender gets one `error rate` (`re: "cast"`)
until it slows. Never persisted. Players only, but for the crowd's hollers below.

**The crowd hollers** (2026-12-09, Throwing Wood 2.1.2, the plan's "The crowd
hollers"). While the Worker's `CROWD_HOLLERS` is exactly `"on"` (`off` on the deployed
Workers until the web sends them), an observer whose join said `rev: 3` may cast a
shout, `{ "t": "cast", "d": { "t": "shout", "w": "<phrase>" } }` (or `"e": "<emoji>"`:
the pitch reads only `d.t`), and nothing else. At most one every 2 seconds a connection
(`crowdShoutMs`, not in `limits`): past it the shout is dropped and the sender gets one
`error rate` (`re: "cast"`) until it slows. It goes, as a `cast` frame like a player's
(`m` the observer's member id), to every other revision 3 connection, players and
observers, unthinned, and to no revision 2 connection: a 2.0 app never meets a holler
from a watcher, and its frames are byte for byte what they were. Any other cast from an
observer, any cast from a revision 2 observer, and every observer cast while the switch
is off is refused `observer`, as before.

### emote (revision 3, server 36)

```json
{ "t": "emote", "id": "crying-baton" }
```

Throwing Wood 3.0's emotes, which replace the hollers in the 3.0 clients (docs/EMOTES.md;
the hollers above are unchanged for the apps that send them). From a member whose card
was taken (section 3b), player or observer. Refused, with an `error` (`re: "emote"`, and
the message's `id` back when it had one shaped as an action's), for:

- an `id` that is not a string of 1 to 40 of `a-z 0-9 -`: `bad-message`;
- an `id` not in the pitch's copy of the catalog (`emotes.json`, written from
  `public/art/emotes/catalog.json` by `tools/pitch-emotes.mjs`; `npm run check` holds the
  two together): `unknown-emote`;
- a member with no card (a guest, or a card that did not pass): `no-card`;
- an emote the card's `e` does not own: `not-owned` (the catalog's free eight always
  pass, whatever `e` says);
- more than one every 2 seconds a connection (`emoteMs`): `rate`.

Each refused emote is answered (unlike a cast's `rate`, which is said once), and
refused in that order. From a revision 2 connection `emote` is an unknown message
(`bad-message`).

**The relay.** The pitch sends `{ "t": "emote", "m": "<member id>", "id": "<id>" }`,
unstamped, to every other connection whose join said `emotes: 1`, players and observers,
unthinned, and to no other: an app that did not ask never meets one, and its frames are
byte for byte what they were. The sender is not answered; it shows its own at once.

**Kept with the game.** While a match runs (started, not over), the pitch keeps each
emote it relays with the match: `{ s, d, by, seat?, id, acct }`. `s` is the `seq` of the
last stored action before it (0 before the first action), `d` the milliseconds after that
action's `ts` (or the match's start), `by` the sender's side, `"A"` or `"B"`, as the
match's seats stand (the `start` push's `accounts` order), or `"w"` for anyone not seated
(an observer, a player sitting out), `seat` the sender's place on its side (none for
`"w"`), and `acct` the sender's account. At most `emotesKept` (300) a match; past it they
are relayed and not kept. They are stored with the match (a restart loses none) and go
in the `keep` push as `emotes` (section 10 "Pushes"), beside `log`, never inside it: the
replay, the verified result and the golden hashes are untouched.

**The tally.** An emote sent while no match runs is counted in the pitch's `tally`,
`{ "<acct>": { "<id>": count } }`. The tally rides the pitch's next `keep` push, and is
cleared once that push is in the outbox. With no `keep` in time it goes as a push of its
own, topic `tally`, `tallyMs` (a minute) after its first count, or at once when a count
for a new (account, emote) would take it past `tallyCells` (256). A match that keeps no
replay (abandoned, replaced by a start while it ran, or too long to keep) adds its kept
emotes to the tally, so each is counted once. The `lobby` push is not used: it is never
retried. The tally is stored in the `pitch`'s `tally` record, so a restart loses none.

The account is in no frame, no log line and the `/dev` view: only in the `keep` and
`tally` pushes, signed, like `accounts`.

### open: the open games list

`{ "t": "open", "open": { "seats": 12, "state": "waiting" } }`, or `"open": null` to
take it off. A pitch with a PIN (section 4c) is listed as any other, its entry in
`games`, `join` and `watch` carrying `pin: true` (on that entry only: an entry without
one is exactly as before, and the 2.0 apps ignore the key). The host only. `seats` 1 to 12; `state` `waiting`, `playing` or `over`.
Not answered. The pitch counts the players and watchers itself and lists the game while
it is open, not `over`, someone is on it, a seat is free and a player could get in.
Since 2.1 `open` may carry `score`, the score so far for Playing now's games under way:
`{ "A": 3, "B": 1 }`, whole numbers 0 to 999, what the client's own scoreboard shows,
or null (`bad-message` for anything else). A client sends it again as it changes; a
client before 2.1 sends none, and a pitch server before this one ignores it.

The list itself is plain HTTPS, not the socket: `GET https://<host>/open` answers

```json
{
  "now": 1795280938959,
  "games": [
    {
      "pitch": "k7mpq2rstw",
      "made": 1795280000000,
      "age": 938959,
      "players": 3,
      "watchers": 1,
      "seats": 12,
      "state": "waiting"
    }
  ]
}
```

the newest 20 games made in the last 24 hours, newest first: counts, state and age (ms
since the pitch was made), never names or member ids. CORS lets the site's origins read
it; it may be up to 5 s old (`cache-control: public, max-age=5`). A listing the pitch
has not refreshed for 15 minutes drops off by itself, so a pitch that dies unseen leaves
the list within 15 minutes. Poll it every 30 s or so while the list is on screen.

**Playing now** (2.1, the plan's "Playing now"). Two switches add sections beside
`games`, each **off on the deployed Workers until release day**; with both off the
answer is `{ now, games }` exactly as above. `games` never changes: the same rule, the
same seven fields, so the 2.0 apps (which read `games` and ignore any other key,
`OpenGames.decode`) and today's web (`public/js/open-games.js`, the same) read it as
before. Still only games whose host made them open (a link shared in a group text never
appears), and never a name, a member id or a place.

```json
{
  "now": 1795280938959,
  "games": [],
  "house": [
    {
      "pitch": "kubbhaus2beg",
      "level": "beginner",
      "name": null,
      "players": 0,
      "watchers": 0,
      "state": "waiting",
      "scene": "day"
    },
    {
      "pitch": "kubbhaus2cub",
      "level": "club",
      "name": null,
      "players": 2,
      "watchers": 1,
      "state": "playing",
      "scene": "day"
    },
    {
      "pitch": "kubbhaus2ace",
      "level": "pro",
      "name": null,
      "players": 0,
      "watchers": 0,
      "state": "waiting",
      "scene": "day"
    }
  ],
  "join": [
    {
      "pitch": "k7mpq2rstwxy",
      "made": 1795280000000,
      "age": 938959,
      "players": 3,
      "watchers": 1,
      "seats": 11,
      "free": 8,
      "level": "club",
      "scene": "snow",
      "country": null
    }
  ],
  "watch": [
    {
      "pitch": "m3nbv8cxzqrt",
      "made": 1795279000000,
      "age": 1938959,
      "players": 2,
      "watchers": 0,
      "seats": 2,
      "free": 0,
      "level": "pro",
      "scene": "mars",
      "country": null,
      "score": { "A": 3, "B": 1 }
    }
  ]
}
```

- `house` (while `HOUSE_PITCHES` is `on`): the three houses first, always all three in
  this order, each as the copy of it a newcomer should open (section 4b "Nobody
  waits"), with how many are on that copy now (players and watchers connected; 0 when
  nobody is) and `state`, `playing` while a match runs there. `name` is null
  until the engine's house names reach the clients (section 4b).
- `join` (while `PLAYING_NOW` is `on`): open games waiting to start with a seat free
  (`games`' rule), newest 20 made in the last 24 hours, the house pitches left out.
  `free` is `seats` less `players`. `scene` (2.1.2) is the lobby document's scene, one
  of the engine's nine (`settings.scene`, else `"day"`), for Playing now's pictures; a
  `house` row carries it too. The host's city is never on this list (the coordinator's
  call, 2026-12-09): a city shows only on a card a player opens (section 3b). `level` is the bots' level there (the computer
  seats', and the computer's on an empty side when one side has people and the other
  none), `"mixed"` when they differ, null when no bot plays. `country` is the host's
  once player cards exist; null until then.
- `watch` (while `PLAYING_NOW` is `on`): open games under way (the host's `open` says
  `playing`) with a player on, whether a seat is free or not, newest 20, for watching
  as an observer (`?observe=1`, section 3a "Who may watch"), with `score` as the host
  last sent it (null when it sends none, as every client before 2.1).

With `PLAYING_NOW` on, a pitch reports an open game under way to the list even with no
seat free (`listed: false` in the list's own entry, so `games` still leaves it out);
off, it reports only what `games` lists, as before.

**Lasting pitches on the list** (server 33, 3.0 polish). A `join` or `watch` row for a
lasting pitch (section 4d: a record, not a Quick Pitch) adds `name`, its typed name or
null for a generated one, and `tag`, its `#XXXXXXXX` tag. Rows for any other pitch are
as before. `games` is unchanged. A lasting pitch with nobody's open game on it is
never on `/open`, Open or Invite only: it is reported for `GET /live` alone.

### live: every pitch someone is on (server 33, the api alone)

`GET https://<host>/live` is for the api's ranked list of pitches (`backend/api/API.md`
"The list of pitches"). No app reads it. The request carries `x-live-at`, the time in
ms, and `x-live-signature: sha256=<hex HMAC-SHA256 of "throwing-wood live <at>", key
CARD_KEY>`, with `at` within 5 minutes of the server's clock. It is signed with the card
key (server 34; server 33 took the push key) because the api's client function already
holds that key to sign cards, so it never needs the key that signs pushes. Without a
good signature, and on a Worker with no `CARD_KEY` (the `pitch` address), it answers 404. Read it from the
`throwingwood-pitches` address. It is never cached (`no-store`).

```json
{
  "now": 1795280938959,
  "pitches": [
    {
      "pitch": "k7mpq2rstwxy",
      "made": 1795280000000,
      "players": 2,
      "watchers": 1,
      "seats": 6,
      "free": 4,
      "state": "playing",
      "scene": "beach",
      "level": "club",
      "house": null,
      "listed": false,
      "pin": false,
      "score": { "A": 3, "B": 1 },
      "tag": "#K7QM3RXT",
      "name": "Acorn Commons",
      "open": true,
      "accts": ["<account id>"]
    }
  ]
}
```

Every reported pitch with a player or watcher connected, newest first: house copies,
open games and lasting pitches, Invite only ones included. `listed` is whether
`games` lists it. `tag`, `name` and `open` are a lasting pitch's (null on any other).
`accts` lists the accounts of the players connected now, at most 12 (their cards'
`acct`, section 3b); it is empty for guests and for any pitch that is not lasting.
`score` is present only when the host sent one. It never carries a member id or a place.
A lasting pitch reports itself while anyone is on it and refreshes every 5 minutes, so a
row can lag a join or a leave by up to that long. Counts change as soon as the pitch
reports. It carries no ranking: the api ranks.

### resync

`{ "t": "resync" }`: answered `state`, the whole pitch. Send it on a hash that
disagrees, a jump in `s`, or a refusal this client cannot explain. A revision 2 client
gets the match's log after it (section 7a). A connection gets at most `resyncRate`
`state` frames a second (1, a burst of 3; section 9). A resync past that is neither
refused nor dropped (every client takes no stamped frame until its `state` comes): it is
owed, and one `state`, the pitch as it is then, goes as soon as one is due, however many
resyncs came meanwhile.

### kick: take a member off (revision 2)

`{ "t": "kick", "member": "<id>" }`. Never on a house pitch: refused `house` there
whatever it says (section 4b). The host only (`not-host`; an observer gets
`observer`). The member must be on the pitch and not the host itself (`bad-member`: a
host who wants out sends `leave`), nor the host this host took over from while it was
away (`bad-member`: it hosts again when it is back, section 4). Not answered. The member is gone as after `leave`
(everyone gets `left` with `kicked: true`), its socket gets `error replaced` with `why:
"kicked"` and is closed with code 4001, reason `kicked`, and every later join with that
member id, with or without its key, is refused `replaced` with
`why: "kicked"`, for the pitch's life (the pitch's `kicked` list, at most 64; past it the
oldest is forgotten). A member is its key's holder, so the refusal is of that identity.
Since version 11 the kick binds the member's place too (section 3, "From one place"),
when that place is not the host's own (nor the place of the host it passed from while
that host was away, section 4's `hostHome`, with the host-inheritance change of version
11): a new member id from there is refused the same
way (`replaced`, `why: "kicked"`) for the pitch's life (`kickedPlaces`, at most 64), while
members already on the pitch from there stay and may come back. So someone from
elsewhere who is taken off cannot come straight back under a new member id; a person on
another network still can, and the host can take them off again. Taking off a guest in
the host's own house binds that member id only, as before: the other guests, and one
who arrives later from the same address, still join. A different house behind one
address that has someone taken off can bring no new member from there onto that pitch;
its members already on stay.

`replaced` and 4001 end a client's place, so it does not reconnect in a loop. The client
reads `why` and says it was taken off (the web: "Taken off this pitch", "The host took
you off this pitch.").

### record: read the pitch record again (revision 3, server 32)

`{ "t": "record" }`: the pitch asks the api for its record again now (section 4d), even
with players on. The owner's client sends it after changing the pitch's scene (backend/api/API.md
"The pitch record"); any player may. Not answered: when the record's scene differs, the
lobby's new scene comes as a `doc` (by `null`) once no match runs. A house pitch, or a
pitch the api has no record for, reads and changes nothing. An observer is refused
`observer`; past the pitch's budget (`recordReadsPerHour` 30, a burst of 5, the whole
pitch) `error rate`. A revision 2 connection, and a pitch server before 32, answer it
`bad-message` (an unknown `t`), which a client may ignore: the change then comes when
the pitch next opens with nobody on.

### leave

`{ "t": "leave" }`: off the pitch for good (the member is forgotten; joining again later
makes a new member, last in line). Answered `bye`; the others get `left`. Close the
socket after it. Closing without `leave` keeps the member, marked away.

## 6. Pitch to client

| `t`       | To                                          | Fields                                                                                                |
| --------- | ------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `joined`  | the joiner                                  | `pitch, you, role, host, s, ts, members, limits, v, by, doc?, match, rev, key, card?`                 |
| `state`   | the asker (`resync`)                        | `s, ts, host, members, v, by, doc, match` (always full)                                               |
| `member`  | everyone else (join), everyone (`me`, away) | `member, host, s, ts`                                                                                 |
| `left`    | everyone left                               | `id, host, s, ts`, `kicked: true` after a kick                                                        |
| `host`    | everyone                                    | `host, s, ts`                                                                                         |
| `doc`     | everyone but the writer                     | `v, by, doc, s, ts`                                                                                   |
| `start`   | everyone but the host                       | `m, v, by, doc, n, h, snap, meta, s, ts`                                                              |
| `act`     | everyone but the actor                      | `m, s, ts, id, n, seq, a, h, over?`                                                                   |
| `cast`    | other players; observers thinned            | `m, s, ts, d`                                                                                         |
| `ok`      | the writer                                  | `re: "set"`: `id, v, s, ts`. `re: "start"`: `id, v, n, s, ts`. `re: "act"`: `id, n, seq, s, ts, dup?` |
| `no`      | the writer                                  | `re, id, v, by, sid, doc`: the current document                                                       |
| `refused` | the actor                                   | `id, n, seq, why, head: { n, seq, h, over } \| null`                                                  |
| `bye`     | the leaver                                  | `ts`                                                                                                  |
| `pong`    | the asker                                   | `ts`                                                                                                  |
| `log`     | a joiner or asker given the whole match     | `n, i, of, start?, acts` (section 7a)                                                                 |
| `error`   | the sender                                  | `code, message, re?, id?` (and `n` on `bad-match`, `why: "kicked"` on a kick, `rev` on `update`)      |
| `house`   | a revision 3 player's join, a busy house    | `go, why` (unstamped; nothing joined: section 4b "Nobody waits")                                      |
| `pin`     | revision 3 connections, the PIN changed     | `pin, by, ts` (unstamped; section 4c)                                                                 |
| `emote`   | the others that said `emotes: 1`            | `m, id` (unstamped; section 5 "emote")                                                                |

`card` in `joined` is revision 3's, only when the join carried a card (section 3b).
`pin: true` in `joined` and `state` is revision 3's, only while the pitch has a PIN
(section 4c).
`by` is the member id of the document's last writer (null before any write); `sid` the
`id` of that write. `m` is the member id of the sender. `members` is sorted by `joined`.

`match` in `joined` and `state` is `null` before the first start, or:

- `{ n, seq, h, over, full: false, acts: [<act frames>] }`: resuming, the actions after
  the client's `seq`, as they were first relayed (their own `s` and `ts`), and `hosts`,
  every member who has been host during the match (one may have changed while it was
  away, and `host` frames are not replayed);
- `{ n, seq, h, over, full: true, at, h0, meta, snap, log }`: the whole match: its start
  info, the hash at the start, the snapshot at the head, and `log`, the number of `log`
  pages that follow (section 7a), or `null` when the pitch cannot send them now.

`limits` in `joined`: `players, observers, messageBytes, docBytes, metaBytes, snapBytes,
actionBytes, meBytes, castBytes, msgRate, msgBurst, castRate, castBurst, resyncRate,
resyncBurst, meRate, meBurst, observerCastMs, resumeMax, seatsMax, hostGraceMs, actsMax,
actsPerMinute, actsBurst, startsPerHour, startsBurst`.

### Error codes

| `code`           | When                                                                                                                                                                                                       |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bad-message`    | not JSON, not `{ t }`, an unknown `t`, a field of the wrong shape, or one nested past 32 deep (section 9)                                                                                                  |
| `too-big`        | over a size limit (the message, the document, a snapshot, an action, `me`, `meta`, a cast)                                                                                                                 |
| `rate`           | over the message or cast rate (said once until it slows), a `start` past the pitch's budget of matches (`re: "start"`), a `set` or `join` past its rate (`re: "set"`, `re: "join"`)                        |
| `not-joined`     | anything but `ping` or `join` before joining                                                                                                                                                               |
| `bad-member`     | not a member id                                                                                                                                                                                            |
| `bad-role`       | the member is on the pitch with the other role                                                                                                                                                             |
| `already-joined` | this connection is another member                                                                                                                                                                          |
| `no-pitch`       | an observer at a pitch nobody has used; or `unknownPitch: "refuse"` without `create`; or a revision 2 join to a faded pitch (section 4d)                                                                   |
| `full`           | that role is full and nobody is away                                                                                                                                                                       |
| `replaced`       | this member connected somewhere else (then closed, 4001); with `why: "kicked"`, the host took it off (section 5 `kick`)                                                                                    |
| `bad-key`        | a join for a member without its key (section 3a)                                                                                                                                                           |
| `update`         | a join that does not say `rev: 2`: a build from before revision 2 (section 3a); or a revision 2 join that would make a new member on a pitch with a PIN (section 4c); carries `rev`, the revision it needs |
| `pin`            | a new member's join to a pitch with a PIN: `why` `needed`, `wrong` or `wait` (with `retry`, ms) (section 4c)                                                                                               |
| `observer`       | an observer tried to act, write or cast (but a revision 3 observer's shout while `CROWD_HOLLERS` is on, section 5 "cast")                                                                                  |
| `not-host`       | `start`, `open` or `kick` from someone not host; a `set` from someone not host while a match runs, or one that changes a game option (section 4d)                                                          |
| `bad-name`       | a `set` or `start` naming a name the game does not make (section 6a)                                                                                                                                       |
| `bad-match`      | `start` with a match number that is not the next one                                                                                                                                                       |
| `faded`          | a revision 3 join to a pitch whose record has faded, with `pitch: { name, scene }` (section 4d)                                                                                                            |
| `fixed`          | a `set` or `start` that changes a 3.0 pitch's scene or name, or its `open` from revision 3; a `pin` frame on a 3.0 pitch (section 4d)                                                                      |
| `unknown-emote`  | an `emote` whose id is not in the pitch's catalog (section 5 "emote")                                                                                                                                      |
| `no-card`        | an `emote` from a member with no card (section 5 "emote")                                                                                                                                                  |
| `not-owned`      | an `emote` the card's `e` does not own, not one of the free eight (section 5 "emote")                                                                                                                      |
| `house`          | a `set` or `start` on a house pitch whose document changes its level or makes it invite only, or any `kick` there (section 4b); only while `HOUSE_PITCHES` is on                                           |

## 6a. Names

Every team name, and every player name but a signed-in player's own on a 3.0 pitch
(section 6b), is generated from the engine's word lists (the engine's docs/NAMES.md). A
client is not proof, so the pitch checks every name it
can see, in JavaScript (`names.mjs`), against `names-words.json`, the engine's own
`names.words` answer (written from the vendored engine by `tools/names-words.mjs` and
held to it by `npm run check`; its `hash` is the engine's, so a client can tell it holds
the same words). The rule is the engine's: a name is valid for a kind (`player` or
`team`) when it is a string of at most `max[kind]` characters (16), its words split on
single spaces, it is not in `never`, no word begins with the word before it, and it
matches one of the kind's shapes word for word. The engine's own names for no name
(`defaults`: "Computer", "Team A", "Team B", "Player 1" to "Player 6") pass too.

| Name                                                                         | Checked as                                  | When it fails                              |
| ---------------------------------------------------------------------------- | ------------------------------------------- | ------------------------------------------ |
| a member's `me.name` (`join`, `me`, and members kept from before, on waking) | a player name                               | dropped: the member is kept with no `name` |
| the document's `teamNames` (`set`, `start`)                                  | a team name                                 | the write is refused `bad-name`            |
| the document's `computers[id].name` (`set`, `start`; engine 0.17's seats)    | a player name                               | refused `bad-name`                         |
| the document's `match.players[side][i].name` (`set`, `start`)                | a player name                               | refused `bad-name`                         |
| `start`'s `meta.players[side][i].name`                                       | a player name                               | refused `bad-name`                         |
| `start`'s `meta.setup.teams[side].name`                                      | a team name, or on a side of one a player's | refused `bad-name`                         |
| `start`'s `meta.setup.teams[side].players[i].name`                           | a player name                               | refused `bad-name`                         |

**Computer seats** (engine 0.17, its docs/PITCH.md "Computer seats"): a team may hold
computer players beside its people, by seat ids no member can have (`"cpu:1"`, with a
colon), each with a record in the document's top-level `computers` (`{ level, name }`).
The pitch keeps the document as given; it checks only the seats' names, as player names.
A computer player in `match.players`, `meta.players` and `meta.setup.teams[side].players`
carries a generated name already and passes as any player does. Its throws arrive as the
host's actions, as a computer side's do. An open pitch's `seats` (the host sends it) is
the twelve places less the seats; the pitch's own count of players is of members, as
before. A seat with no `name` is shown as "Computer".

**Bot names** (server 31, engine 3.0.3, its core/botnames): a computer player may be named
by its level, "Beginner Bot", "Club Bot" or "Pro Bot", numbered from the second of a level
on a side ("Club Bot 2", up to 6). One passes only where the name is a computer's: a
seat's `computers[id].name`; a `players` entry with `cpu: true` or a seat id; in a
start's `meta.setup.teams`, a player with `cpu: true`, every player of a side in
`meta.setup.cpu`, and the team name of such a side or of a side of one computer player.
In a start, only on a 3.0 engine (`meta.engine`). A member's name, `teamNames` and a
person's entry refuse one.

A member with no name is shown by every client as "Player n", the engine's name for a
player with none (n their place on their side). So a client that sends a typed name (an
old build, or anyone writing their own messages) joins and plays, and everyone, itself
included, sees it as "Player n". Refusing it would lock it out; dropping it keeps it in
without its text. A document or a start naming a typed name is refused, because no
honest client sends one: a page checks its lineup and team names before START.

## 6b. Typed names (Throwing Wood 3.0)

From 3.0 a signed-in player may type their own name, and a lasting pitch's maker its
name. The api judges both before it keeps them (backend/api/API.md "Typed names"); the
pitch judges no words. It takes a typed player name from one place, the player's signed
card, on any pitch (pitch server 29; before, only on a 3.0 pitch, so a signed-in player
was "Player n" on a Quick Pitch), and a typed pitch name from one, the pitch record
(section 4d), only on a 3.0 pitch (its record `fixed`).

- **The card.** A card's `name` may be a typed name in its outline (`typedOutline`,
  `names.mjs`): 3 to 24 UTF-16 units (the engine's `typednames.MIN` and `MAX`), no space
  at either end or two together, no control or format character, and not one of the
  engine's names for no name. The mac proves the api judged it.
- **`me.name`.** A member signed in with a typed name keeps it as their
  `me.name`; any other typed `me.name` is dropped as in section 6a ("Player n"). A join
  without the card drops it.
- **Revision 2 never sees one.** A member view to a revision 2 connection (2.1, 1.13 and
  the App Store's 2.0, which take generated names alone) carries `me` without a typed
  name, so that member is "Player n" there.
- **Documents and starts.** A player's name in `match.players`, `meta.players` and
  `meta.setup.teams[side].players` (and a side of one's team name) may be a typed name
  that a member's card carries, when the match's engine takes typed names: 3.0 and later
  (a `start`'s own `meta.engine`; for a `set`, the running or last match's, or any while
  there has been none). On a 2.1 or 1.13 match the clients write the engine's
  `names.fallback` for a typed player instead, a generated name, and a typed one is refused
  `bad-name`. Team names and computer seats' names are never typed.
- **In a link's preview, only the host's own (server 30).** The `open` push's `host` is
  the host's signed card's typed name (Jamie, 2026-12-10: account holders go by their own
  names), else a generated name or null; the pages show it once the api has judged it as
  that account's (API.md "Typed names"). The PIN card (section 4c) may show the host's typed name and the pitch's typed name: it
  is shown only to someone holding the link.
- **Longest.** A typed name is at most 24; a generated one stays at most 16, on every
  engine.

## 7. Resume

A client that comes back joins again with `v` (the document version it holds) and `n`
and `seq` (the match and the last action it holds). The pitch answers:

- the document only if the client's `v` is not the current one;
- with `n` the current match and `seq` at most `resumeMax` (64) behind the head: exactly
  the actions it missed (`full: false`), nothing when it holds the head;
- otherwise (another match, too far behind, ahead of the head, no `n`): the whole match
  (`full: true`).

Then compare `h` with your own hash at that `seq`: if it differs, `resync`.

## 7a. The log (revision 2)

A client that is given the whole match (`full: true`, in `joined` or `state`) gets what
the engine's `rebuild` (engine 1.5) needs to make the match again from its start rather
than take the head snapshot on trust: the match's start and its ordered log, each action
with its sender. The head snapshot (`snap`) is still in the `match` view.

They come as `log` frames, sent straight after the `joined` or `state` and before any
later frame, numbered `i` from 0 to `of - 1` (`match.log` in the frame before says how
many):

```json
{
  "t": "log",
  "n": 3,
  "i": 0,
  "of": 1,
  "start": {
    "snap": "<the match's first snapshot>",
    "h0": "<hash at the start>",
    "meta": {},
    "at": 1795280000000,
    "hosts": ["<member id>"]
  },
  "acts": [
    {
      "seq": 1,
      "id": "<id>",
      "m": "<sender>",
      "a": {},
      "h": "<hash after>",
      "ts": 0
    }
  ]
}
```

- `start` is on the first page only: `snap` the snapshot the host sent with START
  (null for a match started before revision 2 was deployed: use `meta.setup`), `h0`,
  `meta`, `at`, and `hosts`, every member who has been host during the match in the order
  they were (the engine's `rebuild` takes the computer's actions from any of them).
- `acts` are the match's actions in order, each `{ seq, id, m, a, h, ts, over? }`: `m`
  the member that sent it, as relayed (`rebuild`'s `from`).
- Paged, not compressed: each page is at most `logPageBytes` (96 KB) of JSON (a start
  holds at most a 64 KB snapshot and 16 KB of `meta`, an action at most 4 KB), so no frame
  comes near the iPhone's 256 KB `maximumMessageSize` and a full `joined`'s size is what
  it was. A real match's log (40 to 80 actions) is one page; the cap of 3000 actions of
  4 KB would be about 130.
- Bounded per pitch: at most `logBytesPerMinute` (16 MB, a burst of the same, above the largest log a match can have) of log a
  minute for all its members together. Past it `match.log` is `null` and no pages are
  sent; ask again with `resync` (the web waits 5 s). Kept in memory, like the rates.
- Not sent on a resume (`full: false`): a client that resumes held the match before and
  keeps its own log, from `start` and every `act` as it comes (the sender is `m`; its own
  actions are its own id), and takes the match's hosts from the resume's `hosts`.

The members list in `joined` is always whole. Casts are never replayed.

## 8. The observer feed

Each player's casts reach observers about 10 times a second at most, decided as each
cast arrives (no timers, so the pitch can sleep): a cast passes when it arrives at or
after its sender's due time, and each one passed moves the due time on by
`observerCastMs` (100 ms) from the last due time, but never to less than
`observerCastGapMs` (50 ms) after now. So aim sent at 15 Hz reaches observers at 10 Hz
on average, never two closer than 50 ms, and never more than `T / 100 + 2` in any span
of `T` ms. Thinned casts are dropped, not delayed. (The proof of concept's rule, at most
one per 100 ms, gave 7.5 Hz from 15 Hz input.) `all: true` passes regardless.

## 9. Limits

| Limit                                    | Value                                                                                                     |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| players / observers                      | 16 / 20 (option)                                                                                          |
| one message                              | 128 KB (UTF-8)                                                                                            |
| lobby document                           | 64 KB as JSON                                                                                             |
| snapshot                                 | 64 KB                                                                                                     |
| action                                   | 4 KB as JSON                                                                                              |
| `meta`                                   | 16 KB as JSON                                                                                             |
| `me`                                     | 512 B as JSON                                                                                             |
| cast                                     | 2 KB                                                                                                      |
| nesting                                  | 32 objects and arrays deep: the document, `meta`, an action, `me` and a cast's `d`                        |
| messages a connection                    | 30 a second, a burst of 60                                                                                |
| casts a connection                       | 16 a second, a burst of 24                                                                                |
| an observer's shouts (2.1.2)             | 1 every 2 s a connection, revision 3 only, while `CROWD_HOLLERS` is on                                    |
| emotes (server 36)                       | 1 every 2 s a connection (`emoteMs`, section 5 "emote")                                                   |
| emotes kept a match                      | 300 (`emotesKept`): past it relayed, not kept                                                             |
| the tally between games                  | 256 (account, emote) counts (`tallyCells`), sent a minute after its first (`tallyMs`)                     |
| `state` frames a connection              | 1 a second, a burst of 3: a resync past it is owed and answered once when due                             |
| `member` frames from a connection's `me` | 2 a second, a burst of 4: past it kept, and told once when due                                            |
| joins a connection                       | a burst of 4, then 1 in 10 s (`rate`)                                                                     |
| lobby writes a connection                | 4 a second, a burst of 12 (`rate`)                                                                        |
| resume by actions                        | 64 behind at most                                                                                         |
| actions a match                          | 3000                                                                                                      |
| actions a pitch                          | 120 a minute, a burst of 240 (option)                                                                     |
| matches a pitch                          | 30 an hour, a burst of 10 (option)                                                                        |
| `record` asks a pitch                    | 30 an hour, a burst of 5 (server 32, section 5)                                                           |
| pushes a pitch makes                     | 10 000 `start` and `act` pushes and 256 MiB of them a day (a match's end always goes; "Pushes")           |
| sockets a pitch                          | 64 (option)                                                                                               |
| a log page                               | 96 KB as JSON (revision 2)                                                                                |
| log a pitch sends                        | 16 MB a minute (revision 2)                                                                               |
| wrong PINs from one place                | 5, then it waits 10 minutes (section 4c; 64 places remembered)                                            |
| members taken off                        | 64 remembered (revision 2), and 64 places (version 11); none on a house pitch                             |
| members from one place                   | on an open pitch 8, both roles (an address; an IPv6 /64), `full` past it; no cap invite-only (version 11) |
| from one address                         | 120 new connections and 30 new pitches a minute (a pitch with no player connected counts as new)          |
| open listing seats                       | 1 to 12                                                                                                   |
| host grace                               | 15 s                                                                                                      |
| open listing refresh                     | every 5 minutes while listed                                                                              |
| a pitch nobody is on                     | wiped 30 days after its last change (section 4a); a house pitch never (section 4b)                        |
| a Quick Pitch nobody is on               | wiped 24 hours after its last change (`quickIdleMs`, section 4d)                                          |
| a fresh lobby                            | for a player who joins after an hour with no player on (section 4a)                                       |
| a running match nobody of it is on       | ended after 10 minutes (section 4a)                                                                       |

The per-pitch budgets count what is stored, from every member together: an action
refused, or resent and answered `dup`, costs nothing, nor does a start answered `no`.
Honest play is far under them: a throw is 1 to 4 s of flight and 0.8 s of rest, so even
the computer playing both sides commits under 40 actions a minute; a real match has 40
to 80 actions (the engine's golden corpus, the kept replay fixture), and lasts minutes.
An action past them is refused `full`, a start `error rate` (section 5). A match that
reaches 3000 actions stops there: every action after is refused `full` (no real match
comes near; it was 10 000).

The per-address limits are Cloudflare's rate limiting, counted at each Cloudflare
location and approximately (README.md "Configuration").

Rates and the thinning are kept in memory only: they start afresh when the pitch wakes,
which happens only after it has been idle longer than any of their windows. An owed
`state` or `member` frame is in memory too; the alarm wakes the pitch for it, so it is
lost only with its socket (a deploy drops every socket, and the client's join brings
the pitch whole).

Why the four per-connection rates (the security review of 2026-12-02): a `state` is up to
about 130 KB and a `member` frame goes to every member, so a few members asking 30 times a
second pulled hundreds of megabytes a minute from one pitch and slowed everyone's frames.
Past these rates a member gets one `state` a second and the others one `member` frame in
half a second from it. The
per-pitch budgets are kept in the `pitch` record, so a wake does not refill them.

## 10. For the Durable Object

`core.mjs` exports:

- `rebuildPitch({ code, stored, conns, now, options, alarm }) -> { state, effects }`:
  build the pitch from storage (in the constructor, inside `blockConcurrencyWhile`).
  `stored` is the records below as persisted (`pitch`, `doc`, `members`, `match`,
  `head`, `acts`, `outbox`, `tally`, `emotes`; all absent for a new code); `conns` is
  `ctx.getWebSockets()` as `{ conn, member, role, rev, emotes }` from each socket's attachment
  (a member's socket whose `rev` is not 2 is told `update` and closed, section 3a);
  `alarm` is `await ctx.storage.getAlarm()` (null for none). The saved `alarmAt` can be
  ahead of the real alarm when the object died between a persist and its alarm effect,
  so the core compares the deadline it needs with the real one and returns an `alarm`
  effect when they differ; left out, it always returns one. A member written as
  connected whose socket is gone is marked away and the others are told, so carry out
  the effects.
- `step(state, event) -> { state, effects }`, with `event` one of
  `{ type: "frame", conn, text, now }` (`webSocketMessage`),
  `{ type: "close", conn, now }` (`webSocketClose` and `webSocketError`),
  `{ type: "tick", now }` (`alarm`), `{ type: "pushed", k, now }` (the AWS function
  confirmed push `k`) and `{ type: "dropped", k, now }` (the object gave push `k` up:
  "On the wire to AWS"). It changes `state` in place.
- `playerOn(state)`: a player is connected (the object counts a connection to a pitch
  without one against the new-pitches limit, section 3a "Who may watch"); `mintKey()`,
  `MEMBER_KEY`, `REVISION` (revision 2).
- `createPitch`, `resolveOptions`, `LIMITS`, `OPTIONS`, `thinAllow`, `matchView`,
  `listingEntry`, `keptReplay`, `replayBytes`, `utf8Length`, `PITCH_CODE`, `MEMBER_ID`, `ACT_ID`,
  `CLIENT_TAG`, `ROLES`, `OPEN_STATES`, `PitchError`, and the names check's `checkedMe`
  and `badNames` (section 6a).

`conn` is any string the object gives each socket (kept in its attachment). Options:
`{ commitOrder, unknownPitch, cardKey, cardCity, crowdShout, pin, house, houseNext, playingNow, watchPush, limits: { ...overrides } }`
(`cardKey`: the key cards are checked with, section 3b; `cardCity`: a card's city in
revision 3 member views, section 3b; `crowdShout`: a revision 3 observer's shout,
section 5 "cast"; `pin`: the PIN, section 4c; `house`: null, or a house
pitch's level, section 4b; `houseNext`: on a house pitch, the code of the copy a
newcomer is sent to, null on the last, section 4b "Nobody waits"; `playingNow`: report games under way to the list, section 5
"open"; `watchPush`: `lobby` effects, "Watch a pitch"). The core also exports
`HOUSE_LEVELS`, `houseDoc`, `houseLobby`, `houseProblem`, `docLevel`, `WATCH` and
`memberKey`.

### Effects

Carry them out in the order given, synchronously where the platform allows (SQLite in a
Durable Object is synchronous), and serialize each `send` frame once.

| `kind`    | Fields                                                                    | The object does                                                                                                                                 |
| --------- | ------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `send`    | `to: [conn], frame`                                                       | `JSON.stringify(frame)` once, send it to each socket (ignore one that is gone)                                                                  |
| `close`   | `conn, code, reason`                                                      | close that socket                                                                                                                               |
| `attach`  | `conn, member, role, rev?, emotes?`                                       | `serializeAttachment` of the five (`member: null` after a leave; `rev`, 2 or 3, and `emotes: true` after a join; all back in `conns` on waking) |
| `persist` | any of `pitch, doc, members, match, head, acts, clearActs, outbox, unbox` | one transaction (below); also `emotes` and `tally` (server 36)                                                                                  |
| `push`    | `k, made, topic, body`                                                    | send to the AWS function, signed (topics below); retry, never block the pitch                                                                   |
| `listing` | `pitch, entry \| null`                                                    | tell the `LobbyDO`: list `entry`, or take the pitch off                                                                                         |
| `lobby`   | `people, accounts?`                                                       | a player came to the lobby: a signed `lobby` push to the api, at most one a `WATCH_GAP_MS` ("Watch a pitch"); only with `watchPush` on          |
| `alarm`   | `at \| null`                                                              | `setAlarm(at)`, or `deleteAlarm()`                                                                                                              |
| `wipe`    | none                                                                      | `deleteAll()`: the pitch is new again                                                                                                           |
| `note`    | `what`, and fields                                                        | log it (`keep-too-long`, `outbox-full`, `abandoned`, `own-away`); nothing else changes                                                          |

With `commitOrder: "relay-first"` (the default) the `persist` comes after the frames;
with `write-first` before them. `push`, `listing`, `lobby` and `alarm` always come last.

### Persisted records

All small but `head` (one snapshot), `match` (since revision 2 it keeps the first
snapshot too) and `doc`. Written whole when present, except the log. Keys are in
`members` and `retired` (the `pitch` record) only, in the pitch's own SQLite: the object's
`/dev` view, its log lines and the pushes read neither. `kicked` is member ids; `retired`
is `[id, key]` of members who left or gave up their place.

| Record      | Shape                                                                                                                                                                                     | Written                                              |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| `pitch`     | `{ code, made, s, host, hostAway, hostHome, playerGone, matchLeft, open, listing, alarmAt, touched, budget, kicked, retired, kickedPlaces, record, recordAt }`                            | every change                                         |
| `doc`       | `{ v, by, sid, text }` (`text`: the document as JSON)                                                                                                                                     | each lobby write, and the pitch's own (section 4a)   |
| `members`   | `[{ id, joined, since, role, me, on, key, addr?, card? }]` (`on`: connected; `key`: the member's key; `addr`: its place's name; `card`: `{ acct, name, king, country, exp }`, section 3b) | member changes                                       |
| `match`     | `{ n, meta, h0, at, snap0, hosts, accounts? }` (`snap0`: the first snapshot; `accounts`: the seats' accounts, section 3b)                                                                 | each start, and a host change during the match       |
| `head`      | `{ n, seq, h, snap, over }`                                                                                                                                                               | each start and action                                |
| `acts`      | a list of `{ n, seq, id, m, a, h, s, ts, over, c? }` to append                                                                                                                            | each action                                          |
| `clearActs` | `true`: drop every stored action and kept emote before appending                                                                                                                          | each start                                           |
| `emotes`    | a list of `{ n, i, s, d, by, seat?, id, acct }` to append (`i`: its place in the match's emotes, section 5 "emote")                                                                       | each emote kept with a match                         |
| `tally`     | `{ at, last, counts }` or null (`at`: its first count's time, null when empty; `last`: the time in the last `tally:<time>` key)                                                           | each change to the tally                             |
| `outbox`    | a list of `{ k, topic, body }` to append: pushes not yet confirmed                                                                                                                        | the join that makes the pitch, each start and action |
| `unbox`     | a list of `k` to delete from the outbox                                                                                                                                                   | each `pushed` or `dropped` event, and a full outbox  |

### Pushes

| `topic` | `body`                                                                                                                                            | When                                 |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| `start` | `{ pitch, n, m, ts, v, doc, meta, h0, snap, accounts?, apps?, watching? }`                                                                        | each start                           |
| `act`   | `{ pitch, n, id, seq, m, a, h, s, ts, over, c?, snap }`                                                                                           | each stored action                   |
| `keep`  | `{ pitch, n, at, started, meta, h0, log: [{ a, h, ts }], accounts?, watched?, host?, series?, seats?, beta?, emotes?, tally?, apps?, watching? }` | the action with `over`               |
| `open`  | `{ pitch, host, by }`, sent as `{ pitch, host, maker }`                                                                                           | the pitch is made                    |
| `tally` | `{ pitch, tally }`                                                                                                                                | the tally is due (section 5 "emote") |

A `keep`'s `emotes` and `tally` (server 36, section 5 "emote") are the emotes kept with
the match, `[{ s, d, by, seat?, id, acct }]` in the order they came, and the tally of
emotes sent between games, `{ "<acct>": { "<id>": count } }`. Each is left out when
empty, so a pitch without emotes pushes exactly what it did. They are not part of the
replay (`replayBytes` measures only `{ ...meta, n, h0, log, hash }`), and carry
accounts: the api keeps them for counting and never serves an `acct`. A `tally` push is
the tally alone, when it is due before any `keep`. The AWS function must take the
`tally` topic, and a `keep`'s `emotes` and `tally`, before this pitch server is deployed:
a push it refuses is given up, and its counts with it.

A `keep`'s `beta` (server 37) says which seats played from a TestFlight build, as their
cards said when the match started (section 3b, `ch`): `{ A: [bool], B: [bool] }`, each side
in the match header's order, false for a computer seat, a guest or any other build. It is
left out when no seat did, so such a keep is what it was. The api pays those seats' chips
a beta bonus (backend/api/API.md "Chips"); an api from before it ignores the field.

A `start`'s and a `keep`'s `apps` and `watching` (server 39) say which apps the match
is played and watched on, as counts by client tag, for the api's product lines alone
(backend/api/API.md "Logs"): `apps` the match header's person seats (`{ "web": 2,
"ios": 1 }`; a computer seat is none), `watching` the members connected with no seat in
it, observers and players sitting out alike (an Apple TV that hosts is one), as the
match starts or ends. A member's tag is its join's `c`, else the last `c` on its own
actions in this match (every app sent that before server 39), else `unknown`. Counts
only: no member id, seat or name. Each is left out when empty; an api from before it
ignores them.

A `keep`'s `watched` (server 33) lists the accounts of the signed-in observers on the
pitch as the match ends, at most 50 (their cards' `acct`, section 3b), for their game
logs (`backend/api/API.md` "Your games"). It is left out when no observer is signed in.

Every push goes through the outbox: it is in the same `persist` as the change it
reports, and stays there until the object sends `{ type: "pushed", k }` once the AWS
function has taken it. On waking, `rebuildPitch` sends every pending push again, so a
restart between the write and the push loses nothing. The function must take a push
idempotently by `(pitch, made, k)` (`made` is on every `push` effect: a code wiped and
used again starts its keys over). Keys: `start:<n>`, `act:<n>:<seq>`, `keep:<n>`, `open`, `tally:<time>` (a time in
milliseconds, after the last `tally` key's). The
object retries an unconfirmed push itself, with backoff, until it is taken or given up
("On the wire to AWS"); while any push is pending the pitch is never wiped.

`start` and `act` are the recorded game (every match is recorded). A pitch makes at most
`pushesPerDay` (10 000) of them and `pushBytesPerDay` (256 MiB, measured as the `body`'s
JSON) a day, each a bucket that fills over 24 hours and is kept in the `pitch` record's
`budget`. Past either a `start` or an `act` is played, stored and relayed as ever, but
not pushed: its record is not kept, and the pitch logs `push-capped` (the first and every
hundredth). The `act` with `over` and the `keep` always go, and take nothing from the
budget: there is one of each a match, and matches have their own budget (section 9).
A real match is at most a few hundred actions of about 5 to 20 KB; a pitch played all
evening some thousands. The api has a day's cap of its own over every pitch together
(backend/api/API.md "The day's caps"): past it a push is answered
`200 { ok: true, kept: false, why: "cap" }`, which is taken (the push leaves the outbox),
and a match's end, past a reserve, `429`, which is tried again. `keep` is the kept
replay, built by the pitch from its own log (no client uploads it): `{ ...meta, h0, log }`
is the engine's replay when `meta` carries the match's `setup` and `engine`. It has no
member ids. `accounts` (revision 3, section 3b) is each seat's account, signed with the
push like everything in it; the api keeps it beside the match and never serves it. A `keep` whose replay, measured as the receiver measures it (`replayBytes`:
ASCII JSON), is over `keepBytes` (256 KB, the receiver's own limit) is not pushed: the
receiver would not keep it. The pitch logs `keep-too-long` instead.

The outbox holds at most `outboxMax` (500) pushes and `outboxBytes` (8 MB) in memory and
in storage. Past either, the oldest `act` pushes go first (never a match's last, whose snapshot is the kept
replay's final half), then the oldest of the rest,
never the push just made (logged `outbox-full`): a receiver down for hours costs the
record of some actions, never the pitch.

`open` is sent once, by the join that makes the pitch (a fresh object, or a code wiped
and used again): `host` is that player's checked name (from server 30 their signed
card's typed name, else a generated player name; null when there is neither). It is for the pitch link's preview before a match exists
(backend/pages: "CHEERFUL CEDAR IS WAITING FOR PLAYERS"), and for the pitch's place: in
the outbox `by` names the member whose join made it, and the object, as it sends the
push, puts in its place `maker`, the commitment of that member's key: sha256, hex, of
the sha256, hex, of `throwing-wood maker <code> <key>` (`sealPush` and `makerCommitment`
in `src/push.mjs`; the key from the member or `retired`). The maker's device, which holds
the key, proves it to the api with the inner hash (backend/api/API.md "Pitch places").
A key the object cannot find sends no `maker`. No member id and no key ever goes, nothing
else of the lobby. The AWS function must take this topic before this pitch server is deployed:
a push it refuses is given up.

### Watch a pitch

The plan's "Watch a pitch" (Jamie, 2026-12-08): the api pushes a pitch's watchers when
people come to its lobby, so the pitch tells it. It is the core's option `watchPush` (the
Worker's `WATCH_PUSH`, on only when exactly `"on"`; locally also a code starting with
`DEV_WATCH_PREFIX`), **off by default and on both deployed Workers until release day**:
off, nothing here happens.

On, a join is a `lobby` effect `{ people, accounts }` when it is a player new to the
pitch, or back after at least `WATCH.awayMs` (10 minutes) away (a dropped connection back
at once is not news), and no match is running; `people` is how many players are connected
then, and `accounts` the accounts of those whose join carried a card that passed (section
3b), each once. The object sends it as a push of its own, not through the outbox and
never retried (a join an hour late is no news): topic `lobby`, `k` `lobby:<the object's
clock>`, body `{ pitch, people, accounts? }` (`accounts` only when there are any), signed
as every push. At most one goes a pitch in `WATCH_GAP_MS` (60 s); one inside the gap
waits for it to end, and only the newest waiting goes then. A push not taken is logged
`lobby-failed`. It names no member; its `accounts` let the api push none of the watchers
already on the pitch. The api must take the topic before `WATCH_PUSH` is turned on
(backend/api/API.md "Pushes").

### The record read

Not a push the api keeps, and not through the outbox: when a pitch opens (section 4d),
the object signs one envelope as every push, topic `record`, `k` `record:<the object's
clock>`, body `{ pitch }`, and waits at most 3 s for the answer `{ ok: true, pitch:
<record or null> }`. Anything else (a 503 `unavailable`, no answer) is logged
`record-failed` and the pitch opens on what it holds. The api must take the topic before
this pitch server is deployed (backend/api/API.md "Pushes").

### On the wire to AWS

`src/push.mjs` and `src/pitch-do.mjs`. Each push is one `POST` to `PUSH_URL`:

| Header              | Value                                                         |
| ------------------- | ------------------------------------------------------------- |
| `content-type`      | `application/json`                                            |
| `x-pitch-scope`     | `production`, the Worker's signing key (the only one taken)   |
| `x-pitch-signature` | `sha256=<hex HMAC-SHA256 of the raw body, keyed PUSH_SECRET>` |
| `idempotency-key`   | `<pitch>:<made>:<k>`, e.g. `k7mpq2rstw:1795280000000:act:1:4` |

The body is the envelope `{ "v": 1, pitch, made, k, topic, sent, body }`: `topic` and
`body` as in the table above, `sent` the object's clock when this attempt was made (it
changes between retries; the key does not). It carries no other field (a retired dev
Worker's `dev: true` is refused; backend/api/API.md "Dev pushes (retired)"). Verify the
signature over the exact bytes received, before parsing, with a constant-time compare,
and refuse any scope but `production`, or none, before storing anything.

Any 2xx means taken, a duplicate included: answer 200 to a key already stored. A 429
with a `retry-after` of whole seconds (at most 30 hours; the api's day's cap on a match's
end) is tried again after that wait, which counts as no try. A 4xx
other than 401, 408 and 429 is a refusal for good: the push is given up at once (logged
`push-dropped`). Anything else (401, which a secret rotation can cause, 408, 429, a 5xx),
a network error or no answer within 10 s is retried: after 1 s, then doubling to at most
5 minutes, each wait up to 20% shorter at random, 40 tries in all (`PUSH_TRIES_MAX`:
about 2 hours 45 minutes), then given up. A push given up leaves the outbox (the
`dropped` event), so it no longer holds off the idle wipe. A retry is woken by the
object's alarm, so a sleeping pitch still retries; pending pushes are kept in its SQLite
outbox and survive restarts and deploys. With no `PUSH_URL` or `PUSH_SECRET` set the
object pushes nothing and the outbox fills to its bound, and such a pitch is never
idle-wiped (the core's rule). Pushes are not ordered across keys: a retried `start` can
arrive after the first `act`.

## 11. What each attack of the security review gets

Revision 1, and with it the table of what each kind of member received, was removed on
2026-12-01: every member has a key. What each attack of the 2026-11-28 security review now
gets back:

| Attack                                               | Answer                                       |
| ---------------------------------------------------- | -------------------------------------------- |
| join with the host's id (read from the members list) | `error bad-key`; the host is untouched       |
| join as a victim, then `leave`                       | `error bad-key`, then `not-joined`           |
| join without `rev: 2` to be answered as before       | `error update`; nothing made or changed      |
| `set` with `started: false` or new seating mid-match | `error not-host` (re `set`)                  |
| `act` from a member who does not play the match      | `refused`, `why: "sender"`                   |
| announcing another engine to block START             | the host can `kick` it                       |
| inherit the host from a TV that sleeps, mid-match    | the host passes only to a match player       |
| as an inherited host, `kick` the host it came from   | `error bad-member`; it hosts again on return |
| a host who plays no side acts while both sides play  | `refused`, `why: "sender"`                   |
| fill an open pitch's places from one address         | `full` past 8 members from one place         |
| rejoin under a new member id after a kick            | `replaced`, `why: "kicked"`, from that place |
| observer join on a code to learn whether it is live  | `no-pitch`, as for a pitch nobody plays      |

## 12. What the iPhone app mirrors

The iPhone app is built to this file. Since revision 2 it:

1. **Joins with `rev: 2`.** Every `join` carries `"rev": 2`; one that does not is refused
   `update` (item 12).
2. **Keeps the key per pitch.** Read `key` from `joined` and keep it with the member id
   for that pitch only (Keychain or UserDefaults keyed by the code; an observer's
   separately from the player's), and send it as `key` on every later join and
   reconnect, including after the app is relaunched. Every member has a key: a `joined`
   without a string `key` is not from this pitch server.
3. **A member id of its own on each pitch.** Use a new random member id (8 to 40 of
   `A-Z a-z 0-9 _ -`) for each pitch whose code is 12 characters or more, and stop using the
   device-wide `DeviceMemberIDStore` id for them; keep the device id only for a shorter
   code the device may have joined before (as the web does). Make new codes 12
   characters (`OnlinePitch.fresh()`).
4. **`bad-key` on a join.** Once per connection attempt: forget the kept identity for
   that pitch, take a new member id and join again on the same socket. A second
   `bad-key` is final (add it to `final`).
5. **Kicked.** `error replaced` with `why: "kicked"`, or a close 4001 with reason `kicked`,
   ends the client as `replaced` does today, but say "Taken off this pitch" / "The host took
   you off this pitch." instead of "Open somewhere else", with no USE IT HERE. Do not
   reconnect. A rejoin refused the same way says the same.
6. **The host may kick.** Optional UI (the web has none yet): `{ "t": "kick", "member":
"<id>" }`, host only, never itself. `left` gains `kicked: true`: treat it as `left`.
7. **A lobby write mid-match is the host's.** A non-host's `set` while a match runs is
   answered `error not-host` (re `set`): treat it as a write that did not land (it already
   throws); do not retry it.
8. **`act` refused `why: "sender"`.** Taken as any refusal (back to the head, resync), as
   today; it means this member does not play the match and is not host.
9. **The log.** After a `joined` or `state` whose `match.full` is true, read `match.log`:
   that many `log` frames follow (`n`, `i` from 0, `of`), before any other frame. Join their
   `acts` in order; the first page's `start` has `snap` (the first snapshot, or null: use
   `meta.setup`), `h0`, `meta`, `at` and `hosts`. Keep it as the match's log for engine
   1.5's `rebuild({ start | setup, h0, log: acts as { a, from: m, h }, ctx: { host: hosts },
head })`. `match.log: null` means not now: `resync` again in about 5 s. Keep the log
   up to date from `start` and each `act` (`m` the sender; your own actions with your own
   id), add each new `host` to `hosts` while the match runs, and on a resume (`full:
false`) take `hosts` from the `match` there. `log` is not stamped (it
   does not move `s`).
10. **Frames stay under 256 KB.** A `log` page is at most about 96 KB; `maximumMessageSize`
    256 KB is enough.
11. **Observers at a pitch nobody plays.** An observer that is not yet a member is refused
    `no-pitch` when no player is connected; show "No game here", as for an unused code
    (the app already does). A reconnect of an observer that was already a member is let in.
12. **`update` on a join.** `{ "t": "error", "code": "update", "rev": 2 }` means the
    pitch takes a newer revision than this build speaks. It is final (add it to `final`):
    do not reconnect; say "Update to play online" with a way to the App Store. A socket
    closed with code 4003, reason `update`, is the same.
13. **The host comes back** (version 11 of the Worker). Nothing to change: a host that went
    away and returns with its key is host again, and its `joined` says so (`host` is its own
    id); the others see it in the `member` frame of its join. A sideless host (the Apple TV)
    whose `act` is refused `why: "sender"` (it has nobody to stand in for) takes it as any
    refusal. Do not offer TAKE OFF on the member the host passed from: it is refused
    `bad-member`.
14. **The state and member rates** (version 11 of the Worker; section 9). Nothing to
    change: a `resync` is always answered, at most once a second per connection, so one
    sent soon after another may take up to a second; a burst of `me` reaches the others as
    one `member` frame. A lobby write past 4 a second is refused `error rate` (`re: "set"`)
    as a write that did not land, and a join past a few on one socket `error rate`
    (`re: "join"`): try again after the backoff. A client may pace its own `resync` to one
    a second and coalesce its `me`.
15. **From one place** (version 11 of the Worker; section 3). Nothing to change: on an
    open pitch a ninth member from one address is refused `full`, and a new member id
    from the place of a member the host took off from another place is refused
    `replaced` with `why: "kicked"`, both answers every client already ends on ("This
    pitch is full", "Taken off this pitch"). An invite-only pitch takes any number from
    one address, up to the role limits.
16. **Player cards** (revision 3, section 3b; the 2.1 apps). A 2.0 build keeps saying
    `rev: 2` and needs nothing: it is never sent a card. A 2.1 build that is signed in
    and has a card says `rev: 3` and sends `card`, the token from
    `POST /api/account/card-token` (a new one when under five minutes are left), with
    `me.name` its card's name; signed out, `rev: 3` with no `card`. On
    `joined.card.taken: false` it plays on as a guest and may say `message`; on
    `why: "expired"` it asks for a new card and joins again on its next reconnect. It
    shows `member.card` (name, king, country, a signed-in mark) beside the name, and never
    reads anything else from it. Since 2.1.2 it may also read `member.card.city`
    (`{ name, region }`, present only when the player gave one and the pitch server's
    `CARD_CITY` is on) for the tap-a-player sheet.
17. **House pitches and Playing now** (2.1, dark until release day; sections 4b and 5
    "open"). Nothing to change for the 2.0 app: GET /open's `games` is as it was and the
    new sections are keys it does not read; a house pitch is a pitch whose lobby it is
    given at version 1 (so it writes no kept options), whose level and door it cannot
    change (`error house` on a write, taken as a write that did not land), and on which it
    throws for the bots when it is host, as on any pitch with a computer; its `kick` there
    is refused `error house` and the member stays, and a revision 2 join is never sent to
    another copy. A 2.1 client reads `house`, `join` and `watch`, opens the copy `house`
    names, follows a `house` frame to its `go` (section 4b "Nobody waits"), offers no
    kick on a house pitch, shows the house's level and its bots as bots, and may send
    `score` with `open`.
18. **The crowd hollers** (2.1.2, section 5 "cast"; dark until `CROWD_HOLLERS` is on).
    Nothing to change for the 2.0 app: it is never sent a watcher's shout. A 2.1.2
    client watching at `rev: 3` may send a shout (`d.t` `"shout"`) at most once every 2
    seconds, taking `error observer` as "no hollers here" and `error rate` as too soon;
    it shows a shout whose `m` is an observer (the members list says so) in its Crowd
    line, by the watcher's name.
19. **The PIN** (2.1.2, section 4c; dark until `PITCH_PIN` is on). The 2.0 app needs
    nothing: a join of a new member to a pitch with a PIN is refused `update`, which it
    already ends on ("Update to play online"), and a pitch it is already on lets it back.
    A 2.1.2 client: the host sends `{ t: "pin", pin }` (four digits, or null) and keeps
    the digits in memory only, to show on that device for the life of the pitch (never
    stored; any other device says "This pitch has a PIN. Ask the host.", section 4c); every revision 3 client reads `pin` frames and `joined`/`state`'s
    `pin: true` for the lock; a join that is refused `pin` asks for the PIN (`needed`),
    says it was wrong (`wrong`) or says to wait (`wait`, `retry` ms), drawing the pitch's
    name, scene and host from the refusal's `pitch`, and joins again on
    the same socket with `pin` (a join past a few on one socket is `rate`: reconnect); the
    open games list's `pin: true` shows a lock and asks first.

### Android beta cards

A signed card with `ch: "play-beta"` gives its seat the same beta status as
`testflight`. Neither channel changes the public member or action wire format.
