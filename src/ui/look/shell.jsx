// The game's tabs (play.throwingwood.com/; the canvas's GHome, GPitches, GYou and WHome
// boards; docs/CLIENT.md "The tabs"). The home is five tabs: Pitches, Locker, PLAY,
// Badges and You (Pitches and PLAY signed out). On a phone the top bar and the game bar
// stay put and only the middle scrolls; on a wide screen (src/ui/wide.js WIDE_QUERY) one
// bar at the top carries the tabs. PLAY is first: the Park the opening shows, now at
// rest behind the Backyard card. The other tabs show the screens the game already has:
// Pitches is Pick a pitch (src/ui/pick-pitch.js), You the profile page, Badges the
// badges board, Locker the emote shop; the gear opens Settings over the tab.
//
//   const shell = mountShell(ui, {
//     pick,          the Pick a pitch element, moved into the Pitches tab
//     start,         the first tab: "pitches" or "play"
//     wideQuery,     a media query string for the wide bar
//     pitchHref,     (query) => a fresh pitch's link, "/p/<code>?<query>..."
//     open,          { you, badges, locker }: (host, { onClose, ...extra }) => a screen
//                    { close(why) } (or a promise of one, or null), drawn as a tab in host
//     openSettings,  (host, { onClose }) => Settings' page
//     signIn,        () => the sign-in sheet
//     park,          (canvas) => the Park drawn at rest
//   })
//   shell.set({ who, chips, today, tabs, solo })   what the bars and Play show
//   shell.show(id, extra)                          a tab, as if tapped
//   shell.tab()                                    the tab shown
//
//   who    { state: "unknown" | "out" | "in" | "no-card", name, king } (src/ui/look/bars.jsx)
//   chips  the balance, or null; today { paid, of } from the chips call, or null
//   tabs   the tabs there are (tabsFor(state) less any switched off)
//   solo   { line, level }: the Backyard's line ("Park · You vs Club Bot") and its bot
import { render } from "preact";
import { TopBar, GameBar, WideBar, tabsFor, CHIP_ART } from "./bars.jsx";
import { BigButton, PopTitle } from "./parts.jsx";
import { ART_LIST } from "../art.js";

export const PLAY_TEXT = {
  hello: (name) => (name ? `Back for more, ${name}?` : "Hej! Want a game?"),
  backyard: "Backyard",
  change: "CHANGE",
  changeLabel: "Change the Backyard's game",
  play: "PLAY",
  playLabel: "Play the Backyard",
  chipsLeft: (n) =>
    n === 1 ? "1 more chip game today" : `${n} more chip games today`,
  chipsDone: "No more chip games today",
  signIn: "Sign in to earn chips and badges",
  friend: "Play a friend",
  friendLine: "Make a pitch, send the link",
  practice: "Practice",
  practiceLine: "Throw at the King alone",
  watch: "Watch bots",
  watchLine: "Sit back and watch a match",
  more: "More ways to play",
};

// The line under the Backyard's PLAY: today's chip games left, signed in; a guest is
// asked to sign in; nothing while it is not known.
export function chipLine(who, today) {
  if (who?.state === "out") return PLAY_TEXT.signIn;
  if (!today || !(today.of > 0)) return null;
  const left = Math.max(0, today.of - (today.paid ?? 0));
  return left > 0 ? PLAY_TEXT.chipsLeft(left) : PLAY_TEXT.chipsDone;
}

export const BOT_ART = (level) => {
  const id = (ART_LIST.bots ?? []).includes(`bot-${level}`)
    ? `bot-${level}`
    : "bot-club";
  return `/art/bots/${id}-128.png`;
};

