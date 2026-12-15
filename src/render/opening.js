import { lookAt } from "../game/scenes.js";
import { Stage } from "./scenes.js";

// when the opening's camera comes to rest, in seconds
export const OPENING_SETTLED = 2.94;

// Orbit the king with a level camera, leaving the sky for the title. The
// portrait lens keeps the king and its shadow in view on a narrow phone.
export function openingCamera(width, height, seconds) {
  const smooth = (x) => x * x * (3 - 2 * x);
  const phase = Math.min(1, seconds / OPENING_SETTLED);
  const arc = 0.66 * phase + 0.34 * smooth(phase);
  const wide = smooth(
    Math.max(0, Math.min(1, (width / height - 0.55) / 0.254)),
  );
  const fit = (portrait, landscape) => portrait + (landscape - portrait) * wide;
  const angle = fit(-0.268, 0.02) + fit(0.27, 0.091) * arc;
  const r = 1.082 - 0.158 * arc;
  const distance = fit(0.717, 1.655) * r;
  const x = -Math.sin(angle) * distance + fit(0.032, 0.052) * (arc - 0.5);
  const y = 4 - Math.cos(angle) * distance;
  const z = fit(0.45, 0.437) * r;
  const h = height / Math.min(width / 400, height / 240);
  return lookAt(
    [x, y, z],
    [x + Math.sin(angle), y + Math.cos(angle), z],
    fit(0.301, 0.862) * h,
    200,
    120 + 0.207 * h,
  );
}

// One small display scene. No session, network or dependency on the player's
// current match. The modal owns its lifetime, skip and fade even without JS here.
// `still`: the Park at rest, where the opening's camera settles, drawn again only when
// the canvas changes size (behind the PLAY tab, src/ui/look/shell.jsx).
export function openingPark(canvas, { still = false } = {}) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const stage = new Stage({ reduced: false });
  const items = [{ id: "king", kind: "king", x: 0, y: 4, z: 0.15 }];
  for (const [team, y] of [
    ["A", 0],
    ["B", 8],
  ]) {
    for (let x = -2; x <= 2; x++)
      items.push({ id: team + x, kind: "kubb", team, x, y, z: 0.075 });
  }
  for (const x of [-2.5, 2.5])
    for (const y of [0, 4, 8])
      items.push({ id: `pin${x},${y}`, kind: "stake", x, y, z: 0.075 });
  const park = { items, surface: "grass", set: "classic" };
  const start = performance.now();
  let last = -Infinity;
  let drawn = "";
  function frame(now) {
    if (!canvas.isConnected) return;
    if (now - last >= 1000 / 30 - 1) {
      const { clientWidth: width, clientHeight: height } = canvas;
      const size = `${width}x${height}x${devicePixelRatio}`;
      if (width && height && !(still && size === drawn)) {
        drawn = size;
        const dpr = Math.min(
          devicePixelRatio,
          2,
          Math.sqrt(2650000 / (width * height)),
        );
        const w = Math.round(width * dpr),
          h = Math.round(height * dpr);
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w;
          canvas.height = h;
        }
        const time = still ? OPENING_SETTLED : (now - start) / 1000;
        stage.draw(
          ctx,
          { width, height, dpr },
          openingCamera(width, height, time),
          park,
          2.65 + time,
        );
      }
      last = now;
    }
    requestAnimationFrame(frame);
  }
  frame(start);
}
