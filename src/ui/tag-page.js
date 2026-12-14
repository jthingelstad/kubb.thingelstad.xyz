// /t/<TAG> (play.throwingwood.com; Throwing Wood 3.0, the plan's "Tags"): what a tag
// names, looked up with GET /api/tag/<TAG> (backend/api/API.md "Tags"), in the look of
// the player's profile and the pitch's card (src/ui/player-sheet.js,
// src/ui/pitch-card.js): a wood band with the name and its tag, then the rest.
//
//   player   name, avatar, country, badges (when the answer has them), the pitches they
//            play on most, by name
//   pitch    its card: name, scene and mode as the pitch card says them, games, its
//            regulars; JOIN to /p/<code> only for an Open pitch (`join` with a `code`):
//            an Invite only pitch shows its name and "Invite only", never a code
//   game     who won, its players by name and tag (a bot by its bot words), the pitch it
//            was played on by name and tag, and WATCH, which plays the kept replay on
//            this page while the api still serves it; past that, EXPIRED_REPLAY
//   nothing  "Nothing has that tag." and Find by tag to try another
//
// Every tag shows small under its name with COPY (src/ui/tag-line.js). The engine is
// loaded only to show a player's badges and avatar names, or to play a replay.
//
//   bootTagPage(root, { on, api, tag, engine, sceneNames, badgeList, watch, home, go })
import { h, button, clear } from "./dom.js";
import { avatarImg } from "./art.js";
import { tagLine } from "./tag-line.js";
import { findTagForm } from "./find-tag.js";
import { pitchLine, PITCH_CARD_TEXT } from "./pitch-card.js";
import { badgesModel, openBadges } from "./badges-board.js";
import {
  SCENE_NAMES,
  YOU_TEXT,
  badgeShelf,
  kingLine,
  pitchRow,
  profileTop,
  sceneWord,
  sectionHead,
} from "./you.js";
import { botName, shownSide } from "./bot-words.js";
import { SCENE_INFO } from "./scene-tiles.js";
import { ACCOUNT_WORDS } from "../net/account.js";
import { pitchTitle, tagUnderTitle } from "../net/finding.js";
import { FADED_WORDS } from "../net/pitch.js";
import { EXPIRED_REPLAY } from "../replay/player.js";
import { readTag, tagCode } from "../net/tags.js";
import { emotesOn } from "../net/emotes.js";
import { EMOTES_TEXT, mostUsedSection } from "./emotes.js";

export const TAG_PAGE_TEXT = {
  kicker: { player: "PLAYER", pitch: "PITCH", game: "GAME" },
  home: "HOME",
  loading: "Looking up the tag...",
  none: "Nothing has that tag.",
  bad: "That is not a tag.",
  slow: ACCOUNT_WORDS["slow-down"],
  failed: "Couldn't look up the tag. Check the connection and try again.",
  off: "Looking up tags is not open yet.",
  tryAgain: "TRY AGAIN",
  aPlayer: "A player",
  aGuest: "Guest",
  badges: "Badges",
  playsMost: "Plays on",
  regulars: PITCH_CARD_TEXT.playedHere,
  regularsNone: "No regulars yet.",
  // a player page with nothing under the card says so (QA 2026-12-10: an empty strip)
  badgesNone: "No badges yet.",
  pitchesNone: "No open pitches yet.",
  regularGames: PITCH_CARD_TEXT.games,
  join: "JOIN",
  players: "PLAYERS",
  playedOn: "PLAYED ON",
  sharedMatch: "A shared match, on no pitch",
  watch: "WATCH",
  watchFailed: "This replay could not be played here.",
  expired: EXPIRED_REPLAY,
  team: (t) => `Team ${t}`,
  over: "Match over",
  won: (name) => `${name} won`,
  game: (n) => (n ? `Game ${n}` : "A game"),
  turns: (t) => (t === 1 ? "1 turn" : `${t} turns`),
};
const T = TAG_PAGE_TEXT;

// "12 Dec 2026", or null
const dayOf = (t) =>
  Number.isFinite(t) && t > 0
    ? new Date(t).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : null;

// A seat's name as the page shows it: a bot by its level's words ("Club Bot"), a person
// by their name, a guest with none as "Guest".
export function seatName(seat, level = null) {
  if (seat?.bot) return botName(level);
  return typeof seat?.name === "string" && seat.name ? seat.name : T.aGuest;
}