// Lucide 1.91.0 (ISC licence): users, target, eye
const ICONS = {
  friend: (
    <>
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
      <path d="M16 3.13a4 4 0 0 1 0 7.75" />
    </>
  ),
  practice: (
    <>
      <circle cx="12" cy="12" r="10" />
      <circle cx="12" cy="12" r="6" />
      <circle cx="12" cy="12" r="2" />
    </>
  ),
  watch: (
    <>
      <path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
};

function Icon({ id }) {
  return (
    <svg
      class="lk-tile-icon"
      width="28"
      height="28"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2.25"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      {ICONS[id]}
    </svg>
  );
}

// A link to a pitch of its own: a fresh code each time it is drawn and again as it is
// pressed (as public/js/start.js does for the page's own links)
function PitchLink({ query, pitchHref, children, ...rest }) {
  return (
    <a
      href={pitchHref(query)}
      onPointerDown={(e) => {
        e.currentTarget.href = pitchHref(query);
      }}
      {...rest}
    >
      {children}
    </a>
  );
}

function Tile({ id, href, query, pitchHref, test }) {
  const inner = (
    <>
      <Icon id={id} />
      <span class="lk-tile-text">
        <b>{PLAY_TEXT[id]}</b>
        <span class="lk-tile-line">{PLAY_TEXT[`${id}Line`]}</span>
      </span>
    </>
  );
  return query ? (
    <PitchLink
      class="lk-tile"
      query={query}
      pitchHref={pitchHref}
      data-test={test}
    >
      {inner}
    </PitchLink>
  ) : (
    <a class="lk-tile" href={href} data-test={test}>
      {inner}
    </a>
  );
}

export function PlayScreen({
  who,
  today = null,
  solo = null,
  wide = false,
  pitchHref,
  onSignIn,
}) {
  const name = who?.state === "in" ? who.name : null;
  const hello = PLAY_TEXT.hello(name);
  const line = chipLine(who, today);
  return (
    <section class="lk-play" data-test="look-play" aria-label={PLAY_TEXT.play}>
      {wide ? (
        <PopTitle as="h1" size={44} test="look-hello">
          {hello}
        </PopTitle>
      ) : (
        <p class="lk-bubble" data-test="look-hello">
          {hello}
        </p>
      )}
      <div class="lk-play-main">
        <section class="lk-backyard" data-test="look-backyard">
          <div class="lk-backyard-head">
            <img
              class="lk-backyard-bot"
              src={BOT_ART(solo?.level ?? "club")}
              alt=""
              width="52"
              height="52"
            />
            <div class="lk-backyard-words">
              <h2>{PLAY_TEXT.backyard}</h2>
              <p data-test="look-backyard-line">{solo?.line ?? ""}</p>
            </div>
            <PitchLink
              class="lk-change"
              query="solo=1"
              pitchHref={pitchHref}
              aria-label={PLAY_TEXT.changeLabel}
              data-test="look-backyard-change"
            >
              {PLAY_TEXT.change}
            </PitchLink>
          </div>
          <PitchLink
            class="lk-big lk-big-go lk-big-xl"
            query="solo=1&play=1"
            pitchHref={pitchHref}
            aria-label={PLAY_TEXT.playLabel}
            data-test="look-backyard-play"
          >
            {PLAY_TEXT.play}
          </PitchLink>
          {line ? (
            <p class="lk-chipline" data-test="look-chipline">
              {who?.state === "out" ? (
                <button type="button" class="lk-link" onClick={onSignIn}>
                  {line}
                </button>
              ) : (
                <>
                  <img src={CHIP_ART} alt="" width="22" height="22" />
                  {line}
                </>
              )}
            </p>
          ) : null}
        </section>
        <nav class="lk-tiles" aria-label={PLAY_TEXT.more}>
          <Tile
            id="friend"
            query="make=1"
            pitchHref={pitchHref}
            test="look-friend"
          />
          <Tile id="practice" href="/practice/" test="look-practice" />
          <Tile
            id="watch"
            query="watch=1"
            pitchHref={pitchHref}
            test="look-watch"
          />
        </nav>
      </div>
    </section>
  );
}

// BigButton is re-exported for the tab screens still to come
export { BigButton };

export function mountShell(
  ui,
  {
    pick = null,
    start = "play",
    wideQuery = null,
    pitchHref = (q) => `/p/?${q}`,
    open = {},
    openSettings = null,
    signIn = null,
    park = null,
  } = {},
) {
  const make = (tag, cls, test) => {
    const el = document.createElement(tag);
    el.className = cls;
    if (test) el.setAttribute("data-test", test);
    return el;
  };
  const shell = make("div", "lk-shell", "look-shell");
  const canvas = make("canvas", "lk-park");
  canvas.setAttribute("aria-hidden", "true");
  const top = make("div", "lk-top");
  const host = make("div", "lk-host", "look-host");
  const play = make("div", "lk-play-host");
  const bottom = make("div", "lk-bottom");
  host.append(play);
  if (pick) host.append(pick);
  shell.append(canvas, top, host, bottom);
  ui.insertBefore(shell, ui.firstChild);

  const wideMedia = wideQuery ? globalThis.matchMedia?.(wideQuery) : null;
  const state = {
    tab: start === "pitches" ? "pitches" : "play",
    who: { state: "unknown" },
    chips: null,
    today: null,
    tabs: null,
    solo: null,
  };
  let screen = null; // the tab's screen: { close(why) }
  let settings = null; // Settings over the tab
  let opening = 0; // the newest tab asked for, so a late screen is dropped

  const tabs = () => state.tabs ?? tabsFor(state.who.state);
  const wide = () => !!wideMedia?.matches;

  function draw() {
    const w = wide();
    if (w) shell.classList.add("lk-wide");
    else shell.classList.remove("lk-wide");
    shell.dataset.shown = state.tab;
    const bar = {
      active: state.tab,
      who: state.who,
      chips: state.chips,
      tabs: tabs(),
      onTab: (id) => show(id),
      onSignIn: () => signIn?.(),
      onSettings: () => showSettings(),
      onChips: () => tabs().includes("locker") && show("locker"),
    };
    render(w ? <WideBar {...bar} /> : <TopBar {...bar} />, top);
    render(w ? null : <GameBar {...bar} />, bottom);
    render(
      <PlayScreen
        who={state.who}
        today={state.today}
        solo={state.solo}
        wide={w}
        pitchHref={pitchHref}
        onSignIn={() => signIn?.()}
      />,
      play,
    );
    if (pick) pick.hidden = state.tab !== "pitches";
    play.hidden = state.tab !== "play";
  }

  function closeSettings() {
    const s = settings;
    settings = null;
    s?.close?.("tab");
  }

  function closeScreen() {
    const s = screen;
    screen = null;
    s?.close?.("tab");
  }

  function showSettings() {
    if (settings || !openSettings) return;
    settings = openSettings(host, {
      onClose: () => {
        settings = null;
      },
    });
  }

  async function show(id, extra = {}) {
    if (!tabs().includes(id)) id = "play";
    closeSettings();
    if (id === state.tab && screen) return;
    closeScreen();
    state.tab = id;
    const asked = ++opening;
    // Pitches keeps its place in the address, so a reload and the browser's back come
    // back to it; the other tabs leave the address as it was
    try {
      const url =
        id === "pitches"
          ? `${location.pathname}${location.search}#pitches`
          : location.hash === "#pitches"
            ? `${location.pathname}${location.search}`
            : null;
      if (url) history.replaceState(history.state, "", url);
    } catch {
      /* no history: the tab still shows */
    }
    draw();
    const opener = open[id];
    if (!opener) return;
    let s = null;
    const onClose = (why) => {
      if (screen !== s) return;
      screen = null;
      // closed from inside (signed out, deleted, its own DONE): back to PLAY
      if (why !== "tab" && state.tab === id) show("play");
    };
    try {
      s = await opener(host, { ...extra, onClose });
    } catch (err) {
      console.warn(`The ${id} tab did not open:`, err);
      s = null;
    }
    if (asked !== opening || state.tab !== id) {
      s?.close?.("tab");
      return;
    }
    screen = s;
    if (!s) {
      // nothing to show (signed out meanwhile, no answer): PLAY
      show("play");
    }
  }

  function set(next) {
    Object.assign(state, next);
    if (!tabs().includes(state.tab)) {
      show("play");
      return;
    }
    draw();
  }

  wideMedia?.addEventListener?.("change", draw);
  draw();
  if (park) park(canvas);
  return {
    el: shell,
    host,
    set,
    show,
    tab: () => state.tab,
  };
}
