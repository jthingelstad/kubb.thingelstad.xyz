// The match screens' strip, steps and hint (src/game/look-parts.jsx, web 3.1.8) and the end
// card's chips row (src/ui/end-chips.jsx), Preact components drawn into the small stand-in DOM (tests/ui/fake-dom.mjs) through the
// bridge's element(), as src/game/hud.js uses them: the step now and the ones done,
// two rows in the rail, the hint's words and gold, hidden when they say nothing.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeDom } from "../ui/fake-dom.mjs";

fakeDom();
const { element } = await import("../../src/ui/preact/bridge.js");
// a count (src/ui/motion.js) runs its frames at once here
const { setFrames } = await import("../../src/ui/motion.js");
let clock = 0;
setFrames((step) => step((clock += 10_000)));
const { LookSteps, LookHint, LookStrip, STEPS } =
  await import("../../src/game/look-parts.jsx");
const { Hud } = await import("../../src/game/hud.js");
const { EndChips, CHIP_ART, matchPayment } =
  await import("../../src/ui/end-chips.jsx");

test("the steps: the one now in gold, the ones before it done", () => {
  const v = element(LookSteps, { shown: true, now: "power" });
  const el = v.el;
  assert.equal(el.tagName.toLowerCase(), "ol");
  assert.equal(el.dataset.test, "look-steps");
  assert.equal(el.hidden, false);
  const lis = el.childNodes.filter((n) => n.tagName);
  assert.deepEqual(
    lis.map((li) => li.textContent),
    STEPS.map((w, i) => `${i + 1}${w}`),
  );
  assert.deepEqual(
    lis.map((li) => li.className),
    ["look-step is-done", "look-step is-now", "look-step"],
  );
  // in the rail: two rows; hidden when not the thrower's aim; the same element
  v.update({ shown: false, now: "release", row: true });
  assert.equal(v.el, el);
  assert.equal(el.hidden, true);
  assert.match(el.className, /\brow\b/);
  v.unmount();
});

test("the hint: its words, gold while the stroke runs, hidden when empty", () => {
  const v = element(LookHint, { text: "THROW" });
  const el = v.el;
  assert.equal(el.textContent, "THROW");
  assert.equal(el.hidden, false);
  assert.doesNotMatch(el.className, /\bgold\b/);
  v.update({ text: "RELEASE", gold: true });
  assert.equal(el.textContent, "RELEASE");
  assert.match(el.className, /\bgold\b/);
  v.update({ text: "" });
  assert.equal(el.hidden, true);
  v.unmount();
});

test("the hint is the THROW button only while it may throw (web 3.1.15)", () => {
  const v = element(LookHint, { text: "THROW" });
  const el = v.el;
  assert.equal(el.tagName.toLowerCase(), "button");
  assert.equal(el.disabled, true, "a word only: never a press");
  assert.equal(el.getAttribute("aria-hidden"), "true");
  assert.doesNotMatch(el.className, /\bact\b/);
  v.update({ text: "THROW", act: true });
  assert.equal(v.el, el, "the same element");
  assert.equal(el.disabled, false);
  assert.match(el.className, /\bact\b/);
  assert.equal(el.getAttribute("aria-hidden"), null);
  v.update({ text: "WATCH", act: false });
  assert.equal(el.disabled, true);
  v.unmount();
});

test("the end card's chips: hidden until a payment, then what it paid and the balance", () => {
  const v = element(EndChips, { paid: null });
  const el = v.el;
  assert.equal(el.dataset.test, "end-chips");
  assert.equal(el.hidden, true);
  v.update({ paid: { amount: 40, balance: 1240 } });
  assert.equal(v.el, el);
  assert.equal(el.hidden, false);
  const kids = el.childNodes.filter((n) => n.tagName);
  assert.equal(kids[0].getAttribute("src"), CHIP_ART);
  assert.equal(kids[1].textContent, "+40 chips");
  assert.equal(kids[2].textContent, "1,240");
  // nothing paid: no row
  v.update({ paid: { amount: 0, balance: 1240 } });
  assert.equal(el.hidden, true);
  v.unmount();
});

