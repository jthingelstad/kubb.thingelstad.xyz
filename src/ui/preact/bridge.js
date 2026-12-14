// Preact beside the h()-built DOM (src/ui/dom.js), both ways (docs/CLIENT.md "Preact").
// New UI is Preact components in .jsx; the cards, sheets and rows already built with
// h() stay as they are until a piece is rewritten. These three are the seams:
//
//   const unmount = mount(Component, props, parent)
//     renders a component into parent, which Preact then owns (render() takes over
//     every child it has: give it an empty element of its own). unmount() takes the
//     component out again and runs its cleanups.
//
//   const v = element(Component, props)
//     the component's one root element, built now, for code that wants a node to
//     append, as h() gives (tagLine in src/ui/tag-line.js). v.el is that element, or
//     null when the component rendered nothing; v.update(props) renders it again with
//     new props, in place; v.unmount() ends it. The component must render a single
//     element whose tag never changes: Preact keeps it up to date where the caller
//     put it, but cannot move a new root there.
//
//   <DomNode node={el} as="div" class="..." />
//     the other way: an h()-built element inside a component, in a host element of
//     its own (Preact never touches the host's children). The node is put in after
//     the host is, and taken out when DomNode goes or is given another node.
//
// Shared state is a signal (@preact/signals): a module that owns the state exports
// signal()s; components read .value and redraw when it changes; h()-built code reads
// and sets .value and follows a change with effect(). A signal given as a child or a
// prop of an element (<b>{count}</b>, not {count.value}) updates that text or
// attribute alone, without drawing the component again, on the next microtasks.
import { createElement, render } from "preact";
import { useLayoutEffect, useRef } from "preact/hooks";

export function mount(Component, props, parent) {
  render(createElement(Component, props), parent);
  return () => render(null, parent);
}

export function element(Component, props) {
  const holder = document.createElement("div");
  render(createElement(Component, props), holder);
  const el = holder.firstChild;
  if (el && el.nodeType !== 1) {
    render(null, holder);
    throw new Error("element(): the component must render one element");
  }
  return {
    el,
    update: (next) => render(createElement(Component, next), holder),
    unmount: () => {
      render(null, holder);
    },
  };
}

export function DomNode({ node, as = "div", ...rest }) {
  const host = useRef(null);
  useLayoutEffect(() => {
    if (!node) return undefined;
    host.current.append(node);
    return () => node.remove();
  }, [node]);
  return createElement(as, { ...rest, ref: host });
}
