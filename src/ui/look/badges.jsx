// The Badges tab (the canvas's GBadges board, WBadges wide; web 3.1.3): "Badges" and
// "9 of 24" on the sky, the Next card (the badge nearest its next level: its coin, its
// name and level, the bar and the way), then every badge in a grid, three a row on a
// phone and six wide: the ones had first, newest first, then the rest, nearest their
// next level first. A badge not had yet is faded. A tap opens the badge in a card: each
// level, got on its day or the way to it (badges-board.js detail).
//
// The board's rules and words are src/ui/badges-board.js's (badgesModel, progress,
// nextUp, newestBadges, coin, detail); this only lays them out. Another player's
// badges still open in openBadges (their profile, the badge moment).
//
//   openBadgesTab(host, { list, mine, onClose })  -> { el, close(why), show(id) }
import { useState } from "preact/hooks";
import {
  BADGE_TEXT,
  badgeDetail,
  badgesModel,
  coin,
  levelWord,
  newestBadges,
  nextUp,
  progress,
} from "../badges-board.js";
import { Card } from "./parts.jsx";
import { Art, Bar, TabPage, mountScreen } from "./page.jsx";

export const BADGES_TAB_TEXT = {
  title: BADGE_TEXT.title,
  count: (n, of) => `${n} of ${of}`,
  next: (name, level) => (level ? `Next: ${name} · ${level}` : `Next: ${name}`),
  notYet: BADGE_TEXT.notYet,
  allThree: BADGE_TEXT.allThree,
  none: BADGE_TEXT.none,
};
const T = BADGES_TAB_TEXT;

// The grid's order: had (newest first), then nearest their next level, then the rest
// in the list's order
export function badgesOrder(model) {
  const had = newestBadges(model, model.badges.length);
  const seen = new Set(had.map((b) => b.id));
  const rest = nextUp(model).filter((b) => !seen.has(b.id));
  for (const b of rest) seen.add(b.id);
  return [...had, ...rest, ...model.badges.filter((b) => !seen.has(b.id))];
}

// What a badge's tile says under its name: its level when had (and the way to the next
// while there is one, "Club · 25 of 75"), the way while it has begun, else "Not yet"
export function tileLine(b) {
  const p = progress(b);
  const at = p.next ? b.levels?.[p.next] : null;
  const way =
    b.steps.length > 1 && Number.isFinite(at) && b.count > 0
      ? `${b.count} of ${at}`
      : null;
  if (b.level > 0) {
    const word = levelWord(b.level, b.steps);
    return b.steps.length === 1 || !way ? word : `${word} · ${way}`;
  }
  return way ?? T.notYet;
}

function NextCard({ b }) {
  const p = progress(b);
  const level = p.next ? levelWord(b.steps.indexOf(p.next) + 1, b.steps) : null;
  return (
    <div class="lk-next" data-test="badges-next" data-badge={b.id}>
      <Art
        cls="lk-coin lk-next-coin"
        make={() => coin(b.id, b.level, 64, b.steps)}
        keys={[b.id, b.level]}
      />
      <span class="lk-next-words">
        <b class="lk-next-name">{T.next(b.name, level)}</b>
        {b.steps.length > 1 ? <Bar pct={p.pct} /> : null}
        <span class="lk-next-way">{p.toNext ?? b.words ?? ""}</span>
      </span>
    </div>
  );
}

export function Badges({ list, mine, start = null }) {
  const model = badgesModel(list, mine);
  const had = model.badges.filter((b) => b.level > 0).length;
  const next = nextUp(model)[0] ?? null;
  const [open, setOpen] = useState(start);
  const shown = open ? model.badges.find((b) => b.id === open) : null;
  return (
    <TabPage
      title={T.title}
      test="badges-sheet"
      cls="lk-badges"
      action={
        <span class="lk-pop lk-badges-count" data-test="badges-summary">
          {T.count(had, model.badges.length)}
        </span>
      }
      over={
        shown ? (
          <Card
            label={shown.name}
            onClose={() => setOpen(null)}
            test="badge-card"
          >
            <Art make={() => badgeDetail(shown)} keys={[shown.id]} />
          </Card>
        ) : null
      }
    >
      {next ? <NextCard b={next} /> : null}
      {had ? null : <p class="lk-muted">{T.none}</p>}
      <ul class="lk-badge-grid" data-test="badges-list">
        {badgesOrder(model).map((b) => (
          <li
            key={b.id}
            class={`lk-badge${b.level > 0 ? "" : " lk-badge-not-yet"}`}
            data-test="badges-item"
            data-badge={b.id}
          >
            <button
              type="button"
              class="lk-badge-btn"
              aria-label={`${b.name}, ${levelWord(b.level, b.steps)}`}
              onClick={() => setOpen(b.id)}
            >
              <Art
                cls="lk-coin"
                make={() => coin(b.id, b.level, 84, b.steps)}
                keys={[b.id, b.level]}
              />
              <b class="lk-badge-name">{b.name}</b>
              <span class="lk-badge-line">{tileLine(b)}</span>
            </button>
          </li>
        ))}
      </ul>
    </TabPage>
  );
}

export function openBadgesTab(
  host,
  { list, mine, start = null, onClose = null },
) {
  let closed = false;
  const screen = mountScreen(
    host,
    <Badges list={list} mine={mine} start={start} />,
  );
  return {
    el: screen.el,
    // a newer answer from the api (src/net/read-cache.js)
    update(next) {
      if (closed || !next) return;
      screen.render(<Badges list={list} mine={next} start={start} />);
    },
    close(why = "tab") {
      if (closed) return;
      closed = true;
      screen.close();
      onClose?.(why);
    },
  };
}
