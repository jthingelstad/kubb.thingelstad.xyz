// A small stand-in for the browser's DOM, enough for src/ui/dom.js's h() and the cards
// built with it to be drawn and read in node: elements with attributes, classes,
// dataset, style, children and listeners; text; and a lookup by data-test. Not a
// browser: layout, focus and events beyond click and submit are not here. Enough of
// the node API (nodeType, localName, nextSibling, insertBefore, a text node's data,
// createTextNode, createElementNS) for Preact to render and patch in it too
// (src/ui/preact/bridge.js), and a listener is called on its element, as a browser does.
class FakeNode {
  constructor() {
    this.parentNode = null;
    this.childNodes = [];
  }
  get firstChild() {
    return this.childNodes[0] ?? null;
  }
  get nextSibling() {
    const siblings = this.parentNode?.childNodes ?? [];
    return siblings[siblings.indexOf(this) + 1] ?? null;
  }
  insertBefore(n, ref) {
    if (ref == null) return this.appendChild(n);
    n.parentNode?.removeChild(n);
    this.childNodes.splice(this.childNodes.indexOf(ref), 0, n);
    n.parentNode = this;
    return n;
  }
  get children() {
    return this.childNodes.filter((c) => c instanceof FakeElement);
  }
  append(...nodes) {
    for (const n of nodes) {
      const node =
        n instanceof FakeNode ? n : new FakeText(String(n ?? "null"));
      node.parentNode?.removeChild(node);
      node.parentNode = this;
      this.childNodes.push(node);
    }
  }
  appendChild(n) {
    this.append(n);
    return n;
  }
  replaceChildren(...nodes) {
    for (const c of [...this.childNodes]) c.remove();
    this.append(...nodes);
  }
  removeChild(n) {
    const i = this.childNodes.indexOf(n);
    if (i >= 0) this.childNodes.splice(i, 1);
    n.parentNode = null;
  }
  remove() {
    this.parentNode?.removeChild(this);
  }
  replaceWith(n) {
    const parent = this.parentNode;
    if (!parent) return;
    const i = parent.childNodes.indexOf(this);
    n.parentNode?.removeChild(n);
    parent.childNodes.splice(i, 1, n);
    n.parentNode = parent;
    this.parentNode = null;
  }
  get textContent() {
    return this.childNodes.map((c) => c.textContent).join("");
  }
  set textContent(t) {
    for (const c of [...this.childNodes]) c.remove();
    if (t !== "" && t != null) this.append(new FakeText(String(t)));
  }
}

class FakeText extends FakeNode {
  constructor(text) {
    super();
    this.text = text;
    this.nodeType = 3;
  }
  get data() {
    return this.text;
  }
  set data(t) {
    this.text = String(t);
  }
  get textContent() {
    return this.text;
  }
  set textContent(t) {
    this.text = String(t);
  }
}

class FakeElement extends FakeNode {
  constructor(tag) {
    super();
    this.nodeType = 1;
    this.localName = tag.toLowerCase();
    this.namespaceURI = "http://www.w3.org/1999/xhtml";
    this.tagName = tag.toUpperCase();
    this.attributes = new Map();
    this.listeners = new Map();
    this.dataset = {};
    this.style = { setProperty() {} };
    this.hidden = false;
    this.inert = false;
    this.disabled = false;
    this.value = "";
    const el = this;
    this.classList = {
      add: (...c) => {
        const set = new Set(el.className.split(" ").filter(Boolean));
        for (const x of c) set.add(x);
        el.className = [...set].join(" ");
      },
      remove: (...c) => {
        el.className = el.className
          .split(" ")
          .filter((x) => x && !c.includes(x))
          .join(" ");
      },
      contains: (c) => el.className.split(" ").includes(c),
    };
    this.className = "";
    this.offsetWidth = 0;
  }
  setAttribute(k, v) {
    if (k.startsWith("data-")) {
      const key = k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      this.dataset[key] = String(v);
    } else if (k === "hidden") this.hidden = true;
    else if (k === "disabled") this.disabled = true;
    else if (k === "class") this.className = String(v);
    this.attributes.set(k, String(v));
  }
  getAttribute(k) {
    if (k.startsWith("data-")) {
      const key = k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      return this.dataset[key] ?? null;
    }
    return this.attributes.get(k) ?? null;
  }
  removeAttribute(k) {
    if (k.startsWith("data-")) {
      const key = k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      delete this.dataset[key];
    }
    this.attributes.delete(k);
  }
  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(fn);
  }
  removeEventListener() {}
  focus() {}
  dispatch(type, init = {}) {
    const e = { type, target: this, preventDefault() {}, ...init };
    for (const fn of this.listeners.get(type) ?? []) fn.call(this, e);
    return e;
  }
  // every element under this one, depth first
  *walk() {
    for (const c of this.children) {
      yield c;
      yield* c.walk();
    }
  }
  querySelector(sel) {
    return this.all(sel)[0] ?? null;
  }
  querySelectorAll(sel) {
    return this.all(sel);
  }
  all(sel) {
    const m = /^\[data-test=["']?([^"'\]]+)["']?\]$/.exec(sel);
    if (m) return [...this.walk()].filter((e) => e.dataset.test === m[1]);
    const d = /^\[data-([a-z-]+)\]$/.exec(sel);
    if (d) {
      const key = d[1].replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      return [...this.walk()].filter((e) => key in e.dataset);
    }
    if (sel.startsWith("."))
      return [...this.walk()].filter((e) => e.classList.contains(sel.slice(1)));
    return [...this.walk()].filter((e) => e.tagName === sel.toUpperCase());
  }
}

// Puts a document on globalThis (and requestAnimationFrame, a clipboard); returns it.
export function fakeDom() {
  const body = new FakeElement("body");
  const doc = {
    body,
    activeElement: body,
    createElement: (tag) => new FakeElement(tag),
    createElementNS: (_ns, tag) => new FakeElement(tag),
    createTextNode: (text) => new FakeText(String(text)),
    getElementById: () => null,
    querySelector: (sel) => body.querySelector(sel),
    querySelectorAll: (sel) => body.querySelectorAll(sel),
  };
  globalThis.Node = FakeNode;
  globalThis.document = doc;
  globalThis.requestAnimationFrame ??= () => 0;
  globalThis.cancelAnimationFrame ??= () => {};
  const copied = [];
  Object.defineProperty(globalThis, "navigator", {
    value: { clipboard: { writeText: async (t) => copied.push(t) } },
    configurable: true,
    writable: true,
  });
  return { doc, body, copied };
}

export const byTest = (root, test) => root.querySelector(`[data-test=${test}]`);
export const allByTest = (root, test) =>
  root.querySelectorAll(`[data-test=${test}]`);
