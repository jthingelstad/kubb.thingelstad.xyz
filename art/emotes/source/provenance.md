# Emote source artwork

The wooden king, kubb, and baton are based on Throwing Wood's own set artwork in `public/art/avatars`. The sprite layer files use the approved roughs as the visual reference. The art direction uses a bold dark outline, flat honey and caramel wood, restrained grain, and a simple face with a clear attitude at phone size. The figures retain the real piece silhouettes.

- **Classic king and kubb.** ImageGen cutouts referenced the original Park avatar pieces for the crown, bands, shape, and shading. The plain sprites carry expressive faces and set colors as editable drawing layers.
- **Laughing Kubb, Crying Baton, Side-Eye King, and Kubb Gasp.** ImageGen drew the expressions on the Kubb pieces. The faces are part of those four sprite layers. Body motion, tear paths, and impact marks are separate layers.
- **Spruce, flame, chipper, and popcorn tub.** ImageGen produced transparent sprites in the same ink and flat-color style for the initial animation studies.
- **Workshop atlas.** ImageGen used the Park kubb avatar as its reference. The sprite brief called for a compact wood-handled carpenter's hammer, hand saw, and sanding block with no backgrounds or lettering.
- **Pitch atlas.** ImageGen used the same reference for an angular rover, little canopy, bronze handbell, and two-ball snowman. Each prop is isolated and cropped for use as a source layer.
- **Speech bubbles.** The three original match PNGs supply the straight edges, corner curves, tails and shadow. The build joins the straight halves for the collection shell and derives the Club and Pro outlines from the same four masters. The emote's roster tier selects its outline.
- **Flags.** Flagpedia's national flag PNGs preserve the country colors, proportions, and symbols. The flag motion is shared and the cloth dimensions accommodate both rectangular and square flags. The roster links to organized kubb results or an organizer for each selection. [Flag source](https://flagpedia.net/download/api)

Keep the raster source cutouts and the motion recipe for revisions. The artboard, placement and alpha tests are the same for the photographed review and transparent export. Flat props and effects such as stakes, ears of steam, sparks, chips and chalk are defined in the drawing layer. The default-player bubbles, near and crowd shells, and empty button remain separate from the animated foregrounds.

## Launch edit

Crying Baton and Side-Eye King use the original cutouts and motion curves. Laughing Kubb keeps the illustrated laugh. The other performances use the wood, crown and end grain of the same source cutouts. The drawing layer fills the face area with a clear band of wood and animates separate eyes, brows, mouths, blush and accessories. The artist can change the face on one beat without changing the path of the piece. Props and unused first-draft sprites remain available for later edits.

## Expansion

The original face and wood layers carry the 36 additions. New hands, effects and props are canvas paths in `tools/draw.js`. Jackpot’s `prize.png` is a copy of the counter icon produced by `tools/build-chips.mjs`. The six flags keep their original national artwork and source links. Each bearer has a separate expression track.

For flying pieces, use `spin: true` to put the pivot at the center. Give `flight` the release and landing keys plus the height of the arc. Use unwrapped degrees for complete turns. Check both the apex and every contact at match size. In Kubberwheel the baton must clear the stationary kubb, including the corners. Nice Raise uses a planted corner instead of the center pivot through the lift.
