// The Locker tab (the canvas's GLocker board, WLocker wide; web 3.1.3): your chips and
// your emotes. "Locker" and SHOP on the sky; the chips card (the balance and how many
// more of today's games earn chips); Your emotes, every one you own, four a row (eight
// wide), a favorite starred: a tap stars it or takes the star off (the favorites are the
// ones you can send in a game, at most eight); New in the shop, a few you do not own
// yet; the day's chips (the five kubbs, the run of wins, the newest payments: chips.js
// chipsSection); Most used. Wide, the chips stand in a card at the left.
//
// SHOP opens the whole shop in the tab: every emote not owned, in groups by price, a
// tap asks once to buy it. Its back button returns to the Locker.
//
// The rules are src/net/emotes.js's and src/ui/emotes.js lockerModel's (saving the
// favorites, buying); docs/EMOTES.md.
//
//   openLockerTab(host, { api, root, chips, mostUsed, badgeName, onChanged, onClose })
//     chips     account/chips's answer, or null
//     mostUsed  the account's most used emotes ([{ id, count }]), or null
//   -> { el, close(why), update({ chips, mostUsed }) }
import { useState } from "preact/hooks";
import {
  CHIP_COUNTER,
  CHIP_ICON,
  EMOTES_TEXT,
  listShell,
  lockerModel,
  mostUsedSection,
  priceOf,
} from "../emotes.js";
import { chipsSection } from "../chips.js";
import { collectionOrder, emoteTune, marketOrder } from "../../net/emotes.js";
import { BigButton } from "./parts.jsx";
import {
  Art,
  PageHead,
  StarIcon,
  TabPage,
  mountScreen,
  useModel,
} from "./page.jsx";

const count = (n) => Number(n || 0).toLocaleString("en-US");

export const LOCKER_TEXT = {
  title: "Locker",
  shop: "SHOP",
  shopTitle: "Shop",
  back: "Back to the Locker",
  chips: (n) => (n === 1 ? "chip" : "chips"),
  // "chips · 2 more chip games today"
  today: (left, of, paid) =>
    paid === 0
      ? `Your next ${of} games today earn chips`
      : left > 0
        ? `${left} more chip ${left === 1 ? "game" : "games"} today`
        : "All down. More at midnight",
  yours: "Your emotes",
  yoursNote: (n, of) => `${n} of ${of} · tap to favorite`,
  favHelp: "Your favorites are the ones you can send in a game.",
  favCount: (n) => `${n} of ${emoteTune.favMax} favorites`,
  newIn: "New in the shop",
  emote: "Emote",
  flag: "Flag",
  seeShop: "SEE THE SHOP",
  dayChips: "Your chips today",
  loading: EMOTES_TEXT.loading,
  allBought: EMOTES_TEXT.allBought,
  tiers: EMOTES_TEXT.tiers,
};
const T = LOCKER_TEXT;

// how many New in the shop shows (the board's few; SHOP has the rest)
export const NEW_IN_SHOP = 3;

// One emote on its tail-free bubble, as every list draws it (src/ui/emotes.js)
function EmoteArt({ e, cat }) {
  return (
    <span class="emote-art" aria-hidden="true">
      <img
        class="emote-shell"
        src={listShell(cat, e)}
        alt=""
        width="164"
        height="124"
        loading="lazy"
        decoding="async"
        draggable="false"
      />
      <img
        class="emote-still"
        src={e.still}
        alt=""
        width="164"
        height="124"
        loading="lazy"
        decoding="async"
        draggable="false"
      />
    </span>
  );
}

function Price({ n }) {
  return (
    <span class="emote-price">
      <img class="emote-chip" src={CHIP_ICON} alt="" width="14" height="14" />
      {EMOTES_TEXT.price(n)}
    </span>
  );
}

// the chips card: the counter, the balance, today's line
export function chipsToday(answer) {
  const of = Number.isInteger(answer?.today?.of) ? answer.today.of : 5;
  const paid = Math.min(of, Math.max(0, answer?.today?.paid ?? 0));
  return T.today(of - paid, of, paid);
}

function ChipsCard({ chips, balance }) {
  // the emotes answer is the newer after a purchase; the chips answer until it is in
  const n = balance ?? chips?.balance ?? 0;
  return (
    <div class="lk-chips-card" data-test="locker-chips">
      <img
        class="lk-chips-art"
        src={CHIP_COUNTER}
        alt=""
        width="64"
        height="64"
      />
      <span class="lk-chips-words">
        <b class="lk-chips-n" data-test="emote-shop-balance">
          {count(n)}
        </b>
        <span class="lk-chips-line">
          {T.chips(n)}
          {chips ? ` · ${chipsToday(chips)}` : ""}
        </span>
      </span>
    </div>
  );
}

