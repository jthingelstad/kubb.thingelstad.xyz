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
              src={BOT_ART(solo?.level ?? "beginner")}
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

// BigButton is re-exported for the tab screens
export { BigButton };

// Each tab has its own address, so the browser's back moves between them and never
// leaves the game from a tab (web 3.1.3): PLAY is the page's own address, the others a
// hash. #games is Your games over Pitches; #settings is Settings over the tab it was
// opened from.
export const TAB_HASH = {
  play: "",
  pitches: "#pitches",
  locker: "#locker",
  badges: "#badges",
  you: "#you",
};
export const SETTINGS_HASH = "#settings";

// The tab an address shows: "#games" is Pitches' (Your games over it), anything else
// unknown is PLAY.
export function tabFromHash(hash) {
  if (hash === "#games") return "pitches";
  for (const [id, h] of Object.entries(TAB_HASH))
    if (h && h === hash) return id;
  return "play";
}

export function mountShell(
  ui,
  {
    pick = null,
    start = null,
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

  const here = () => globalThis.location?.hash ?? "";
  const wideMedia = wideQuery ? globalThis.matchMedia?.(wideQuery) : null;
  // the tab the address asks for; one not there yet (You before the account is heard)
  // is waited for while the tab shown is still the first one
  const asked = start ?? tabFromHash(here());
  const state = {
    tab: asked === "pitches" ? "pitches" : "play",
    who: { state: "unknown" },
    chips: null,
    today: null,
    tabs: null,
    solo: null,
  };
  let want = asked !== state.tab ? asked : null;
  let screen = null; // the tab's screen: { close(why) }
  let settings = null; // Settings over the tab
  let settingsPushed = false; // Settings has a history entry of its own
  let opening = 0; // the newest tab asked for, so a late screen is dropped

  const tabs = () => state.tabs ?? tabsFor(state.who.state);
  // a tab not shown yet that may still come: the account not heard, or this player has
  // it and its switches (chips, Locker) have not answered yet
  const mayCome = (id) =>
    state.who.state === "unknown" || tabsFor(state.who.state).includes(id);
  const wide = () => !!wideMedia?.matches;

  // the address: pushed for a tab the player picks, so back returns to the one before;
  // replaced where no new step should be kept
  function address(hash, { push = true } = {}) {
    try {
      const loc = globalThis.location;
      const url = `${loc.pathname}${loc.search}${hash}`;
      if (here() === hash) return;
      if (push) history.pushState(null, "", url);
      else history.replaceState(null, "", url);
    } catch {
      /* no history: the tab still shows */
    }
  }

  function draw() {
    const w = wide();
    if (w) shell.classList.add("lk-wide");
    else shell.classList.remove("lk-wide");
    shell.dataset.shown = state.tab;
    if (settings) shell.dataset.page = "settings";
    else delete shell.dataset.page;
    const bar = {
      active: state.tab,
      who: state.who,
      chips: state.chips,
      tabs: tabs(),
      onTab: (id) => show(id),
      onSignIn: () => signIn?.(),
      onSettings: () => showSettings(),
      onChips: tabs().includes("locker") ? () => show("locker") : null,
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

  // Settings goes: `why` "tab" when a tab was picked over it, "back" when the browser's
  // back took it, "close" by its own back button
  function closeSettings(why = "tab") {
    const s = settings;
    if (!s) return;
    settings = null;
    s.close?.(why);
    draw();
  }

  function closeScreen() {
    const s = screen;
    screen = null;
    s?.close?.("tab");
  }

  // `stepped`: Settings' address is a step in this page's history (pushed here, or
  // reached by back or forward), so its back button steps back; opened at the page's
  // first address it has none, and its back button stays in the game
  function showSettings({ push = true, stepped = push } = {}) {
    if (settings || !openSettings) return;
    settingsPushed = stepped;
    if (push) address(SETTINGS_HASH);
    settings = openSettings(host, {
      // its own back: the step back in history when it has one, else to the tab
      onBack: () => {
        if (settingsPushed && here() === SETTINGS_HASH) history.back();
        else {
          address(TAB_HASH[state.tab], { push: false });
          closeSettings("close");
        }
      },
      onClose: () => {
        if (!settings) return;
        settings = null;
        draw();
      },
      show: (id) => show(id),
    });
    draw();
  }

  async function show(id, extra = {}, { push = true } = {}) {
    if (!tabs().includes(id)) id = "play";
    want = null;
    const over = !!settings;
    closeSettings("tab");
    // the address follows the tab; over Settings the tab takes Settings' step
    if (tabFromHash(here()) !== id || here() === SETTINGS_HASH)
      address(TAB_HASH[id], { push: push && !over });
    if (id === state.tab && (screen || !open[id])) {
      draw();
      return;
    }
    closeScreen();
    state.tab = id;
    const asked = ++opening;
    draw();
    const opener = open[id];
    if (!opener) return;
    let s = null;
    const onClose = (why) => {
      if (screen !== s) return;
      screen = null;
      // closed from inside (signed out, deleted): back to PLAY, in the same step
      if (why !== "tab" && state.tab === id) show("play", {}, { push: false });
    };
    try {
      s = await opener(host, {
        ...extra,
        onClose,
        show: (next, more) => show(next, more),
        settings: () => showSettings(),
      });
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
      show("play", {}, { push: false });
    }
  }

  // the browser's back and forward: the tab (and Settings) the address names
  function followAddress() {
    const hash = here();
    if (hash === SETTINGS_HASH) {
      if (!settings) showSettings({ push: false, stepped: true });
      return;
    }
    if (settings) closeSettings("back");
    const id = tabFromHash(hash);
    if (!tabs().includes(id)) {
      // not there yet (the account or its switches not heard): wait for it; never
      // there (signed out): PLAY, in this same step
      if (mayCome(id)) want = id;
      else show("play", {}, { push: false });
      return;
    }
    if (id !== state.tab || !screen) show(id, {}, { push: false });
  }

  function set(next) {
    Object.assign(state, next);
    if (want && tabs().includes(want)) {
      const id = want;
      want = null;
      show(id, {}, { push: false });
      return;
    }
    if (want && !mayCome(want)) {
      // signed out: the tab asked for will not come; PLAY in its place
      want = null;
      address(TAB_HASH[state.tab], { push: false });
    }
    if (!tabs().includes(state.tab)) {
      if (settings) {
        // signed out from Settings: Settings stays, PLAY goes under it
        closeScreen();
        state.tab = "play";
        draw();
        return;
      }
      show("play", {}, { push: false });
      return;
    }
    draw();
  }

  globalThis.addEventListener?.("popstate", followAddress);
  wideMedia?.addEventListener?.("change", draw);
  draw();
  if (here() === SETTINGS_HASH) showSettings({ push: false });
  if (park) park(canvas);
  return {
    el: shell,
    host,
    set,
    show,
    tab: () => state.tab,
    stop: () => globalThis.removeEventListener?.("popstate", followAddress),
  };
}
