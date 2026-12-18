// The gift card (web 3.2; the gift screen canvas's Main, EmoteGift and Several boards):
// the gifts of chips and emotes Throwing Wood gave a signed-in player since they last
// looked (backend/api/API.md "Gifts", src/net/news.js), shown once over the home when
// the page loads, never during a match. A paper card over the page dimmed with ink; a
// wood band in label type ("A gift from Throwing Wood", or "Gifts" for several); then
//
//   chips      the chip on a baton disc, the gift's title, "+1,000 chips", its message,
//              the balance, LATER and OPEN THE SHOP
//   an emote   its still in a baton frame, "A new emote", its name and tier, the
//              message, LATER and ADD TO FAVORITES
//   several    "While you were away", a row each (art, amount or name, the message),
//              the balance, LATER and OPEN THE SHOP
//
// The go button is the card's one marigold; LATER is quiet. Either button, and Escape
// (LATER), closes the card; the caller marks every gift shown as seen. Focus moves into
// the card and goes back where it was afterwards; Tab stays inside it.
//
//   giftView(gifts, cat, { shop, favorites })  what the card shows (pure)
//   const g = openGiftCard(host, { gifts, balance, cat, shop, favorites, onChoose })
//     gifts      src/net/news.js giftsOf(answer), at least one
//     balance    the chips after them, or null
//     cat        the emote catalog (src/net/emotes.js readCatalog), or null
//     shop       the Shop can open (the Locker tab is there)
//     favorites  an emote can be put in the favorites (emotes are on)
//     onChoose   ("later" | "shop" | "favorites" | "ok", view) once, as it closes
//   -> { el, view, close() }
//
//   await whenQuiet(ok, { stop })  true once nothing else is over the page (the
//                            opening gone, no other dialog showing) and ok() says yes;
//                            false once stop() does
//   starWhenOwned(model, id) ADD TO FAVORITES in the Locker it opens
import { render } from "preact";
import { useLayoutEffect, useRef } from "preact/hooks";
import { CHIP_COUNTER, EMOTES_TEXT } from "../emotes.js";
import { quickEight } from "../../net/emotes.js";
import { chipsWords } from "./bars.jsx";

export const GIFT_TEXT = {
  band: "A gift from Throwing Wood",
  bandMany: "Gifts from Throwing Wood",
  chips: (n) => (n === 1 ? "+1 chip" : `+${chipsWords(n)} chips`),
  newEmote: "A new emote",
  several: "While you were away",
  yourChips: "Your chips",
  later: "LATER",
  shop: "OPEN THE SHOP",
  favorites: "ADD TO FAVORITES",
  ok: "GOT IT",
  tier: (e) =>
    e?.flag ? "Flag" : e?.tier ? (EMOTES_TEXT.tiers[e.tier] ?? null) : null,
};
const T = GIFT_TEXT;

// What the card shows: one gift with an emote the catalog knows is the emote card,
// one gift otherwise the chips card, more the list. The go button opens the Shop, or
// for the emote card puts it in the favorites; GOT IT where neither can be done.
export function giftView(gifts, cat, { shop = true, favorites = true } = {}) {
  const items = (gifts ?? []).map((g) => ({
    id: g.id,
    chips: Number.isSafeInteger(g.chips) && g.chips > 0 ? g.chips : 0,
    emote: (g.emote && cat?.byId?.get(g.emote)) || null,
    title: typeof g.title === "string" ? g.title : "",
    message: typeof g.message === "string" ? g.message : "",
  }));
  if (!items.length) return null;
  const one = items.length === 1 ? items[0] : null;
  const kind = !one ? "several" : one.emote ? "emote" : "chips";
  const go =
    kind === "emote" ? (favorites ? "favorites" : "ok") : shop ? "shop" : "ok";
  return {
    kind,
    items,
    ids: items.map((i) => i.id),
    go,
    // the balance shows wherever chips came
    chips: items.some((i) => i.chips > 0),
  };
}

