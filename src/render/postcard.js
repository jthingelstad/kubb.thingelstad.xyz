// A scene's postcard: the pitch drawn small in scene `id` through a Stage of its own,
// from behind the near baseline, low, looking down the pitch to past the far end, so its
// sky and what stands round it show. The scene tiles' pictures (src/ui/scene-tiles.js):
// the Game draws them over its own pitch (Game.sceneThumb), and a page with no match
// behind it (the home's pitch card, Make a pitch, Settings) draws the bare pitch with
// postcards(), never flat colour blocks (Jamie, 2026-12-11: the picker "doesn't load
// the scene images").
import { Stage } from "./scenes.js";
import { lookAt } from "../game/scenes.js";
import { optionRows } from "../net/lobby.js";

// lookAt's eye, target, focal length
export const POSTCARD_CAM = [[0.6, -5.2, 1.5], [0, 9, 0.9], 330];

// The scene on its own ground and with its own set (engine 0.14: the scene decides
// them), `surface` shown where the scene allows it. Without a room engine, as given.
function groundOf(id, surface, set) {
  try {
    const card = optionRows(id);
    const row = card.rows.find(([k]) => k === "surface");
    return {
      surface: row?.[2].some(([s]) => s === surface)
        ? surface
        : (card.defaults?.surface ?? surface),
      set: card.defaults?.set ?? set,
    };
  } catch {
    return { surface, set };
  }
}

// Draws into `canvas` at W x H CSS px, 2x. False when the canvas cannot draw.
export function drawPostcard(
  canvas,
  id,
  { W = 96, H = 56, surface, set, pitchFrame = "A", pitch, items = [] } = {},
) {
  if (!canvas?.getContext) return false;
  const dpr = 2;
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  const ctx = canvas.getContext("2d");
  if (!ctx) return false;
  const stage = new Stage({ skin: false, reduced: true });
  stage.use(id);
  stage.draw(ctx, { width: W, height: H, dpr }, lookAt(...POSTCARD_CAM), {
    ...groundOf(id, surface, set),
    pitchFrame,
    pitch,
    items,
  });
  return true;
}

// The Game's place in sceneThumb and sceneTiles for a page with no match: each
// scene's own picture over the bare pitch.
export function postcards() {
  return {
    sceneThumb: (canvas, id, W = 96, H = 56) =>
      drawPostcard(canvas, id, { W, H }),
  };
}
