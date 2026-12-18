// The Locker tab (the canvas's GLocker board, WLocker wide; web 3.1.3): your chips and
// your emotes. "Locker" and SHOP on the sky; the chips card (the balance and how many
// more of today's games earn chips); Your emotes, every one you own, four a row (eight
// wide), a favorite starred: a tap stars it or takes the star off (the favorites are the
// ones you can send in a game, at most eight); New in the shop, a few you do not own
// yet; the day's chips (the five kubbs, the run of wins, the newest payments: chips.js
// chipsSection); Most used. Wide, the chips stand in a card at the left.
//
// SHOP opens the whole shop in the tab (src/ui/look/shop.jsx, web 3.1.9): every emote
// not owned, large, in groups by price; a tap on one, here or in New in the shop, opens
// its card, which plays it with its sound and has the one BUY. Its back button returns
// to the Locker.
//
// The rules are src/net/emotes.js's and src/ui/emotes.js lockerModel's (saving the
// favorites, buying); docs/EMOTES.md.
//
//   openLockerTab(host, { api, chips, mostUsed, badgeName, sound, shop, show, onChanged, onClose })
//     shop      open on the whole shop (the gift card's OPEN THE SHOP, src/ui/look/gift.jsx)
//     show      an emote id to open on its card, once the catalog and your emotes are in
//               (the gift card's SEE IT IN THE LOCKER): it plays, marked OWNED, and its
//               close leaves the Locker
//     chips     account/chips's answer, or null
//     mostUsed  the account's most used emotes ([{ id, count }]), or null
//     sound     the game's Sound (src/game/sound.js) for the card's emote sounds, or null
//     muted     () -> the sound setting now (Settings, opened over the Locker, may change
//               it): read again before each play
//   -> { el, close(why), update({ chips, mostUsed }) }
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "preact/hooks";
import {
  CHIP_COUNTER,
  CHIP_ICON,
  EMOTES_TEXT,
  emotePreview,
  lockerModel,
  mostUsedSection,
  reduced,
} from "../emotes.js";
import { EmoteSounds } from "../../game/emote-sound.js";
import {
  KUBBS_FALL,
  chipsSection,
  kubbsSeen,
  kubbsToFall,
  seeKubbs,
} from "../chips.js";
import { collectionOrder, emoteTune, marketOrder } from "../../net/emotes.js";
import { BigButton } from "./parts.jsx";
import { CountUp } from "./count-up.jsx";
import { bump, flyTo } from "../motion.js";
import { EmoteArt, EmoteCard, ShopGrid, useCardFocus } from "./shop.jsx";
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
    left > 0
      ? `${left} ${paid === 0 ? "" : "more "}chip ${left === 1 ? "game" : "games"} today`
      : "More at midnight",
  yours: "Your emotes",
  yoursNote: (n, of) => `${n} of ${of}`,
  favCount: (n) => `${n} of ${emoteTune.favMax} favorites`,
  newIn: "New in the shop",
  dayChips: "Your chips today",
  loading: EMOTES_TEXT.loading,
  allBought: EMOTES_TEXT.allBought,
  tiers: EMOTES_TEXT.tiers,
  fresh: EMOTES_TEXT.fresh,
};
const T = LOCKER_TEXT;

// how many New in the shop shows (the board's few; SHOP has the rest)
export const NEW_IN_SHOP = 3;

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
        <CountUp
          tag="b"
          cls="lk-chips-n"
          test="emote-shop-balance"
          value={n}
          format={count}
        />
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
          const isNew = !!model.isFresh?.(id);
          return (
            <button
              key={id}
              type="button"
              class={`emote-tile lk-emote${on ? " lk-emote-fav" : ""}${isNew ? " lk-emote-new" : ""}`}
              aria-label={e.name}
              aria-pressed={String(on)}
              title={e.name}
              data-emote={id}
              onClick={() => model.star(id)}
            >
              <EmoteArt e={e} cat={cat} />
              {isNew ? (
                <span class="lk-new" data-test="emote-new">
                  {T.fresh}
                </span>
              ) : null}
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
        <StarIcon /> {T.favCount(fav.length)}
      </p>
    </section>
  );
}