test("the strip: your side's face, name and pips, vs, theirs; practice alone", () => {
  const v = element(LookStrip, {
    us: { face: {}, name: "Ole", team: "B", pips: 3 },
    them: { face: { bot: "club" }, name: "Club Bot", team: "A", pips: 6 },
    score: { A: 6, B: 3, label: "Kubbs standing: A 6, B 3" },
  });
  const el = v.el;
  assert.equal(el.dataset.test, "strip");
  const kids = el.childNodes.filter((n) => n.tagName);
  assert.deepEqual(
    kids.map((n) => n.className),
    [
      "strip-face us",
      "strip-side us",
      "strip-vs",
      "strip-side them",
      "strip-face them",
      "rail-score",
    ],
  );
  const [uf, us, vs, them, tf, score] = kids;
  assert.equal(us.dataset.team, "B");
  assert.equal(uf.dataset.team, "B");
  assert.equal(them.dataset.team, "A");
  const pips = (side) =>
    side.childNodes[1].childNodes
      .filter((n) => n.tagName)
      .map((n) => n.className);
  assert.equal(us.childNodes[0].textContent, "Ole");
  assert.deepEqual(pips(us), ["pip on", "pip on", "pip on", "pip", "pip"]);
  assert.equal(pips(them).length, 6);
  assert.match(them.childNodes[1].className, /\bmany\b/);
  // the guest's mark and the bot's face
  const img = (f) => f.childNodes.find((n) => n.tagName);
  assert.match(img(uf).className, /guest-face/);
  assert.match(img(tf).className, /bot-face/);
  assert.equal(vs.hidden, false);
  assert.equal(score.getAttribute("aria-label"), "Kubbs standing: A 6, B 3");
  assert.deepEqual(
    score.childNodes.filter((n) => n.tagName).map((n) => n.textContent),
    ["6", "3"],
  );
  // practice: your side alone, no pips, no count; the same element
  v.update({
    us: { face: {}, name: "Practice", team: "A", pips: null },
    them: null,
    score: null,
  });
  assert.equal(v.el, el);
  assert.equal(us.childNodes[0].textContent, "Practice");
  assert.equal(us.childNodes[1].hidden, true);
  assert.equal(vs.hidden, true);
  assert.equal(them.hidden, true);
  assert.equal(tf.hidden, true);
  assert.equal(score.hidden, true);
  v.unmount();
});

test("upright field practice puts the line in the strip, clear of the practice buttons", () => {
  const hud = Object.assign(Object.create(Hud.prototype), {
    actions: {},
    adv: document.createElement("div"),
    cache: new Map(),
    stripV: element(LookStrip, {}),
  });
  const advText = "ADVANTAGE LINE  3.1 M";
  const st = {
    practice: true,
    aiming: true,
    layout: { tall: true },
    aim: { advY: 3.15, advText },
  };
  hud.updateStrip(st);
  assert.ok(hud.stripV.el.textContent.includes(advText));
  assert.equal(hud.adv.hidden, true);
  for (const change of [{ layout: { tall: false } }, { practice: false }]) {
    hud.updateStrip({ ...st, ...change });
    assert.equal(hud.stripV.el.textContent.includes(advText), false);
    assert.equal(hud.adv.textContent, advText);
  }
  hud.updateStrip({ ...st, aim: { drill: true } });
  assert.equal(hud.adv.hidden, true);
  assert.equal(hud.stripV.el.textContent.includes(advText), false);
  hud.stripV.unmount();
});

test("only the match receipt can supply its payment", () => {
  const reward = { amount: 40, balance: 200 };
  assert.deepEqual(matchPayment({ ...reward, preview: true }), reward);
  assert.equal(
    matchPayment({ recent: [{ ...reward, kind: "match", at: Date.now() }] }),
    null,
  );
  assert.equal(matchPayment({ ...reward, amount: 0 }), null);
  assert.equal(matchPayment({ amount: 40 }), null);
  assert.equal(matchPayment(undefined), null);
});