// Who won a game, from the api's kept result: the winning side's team name (a bot's side
// by its bot words), else its one player, else "Match over" (src/replay/player.js
// expiredTitle's words when there is no winner).
export function gameResultWords(game) {
  const r = game?.result ?? null;
  const w = r?.winner;
  if (w !== "A" && w !== "B") return T.over;
  const level = r?.computer?.level ?? null;
  const team = r?.teams?.[w];
  if (typeof team === "string" && team) return T.won(shownSide(team, level));
  const seats = (game?.players ?? []).filter((p) => p?.side === w);
  if (seats.length === 1) return T.won(seatName(seats[0], level));
  return T.won(T.team(w));
}

// "Game 3 · 14 turns · 8 Dec 2026"
export function gameLineWords(game) {
  const turn = game?.result?.turn;
  return [
    T.game(game?.n),
    Number.isInteger(turn) && turn > 0 ? T.turns(turn) : null,
    dayOf(game?.at),
  ]
    .filter(Boolean)
    .join(" · ");
}

// What the page shows for a lookup's outcome (src/net/tags.js tagApi): the kind drawn,
// or the one sentence.
export function tagPageSays(outcome) {
  if (outcome?.kind === "found") return null;
  if (outcome?.kind === "none") return T.none;
  if (outcome?.kind === "slow") return T.slow;
  if (outcome?.kind === "off") return T.off;
  return T.failed;
}

// A row of a list: the avatar, the name with its tag under it, and a note at the right.
function personRow({ king = null, name, tag = null, note = null, test }) {
  let pic = null;
  if (king) {
    pic = avatarImg(king, 32);
    pic.classList.add("player-king");
  }
  return h(
    "li.find-row.tag-row",
    { "data-test": test },
    pic,
    h(
      "span.tag-row-words",
      // a person with a tag: their name opens their page (the Identity board)
      readTag(tag)
        ? h("a.find-text", { href: `/t/${tagCode(tag)}` }, name)
        : h("span.find-text", name),
      tagLine(tag),
    ),
    note ? h("span.muted", note) : null,
  );
}