function NewInShop({ model, onOpen }) {
  const groups = marketOrder(model.cat, model.mine);
  const ids = groups.flatMap((g) => g.ids).slice(0, NEW_IN_SHOP);
  return (
    <section class="lk-sec" data-test="locker-new">
      <PageHead>{T.newIn}</PageHead>
      {ids.length ? (
        <ShopGrid ids={ids} model={model} onOpen={onOpen} />
      ) : (
        <p class="lk-help">{T.allBought}</p>
      )}
    </section>
  );
}

function Market({ model, onOpen }) {
  const groups = marketOrder(model.cat, model.mine);
  return (
    <div class="lk-market" data-test="emote-market">
      {groups.length ? (
        groups.map((g) => (
          <section class="lk-sec emote-tier" data-tier={g.tier} key={g.tier}>
            <PageHead>{T.tiers[g.tier]}</PageHead>
            <ShopGrid ids={g.ids} model={model} onOpen={onOpen} />
          </section>
        ))
      ) : (
        <p class="lk-help">{T.allBought}</p>
      )}
    </div>
  );
}

// The card's player: the emote sounds over the game's Sound (its sound setting), made
// once for the tab and let go with it
function usePreview(model, sound, sounds, reducedMotion) {
  const made = useMemo(() => {
    const own = sounds
      ? null
      : sound
        ? new EmoteSounds({ sound, catalog: model.catalog })
        : null;
    const heard = sounds ?? own;
    return {
      own,
      preview: emotePreview({
        catalog: model.catalog,
        sounds: heard,
        reducedMotion,
      }),
    };
  }, [model, sound, sounds]);
  useEffect(
    () => () => {
      made.preview.stop();
      made.own?.destroy();
    },
    [made],
  );
  return made.preview;
}

