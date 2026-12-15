// The match screens' steps and hint (src/game/look-parts.jsx, web 3.1.3), Preact
// components drawn into the small stand-in DOM (tests/ui/fake-dom.mjs) through the
// bridge's element(), as src/game/hud.js uses them: the step now and the ones done,
// two rows in the rail, the hint's words and gold, hidden when they say nothing.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeDom } from "../ui/fake-dom.mjs";

fakeDom();
const { element } = await import("../../src/ui/preact/bridge.js");
const { LookSteps, LookHint, STEPS } =
  await import("../../src/game/look-parts.jsx");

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
