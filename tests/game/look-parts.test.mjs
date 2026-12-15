// The match screens' steps and hint (src/game/look-parts.jsx, web 3.1.3) and the end
// card's chips row (src/ui/end-chips.jsx), Preact components drawn into the small stand-in DOM (tests/ui/fake-dom.mjs) through the
// bridge's element(), as src/game/hud.js uses them: the step now and the ones done,
// two rows in the rail, the hint's words and gold, hidden when they say nothing.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeDom } from "../ui/fake-dom.mjs";

fakeDom();
const { element } = await import("../../src/ui/preact/bridge.js");
const { LookSteps, LookHint, STEPS } =
  await import("../../src/game/look-parts.jsx");
const { EndChips, CHIP_ART } = await import("../../src/ui/end-chips.jsx");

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
