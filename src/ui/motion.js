// The game's small moments (web 3.1.25; Jamie, 2026-12-15: "We need to add some animation
// and impact to certain game events"): a number that counts to its new value, and a
// picture that flies from one place to another. Each is skipped under Reduce Motion: the
// number is simply the new one, the picture is simply where it lands.
//
//   reducedMotion()                       the player asked for less motion
//   countTo(el, from, to, { ms, format }) -> stop: el's text runs from `from` to `to`
//   countMs(from, to)                     how long a count runs (longer for more)
//   flyTo(picture, from, to, { ms })      -> Promise: a copy of `picture` flies from
//                                         rect `from` to rect `to` and is gone
//   bump(el, cls)                         plays a CSS class's one-shot animation again
//   setFrames(fn)                         tests: what runs a frame (null: the browser's)

const count = (n) => Number(n || 0).toLocaleString("en-US");

export function reducedMotion() {
  return !!globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
}

// A count is quick for a few chips and never longer than about a second and a half.
export function countMs(from, to) {
  const d = Math.abs(Number(to) - Number(from));
  if (!d) return 0;
  return Math.round(Math.min(1400, 450 + 180 * Math.log10(1 + d)));
}

// What asks for the next frame: the browser's requestAnimationFrame, or a test's clock.
let frames = null;
export function setFrames(fn) {
  frames = fn;
}

// eases out, so the last chips land slowly and the number settles
const ease = (t) => 1 - Math.pow(1 - t, 3);

export function countTo(
  el,
  from,
  to,
  { ms = countMs(from, to), format = count } = {},
) {
  const a = Number(from) || 0;
  const b = Number(to) || 0;
  const raf = frames ?? globalThis.requestAnimationFrame;
  if (!el || a === b || !ms || reducedMotion() || !raf) {
    if (el) el.textContent = format(b);
    return () => {};
  }
  let stopped = false;
  let start = null;
  el.classList.add("counting");
  const step = (now) => {
    if (stopped) return;
    start ??= now;
    const t = Math.min(1, (now - start) / ms);
    el.textContent = format(Math.round(a + (b - a) * ease(t)));
    if (t < 1) raf(step);
    else el.classList.remove("counting");
  };
  el.textContent = format(a);
  raf(step);
  return () => {
    stopped = true;
    el.classList.remove("counting");
    el.textContent = format(b);
  };
}

// A copy of `picture` (an element, cloned) laid over the page at rect `from`, moved and
// shrunk to rect `to`, then removed. Resolves when it lands.
export function flyTo(picture, from, to, { ms = 650 } = {}) {
  const doc = globalThis.document;
  if (!picture || !from || !to || !doc || reducedMotion())
    return Promise.resolve();
  const ghost = picture.cloneNode(true);
  ghost.classList.add("flying");
  ghost.setAttribute("aria-hidden", "true");
  Object.assign(ghost.style, {
    position: "fixed",
    left: `${from.left}px`,
    top: `${from.top}px`,
    width: `${from.width}px`,
    height: `${from.height}px`,
    margin: "0",
    zIndex: "1000",
    pointerEvents: "none",
    transformOrigin: "0 0",
  });
  doc.body.append(ghost);
  if (typeof ghost.animate !== "function") {
    ghost.remove();
    return Promise.resolve();
  }
  const dx = to.left + to.width / 2 - (from.left + from.width / 2);
  const dy = to.top + to.height / 2 - (from.top + from.height / 2);
  const s = Math.max(
    0.12,
    Math.min(to.width / from.width, to.height / from.height),
  );
  // a little rise first, then into the target, small
  const run = ghost.animate(
    [
      { transform: "translate(0, 0) scale(1)", opacity: 1 },
      {
        transform: `translate(${dx * 0.35}px, ${dy * 0.35 - 40}px) scale(${0.5 + s / 2})`,
        opacity: 1,
        offset: 0.4,
      },
      {
        transform: `translate(${dx + (from.width * (1 - s)) / 2}px, ${dy + (from.height * (1 - s)) / 2}px) scale(${s})`,
        opacity: 0.6,
      },
    ],
    { duration: ms, easing: "cubic-bezier(.45,0,.3,1)", fill: "forwards" },
  );
  return run.finished.catch(() => {}).then(() => ghost.remove());
}

// A one-shot CSS animation on `el`, played again even when the class is on already.
export function bump(el, cls = "bump") {
  if (!el || reducedMotion()) return;
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
  el.addEventListener("animationend", () => el.classList.remove(cls), {
    once: true,
  });
}
