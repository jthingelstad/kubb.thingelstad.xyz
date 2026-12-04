// The throw as a heads-up display (the owner, 2026-12-04, of the hidden bar: "I don't
// want to use that same visual because it's really heavy. Think more like a heads up
// display, something that's kind of transparent and light that appears when you start
// pulling down"). The same bar as render/linear.js, on its geometry (linearGeometry,
// armY), so the pull, the sweep and the tap read the same, but drawn as light marks over
// the pitch: a thin rail, the power band as a few light stripes, the release band as one
// bright solid mark, a small knob, and the words beside it with no plate.
//
// st is the dial's state as the timed release fills it (game.js timedDial): arm, back,
// phase, powerLo/Hi, releaseLo/Hi, prompt, distance, promptFill. mono: Black & White, where every
// pixel is black or white, so nothing is see-through there.
import { FONT } from "./palette.js";
import { armY } from "./linear.js";

export const hudTune = {
  rail: 4, // px: the rail's width
  band: 16, // px: the bands' width, centred on the rail
  knob: 10, // px: the knob's radius
  railAlpha: 0.45,
  stripeAlpha: 0.7,
  shadow: "rgba(0, 0, 0, 0.35)", // the soft shadow under every mark, for light ground
  light: "#ffffff",
  release: "#ffd23f", // the solid mark: the game's go colour, marigold
  text: 17, // px: the prompt's size
};

// g: linearGeometry of the box (with the summon's offset); alpha: the fade.
export function drawThrowHud(ctx, g, st, { alpha = 1, mono = false } = {}) {
  const t = hudTune;
  const x = g.chanX + g.chanW / 2;
  const top = armY(g, Math.min(180, (st.releaseHi ?? 90) + 50));
  const bottom = armY(
    g,
    -Math.min(180, Math.max(st.powerHi ?? 120, st.back ?? 0) + 20),
  );
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.lineCap = "round";
  const soft = (fn) => {
    if (!mono) {
      ctx.shadowColor = t.shadow;
      ctx.shadowBlur = 4;
      ctx.shadowOffsetY = 1;
    }
    fn();
    ctx.shadowColor = "transparent";
  };
  const light = mono ? "#ffffff" : t.light;
  const dark = "#000000";
  // the rail
  soft(() => {
    ctx.globalAlpha = alpha * (mono ? 1 : t.railAlpha);
    ctx.strokeStyle = light;
    ctx.lineWidth = t.rail;
    ctx.beginPath();
    ctx.moveTo(x, top);
    ctx.lineTo(x, bottom);
    ctx.stroke();
  });
  if (mono) {
    // a black edge on each side so the white rail reads on white snow too
    ctx.strokeStyle = dark;
    ctx.lineWidth = 1;
    for (const dx of [-t.rail / 2 - 0.5, t.rail / 2 + 0.5]) {
      ctx.beginPath();
      ctx.moveTo(x + dx, top);
      ctx.lineTo(x + dx, bottom);
      ctx.stroke();
    }
  }
  // home: a short cross tick where the pull starts
  ctx.globalAlpha = alpha * (mono ? 1 : 0.8);
  ctx.strokeStyle = light;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x - t.band / 2, g.y0);
  ctx.lineTo(x + t.band / 2, g.y0);
  ctx.stroke();
  // the power band: light stripes across the rail
  if (st.powerLo != null && st.powerHi != null) {
    const y1 = armY(g, -st.powerLo);
    const y2 = armY(g, -st.powerHi);
    const reached = (st.back ?? 0) >= st.powerLo;
    soft(() => {
      ctx.globalAlpha = alpha * (mono ? 1 : reached ? 1 : t.stripeAlpha);
      ctx.strokeStyle = light;
      ctx.lineWidth = 2;
      const n = Math.max(2, Math.round(Math.abs(y2 - y1) / 5));
      for (let i = 0; i <= n; i++) {
        const y = y1 + ((y2 - y1) * i) / n;
        ctx.beginPath();
        ctx.moveTo(x - t.band / 2, y);
        ctx.lineTo(x + t.band / 2, y);
        ctx.stroke();
      }
    });
  }
  // the release band: one solid mark
  if (st.releaseLo != null && st.releaseHi != null) {
    const y1 = armY(g, st.releaseLo);
    const y2 = armY(g, st.releaseHi);
    soft(() => {
      ctx.globalAlpha = alpha;
      ctx.fillStyle = mono ? light : t.release;
      const w = t.band + 2;
      ctx.beginPath();
      ctx.roundRect(x - w / 2, Math.min(y1, y2), w, Math.abs(y2 - y1), 3);
      ctx.fill();
      if (mono) {
        ctx.strokeStyle = dark;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    });
  }
  // how far it was pulled, once it swings: a small notch on the rail
  if (st.phase === "swinging" && st.back) {
    ctx.globalAlpha = alpha * (mono ? 1 : 0.7);
    ctx.strokeStyle = light;
    ctx.lineWidth = 2;
    const y = armY(g, -st.back);
    ctx.beginPath();
    ctx.moveTo(x - t.band / 2 - 3, y);
    ctx.lineTo(x + t.band / 2 + 3, y);
    ctx.stroke();
  }
  // the knob
  const ky = armY(g, st.arm ?? 0);
  soft(() => {
    ctx.globalAlpha = alpha * (mono ? 1 : 0.95);
    ctx.fillStyle = light;
    ctx.beginPath();
    ctx.arc(x, ky, t.knob, 0, Math.PI * 2);
    ctx.fill();
  });
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = dark;
  ctx.lineWidth = mono ? 2 : 1.5;
  ctx.beginPath();
  ctx.arc(x, ky, t.knob, 0, Math.PI * 2);
  ctx.stroke();
  // the words beside the knob, toward the screen's middle, with no plate
  const text = [st.prompt, st.distance].filter(Boolean).join(" · ");
  if (text) {
    const left = g.tabDir < 0;
    const tx = left ? x - t.band - 10 : x + t.band + 10;
    const ty = Math.max(top + 10, Math.min(bottom - 10, ky));
    ctx.font = `${t.text}px ${FONT.display}`;
    ctx.textAlign = left ? "right" : "left";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = dark;
    ctx.lineWidth = 3.5;
    ctx.strokeText(text, tx, ty);
    // a watched turn's WATCH is on the thrower's team colour (st.promptFill)
    ctx.fillStyle = mono ? light : st.promptFill || light;
    ctx.fillText(text, tx, ty);
  }
  ctx.restore();
}
