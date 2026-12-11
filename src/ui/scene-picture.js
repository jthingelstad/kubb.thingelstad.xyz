// A scene's picture, the one way every screen shows a scene (Jamie, 2026-12-11: "the
// images for each scene showing right... in the pitch list on the main screen that same
// image should be shown"): Pick a pitch's rows and By scene, the Backyard, a pitch's
// card, every scene picker, Make a pitch, the lobby, the welcome and Playing now.
//
// Each scene's postcard (src/render/postcard.js) is drawn once a page, one scene a
// frame, and kept as an image every picture of that scene then shows. Until it is drawn,
// or where nothing can draw, the picture is the scene's sky over its ground
// (`.scene-pic` in public/game.css).
//
//   scenePicture(id, { cls }) -> span.scene-pic[data-scene] (img inside once drawn)
//   fillScenePicture(el)      -> draws into a page's own span (the Backyard row)
import { h } from "./dom.js";
import { drawPostcard } from "../render/postcard.js";

// CSS px of the one drawing, at 2x; every picture shows it cut to its own box
export const PICTURE = { width: 192, height: 112 };

const drawn = new Map(); // scene id -> data URL, or null when it could not draw
const waiting = new Map(); // scene id -> [callbacks]
let raf = 0;

function drawNext() {
  raf = 0;
  const [id, calls] = waiting.entries().next().value ?? [];
  if (!id) return;
  waiting.delete(id);
  let url = null;
  try {
    const canvas = document.createElement("canvas");
    if (drawPostcard(canvas, id, { W: PICTURE.width, H: PICTURE.height }))
      url = canvas.toDataURL("image/png");
  } catch (err) {
    console.warn(`The ${id} scene's picture did not draw:`, err);
  }
  drawn.set(id, url);
  for (const call of calls) call(url);
  if (waiting.size) raf = requestAnimationFrame(drawNext);
}

function whenDrawn(id, call) {
  if (drawn.has(id)) return call(drawn.get(id));
  if (
    typeof document === "undefined" ||
    typeof requestAnimationFrame !== "function"
  )
    return;
  if (waiting.has(id)) waiting.get(id).push(call);
  else waiting.set(id, [call]);
  if (!raf) raf = requestAnimationFrame(drawNext);
}

// Shows scene `el.dataset.scene` in `el` (its sky over its ground until drawn).
export function fillScenePicture(el) {
  if (!el) return el;
  const id = el.dataset.scene || "day";
  el.dataset.scene = id;
  el.classList.add("scene-pic");
  el.setAttribute("aria-hidden", "true");
  whenDrawn(id, (url) => {
    // the element may show another scene by now
    if (!url || el.dataset.scene !== id) return;
    let img = el.querySelector(":scope > img");
    if (!img) {
      img = h("img", { alt: "", decoding: "async" });
      el.append(img);
    }
    img.src = url;
    el.dataset.drawn = "1";
  });
  return el;
}

// A new picture of scene `id`; `cls` adds the screen's own classes ("pick-pic").
export function scenePicture(id, { cls = "" } = {}) {
  const el = h(`span.scene-pic${cls ? `.${cls.split(/\s+/).join(".")}` : ""}`, {
    "data-scene": id ?? "day",
  });
  return fillScenePicture(el);
}
