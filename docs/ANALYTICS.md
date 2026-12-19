# Counting: the website and the game

Two Tinylytics sites, one for each thing measured (the owner, 2026-12-04):

| Site                              | Uid                    | What counts there                                                                                                                            | How                                                                                                                                                                                                                                                                                                          |
| --------------------------------- | ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Throwing Wood (website analytics) | `gXy1ayRzgXUVfn_G3nvb` | The marketing site, throwingwood.com: its reading pages.                                                                                     | Tinylytics' `script.js` through `public/js/analytics.js`, on the host throwingwood.com only (`TINYLYTICS_SITE`, `src/site/layout.mjs` `analytics`).                                                                                                                                                          |
| Throwing Wood App (App analytics) | `kBzN1rZU3w1qyYHdjiFm` | The game, on every client: the web game at play.throwingwood.com, the iPhone, iPad, Apple TV and Apple Vision Pro apps, and the Android app. | The collector, `POST https://tinylytics.app/collector/app/kBzN1rZU3w1qyYHdjiFm`, with the platform told apart in each request. The web: `src/net/counts.js` (the game's pages, its home included). The apps: throwingwood-apple `AppCounter` (its docs/ANALYTICS.md); Android: throwingwood-kotlin `Counts`. |

A page has one or the other, never both (`validate:site` and the site tests hold it):
the reading pages the website's counter; the game's pages (`/practice/`, `/p/<code>`,
`/settings/`) and its home (play.throwingwood.com/) the game's counts. The embed
(`/e/<code>`), `/handoff/` and `/pitchside/stats/` count nothing.

This page is the one list of the game's screens and actions, for every client. The web
defines a name first; the apps use the same name for the same thing. One dashboard holds
them all, and Tinylytics does not break screens or actions down by platform, so a name
must mean the same on every client, and a screen that exists on one device only carries
that device in its name (`/tv/...`, `/display/...`, `/vision/...`).

## The rules (every client)

- **Names from a fixed list only.** A client can count only the members of its two lists
  (`SCREENS` and `ACTIONS` in `src/net/counts.js`; `CountedScreen` and `CountedAction` in
  the apps), never a string from elsewhere: never a pitch's code or link, a page's
  address, a team, player or generated name, a member id, a score, a seed, a file name or
  anything typed. No per-throw events.
- **Batched.** Counts add up in memory as (kind, name) pairs and go at most every three
  minutes, and when the page is hidden or left (the app resigns or goes to the
  background): one POST of JSON, at most 100 events and 16 KB, fire and forget, never
  retried, dropped if it does not go.
- **Platform**, one spelling each: `Web` (the browser; Tinylytics' own default spelling
  for a web app), `iOS`, `iPadOS`, `macOS` (the iPhone app on a Mac), `tvOS`,
  `visionOS`, `Android`.
- **`app_version`**: the apps' marketing version (`CFBundleShortVersionString`). The web
  sends none: its version (1.28.0 and on) is not the apps' line and would sit beside
  theirs in one Versions list. The web is always its newest deploy.
- **`client_key`**: a random value made once per UTC day and held in memory only (the
  page, or the app while it runs), for Tinylytics' optional daily active count. Never
  derived from or kept with a member id.
- **A screen** is counted when it is shown and is another than the last screen counted,
  so a menu, a sheet or a card over a match and back is the same screen.
- **Kid matches**: only `match_started_kid` and `match_finished_kid` are counted from a
  Kid match; no screen, scene, level or resign inside one. Kid mode is gone from the web
  and the apps from 2.1 (Jamie, 2026-12-09), so these come only from the App Store's 2.0
  apps and from a web page on a 2.0 host's Kid pitch on 1.13.
- **Never in testing.** The web sends only from the deploy build on
  play.throwingwood.com (`config.counts`, written by `tools/build.mjs` when the game is
  on its own host, and checked against the page's host); every local build and test
  counts into `window.__kubb.counted` and sends nothing. The apps send only from Release
  builds on devices (`CountGate`).

## Screens

| Name                                                                                                           | Web | iPhone, iPad | Apple TV | Vision Pro | Android | When                                                              |
| -------------------------------------------------------------------------------------------------------------- | --- | ------------ | -------- | ---------- | ------- | ----------------------------------------------------------------- |
| `/home`                                                                                                        | yes | yes          |          |            | yes     | Home is shown (the web: the game's home, play.throwingwood.com/). |
| `/practice`                                                                                                    | yes | yes          |          |            | yes     | The practice pitch is shown.                                      |
| `/solo`                                                                                                        | yes | yes          |          |            | yes     | A match against the computer is shown.                            |
| `/watch`                                                                                                       | yes |              |          |            |         | The computer playing itself (the web's Watch the computer).       |
| `/online/lobby`                                                                                                | yes | yes          |          |            | yes     | A pitch's lobby is shown.                                         |
| `/online/match`                                                                                                | yes | yes          |          |            | yes     | A match on a pitch is shown, played or watched.                   |
| `/replay`                                                                                                      | yes | yes          |          |            | yes     | A finished match is shown from its replay.                        |
| `/settings`                                                                                                    | yes | yes          |          |            | yes     | Settings is shown (the web: `/settings/`).                        |
| `/tv/start`, `/tv/lobby`, `/tv/match`                                                                          |     |              | yes      |            |         | The TV's own screens (throwingwood-apple docs/ANALYTICS.md).      |
| `/display/start`, `/display/lobby`, `/display/match`                                                           |     | iPad         |          |            |         | An iPad as the pitch display.                                     |
| `/vision/home`, `/vision/life-size`, `/vision/tabletop`, `/vision/set-inspector`, `/vision/position-inspector` |     |              |          | yes        |         | The headset's own windows.                                        |

## Actions

| Name                                                                                                                               | Web | Apps                                    | When                                                                                                                                                                                               |
| ---------------------------------------------------------------------------------------------------------------------------------- | --- | --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `practice_started`                                                                                                                 | yes | iPhone, iPad, TV, Vision, Android       | A practice starts.                                                                                                                                                                                 |
| `match_started_solo`                                                                                                               | yes | iPhone, iPad, TV, Vision, Android       | A match against the computer starts.                                                                                                                                                               |
| `match_finished_solo`                                                                                                              | yes | iPhone, iPad, TV, Vision, Android       | Its winner card (once a match).                                                                                                                                                                    |
| `match_started_online`                                                                                                             | yes | iPhone, iPad, TV, iPad display, Android | A pitch's match starts, counted once a match by each device that plays it from its start, or hosts it as the TV or pitch display (`tv_match_started` and `display_match_started` before app 1.11). |
| `match_finished_online`                                                                                                            | yes | iPhone, iPad, TV, iPad display, Android | The winner card of a pitch's match this device played in or hosted as the TV or pitch display (`tv_match_finished` and `display_match_finished` before app 1.11).                                  |
| `match_started_kid`, `match_finished_kid`                                                                                          | yes | all                                     | In place of the two above for a Kid match, solo or on a Kid pitch.                                                                                                                                 |
| `match_resigned`                                                                                                                   | yes | iPhone, iPad, Android                   | RESIGN.                                                                                                                                                                                            |
| `scene_day`, `scene_beach`, `scene_night`, `scene_tournament`, `scene_court`, `scene_snow`, `scene_bw`, `scene_neon`, `scene_mars` | yes | iPhone, iPad, Vision, Android           | The scene a match starts in, a practice opens in, or the practice menu picks.                                                                                                                      |
| `opponent_beginner`, `opponent_club`, `opponent_pro`                                                                               | yes | iPhone, iPad, Vision, Android           | The computer's level when a solo match starts.                                                                                                                                                     |
| `pitch_created`                                                                                                                    | yes | iPhone, iPad, Android                   | A new pitch: START A PITCH (the web: the host's first arrival).                                                                                                                                    |
| `pitch_joined`                                                                                                                     | yes | iPhone, iPad, Android                   | Joining a pitch to play.                                                                                                                                                                           |
| `pitch_watched`                                                                                                                    | yes | iPhone, iPad, Android                   | Joining a pitch to watch (the web: `?observe=1`).                                                                                                                                                  |
| `share_card_made`                                                                                                                  | yes | iPhone, iPad, Android                   | GET THE LINK (the apps: SHARE AND MAKE THE REEL) is answered with a link.                                                                                                                          |
| `reel_shared`                                                                                                                      |     | iPhone, iPad                            | SHARE on a ready reel, in the apps that still make reels. Retired: the web sent it until 3.0.23.                                                                                                   |
| `old_data_refused`                                                                                                                 | yes | iPhone, iPad                            | A kept match from an engine this build does not carry is refused.                                                                                                                                  |
| `feedback_sent`                                                                                                                    | yes | iPhone, iPad, Android                   | Feedback is answered as sent.                                                                                                                                                                      |
| `watch_started`                                                                                                                    | yes |                                         | Watch the computer opens.                                                                                                                                                                          |
| `account_created`                                                                                                                  | yes | Android                                 | An account is made: the first sign-in of an address (Jamie, 2026-12-09: web first; the Android app sends it too). Never whose: no id, address, name, city or device.                               |
| `replay_opened`                                                                                                                    |     | iPhone, iPad, Vision, Android           | A shared match's link opened (Vision: the last throw's replay).                                                                                                                                    |
| `update_required_shown`                                                                                                            |     | iPhone, iPad                            | A card that says to update.                                                                                                                                                                        |
| `pitch_hosted`, `play_again`, `computer_added`, `attract_started`, `kiosk_joined`                                                  |     | TV, iPad display                        | The TV's and the pitch display's own actions.                                                                                                                                                      |
| `display_opened`                                                                                                                   |     | iPad display                            | The pitch display's own.                                                                                                                                                                           |
| `throw_by_holding_on`                                                                                                              |     | Vision                                  | Throw by holding turned on.                                                                                                                                                                        |

Retired names (counts already in the dashboard keep them): `throw_clock`, `throw_linear`,
`throw_direct` (with their Settings choice, 2026-12-03); `throw_timed`, `tv_match_started`,
`tv_match_finished`, `display_match_started`, `display_match_finished` (app 1.11,
throwingwood-apple PR 154).

## Changing the list

The web first: a member of `SCREENS` or `ACTIONS` in `src/net/counts.js`, a row here, its
call site and a line on `/privacy/` if it is a new kind of thing. Then the apps take the
same name for the same thing. Never reuse a name for another meaning: the dashboard keeps
every day's counts under the name they came in with.