function Collection({ model }) {
  const { cat, mine } = model;
  const { fav, rest } = collectionOrder(cat, mine);
  const owned = [...fav, ...rest];
  const favs = new Set(fav);
  return (
    <section class="lk-sec" data-test="emote-collection">
      <PageHead note={T.yoursNote(owned.length, cat.list.length)}>
        {T.yours}
      </PageHead>
      <div class="lk-emote-grid" data-test="emote-owned">
        {owned.map((id) => {
          const e = cat.byId.get(id);
          const on = favs.has(id);
          return (
            <button
              key={id}
              type="button"
              class={`emote-tile lk-emote${on ? " lk-emote-fav" : ""}`}
              aria-label={e.name}
              aria-pressed={String(on)}
              title={e.name}
              data-emote={id}
              onClick={() => model.star(id)}
            >
              <EmoteArt e={e} cat={cat} />
              {on ? (
                <span class="lk-star" aria-hidden="true">
                  <StarIcon />
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
      <p class="lk-help" data-test="emote-fav-count">
        {T.favHelp} {T.favCount(fav.length)}
      </p>
    </section>
  );
}

function ShopRow({ e, model }) {
  const price = priceOf(e, model.mine.prices) ?? 0;
  const short = price > (model.mine.balance ?? 0);
  return (
    <button
      type="button"
      class="emote-card lk-shop-row"
      aria-label={EMOTES_TEXT.card(e.name, price)}
      data-emote={e.id}
      data-short={short ? "1" : null}
      onClick={() => model.buy(e)}
    >
      <span class="emote-card-art">
        <EmoteArt e={e} cat={model.cat} />
      </span>
      <span class="lk-shop-words">
        <span class="emote-name">{e.name}</span>
        <span class="lk-muted">{e.flag ? T.flag : T.emote}</span>
      </span>
      <Price n={price} />
    </button>
  );
}

function NewInShop({ model, onShop }) {
  const groups = marketOrder(model.cat, model.mine);
  const ids = groups.flatMap((g) => g.ids).slice(0, NEW_IN_SHOP);
  return (
    <section class="lk-sec" data-test="locker-new">
      <PageHead>{T.newIn}</PageHead>
      {ids.length ? (
        <div class="lk-shop-rows">
          {ids.map((id) => (
            <ShopRow key={id} e={model.cat.byId.get(id)} model={model} />
          ))}
        </div>
      ) : (
        <p class="lk-help">{T.allBought}</p>
      )}
      {ids.length ? (
        <BigButton kind="plain" onClick={onShop} test="locker-see-shop">
          {T.seeShop}
        </BigButton>
      ) : null}
    </section>
  );
}

function Market({ model }) {
  const groups = marketOrder(model.cat, model.mine);
  return (
    <div class="lk-market" data-test="emote-market">
      {groups.length ? (
        groups.map((g) => (
          <section class="lk-sec emote-tier" data-tier={g.tier} key={g.tier}>
            <PageHead>{T.tiers[g.tier]}</PageHead>
            <div class="lk-shop-rows">
              {g.ids.map((id) => (
                <ShopRow key={id} e={model.cat.byId.get(id)} model={model} />
              ))}
            </div>
          </section>
        ))
      ) : (
        <p class="lk-help">{T.allBought}</p>
      )}
    </div>
  );
}

export function Locker({
  model,
  catalog = undefined,
  chips = null,
  mostUsed = null,
  badgeName,
}) {
  useModel(model);
  const [shop, setShop] = useState(false);
  const ready = model.cat && model.mine;
  const said = (
    <p class="lk-said" role="status" data-test="emote-shop-said">
      {model.said}
    </p>
  );
  if (shop)
    return (
      <TabPage
        title={T.shopTitle}
        test="emote-shop"
        cls="lk-locker lk-locker-shop"
        back={{
          label: T.back,
          onClick: () => setShop(false),
          test: "locker-back",
        }}
        action={
          ready ? (
            <span class="lk-shop-balance">
              <img src={CHIP_ICON} alt="" width="20" height="20" />
              {count(model.mine.balance ?? 0)}
            </span>
          ) : null
        }
      >
        {said}
        {ready ? <Market model={model} /> : <p class="lk-help">{T.loading}</p>}
      </TabPage>
    );
  return (
    <TabPage
      title={T.title}
      test="emote-shop"
      cls="lk-locker"
      action={
        <BigButton kind="go" onClick={() => setShop(true)} test="locker-shop">
          {T.shop}
        </BigButton>
      }
    >
      <div class="lk-locker-side">
        <ChipsCard chips={chips} balance={model.mine?.balance} />
        {chips ? (
          <Art
            cls="lk-locker-day"
            make={() => chipsSection(chips, { badgeName })}
            keys={[chips]}
          />
        ) : null}
        <BigButton
          kind="go"
          size="lg"
          onClick={() => setShop(true)}
          test="locker-shop-wide"
        >
          {T.shop}
        </BigButton>
      </div>
      <div class="lk-locker-main">
        {said}
        {ready ? (
          <>
            <Collection model={model} />
            <NewInShop model={model} onShop={() => setShop(true)} />
          </>
        ) : (
          <p class="lk-help">{model.failed ? "" : T.loading}</p>
        )}
        {mostUsed ? (
          <Art
            cls="lk-locker-used"
            make={() =>
              mostUsedSection(mostUsed, {
                test: "account-emotes-used",
                catalog,
              })
            }
            keys={[mostUsed]}
          />
        ) : null}
      </div>
    </TabPage>
  );
}

export function openLockerTab(
  host,
  {
    api,
    root,
    catalog,
    chips = null,
    mostUsed = null,
    badgeName = () => null,
    onChanged = null,
    onClose = null,
  },
) {
  const model = lockerModel({ root, api, catalog, onChanged });
  let closed = false;
  let props = { chips, mostUsed };
  const draw = () => (
    <Locker
      model={model}
      catalog={catalog}
      chips={props.chips}
      mostUsed={props.mostUsed}
      badgeName={badgeName}
    />
  );
  const screen = mountScreen(host, draw());
  return {
    el: screen.el,
    model,
    update(next) {
      props = { ...props, ...next };
      if (!closed) screen.render(draw());
    },
    close(why = "tab") {
      if (closed) return;
      closed = true;
      model.stop();
      screen.close();
      onClose?.(why);
    },
  };
}
