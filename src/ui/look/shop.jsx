// The Locker's shop (web 3.1.9; Jamie 2026-12-14, the Shop on a computer: "too
// cluttered… it should be more prominent with the emote and you should be able to
// click on the emote and see and hear it"). The emote is the picture: a grid of tiles,
// each the emote large on its bubble with its name and price beneath, grouped by tier.
// A tap opens the emote's card (parts.jsx Card, centered, never a sheet): the emote
// large, played once with its sound (src/ui/emotes.js emotePreview, the game's sound
// setting and reduced motion), REPLAY to see and hear it again, its price and one BUY
// (Owned once it is yours; the chips still to earn when it costs more than you have).
//
//   <ShopTile e model onOpen/>          one emote in a grid
//   <ShopGrid ids model onOpen/>        tiles
//   <EmoteCard e model preview onClose onBought/>  the card; buying happens here
//
// A purchase is a moment (web 3.1.25; Jamie, 2026-12-15: "you should see chips being
// withdrawn and the new emote joining your collection"): the chips fly off the price
// while the top bar's balance counts down (count-up.jsx; the one balance on the
// page, web 3.1.26), the emote pops and the foot says
// Yours!, and after a beat onBought(id) closes the card, the Locker flying the emote
// home (locker.jsx). Under Reduce Motion nothing moves; the card still closes.
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { CHIP_ICON, EMOTES_TEXT, listShell, priceOf } from "../emotes.js";
import { BigButton, Card, RoundButton } from "./parts.jsx";

const T = EMOTES_TEXT;

export function EmoteArt({ e, cat, lazy = true }) {
  return (
    <span class="emote-art" aria-hidden="true">
      <img
        class="emote-shell"
        src={listShell(cat, e)}
        alt=""
        width="164"
        height="124"
        loading={lazy ? "lazy" : undefined}
        decoding="async"
        draggable="false"
      />
      <img
        class="emote-still"
        src={e.still}
        alt=""
        width="164"
        height="124"
        loading={lazy ? "lazy" : undefined}
        decoding="async"
        draggable="false"
      />
    </span>
  );
}

export function Price({ n }) {
  return (
    <span class="emote-price">
      <img class="emote-chip" src={CHIP_ICON} alt="" width="16" height="16" />
      {T.price(n)}
    </span>
  );
}

export function ShopTile({ e, model, onOpen }) {
  const price = priceOf(e, model.mine?.prices) ?? 0;
  const short = price > (model.mine?.balance ?? 0);
  return (
    <button
      type="button"
      class="lk-shop-tile"
      aria-label={T.card(e.name, price)}
      aria-haspopup="dialog"
      data-emote={e.id}
      data-tier={e.flag ? "flags" : e.tier}
      data-short={short ? "1" : null}
      onClick={(ev) => onOpen(e.id, ev.currentTarget)}
    >
      <span class="lk-shop-art">
        <EmoteArt e={e} cat={model.cat} />
      </span>
      <Price n={price} />
    </button>
  );
}

export function ShopGrid({ ids, model, onOpen }) {
  return (
    <div class="lk-shop-grid">
      {ids.map((id) => {
        const e = model.cat.byId.get(id);
        return e ? (
          <ShopTile key={id} e={e} model={model} onOpen={onOpen} />
        ) : null;
      })}
    </div>
  );
}

// Lucide 1.91.0 rotate-ccw (ISC licence)
function ReplayIcon({ size = 22 }) {
  return (
    <svg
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
      <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
      <path d="M3 3v5h5" />
    </svg>
  );
}

// The emote, played: the bubble under the still, the animation over it while it plays
function Stage({ e, cat, preview, again, got = false }) {
  const [anim, setAnim] = useState(null);
  const started = useRef(null);
  // a layout effect: the play starts with the tap's draw, not a frame later
  useLayoutEffect(() => {
    setAnim(null);
    preview?.play(e, (url, go) => {
      started.current = go ?? null;
      setAnim(url);
    });
    return () => preview?.stop();
  }, [e.id, again]);
  return (
    <div
      class={`lk-shop-stage${anim ? " playing" : ""}${got ? " got" : ""}`}
      data-test="emote-buy-stage"
    >
      <span class="emote-art" aria-hidden="true">
        <img
          class="emote-shell"
          src={listShell(cat, e)}
          alt=""
          width="164"
          height="124"
          draggable="false"
        />
        {anim ? (
          <img
            key={anim}
            class="emote-anim"
            src={anim}
            alt=""
            width="164"
            height="124"
            draggable="false"
            onLoad={() => started.current?.()}
          />
        ) : (
          <img
            class="emote-still"
            src={e.still}
            alt=""
            width="164"
            height="124"
            draggable="false"
          />
        )}
      </span>
    </div>
  );
}