export function Locker({
  model,
  catalog = undefined,
  chips = null,
  mostUsed = null,
  badgeName,
  sound = null,
  sounds = null,
  muted = null,
  reducedMotion = reduced,
  startShop = false,
  startCard = null,
}) {
  useModel(model);
  const [shop, setShop] = useState(startShop);
  const [open, setOpen] = useState(startCard);
  const startedCard = useRef(false);
  const root = useRef(null);
  const opener = useRef(null);
  const preview = usePreview(model, sound, sounds, reducedMotion);
  const ready = model.cat && model.mine;
  // the card is there once the catalog and your emotes are; one the Locker opened on by
  // itself (startCard, a gift) once your emotes show it owned, so it never offers BUY
  // for what was given: a kept answer from before the gift is asked again of the api,
  // once (below). It closes back to its emote's tile in Your emotes.
  const startOwned = !!startCard && !!ready && model.owns(startCard);
  const cardOpen =
    ready && open && (open !== startCard || startedCard.current || startOwned)
      ? open
      : null;
  const asked = useRef(false);
  useLayoutEffect(() => {
    if (!startCard || !ready || open !== startCard) return;
    if (startOwned || asked.current) return;
    if (startedCard.current) return;
    asked.current = true;
    model.refresh?.();
  });
  const startingCard =
    !!cardOpen && cardOpen === startCard && !startedCard.current;
  if (startingCard) {
    startedCard.current = true;
    opener.current = { id: startCard, sel: ".lk-emote" };
  }
  useCardFocus(root, cardOpen, opener);
  const waiting = model.failed ? (
    <BigButton kind="go" onClick={model.retry} test="locker-retry">
      TRY AGAIN
    </BigButton>
  ) : (
    <p class="lk-help">{T.loading}</p>
  );
  // today's kubbs paid down since this device last showed them fall, once (chips.js
  // kubbsToFall): worked out when the day's count first shows here, which is then kept;
  // a newer answer with the same count (the kept answer, then the fresh one) changes
  // nothing, and once they are down they stay down when the section is drawn again
  const falls = useRef({ key: null, fall: [] });
  const today = chips?.today ?? null;
  const dayKey = today ? `${today.until}:${today.paid}` : null;
  if (dayKey !== falls.current.key)
    falls.current = { key: dayKey, fall: kubbsToFall(today, kubbsSeen()) };
  const fall = falls.current.fall;
  // the count is kept once the five are on the screen, and the falls are over (drawn
  // again, they are simply down) once they have played from there
  const onSeen = () => {
    if (!today) return;
    seeKubbs(today);
    const shownNow = falls.current;
    if (!shownNow.fall.length) return;
    setTimeout(
      () => {
        if (falls.current === shownNow)
          falls.current = { ...shownNow, fall: [] };
      },
      KUBBS_FALL.wait + shownNow.fall.length * KUBBS_FALL.each + KUBBS_FALL.ms,
    );
  };
  // the day's chips drawn again only when what they say changes
  const chipsKey = chips ? JSON.stringify(chips) : "";
  const shown = cardOpen ? model.cat.byId.get(cardOpen) : null;
  // a tap is the gesture that lets the browser start the card's sound; the sound
  // setting is read again first (turned off, what plays stops)
  const unlock = () => {
    const off = muted?.();
    if (sound && off != null && !!off !== !!sound.muted)
      sound.setMuted?.(!!off);
    sound?.unlock?.();
  };
  // the gift card's tap a moment ago is the gesture that lets its sound start
  if (startingCard) unlock();
  const onOpen = (id, el) => {
    unlock();
    opener.current = { id, el };
    setOpen(id);
  };
  // bought: the card closes and the emote flies from it to the way back to the
  // Locker, which bumps as it lands (src/ui/motion.js; nothing moves under Reduce Motion)
  const onBought = () => {
    const el = root.current;
    const art = el?.querySelector?.('[data-test="emote-buy-stage"] .emote-art');
    const back = el?.querySelector?.('[data-test="locker-back"]');
    const from = art?.getBoundingClientRect?.();
    const to = back?.getBoundingClientRect?.();
    setOpen(null);
    if (from && to) flyTo(art, from, to).then(() => bump(back, "moment-bump"));
  };
  const card = shown ? (
    <EmoteCard
      key={shown.id}
      e={shown}
      model={model}
      preview={preview}
      unlock={unlock}
      onClose={() => setOpen(null)}
      onBought={onBought}
    />
  ) : null;
  const said = (
    <p class="lk-said" role="status" data-test="emote-shop-said">
      {model.said}
    </p>
  );
  return (
    <div class="lk-locker-host" ref={root}>
      {shop ? (
        <TabPage
          title={T.shopTitle}
          test="emote-shop"
          cls="lk-locker lk-locker-shop"
          covered={!!card}
          over={card}
          back={{
            label: T.back,
            onClick: () => setShop(false),
            test: "locker-back",
          }}
        >
          {said}
          {ready ? <Market model={model} onOpen={onOpen} /> : waiting}
        </TabPage>
      ) : (
        <TabPage
          title={T.title}
          test="emote-shop"
          cls="lk-locker"
          covered={!!card}
          over={card}
          action={
            <BigButton
              kind="go"
              onClick={() => setShop(true)}
              test="locker-shop"
            >
              {T.shop}
            </BigButton>
          }
        >
          <div class="lk-locker-side">
            <ChipsCard chips={chips} balance={model.mine?.balance} />
            {chips ? (
              <Art
                cls="lk-locker-day"
                make={() =>
                  chipsSection(chips, {
                    badgeName,
                    emoteName: (id) => model.cat?.byId.get(id)?.name,
                    fall,
                    onSeen,
                  })
                }
                keys={[chipsKey, model.cat, fall]}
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
                <NewInShop model={model} onOpen={onOpen} />
              </>
            ) : (
              waiting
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
      )}
    </div>
  );
}

export function openLockerTab(
  host,
  {
    api,
    catalog,
    chips = null,
    mostUsed = null,
    badgeName = () => null,
    sound = null,
    sounds = null,
    muted = null,
    reducedMotion = reduced,
    shop = false,
    show = null,
    onChanged = null,
    onClose = null,
  },
) {
  const model = lockerModel({ api, catalog, onChanged });
  let closed = false;
  let props = { chips, mostUsed };
  const draw = () => (
    <Locker
      model={model}
      catalog={catalog}
      chips={props.chips}
      mostUsed={props.mostUsed}
      badgeName={badgeName}
      sound={sound}
      sounds={sounds}
      muted={muted}
      reducedMotion={reducedMotion}
      startShop={shop}
      startCard={show}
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