function Still({ e, w, h }) {
  return (
    <img
      class="lk-gift-still"
      src={e.still}
      alt=""
      width={w}
      height={h}
      decoding="async"
      draggable="false"
    />
  );
}

function Chip({ px }) {
  return (
    <img
      class="lk-gift-chip"
      src={CHIP_COUNTER}
      alt=""
      width={px}
      height={px}
      decoding="async"
      draggable="false"
    />
  );
}

function Balance({ balance }) {
  if (!Number.isFinite(balance)) return null;
  return (
    <div class="lk-gift-balance" data-test="gift-balance">
      <span class="lk-gift-label">{T.yourChips}</span>
      <span class="lk-gift-count">{chipsWords(balance)}</span>
    </div>
  );
}

function Body({ view, balance }) {
  if (view.kind === "several")
    return (
      <>
        <h1 id="gift-title" class="lk-gift-title">
          {T.several}
        </h1>
        <ul class="lk-gift-list" data-test="gift-list">
          {view.items.map((i) => (
            <li class="lk-gift-row" key={i.id} data-gift={i.id}>
              <span
                class={`lk-gift-thumb${i.emote ? " lk-gift-thumb-emote" : ""}`}
                aria-hidden="true"
              >
                {i.emote ? (
                  <Still e={i.emote} w={54} h={41} />
                ) : (
                  <Chip px={36} />
                )}
              </span>
              <span class="lk-gift-row-words">
                <span class="lk-gift-row-what">
                  {i.emote ? i.emote.name : T.chips(i.chips)}
                </span>
                <span class="lk-gift-row-note">
                  {[i.title, i.message].filter(Boolean).join(". ")}
                </span>
              </span>
            </li>
          ))}
        </ul>
        {view.chips ? <Balance balance={balance} /> : null}
      </>
    );
  const g = view.items[0];
  if (view.kind === "emote") {
    const tier = T.tier(g.emote);
    return (
      <>
        <div class="lk-gift-frame" aria-hidden="true">
          <Still e={g.emote} w={246} h={186} />
        </div>
        <h1 id="gift-title" class="lk-gift-title">
          {T.newEmote}
        </h1>
        <p class="lk-gift-name">
          <span data-test="gift-emote">{g.emote.name}</span>
          {tier ? <span class="lk-gift-tier">{tier}</span> : null}
        </p>
        {g.chips ? <p class="lk-gift-plus-sm">{T.chips(g.chips)}</p> : null}
        {g.message ? (
          <p id="gift-message" class="lk-gift-message">
            {g.message}
          </p>
        ) : null}
        {view.chips ? <Balance balance={balance} /> : null}
      </>
    );
  }
  return (
    <>
      <span class="lk-gift-disc" aria-hidden="true">
        <Chip px={72} />
      </span>
      {g.title ? (
        <h1 id="gift-title" class="lk-gift-title">
          {g.title}
        </h1>
      ) : null}
      <p class="lk-gift-plus" data-test="gift-chips">
        {T.chips(g.chips)}
      </p>
      {g.message ? (
        <p id="gift-message" class="lk-gift-message">
          {g.message}
        </p>
      ) : null}
      <Balance balance={balance} />
    </>
  );
}

