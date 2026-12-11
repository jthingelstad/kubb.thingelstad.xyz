// Another player (Throwing Wood 2.1.2, the design's Player board): tap a name, see who it
// is. A short sheet over the game: their avatar, name, the avatar's name and the place
// on their profile (the city they picked, or none: never where they are now), their
// team and badge levels, their five highest badges, CLOSE and VIEW PROFILE, which opens
// their whole profile (every badge, no progress bars: those are your own). A guest's
// sheet says there is no profile yet; a bot's says how it plays. KICK is never here (it
// stays on the lobby row, so looking at someone is never one tap from removing them).
//
//   openPlayerSheet(root, { who, list, sceneNames, mute })
//     who        { kind: "player", name, card, team? } | { kind: "guest", name, team? }
//                | { kind: "bot", level, team? }
//                card: a member's card as the pitch shows it (PROTOCOL.md 3b: king,
//                country, city?, badges?)
//     list       the badge list (src/net/badge-list.js: served, or the engine's), or
//                null (a match on an engine before badges)
//     sceneNames [[id, name]] for the avatar's name (kingChoices)
//     mute       { on, set(on) } | null: MUTE HOLLERS (the Hollers board), this device's
//                alone; never for a bot or yourself
//   -> { el, close }
import { h, button, clear } from "./dom.js";
import { avatarImg, avatarName } from "./art.js";
import { badgesModel, coin, pips, levelWord } from "./badges-board.js";
import { botName } from "./bot-words.js";
import { tagLine } from "./tag-line.js";

export const PLAYER_TEXT = {
  close: "CLOSE",
  view: "VIEW PROFILE",
  done: "DONE",
  kicker: "PLAYER",
  badges: "BADGES",
  // the pitches they play on most (3.0): Open pitches only, from their card
  pitches: "PLAYS MOST ON",
  team: (t) => `Team ${t}`,
  levels: (n) =>
    n ? `${n} ${n === 1 ? "level" : "levels"} of badges` : "No badges yet",
  levelsOf: (n, of) => `${n} of ${of} levels`,
  guest: "Guest · no profile yet",
  mute: "MUTE HOLLERS",
  unmute: "UNMUTE HOLLERS",
  muted: "Muted: their hollers stop on your screen only. They are not told.",
  plays: {
    beginner: "Plays like a beginner",
    club: "Plays like a club player",
    pro: "Plays like a pro",
  },
};
const T = PLAYER_TEXT;

// "Göteborg, Sweden": the card's city and its country; the country alone without a city
// (a card shown before CARD_CITY), nothing without either
export function placeText(card) {
  const city = card?.city?.name ?? "";
  return [city, card?.country ?? ""].filter(Boolean).join(", ");
}

// "Beach king · Göteborg, Sweden"
export function cardLine(card, sceneNames = []) {
  return [avatarName(card?.king, sceneNames), placeText(card)]
    .filter(Boolean)
    .join(" · ");
}

// Their badges as the Badges board models them, from the card's { id: [count, level] }
export function theirBadges(list, card) {
  return list ? badgesModel(list, card?.badges ?? {}) : null;
}

// The five highest: level first, then the list's order
export function topBadges(model, n = 5) {
  if (!model) return [];
  return model.badges
    .map((b, i) => ({ b, i }))
    .filter((x) => x.b.level > 0)
    .sort((x, y) => y.b.level - x.b.level || x.i - y.i)
    .slice(0, n)
    .map((x) => x.b);
}

