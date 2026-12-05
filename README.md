# Kubb: Throwing Wood on the web

Kubb, the lawn game of batons and kubbs, in the browser. The game is at
**https://play.throwingwood.com/** (installable, and practice, solo and watch play
offline); its website is **https://throwingwood.com/** (kubb.thingelstad.xyz until
2026-11-17, which now redirects there). The game began as Jamie Thingelstad's Playdate game
[Kubb: Throwing Wood](https://playdate.thingelstad.xyz/throwing-wood/); here the Kubb
Engine's Lua runs in a WebAssembly Lua VM, drawn on a canvas, with online play on a link
(start a pitch, send the link), a computer opponent and a practice pitch. The design is
`docs/DESIGN.md`; the working rules are `AGENTS.md`.

Playdate is a trademark of Panic Inc. This game is not made by Panic.

## Run it

Node 24 (`.nvmrc`). The game logic is the vendored engine's Lua, tested in kubb-engine.

```sh
npm ci
npm run check          # vendor and shared checks, tests, build, site checks
npm run golden         # the engine's whole golden corpus (minutes; check plays it when the engine changed)
npm run format:check   # prettier
npm run preview        # dist/ on http://127.0.0.1:4322, /p/<code> as live
npm run dev            # rebuild on change, plus the local pitch server on ws://127.0.0.1:8797
```

On play.throwingwood.com:

| Path         | What                                                                  |
| ------------ | --------------------------------------------------------------------- |
| `/`          | The game's home: PLAY ONLINE, PRACTICE, PLAY THE COMPUTER, your games |
| `/p/<code>`  | A pitch; `#<n>` opens its game `n`'s replay (not indexed)             |
| `/e/<code>`  | A pitch's replay alone, for embedding                                 |
| `/practice/` | The practice pitch                                                    |
| `/settings/` | The device's settings                                                 |

On throwingwood.com (a game path there answers 301 to play.):

| Path                                                                   | What                                                                                |
| ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `/`                                                                    | The landing page: what the game is, every platform, the nine scenes, the newsletter |
| `/ios/`                                                                | The iPhone, iPad, Apple TV and Vision Pro apps (src/site/site.mjs)                  |
| `/playdate/`                                                           | The Playdate game                                                                   |
| `/engine/`                                                             | The Kubb Engine                                                                     |
| `/kubb/`, `/throw/`, `/play-together/`, `/scenes/`, `/faq/`, `/press/` | Reading pages in Markdown (`content/`)                                              |
| `/rules/`                                                              | How Kubb is played, and the rules in full                                           |
| `/changelog/`                                                          | What's new                                                                          |
| `/love/`                                                               | Kubb sites we love                                                                  |
| `/pitchside/`                                                          | Kubb: Pitchside, with its support, privacy and stats pages                          |
| `/support/`                                                            | Quick answers and how to reach us (the App Store listing's Support URL)             |

Finished games offer **Pitchside stats** on their score sheet. You can also open a
completed standard-rules `.pkn` or `.txt` file directly in the [web report](https://throwingwood.com/pitchside/stats/).
The browser computes team comparisons, player statistics and turn summaries locally.

Every page is in `src/site/`: the landing pages and the game's home in `landing.mjs`,
rules, privacy, support and the game pages in `pages.mjs`, the Markdown pages from
`content/` through `markdown.mjs`. A path without its trailing slash
redirects to it (`infra/viewer-request.js`). The landing pages' pictures are real
captures in `public/landing/` (WebP; each `<img>` takes its size from the file).

## Deploy

Merging to `main` deploys from GitHub Actions: `KUBB_PRODUCTION=true npm run build`, then
`npm run deploy` as the delivery role (uploads, invalidates, compares the live bytes, and
updates the api function's code when it changed). Infrastructure changes run by hand as
the `cloud-engineer` profile, one named stack at a time:

```sh
AWS_PROFILE=cloud-engineer npm run infra:plan -- site
AWS_PROFILE=cloud-engineer npm run infra:apply -- site      # or pitches, or delivery
```

For iPhone pitch links the deploy build reads the plain repository variable
`APPLE_TEAM_ID`. When set, it publishes `/.well-known/apple-app-site-association`
as JSON for `/p/*`. Leaving the variable empty and deploying removes the association.
Other files, including old hashed assets used by open tabs, are retained.

## Hosting

| Piece       | Where                                                                                            |
| ----------- | ------------------------------------------------------------------------------------------------ |
| Site        | S3 + CloudFront, stack `kubb-xyz-site`, `us-east-1`                                              |
| Live play   | Cloudflare pitch server (`backend/pitch-server`), and the api, stack `throwing-wood-pitches`     |
| Deploy role | GitHub OIDC, stack `kubb-xyz-delivery`                                                           |
| DNS         | `throwingwood.com` zone (and the old name in `thingelstad.xyz`), records owned by the site stack |
| AWS account | `<account>`                                                                                      |
| Access logs | CloudWatch `/kubb-xyz/web-access`, 731 days, no client IPs                                       |

## Licence

The browser game and its backend are under the [MIT licence](LICENSE). The
vendored [Kubb Engine](vendor/engine/LICENSE) also uses MIT. The fonts use the SIL
Open Font License 1.1. See the notices for [Londrina Solid](public/fonts/OFL-LondrinaSolid.txt),
[Inter](public/shared/fonts/OFL-Inter.txt) and [Inter Tight](public/shared/fonts/OFL-InterTight.txt).

The report uses the [tagged Planet Kubb Notation reader](vendor/pk-kubb-score/SOURCE.json).
Its generated parser includes code from [Peggy](vendor/pk-kubb-score/LICENSE-Peggy.txt). The unmodified
US Nationals test score credits ChrisHodges in the file and comes from the Planet Kubb
archive, which published its content under Creative Commons BY-SA.
