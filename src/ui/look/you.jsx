// The You tab (the canvas's GYou board, WYou wide; web 3.1.3): the player's face, name,
// tag (with COPY) and city on the sky; three numbers (games, won, pitches); the newest
// badges, which open the Badges tab; then Games and replays (Your games, #games), Your
// pitches and Settings and account; EDIT and SHARE. Signed in with no profile yet, MAKE
// YOUR PROFILE. Wide, the face and the numbers stand in a column at the left and the
// rest at the right (CSS, .lk-wide .lk-you).
//
// What the account does (sign in, the card editor, share, the pitches) is the account
// model's (src/ui/account.js accountModel); the newsletter, signing out and deleting
// are on Settings (src/ui/look/settings.jsx), as the boards place them.
//
//   openYouTab(host, { model, first, onClose, onBadges, onGames, onSettings })
//     first  a first sign-in: the card editor opens once the account shows no card
//   -> { el, close(why) }
import { avatarImg, faceImg } from "../art.js";
import { badgesModel, coin, levelWord, newestBadges } from "../badges-board.js";
import { ACCOUNT_TEXT } from "../account.js";
import { kingLine, playedMost } from "../you.js";
import { TagLine } from "../tag-line.jsx";
import { BigButton, PopTitle } from "./parts.jsx";
import { Art, LinkRow, TabPage, mountScreen, useModel } from "./page.jsx";

export const YOU_TAB_TEXT = {
  title: "You",
  games: "games",
  won: "won",
  pitches: "pitches",
  badges: (n) => (n === 1 ? "1 BADGE" : `${n} BADGES`),
  noBadges: "NO BADGES YET",
  gamesRow: "Games and replays",
  gamesLine: "Every game you played",
  pitchesRow: "Your pitches",
  noPitches: "None yet",
  settingsRow: "Settings and account",
  settingsLine: "Sound, throw, sign out",
  edit: "EDIT",
  share: "SHARE",
  make: ACCOUNT_TEXT.makeCard,
  noCard: ACCOUNT_TEXT.noCard,
  checking: "Checking...",
};
const T = YOU_TAB_TEXT;

// the badges' strip shows this many coins (the board's four, six wide)
export const STRIP_COINS = 6;

const count = (n) => Number(n || 0).toLocaleString("en-US");

// Games and won from the badges' own counters (Played and Winner count every game and
// every win); null until the badges are in
export function youNumbers(model, listed) {
  const by = new Map((model?.badges ?? []).map((b) => [b.id, b.count]));
  if (!model || !by.has("played")) return null;
  const games = by.get("played") ?? 0;
  const won = by.get("winner") ?? 0;
  return {
    games: count(games),
    won:
      games > 0 ? `${Math.round((100 * Math.min(won, games)) / games)}%` : "0%",
    pitches: Array.isArray(listed) ? count(listed.length) : null,
  };
}

function Face({ card, px = 128 }) {
  return (
    <Art
      cls="lk-you-face"
      make={() => (card ? avatarImg(card.king, px) : faceImg({}, px))}
      keys={[card?.king ?? null]}
    />
  );
}

function Stat({ n, word, test }) {
  return (
    <div class="lk-stat" data-test={test}>
      <b class="lk-stat-n">{n}</b>
      <span class="lk-stat-word">{word}</span>
    </div>
  );
}