export function openPlayerSheet(
  root,
  { who, list = null, sceneNames = [], mute = null, start = "short" },
) {
  const opener = document.activeElement;
  const body = h("div.player-sheet", {
    role: "dialog",
    "aria-modal": "true",
    "aria-labelledby": "player-sheet-name",
    "data-test": "player-sheet",
    "data-kind": who.kind,
  });
  const scrim = h("div.scrim.player-scrim", body);
  const append = (...nodes) => body.append(...nodes.filter(Boolean));
  // the game under it is inert while the sheet is up: no Tab onto TAKE OFF or START
  const quieted = [...root.children].filter((el) => !el.inert);
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    scrim.remove();
    for (const el of quieted) el.inert = false;
    if (opener && opener !== document.body && opener.isConnected)
      opener.focus({ preventScroll: true });
  };
  const model = who.kind === "player" ? theirBadges(list, who.card) : null;
  const teamWords = who.team ? T.team(who.team) : null;

  function sheet() {
    body.classList.remove("full");
    clear(body);
    body.append(h("span.sheet-grip", { "aria-hidden": "true" }));
    if (who.kind === "guest") {
      const king = avatarImg("day-king", 40);
      king.classList.add("player-guest-king");
      append(
        h(
          "div.player-who",
          king,
          h(
            "span.player-words",
            h(
              "span.display.player-name",
              { id: "player-sheet-name" },
              who.name,
            ),
            h("span.player-line.muted", T.guest),
          ),
        ),
        ...foot(false),
      );
      return;
    }
    if (who.kind === "bot") {
      append(
        h(
          "div.player-who",
          h("span.player-bot", { "aria-hidden": "true" }, "BOT"),
          h(
            "span.player-words",
            h(
              "span.display.player-name",
              { id: "player-sheet-name" },
              botName(who.level),
            ),
            h("span.player-line.muted", T.plays[who.level] ?? ""),
          ),
        ),
        ...foot(false),
      );
      return;
    }
    const king = avatarImg(who.card?.king, 52);
    king.classList.add("player-king");
    const top = topBadges(model);
    // a null child would be the text "null" (the DOM's append, unlike h())
    append(
      h(
        "div.player-who",
        king,
        h(
          "span.player-words",
          h("span.display.player-name", { id: "player-sheet-name" }, who.name),
          // their tag (3.0: the public card's `tag`, from the signed card's `t`), when the card carries one
          tagLine(who.card?.tag, { test: "player-tag" }),
          h(
            "span.player-line",
            { "data-test": "player-line" },
            cardLine(who.card, sceneNames),
          ),
          h(
            "span.player-line.muted",
            { "data-test": "player-team" },
            [teamWords, model ? T.levels(model.levels) : null]
              .filter(Boolean)
              .join(" · "),
          ),
        ),
      ),
      top.length
        ? h(
            "ul.player-top",
            { "data-test": "player-top" },
            top.map((b) =>
              h(
                "li",
                {
                  "data-badge": b.id,
                  title: `${b.name}, ${levelWord(b.level, b.steps)}`,
                },
                coin(b.id, b.level, 48, b.steps),
                pips(b.level, 8, b.steps.length),
              ),
            ),
          )
        : null,
      ...foot(true),
    );
  }

  function full() {
    body.classList.add("full");
    clear(body);
    const king = avatarImg(who.card?.king, 64);
    king.classList.add("player-king");
    append(
      h(
        "div.player-band",
        h(
          "div.player-band-head",
          h("span.opt-label", T.kicker),
          button(T.done, close, "quiet small", {
            "data-test": "player-done",
            "data-default": true,
          }),
        ),
        h(
          "div.player-who",
          king,
          h(
            "span.player-words",
            h(
              "span.display.player-name",
              { id: "player-sheet-name" },
              who.name,
            ),
            tagLine(who.card?.tag, { test: "player-tag" }),
            h("span.player-line", cardLine(who.card, sceneNames)),
          ),
        ),
      ),
      model
        ? h(
            "div.player-badges",
            { "data-test": "player-badges" },
            h(
              "div.player-badges-head",
              h("span.opt-label", T.badges),
              h(
                "span.muted",
                { "data-test": "player-levels" },
                T.levelsOf(model.levels, model.of),
              ),
            ),
            h(
              "ul.player-grid",
              model.badges.map((b) =>
                h(
                  "li",
                  {
                    "data-test": "player-badge",
                    "data-badge": b.id,
                    "data-level": b.level,
                  },
                  coin(b.id, b.level, 46, b.steps),
                  h("span", b.name),
                ),
              ),
            ),
          )
        : null,
    );
    const pitches = who.card?.pitches ?? [];
    if (pitches.length)
      append(
        h(
          "div.player-badges.player-pitches",
          { "data-test": "player-pitches" },
          h("span.opt-label", T.pitches),
          h(
            "ul.find-list",
            pitches.map((name) => h("li.find-row", h("span.find-text", name))),
          ),
        ),
      );
    requestAnimationFrame(() =>
      body.querySelector("[data-default]")?.focus({ preventScroll: true }),
    );
  }

  function foot(more) {
    // MUTE HOLLERS beside VIEW PROFILE (the Hollers board): this device's alone
    const said = h("p.player-muted.muted", { "data-test": "player-muted" });
    const muteBtn = mute
      ? button(
          mute.on ? T.unmute : T.mute,
          () => {
            mute.set(!mute.on);
            mute.on = !mute.on;
            muteBtn.textContent = mute.on ? T.unmute : T.mute;
            said.textContent = mute.on ? T.muted : "";
          },
          "quiet small",
          { "data-test": "player-mute", "aria-pressed": String(!!mute.on) },
        )
      : null;
    if (mute?.on) said.textContent = T.muted;
    return [
      h(
        "div.player-foot",
        button(T.close, close, "quiet", {
          "data-test": "player-close",
          "data-default": !more || undefined,
        }),
        muteBtn,
        more
          ? button(T.view, full, "", {
              "data-test": "player-view",
              "data-default": true,
            })
          : null,
      ),
      mute ? said : null,
    ];
  }

  scrim.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    e.stopPropagation();
    close();
  });
  scrim.addEventListener("pointerdown", (e) => {
    if (e.target === scrim) close();
  });
  // start "full": the whole profile at once (the lobby's VIEW PROFILE)
  if (start === "full" && who.kind === "player") full();
  else sheet();
  root.append(scrim);
  for (const el of quieted) el.inert = true;
  requestAnimationFrame(() =>
    body.querySelector("[data-default]")?.focus({ preventScroll: true }),
  );
  return { el: scrim, close };
}