export async function bootTagPage(
  root,
  {
    on,
    api,
    tag,
    engine = null, // () => Promise<engine>, for badges and avatar names
    sceneNames = () => [], // (engine) => [[id, name]]
    badgeList = () => null, // (engine) => the engine's badges.list
    watch = null, // async (data, back) => { ok } | { problem }: play the replay here
    home,
    go = (code) => globalThis.location.assign(`/t/${code}`),
  },
) {
  const body = h("div.player-sheet.full.tag-page", {
    role: "main",
    "aria-labelledby": "tag-page-name",
    "data-test": "tag-page",
  });
  const scrim = h("div.scrim.tag-scrim", body);
  root.append(scrim);

  const head = (kicker = "") =>
    h(
      "div.player-band-head",
      h("span.opt-label", kicker),
      button(T.home, home, "quiet small", { "data-test": "tag-page-home" }),
    );

  function plain(text, { again = false, find = false, state }) {
    clear(body);
    body.dataset.state = state;
    body.append(
      h(
        "div.player-band",
        head(),
        h(
          "p.pitch-card-said",
          { id: "tag-page-name", "data-test": "tag-page-said" },
          text,
        ),
        again
          ? button(T.tryAgain, load, "small", { "data-test": "tag-page-again" })
          : null,
      ),
      find
        ? h("div.tag-page-section", findTagForm({ go, value: tag ?? "" }))
        : "",
    );
  }

  function band(kind, pic, name, tagValue, lines) {
    return h(
      "div.player-band",
      head(T.kicker[kind]),
      h(
        "div.player-who",
        pic,
        h(
          "span.player-words",
          h(
            "span.display.player-name",
            { id: "tag-page-name", "data-test": "tag-page-name" },
            name,
          ),
          // a pitch known by its tag shows it once, as its title
          tagValue === name
            ? null
            : tagLine(tagValue, { test: "tag-page-tag" }),
          ...lines
            .filter(Boolean)
            .map(([text, test]) =>
              h("span.player-line", { "data-test": test }, text),
            ),
        ),
      ),
    );
  }

  // A player (the 3.0 polish: the Player board's layout, src/ui/you.js): the face,
  // name, king and city, games with you, the tag; their earned badges newest first; the
  // Open pitches they play on, each opening that pitch's tag page.
  async function drawPlayer(a) {
    const p = a.player ?? {};
    let e = null;
    if (engine)
      try {
        e = await engine();
      } catch {
        e = null;
      }
    let names = SCENE_NAMES;
    let list = null;
    try {
      if (e) names = sceneNames(e);
      list = e ? badgeList(e) : null;
    } catch {
      list = null;
    }
    clear(body);
    body.dataset.state = "player";
    const top = profileTop({
      kicker: T.kicker.player,
      close: button(T.home, home, "quiet small", {
        "data-test": "tag-page-home",
      }),
      name: p.name || T.aPlayer,
      king: p.king,
      line: kingLine(p.king, p.city, names),
      tag: p.tag ?? a.tag,
      withYou: Number.isSafeInteger(p.withYou) ? p.withYou : 0,
      test: "tag-page",
    });
    top.querySelector("h2")?.setAttribute("id", "tag-page-name");
    body.append(h("div.player-band", top));
    const known = p.badges && typeof p.badges === "object" ? p.badges : {};
    const earnedAt = p.earned && typeof p.earned === "object" ? p.earned : {};
    const mine = {
      badges: Object.entries(known).map(([id, v]) => ({
        id,
        count: Array.isArray(v) ? v[0] : 0,
        // the tag answer gives the level as a rank, the board's model reads its name
        level: Array.isArray(v)
          ? (["beginner", "club", "pro"][v[1] - 1] ?? null)
          : null,
        earned: Number.isFinite(earnedAt[id]) ? { at: earnedAt[id] } : {},
      })),
    };
    if (list) {
      const model = badgesModel(list, mine);
      const shelf = badgeShelf({
        model,
        own: false,
        onAll: () => openBadges(root, { list, mine, theirs: true }),
        onBadge: (id) =>
          openBadges(root, { list, mine, theirs: true, start: id }),
      });
      shelf.dataset.test = model.badges.some((b) => b.level > 0)
        ? "tag-page-badges"
        : "tag-page-badges-none";
      body.append(shelf);
    } else
      body.append(
        h(
          "section.you-section",
          { "data-test": "tag-page-badges-none" },
          sectionHead(YOU_TEXT.badges),
          h("p.you-empty", YOU_TEXT.noBadgesTheirs),
        ),
      );
    // their three most used emotes (3.0), while emotes are shown
    const used = emotesOn()
      ? mostUsedSection(p.emotes, { test: "tag-page-emotes" })
      : null;
    if (used) body.append(used);
    const pitches = Array.isArray(p.pitchList) ? p.pitchList : [];
    const total = Number.isSafeInteger(p.pitchesTotal)
      ? p.pitchesTotal
      : pitches.length;
    body.append(
      h(
        "section.you-section",
        {
          "data-test": pitches.length
            ? "tag-page-pitches"
            : "tag-page-pitches-none",
        },
        sectionHead(
          YOU_TEXT.playsOn,
          total ? YOU_TEXT.pitchCount(total) : null,
        ),
        pitches.length
          ? h(
              "ul.you-rows",
              pitches.map((x) =>
                pitchRow(x, {
                  line: [
                    sceneWord(x.scene),
                    x.made ? YOU_TEXT.madeIt : null,
                    Number.isSafeInteger(x.games)
                      ? YOU_TEXT.games(x.games)
                      : null,
                  ]
                    .filter(Boolean)
                    .join(" · "),
                  open: tagCode(x.tag) ? () => go(tagCode(x.tag)) : null,
                  test: "tag-page-pitch",
                }),
              ),
            )
          : h("p.you-empty", YOU_TEXT.noPitchesTheirs),
      ),
    );
  }

  function drawPitch(a) {
    const p = a.pitch ?? {};
    const known = p.scene && Object.hasOwn(SCENE_INFO, p.scene);
    let pic = null;
    if (known) {
      pic = avatarImg(p.scene, 64);
      pic.classList.add("player-king");
    }
    const faded = p.faded != null && p.faded !== false;
    const regulars = Array.isArray(p.players) ? p.players : [];
    const joinCode =
      p.join === true && typeof p.code === "string" && p.code ? p.code : null;
    clear(body);
    body.append(
      band(
        "pitch",
        pic,
        pitchTitle({ ...p, tag: p.tag ?? a.tag }),
        p.tag ?? a.tag,
        [
          [pitchLine(p), "tag-page-line"],
          [PITCH_CARD_TEXT.games(p.games ?? 0), "tag-page-games"],
        ],
      ),
    );
    if (faded)
      body.append(
        h(
          "p.pitch-card-faded",
          { "data-test": "tag-page-faded" },
          h("strong", FADED_WORDS.title),
        ),
      );
    body.append(
      h(
        "div.pitch-card-section",
        { "data-test": "tag-page-regulars" },
        h("span.opt-label", T.regulars),
        regulars.length
          ? h(
              "ul.find-list",
              regulars.map((r) =>
                personRow({
                  king: r.king,
                  name: r.name,
                  tag: r.tag,
                  note: T.regularGames(r.games ?? 0),
                  test: "tag-page-regular",
                }),
              ),
            )
          : h("p.muted", T.regularsNone),
      ),
    );
    // the pitch's three most used emotes (3.0), while emotes are shown
    const usedHere = emotesOn()
      ? mostUsedSection(p.emotes, {
          title: EMOTES_TEXT.mostUsedHere,
          test: "tag-page-emotes-here",
        })
      : null;
    if (usedHere) body.append(usedHere);
    if (joinCode && !faded)
      body.append(
        h(
          "div.player-foot.pitch-card-foot",
          h("span"),
          h(
            "a.btn.go",
            {
              href: `/p/${encodeURIComponent(joinCode)}`,
              "data-test": "tag-page-join",
            },
            T.join,
          ),
        ),
      );
  }

  function drawGame(a) {
    const g = a.game ?? {};
    const level = g.result?.computer?.level ?? null;
    const seats = Array.isArray(g.players) ? g.players : [];
    const teams = g.result?.teams ?? null;
    const said = h("p.muted", {
      role: "status",
      "data-test": "tag-page-watch-said",
    });
    const pitchTag = readTag(g.pitch?.tag);
    clear(body);
    body.append(
      band("game", null, gameResultWords(g), g.tag ?? a.tag, [
        [gameLineWords(g), "tag-page-line"],
      ]),
      h(
        "div.pitch-card-section",
        { "data-test": "tag-page-players" },
        h("span.opt-label", T.players),
        h(
          "ul.find-list",
          seats.map((s) =>
            personRow({
              name: seatName(s, level),
              tag: s.bot ? null : s.tag,
              note:
                s.side === "A" || s.side === "B"
                  ? typeof teams?.[s.side] === "string" &&
                    teams[s.side] !== seatName(s, level)
                    ? shownSide(teams[s.side], level)
                    : T.team(s.side)
                  : null,
              test: "tag-page-player",
            }),
          ),
        ),
      ),
      h(
        "div.pitch-card-section",
        { "data-test": "tag-page-pitch" },
        h("span.opt-label", T.playedOn),
        g.pitch
          ? h(
              "ul.find-list",
              h(
                "li.find-row.tag-row",
                h(
                  "span.tag-row-words",
                  pitchTag
                    ? h(
                        "a.find-text",
                        { href: `/t/${tagCode(pitchTag)}` },
                        pitchTitle(g.pitch),
                      )
                    : h("span.find-text", pitchTitle(g.pitch)),
                  tagLine(tagUnderTitle(g.pitch)),
                ),
              ),
            )
          : h("p.muted", T.sharedMatch),
      ),
    );
    const foot = h("div.player-foot.pitch-card-foot", said);
    if (a.replay && watch) {
      const go = button(
        T.watch,
        async () => {
          go.disabled = true;
          said.textContent = "";
          const data = {
            ...a.replay,
            at: g.at ?? null,
            kept: g.at ?? null,
            sealed: g.sealed === true,
            tag: readTag(g.tag ?? a.tag),
          };
          let out;
          try {
            out = await watch(data, () => {
              scrim.hidden = false;
              go.disabled = false;
            });
          } catch {
            out = { problem: T.watchFailed };
          }
          if (out?.problem) {
            said.textContent = out.problem;
            go.disabled = false;
            return;
          }
          scrim.hidden = true;
        },
        "go",
        { "data-test": "tag-page-watch" },
      );
      foot.append(go);
    } else if (g.expired) said.textContent = T.expired;
    body.append(foot);
  }

  async function load() {
    if (!on || !api) return plain(T.off, { state: "off" });
    if (!readTag(tag)) return plain(T.bad, { find: true, state: "bad" });
    plain(T.loading, { state: "loading" });
    const out = await api.lookup(tag);
    const says = tagPageSays(out);
    if (says)
      return plain(says, {
        again: out.kind === "failed",
        find: out.kind === "none",
        state: out.kind,
      });
    const a = out.answer;
    body.dataset.state = a.kind;
    if (a.kind === "player") await drawPlayer(a);
    else if (a.kind === "pitch") drawPitch(a);
    else drawGame(a);
    body.dataset.state = a.kind;
    return a;
  }

  const answer = await load();
  return { el: scrim, answer, state: body.dataset.state };
}