export function You({ model, onBadges, onGames, onSettings }) {
  useModel(model);
  const a = model.account;
  if (!a)
    return (
      <TabPage title={T.title} test="profile-page" cls="lk-you">
        <p class="lk-muted" data-test="account-checking">
          {a === undefined ? T.checking : model.said}
        </p>
      </TabPage>
    );
  const c = a.card;
  const list = model.badges ? model.badgeList() : null;
  const badges = list ? badgesModel(list, model.badges) : null;
  const had = badges ? badges.badges.filter((b) => b.level > 0).length : 0;
  const nums = youNumbers(badges, model.pitches);
  const named = playedMost(model.pitches ?? [], 2).map((p) => p.name);
  const head = (
    <div class="lk-you-head" data-test="account-card">
      <Face card={c} />
      <div class="lk-you-who">
        {c ? (
          <PopTitle as="h1" size={36} test="account-card-name">
            {c.name}
          </PopTitle>
        ) : (
          <PopTitle as="h1" size={36}>
            {T.title}
          </PopTitle>
        )}
        <span class="lk-you-tagline">
          {a.tag ? <TagLine tag={a.tag} test="account-card-tag" /> : null}
          {c ? (
            <span class="lk-you-line" data-test="account-card-line">
              {kingLine(c.king, c.city, model.sceneNames())}
            </span>
          ) : null}
        </span>
      </div>
    </div>
  );
  return (
    <TabPage head={head} test="profile-page" label={T.title} cls="lk-you">
      {c ? null : (
        <div class="lk-panel lk-you-make">
          <p>{T.noCard}</p>
          <BigButton
            kind="go"
            onClick={() => model.editCard(true)}
            test="account-edit"
          >
            {T.make}
          </BigButton>
        </div>
      )}
      {nums ? (
        <div class="lk-you-stats" data-test="you-stats">
          <Stat n={nums.games} word={T.games} test="you-games" />
          <Stat n={nums.won} word={T.won} test="you-won" />
          {nums.pitches != null ? (
            <Stat n={nums.pitches} word={T.pitches} test="you-pitches" />
          ) : null}
        </div>
      ) : null}
      {badges ? (
        <button
          class="lk-you-strip"
          type="button"
          data-test="you-badges"
          onClick={onBadges}
        >
          <span class="lk-you-coins">
            {newestBadges(badges, STRIP_COINS).map((b) => (
              <Art
                key={b.id}
                cls="lk-coin"
                make={() => {
                  const el = coin(b.id, b.level, 48, b.steps);
                  el.setAttribute(
                    "title",
                    `${b.name}, ${levelWord(b.level, b.steps)}`,
                  );
                  return el;
                }}
                keys={[b.id, b.level]}
              />
            ))}
          </span>
          <span class="lk-you-strip-word">
            {had ? T.badges(had) : T.noBadges}
          </span>
        </button>
      ) : null}
      <div class="lk-rows lk-you-rows">
        <LinkRow
          name={T.gamesRow}
          line={T.gamesLine}
          onClick={onGames}
          test="you-games-row"
        />
        {model.pitches ? (
          <LinkRow
            name={T.pitchesRow}
            line={named.length ? named.join(", ") : T.noPitches}
            onClick={() => model.allPitches()}
            test="account-pitches"
          />
        ) : null}
        <LinkRow
          name={T.settingsRow}
          line={T.settingsLine}
          onClick={onSettings}
          test="you-settings-row"
        />
      </div>
      {c ? (
        <div class="lk-you-acts">
          <BigButton
            kind="plain"
            onClick={() => model.editCard(false)}
            test="account-card-edit"
          >
            {T.edit}
          </BigButton>
          <BigButton
            kind="plain"
            onClick={() => model.share()}
            test="account-card-share"
          >
            {T.share}
          </BigButton>
        </div>
      ) : null}
      <p class="lk-said" role="status" data-test="account-status">
        {model.said}
      </p>
    </TabPage>
  );
}

// The tab: closes itself ("signed-out") when the account goes, after it was shown; a
// first sign-in opens the card editor once
export function openYouTab(
  host,
  { model, first = false, onClose = null, onBadges, onGames, onSettings },
) {
  let closed = false;
  let seen = false;
  let asked = !first;
  const screen = mountScreen(
    host,
    <You
      model={model}
      onBadges={onBadges}
      onGames={onGames}
      onSettings={onSettings}
    />,
  );
  const close = (why = "tab") => {
    if (closed) return;
    closed = true;
    stop?.();
    screen.close();
    onClose?.(why);
  };
  const heard = () => {
    const a = model.account;
    if (a) {
      seen = true;
      if (!asked && !a.card) model.editCard(true);
      asked = true;
    } else if (seen && a === null) close("signed-out");
  };
  const stop = model.listen(heard);
  heard();
  return { el: screen.el, close };
}
