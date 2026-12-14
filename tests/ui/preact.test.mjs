// Preact beside the h()-built DOM (src/ui/preact/bridge.js, docs/CLIENT.md "Preact"),
// drawn into the small stand-in DOM (tests/ui/fake-dom.mjs): mount and unmount, an
// element built now that stays where its caller put it, an h()-built node inside a
// component, a signal shared by both sides, and the tag line (src/ui/tag-line.jsx)
// drawn as the h() version drew it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeDom, byTest } from "./fake-dom.mjs";

const { createElement: c } = await import("preact");
const { signal } = await import("@preact/signals");
const { useState } = await import("preact/hooks");
const { mount, element, DomNode } =
  await import("../../src/ui/preact/bridge.js");
const { h } = await import("../../src/ui/dom.js");
const { tagLine, TagLine, TAG_LINE_TEXT, COPIED_MS } =
  await import("../../src/ui/tag-line.js");
const { body, copied } = fakeDom();

// signals and hooks settle on the next microtasks
const settle = () => new Promise((r) => setTimeout(r, 0));

// An element as markup, attributes sorted, so two builds of it compare.
function markup(n) {
  if (n.nodeType === 3 || !n.tagName) return n.textContent;
  const attrs = new Map(n.attributes);
  for (const [k, v] of Object.entries(n.dataset)) {
    attrs.set(`data-${k.replace(/[A-Z]/g, (x) => `-${x.toLowerCase()}`)}`, v);
  }
  attrs.delete("class");
  if (n.className) attrs.set("class", n.className);
  const list = [...attrs].sort(([a], [b]) => a.localeCompare(b));
  const open = [
    n.tagName.toLowerCase(),
    ...list.map(([k, v]) => `${k}="${v}"`),
  ];
  return `<${open.join(" ")}>${n.childNodes.map(markup).join("")}</${n.tagName.toLowerCase()}>`;
}

test("mount draws a component into its parent; unmount takes it out", () => {
  const parent = h("div");
  body.append(parent);
  const unmount = mount(
    ({ word }) => c("p", { class: "said", "data-test": "said" }, word),
    { word: "Hello" },
    parent,
  );
  assert.equal(byTest(parent, "said").textContent, "Hello");
  assert.equal(byTest(parent, "said").className, "said");
  unmount();
  assert.equal(parent.childNodes.length, 0);
  parent.remove();
});

test("element: the root built now, kept up to date where its caller put it", async () => {
  let bump;
  function Count({ label }) {
    const [n, setN] = useState(0);
    bump = () => setN((x) => x + 1);
    return c("span", { class: "count", "data-test": "count" }, `${label} ${n}`);
  }
  const v = element(Count, { label: "Throws" });
  assert.equal(v.el.tagName, "SPAN");
  assert.equal(v.el.textContent, "Throws 0");
  const card = h("div.card", h("b", "Before"), v.el, h("i", "After"));
  body.append(card);
  bump();
  await settle();
  assert.equal(v.el.parentNode, card, "a state change leaves it in place");
  assert.equal(card.textContent, "BeforeThrows 1After");
  v.update({ label: "Kubbs" });
  assert.equal(v.el.parentNode, card, "new props leave it in place");
  assert.equal(card.textContent, "BeforeKubbs 1After");
  v.unmount();
  card.remove();
});

test("element: a component that draws nothing gives null", () => {
  assert.equal(element(() => null, {}).el, null);
});

test("DomNode puts an h()-built node inside a component, and takes it out", () => {
  const built = h("button.btn", { type: "button", "data-test": "built" }, "GO");
  const parent = h("div");
  const unmount = mount(
    () =>
      c(
        "section",
        { class: "sheet" },
        c(DomNode, { node: built, as: "div", class: "slot" }),
      ),
    {},
    parent,
  );
  const slot = parent.querySelector(".slot");
  assert.equal(built.parentNode, slot);
  assert.equal(byTest(parent, "built").textContent, "GO");
  unmount();
  assert.equal(built.parentNode, null);
});

test("a signal is shared: h()-built code sets it, the component's text follows", async () => {
  const chips = signal(250);
  const parent = h("div");
  mount(() => c("span", { "data-test": "chips" }, chips), {}, parent);
  assert.equal(byTest(parent, "chips").textContent, "250");
  const buy = h("button", { onclick: () => (chips.value -= 100) }, "BUY");
  buy.dispatch("click");
  await settle();
  assert.equal(byTest(parent, "chips").textContent, "150");
});

test("the tag line is the element, classes and words the h() version drew", async () => {
  const tag = "#K7QM3RXT";
  // the tag line as src/ui/tag-line.js built it with h() before Preact
  const before = h(
    "span.tag-line",
    { "data-test": "x" },
    h("span.tag-text", { "data-tag": tag }, tag),
    h(
      "button.tag-copy",
      {
        type: "button",
        "aria-label": TAG_LINE_TEXT.label(tag),
        "data-test": "x-copy",
      },
      TAG_LINE_TEXT.copy,
    ),
  );
  const el = tagLine("k7qm3rxt", { test: "x" });
  assert.equal(markup(el), markup(before));
  assert.equal(el.childNodes.length, 2);
  assert.equal(byTest(el, "x-copy").childNodes.length, 1, "one text node");
  assert.equal(el.textContent, `${tag}COPY`);
  // a component in a component draws the same
  const parent = h("div");
  mount(() => c(TagLine, { tag, test: "x" }), {}, parent);
  assert.equal(markup(parent.firstChild), markup(before));
});

test("COPY says COPIED with data-copied, then COPY again", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const el = tagLine("#K7QM3RXT", { test: "y" });
  const copy = byTest(el, "y-copy");
  copy.dispatch("click");
  // the clipboard's promise, then the signals' microtasks
  for (let i = 0; i < 5; i++) await Promise.resolve();
  assert.deepEqual(copied.slice(-1), ["#K7QM3RXT"]);
  assert.equal(copy.textContent, TAG_LINE_TEXT.copied);
  assert.equal(copy.dataset.copied, "1");
  t.mock.timers.tick(COPIED_MS);
  for (let i = 0; i < 5; i++) await Promise.resolve();
  assert.equal(copy.textContent, TAG_LINE_TEXT.copy);
  assert.equal("copied" in copy.dataset, false);
});

test("no clipboard: COPY stays COPY and nothing is thrown", async () => {
  const clipboard = { writeText: async () => Promise.reject(new Error("no")) };
  const el = tagLine("#K7QM3RXT", { test: "z", clipboard });
  const copy = byTest(el, "z-copy");
  copy.dispatch("click");
  await settle();
  assert.equal(copy.textContent, TAG_LINE_TEXT.copy);
});