// how long the card shows Yours! before the emote goes to the Collection
export const BOUGHT_MS = 1100;

// the chips that fly off the price as they are paid
function ChipBurst() {
  return (
    <span class="lk-chip-burst" aria-hidden="true">
      {[0, 1, 2, 3, 4, 5].map((k) => (
        <img
          key={k}
          class={`lk-chip-fly lk-chip-fly-${k}`}
          src={CHIP_ICON}
          alt=""
          width="20"
          height="20"
        />
      ))}
    </span>
  );
}

export function EmoteCard({
  e,
  model,
  preview,
  onClose,
  onBought = null,
  unlock = null,
}) {
  const [again, setAgain] = useState(0);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState("");
  const [got, setGot] = useState(false);
  const live = useRef(true);
  const timer = useRef(null);
  useEffect(
    () => () => {
      live.current = false;
      clearTimeout(timer.current);
    },
    [],
  );
  const price = priceOf(e, model.mine?.prices) ?? 0;
  const balance = model.mine?.balance ?? 0;
  const owned = model.owns(e.id);
  const short = !owned && price > balance;
  async function buy() {
    if (busy) return;
    setBusy(true);
    setSaid("");
    const r = await model.buy(e);
    if (!live.current) return;
    setBusy(false);
    if (!r.ok) return setSaid(r.said);
    if (r.bought === false) return onClose?.();
    setGot(true);
    if (onBought)
      timer.current = setTimeout(() => {
        if (live.current) onBought(e.id);
      }, BOUGHT_MS);
  }
  return (
    <Card label={e.name} onClose={onClose} test="emote-buy">
      <Stage e={e} cat={model.cat} preview={preview} again={again} got={got} />
      <div class="lk-shop-card-head">
        <h2 class="lk-card-title" data-test="emote-buy-title">
          {e.name}
        </h2>
        <RoundButton
          label={T.replay}
          test="emote-buy-replay"
          onClick={() => {
            unlock?.();
            setAgain((n) => n + 1);
          }}
        >
          <ReplayIcon />
        </RoundButton>
      </div>
      <div class="lk-shop-card-foot">
        <span class="lk-shop-paid">
          <Price n={price} />
          {got ? <ChipBurst /> : null}
        </span>
        {owned ? (
          <span
            class={`lk-shop-owned${got ? " lk-shop-got" : ""}`}
            data-test="emote-buy-owned"
          >
            {got ? T.got : T.owned}
          </span>
        ) : short ? (
          <span class="lk-shop-short" data-test="emote-buy-short">
            {T.short(price - balance)}
          </span>
        ) : (
          <BigButton
            kind="go"
            onClick={buy}
            disabled={busy}
            test="emote-buy-yes"
          >
            {T.buy}
          </BigButton>
        )}
      </div>
      <p class="lk-said" role="status" data-test="emote-buy-said">
        {said}
      </p>
    </Card>
  );
}

// The keyboard and the card (as the lobby's cards, src/ui/lobby.jsx): an opened card
// takes the focus on its close button, the page under it inert; closed, the focus goes
// back to the tile that opened it, or, when that tile went (bought out of the Shop),
// to the first tile left. A card the Locker opened on by itself (the gift card's SEE
// IT IN THE LOCKER) names its emote's tile by `sel`, its tile in Your emotes.
export function useCardFocus(root, open, opener) {
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    if (open) {
      el.querySelector(".lk-card .lk-close")?.focus?.();
      return;
    }
    const back = opener.current;
    opener.current = null;
    if (!back) return;
    const at = globalThis.document?.activeElement;
    const lost = !at || at === globalThis.document?.body || el.contains(at);
    if (!lost) return;
    const tile =
      (back.el?.isConnected ? back.el : null) ??
      [...el.querySelectorAll(back.sel ?? ".lk-shop-tile")].find(
        (t) => t.dataset?.emote === back.id,
      ) ??
      el.querySelector(".lk-shop-tile");
    tile?.focus?.();
  }, [open]);
}
