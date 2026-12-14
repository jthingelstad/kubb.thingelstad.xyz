# Throwing Wood emotes

[Open the review gallery](review/index.html) for the full 72, including the [new 36](review/index.html?group=new), [batons](review/index.html?group=batons), [drilling](review/index.html?group=drill) and [flags](review/index.html?group=flags). [Match view](review/match.html) plays a selected emote from the far, near or spectator position. [Contact sheets](review/contacts.html) show the early and payoff poses. Notes entered in the gallery can be exported as JSON by emote ID.

The launch edit contains 28 Beginner, 23 Club and 15 Pro reactions, plus six country flags. Each has an emotion tag in the roster and catalog. The eight defaults are identified in the catalog. The send control is the blank cream bubble in `public/art/emotes/button.png`. Its accessible name is **Emotes**.

[Chips preview](review/match.html#chips) shows the 24 pt counter icon with a sample balance and the 14 pt icon next to price text. The two transparent PNGs and their metadata are under [`public/art/emotes/chips`](../../public/art/emotes/chips/index.json).

[Review notes](review/review-notes.md) explain the edit. The first 36 match `ad274e08` byte for byte. The first draft is archived at `f980a8bd`.

## Source and exports

- [Roster and animation briefs](source/roster.json) hold names, stable IDs, suggested tiers, scenes, sets and country references. The additions have `edition: 2` and a `lead` character. `phase: "drill"` marks a drill reaction. These labels support discovery and do not restrict who can send one.
- [Motion source](source/motions.mjs) has editable choreography. [Default motion proof](source/default-motion-proof.json) carries the approved reference poses for the original examples, including the retained Crying Baton. Each new expression beat specifies the time, eyes, mouth, optional gaze direction and optional blush. [Drawing tools](tools/draw.js) implement the prop, face and animation layers. [Sprite provenance](source/provenance.md) describes the source pieces and the art direction.
- Source art is composed at 4× on a 164 × 124 pt artboard. The catalog contains 3× transparent Animated PNGs at 492 × 372 px, with a separate 80 × 68 pt bubble anchored at (16, 28). Place the bubble under the full transparent foreground using the same bounds. The crowd preview scales both down together. The usual timing is 60 frames at 24 fps with a one-shot 2.5 second play and a fully transparent last frame.

### One outline per emote

The emote’s `tier` fixes its outline everywhere. The player’s level, ownership, price and sender never affect the color.

| Level                                        | Outer stroke             | Example      |
| -------------------------------------------- | ------------------------ | ------------ |
| [Beginner](review/index.html?group=beginner) | Original black `#211a12` | Crying Baton |
| [Club](review/index.html?group=club)         | Marigold `#f2b705`       | Popcorn Kubb |
| [Pro](review/index.html?group=pro)           | Violet `#8e44ad`         | Wood Chipper |

The six flags have no tier and keep the original black outline. Leave the blank send button alone.

Choose `catalog.bubbleShellsByTier?.[emote.tier]?.[role] ?? catalog.bubbleShells[role]`. Use `collection` for the tail-free grid, shop, Inspect and contact sheets. Only the tail changes in play. Use `opponent` for the top, `you` for the bottom and `spectator` for the side.

[The outline generator](tools/bubble-outlines.mjs) runs with the art build. It recolors only the existing stroke, including the tail. Keep the cream fill, stroke width, shadow, size and transparent margins intact. Add no trim, symbols or stars. For a new reaction, assign its tier in the roster and reuse these shells. Keep the foreground transparent.

### Rebuild and review

Run these tools from the repository root with Node, FFmpeg and Chromium installed. The builder uses the project's Playwright package. Set `CHROMIUM_EXECUTABLE` when using a system browser or `PLAYWRIGHT_MODULE` when using a separate Playwright installation.

```sh
node art/emotes/tools/build.mjs
node art/emotes/tools/build-review.mjs
node art/emotes/tools/review-sheets.mjs
node art/emotes/tools/build-chips.mjs
```

Pass stable IDs to `build.mjs` to revise particular exports. Set `EMOTE_PRUNE_OLD=1` to discard superseded files from a local review branch. Visual reviews should compare the early pose, the payoff and the readable hold at match size. The builder checks frame count, delays, alpha, clipping and the final frame. Render reports and contact sheets are in the review folder.

## Data delivery

`public/art/emotes/catalog.json` is the versioned contract for a downloaded catalog. Relative asset paths resolve against that catalog URL. The JSON references content-addressed APNG and still files, with a stable emote ID, full animation SHA-256 and a catalog revision. Identity stays with the ID when an asset changes. Keep assets referenced by older catalogs available through the transition.

The animations are not in git: publish them to the site bucket with `node tools/emotes.mjs publish` before merging a catalog that names them (docs/EMOTES.md "Where the art lives"). The eventual web and Apple readers can retain a last-known-good compatible catalog, validate downloaded assets and ignore unknown IDs or unsupported schema versions. Clients can request individual animations as needed. This batch contains the art and review tools. Client loading, ownership, purchasing and pitch messages are separate follow-up work.