export function GiftCard({ view, balance = null, onChoose }) {
  const card = useRef(null);
  // the go button has focus the moment the card is drawn
  useLayoutEffect(() => {
    card.current?.querySelector?.(".lk-gift-go")?.focus?.();
  }, []);
  const single = view.items.length === 1;
  const labelled =
    view.kind === "chips" && !view.items[0].title
      ? { "aria-label": T.band }
      : { "aria-labelledby": "gift-title" };
  return (
    <div
      class="lk-scrim lk-gift-scrim"
      data-test="gift-scrim"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onChoose("later");
      }}
    >
      <div
        ref={card}
        class={`lk-gift lk-gift-${view.kind}`}
        role="dialog"
        aria-modal="true"
        {...labelled}
        aria-describedby={
          single && view.items[0].message ? "gift-message" : undefined
        }
        data-test="gift-card"
        data-kind={view.kind}
      >
        <p class="lk-gift-band">{single ? T.band : T.bandMany}</p>
        <div class="lk-gift-body">
          <Body view={view} balance={balance} />
          <div class="lk-gift-actions">
            <button
              class="lk-gift-later"
              type="button"
              data-test="gift-later"
              onClick={() => onChoose("later")}
            >
              {T.later}
            </button>
            <button
              class="lk-big lk-big-go lk-big-md lk-gift-go"
              type="button"
              data-test="gift-go"
              data-go={view.go}
              onClick={() => onChoose(view.go)}
            >
              {T[view.go]}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function openGiftCard(
  host,
  {
    gifts,
    balance = null,
    cat = null,
    shop = true,
    favorites = true,
    onChoose = null,
  },
) {
  const view = giftView(gifts, cat, { shop, favorites });
  if (!view || !host) return null;
  const doc = globalThis.document;
  const back = doc?.activeElement ?? null;
  const el = doc.createElement("div");
  el.className = "lk-gift-host";
  host.append(el);
  let done = false;
  const keys = (e) => {
    if (e.key === "Escape") {
      e.stopPropagation?.();
      e.preventDefault?.();
      choose("later");
      return;
    }
    if (e.key !== "Tab") return;
    // Tab and Shift-Tab go round the card's two buttons
    const stops = [...(el.querySelectorAll?.("button") ?? [])];
    if (!stops.length) return;
    const at = stops.indexOf(doc.activeElement);
    const next = e.shiftKey
      ? at <= 0
        ? stops.length - 1
        : at - 1
      : at === -1 || at === stops.length - 1
        ? 0
        : at + 1;
    e.preventDefault?.();
    stops[next].focus?.();
  };
  function close() {
    if (done) return;
    done = true;
    doc?.removeEventListener?.("keydown", keys, true);
    render(null, el);
    el.remove();
    // focus goes back where it was, when that is still on the page
    if (back?.isConnected && back !== doc.body) back.focus?.();
  }
  function choose(why) {
    if (done) return;
    close();
    onChoose?.(why, view);
  }
  doc?.addEventListener?.("keydown", keys, true);
  render(<GiftCard view={view} balance={balance} onChoose={choose} />, el);
  return { el, view, close };
}

// Nothing else over the page: the opening (public/js/opening.js) has gone, no other
// dialog shows, the page is in view, and ok() agrees; asked again every `every` ms.
// Resolves true then, or false as soon as stop() says the card is no longer wanted.
export function whenQuiet(
  ok = () => true,
  { stop = () => false, every = 400, doc = globalThis.document } = {},
) {
  const shows = (el) => (el.getClientRects?.().length ?? 1) > 0;
  const quiet = () =>
    !doc?.querySelector?.("dialog.opening") &&
    ![...(doc?.querySelectorAll?.('[aria-modal="true"]') ?? [])].some(shows) &&
    doc?.visibilityState !== "hidden" &&
    ok();
  return new Promise((resolve) => {
    const look = () => {
      if (stop()) return resolve(false);
      if (quiet()) return resolve(true);
      setTimeout(look, every);
    };
    look();
  });
}

// ADD TO FAVORITES, in the Locker it opens (src/ui/look/locker.jsx; the Locker's own
// star, src/ui/emotes.js lockerModel): once the Locker's answer shows the emote owned,
// starred if it is not a favorite already. With eight favorites (the free eight until
// the player chooses) the Locker says to take one off first, and the emote waits in
// Your emotes for its star.
export function starWhenOwned(model, id) {
  let stop = null;
  const ready = () => !!model?.cat && !!model?.mine && model.owns(id) === true;
  const act = () => {
    stop?.();
    stop = null;
    if (!quickEight(model.cat, model.mine).includes(id)) model.star(id);
  };
  if (!model) return;
  if (ready()) return act();
  stop = model.listen(() => {
    if (ready()) act();
  });
}
