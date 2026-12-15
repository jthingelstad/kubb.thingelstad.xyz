// A tab's page (the canvas's GLocker, GBadges, GYou and GSettings boards and their wide
// WLocker, WBadges and WYou; docs/CLIENT.md "The tabs"). On a phone the title sits on
// the sky under the top bar and the paper below it scrolls, its top corners rounded
// over the sky; on a wide screen (.lk-wide) the title moves inside one paper panel
// that hangs under the bar. Cards a page opens go in `over`, above the paper.
//
//   <TabPage title="Locker" test="look-locker" action={<BigButton/>} over={card}>
//     ...rows...
//   </TabPage>
//
//   title   the pop title (a string), or `head` for a head of its own (You's face)
//   back    a back control before the title (Settings): { label, onClick, test }
//   action  what sits at the title's right (SHOP, "9 of 24")
//   wide    a class for the wide layout of the body (lk-page-split: two columns)
//   covered a card is open over the page: the paper under it is inert
import { render } from "preact";
import { useLayoutEffect, useMemo, useState } from "preact/hooks";
import { DomNode } from "../preact/bridge.js";
import { BackIcon, PopTitle, RoundButton } from "./parts.jsx";

export function TabPage({
  title = null,
  head = null,
  back = null,
  action = null,
  test,
  label = null,
  over = null,
  covered = false,
  children,
  cls = "",
}) {
  return (
    <section
      class={`lk-page${cls ? ` ${cls}` : ""}`}
      data-test={test}
      aria-label={label ?? (typeof title === "string" ? title : undefined)}
    >
      <div class="lk-page-paper" inert={covered ? true : undefined}>
        <header class="lk-page-head">
          {head ?? (
            <>
              {back ? (
                <RoundButton
                  label={back.label}
                  onClick={back.onClick}
                  test={back.test}
                >
                  <BackIcon />
                </RoundButton>
              ) : null}
              <PopTitle as="h1" size={44}>
                {title}
              </PopTitle>
              <span class="lk-grow" />
              {action}
            </>
          )}
        </header>
        <div class="lk-page-main">{children}</div>
      </div>
      {over}
    </section>
  );
}

// A section's head inside a page: the display word at the left, a muted line at the
// right ("Your emotes", "8 of 36 · tap to favorite")
export function PageHead({ children, note = null, test }) {
  return (
    <div class="lk-sec-head" data-test={test}>
      <h2 class="lk-h2">{children}</h2>
      {note != null ? <span class="lk-muted">{note}</span> : null}
    </div>
  );
}

// A white row that opens something: a display name, a line under it, the chevron
export function LinkRow({ name, line = null, onClick, href, test, children }) {
  const inner = (
    <>
      {children}
      <span class="lk-row-words">
        <span class="lk-row-name">{name}</span>
        {line ? <span class="lk-row-line">{line}</span> : null}
      </span>
      <Chevron />
    </>
  );
  return href ? (
    <a class="lk-row" href={href} data-test={test} onClick={onClick}>
      {inner}
    </a>
  ) : (
    <button class="lk-row" type="button" data-test={test} onClick={onClick}>
      {inner}
    </button>
  );
}

// Lucide 1.91.0 chevron-right (ISC licence)
export function Chevron({ size = 22 }) {
  return (
    <svg
      class="lk-chevron"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      stroke-width="2.5"
      stroke-linecap="round"
      stroke-linejoin="round"
    >
      <path d="m9 18 6-6-6-6" />
    </svg>
  );
}

// Lucide 1.91.0 star (ISC licence), filled: a favorite emote's mark
export function StarIcon({ size = 14 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="currentColor"
      stroke="currentColor"
      stroke-width="2"
      stroke-linejoin="round"
    >
      <path d="M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z" />
    </svg>
  );
}

// A progress bar: the way to a badge's next level
export function Bar({ pct, test }) {
  return (
    <span class="lk-bar" aria-hidden="true" data-test={test}>
      <span class="lk-bar-fill" style={{ width: `${pct}%` }} />
    </span>
  );
}

// A model's changes draw the component again (the account model, the Locker's):
// model.listen(fn) -> stop
export function useModel(model) {
  const [, bump] = useState(0);
  // a layout effect: subscribed as soon as the page is drawn, so an answer that lands
  // before the browser's next frame is not missed
  useLayoutEffect(() => model?.listen?.(() => bump((n) => n + 1)), [model]);
  return model;
}

// A picture the h() helpers make (a badge's coin, a face), kept while `keys` stay
// the same
export function Art({ make, keys, cls = "lk-art" }) {
  const node = useMemo(make, keys);
  return node ? <DomNode node={node} as="span" class={cls} /> : null;
}

// A tab's screen in the host: mounted into an element of its own, which goes with it
//   const s = mountScreen(host, <You .../>)  ->  { el, render(vnode), close() }
// A screen takes what it opened over itself with it when it goes (the card editor, a
// confirm, a purchase): those are mounted outside its element, so the browser's back
// would otherwise leave one standing over the next tab. Every overlay is a `.scrim`;
// the ones there before the screen are not its own.
export function mountScreen(host, vnode, { cls = "lk-screen" } = {}) {
  const el = document.createElement("div");
  el.className = cls;
  const before = new Set(document.querySelectorAll(".scrim"));
  host.append(el);
  render(vnode, el);
  return {
    el,
    render: (next) => render(next, el),
    close() {
      render(null, el);
      el.remove();
      const opened = [...document.querySelectorAll(".scrim")].filter(
        (c) => !before.has(c),
      );
      for (const c of opened.reverse()) {
        if (!c.parentNode) continue; // gone with one closed before it
        if (c.closeLayer) c.closeLayer("parent");
        else c.remove();
      }
    },
  };
}
