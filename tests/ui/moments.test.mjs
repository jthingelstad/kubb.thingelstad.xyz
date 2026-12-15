// The game's small moments (web 3.1.25, src/ui/motion.js): a number counts to its new
// value frame by frame and lands on it, Reduce Motion shows the new number at once, the
// end card has HOME, and its badge levels carry their order for the stagger.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeDom, byTest } from "./fake-dom.mjs";

fakeDom();
const { countTo, countMs, setFrames } = await import("../../src/ui/motion.js");
const { endCard, END_TEXT } = await import("../../src/ui/end-card.js");

// frames by hand: each step() runs the next one queued, at `now`
function handFrames() {
  const queue = [];
  setFrames((fn) => queue.push(fn));
  return (now) => queue.shift()?.(now);
}

test("a count runs from the old number to the new and lands on it", () => {
  const step = handFrames();
  const el = document.createElement("span");
  countTo(el, 1200, 1240, { ms: 1000 });
  assert.equal(el.textContent, "1,200", "starts at the old balance");
  assert.ok(el.classList.contains("counting"));
  step(0);
  step(500);
  const mid = Number(el.textContent.replace(",", ""));
  assert.ok(mid > 1200 && mid < 1240, `between: ${mid}`);
  step(1000);
  assert.equal(el.textContent, "1,240");
  assert.equal(el.classList.contains("counting"), false);
  setFrames(null);
});

test("a count stopped early shows the new number; down counts too", () => {
  const step = handFrames();
  const el = document.createElement("span");
  const stop = countTo(el, 1200, 200, { ms: 1000 });
  step(0);
  step(300);
  assert.notEqual(el.textContent, "200");
  stop();
  assert.equal(el.textContent, "200");
  step(400);
  assert.equal(el.textContent, "200", "a stopped count draws nothing more");
  setFrames(null);
});

test("Reduce Motion: the new number at once", () => {
  handFrames();
  const before = globalThis.matchMedia;
  globalThis.matchMedia = (q) => ({ matches: q.includes("reduce") });
  try {
    const el = document.createElement("span");
    countTo(el, 0, 1240);
    assert.equal(el.textContent, "1,240");
  } finally {
    globalThis.matchMedia = before;
    setFrames(null);
  }
});

test("a count's length: none for no change, longer for more, never long", () => {
  assert.equal(countMs(5, 5), 0);
  assert.ok(countMs(0, 40) < countMs(0, 4000));
  assert.ok(countMs(0, 1e9) <= 1400);
});

const need = {
  winner: { winner: "A", how: "Ole toppled the king" },
  standing: { A: 0, B: 2 },
};
const sides = {
  A: [{ name: "Ole", face: {} }],
  B: [{ name: "Club Bot", face: { bot: "club" } }],
};

test("the end card: HOME last, not the go, and it goes home", () => {
  let went = 0;
  const c = endCard({
    need,
    me: "A",
    sides,
    replay: () => {},
    share: () => {},
    again: { run: () => {} },
    home: () => went++,
  });
  const btns = c.el.querySelectorAll(".btn");
  const last = btns[btns.length - 1];
  assert.equal(last.dataset.test, "end-home");
  assert.equal(last.textContent, END_TEXT.home);
  assert.doesNotMatch(last.className, /\bgo\b/);
  last.dispatch("click");
  assert.equal(went, 1);
  // without a way home, no HOME
  const none = endCard({ need, me: "A", sides, again: { run: () => {} } });
  assert.equal(byTest(none.el, "end-home"), null);
});

test("the end card's badge levels carry their order for the stagger", () => {
  const c = endCard({ need, me: "A", sides, home: () => {} });
  c.setBadges(
    Array.from({ length: 7 }, (_, i) => ({
      id: `b${i}`,
      to: "club",
      name: "B",
    })),
  );
  const order = [...c.el.querySelectorAll(".end-badge")].map(
    (b) => b.dataset.i,
  );
  assert.deepEqual(order, ["0", "1", "2", "3", "4", "5", "5"]);
});
