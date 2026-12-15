// The bars of the game's tabs (the canvas's GTopBar, GBar and GWideBar parts;
// docs/CLIENT.md "The tabs"). On a phone two bars stay put and only the middle scrolls:
// the top bar (the logo, your chips, the gear) and the game bar (five tabs, each the
// game's own art, PLAY the King medallion in the middle). On a wide screen
// (src/ui/wide.js WIDE_QUERY) they are one top bar: the logo, the tabs in an ink pill,
// your chips and the gear. Signed out there are two tabs, Pitches and PLAY, and SIGN IN
// where the chips go.
//
//   <TopBar who chips onSignIn onSettings onChips />
//   <GameBar active who tabs onTab />
//   <WideBar active who chips tabs onTab onSignIn onSettings onChips />
//
//   who    { state, name, king }: state "unknown" (not heard yet, or accounts off),
//          "out", "in" (with a profile) or "no-card" (signed in, no profile yet)
//   chips  the balance, or null (not shown)
//   active the tab shown: pitches, locker, play, badges, you (or none)
//   tabs   the tabs to show, in TAB_IDS order (tabsFor(state) when not given; the shell
//          leaves out Locker and Badges while their switches are off)
//
// Test hooks kept from the head they replace: home-signin (SIGN IN), home-settings (the
// gear), home-account-card and home-account-name (your face and name, the You tab).
import { GearIcon, PitchArt } from "./parts.jsx";
import { avatarId, ART_LIST } from "../art.js";
import { CountUp } from "./count-up.jsx";

export const BAR_TEXT = {
  pitches: "Pitches",
  locker: "Locker",
  play: "PLAY",
  badges: "Badges",
  you: "You",
  // drawn in capitals by the style (SIGN IN); the words are the head's, as Settings says them
  signIn: "Sign in",
  settings: "Settings",
  logo: "Throwing Wood",
  main: "Main",
  chips: (n) => `${chipsWords(n)} chips. Open the Locker`,
  // emotes off: the balance stays, the Locker (and its Shop) does not (Jamie, 2026-12-15)
  chipsOnly: (n) => `${chipsWords(n)} chips`,
  youLabel: (name) => `${name}. Your profile`,
  makeProfile: "Make your profile",
};

export const TAB_IDS = ["pitches", "locker", "play", "badges", "you"];

// The tabs a player has: all five signed in, Pitches and PLAY otherwise.
export const tabsFor = (state) =>
  state === "in" || state === "no-card" ? TAB_IDS : ["pitches", "play"];

export const chipsWords = (n) => Number(n || 0).toLocaleString("en-US");

export const LOGO = "/art/opening.png";
export const KING_ART = "/art/avatars/day-king-256.png";
export const CHIP_ART = "/art/emotes/chips/counter.png";
export const BADGE_ART = "/art/badges/winner-club-128.png";

const sizes = ART_LIST.sizes;
const sizeFor = (px) => sizes.find((s) => s >= px) ?? sizes[sizes.length - 1];

// Your face: your profile's avatar, the guest's grey king otherwise.
export function faceSrc(who, px) {
  const id = who?.state === "in" ? avatarId(who.king) : "day-king";
  return `/art/avatars/${id}-${sizeFor(px * 2)}.png`;
}

const isGuestFace = (who) => who?.state !== "in";

function youName(who) {
  return who?.state === "in" && who.name ? who.name : BAR_TEXT.you;
}

function youTest(who) {
  if (who?.state === "in") return "home-account-card";
  if (who?.state === "no-card") return "home-make-card";
  return "tab-you";
}

function ChipsPill({ chips, onChips, wide = false }) {
  // with no Locker to open (emotes off) the pill is the balance alone, not a button
  const Tag = onChips ? "button" : "span";
  return (
    <Tag
      type={onChips ? "button" : undefined}
      role={onChips ? undefined : "img"}
      class={`lk-chips${wide ? " lk-chips-wide" : ""}`}
      aria-label={onChips ? BAR_TEXT.chips(chips) : BAR_TEXT.chipsOnly(chips)}
      onClick={onChips || undefined}
      data-test="look-chips"
    >
      <img
        src={CHIP_ART}
        alt=""
        width={wide ? 38 : 34}
        height={wide ? 38 : 34}
      />
      <CountUp value={Number(chips) || 0} format={chipsWords} />
    </Tag>
  );
}

function SignIn({ onSignIn }) {
  return (
    <button
      type="button"
      class="lk-signin"
      onClick={onSignIn}
      data-test="home-signin"
    >
      {BAR_TEXT.signIn}
    </button>
  );
}

function Gear({ onSettings, wide = false }) {
  return (
    <a
      class={`lk-round${wide ? " lk-round-lg" : ""}`}
      href="/settings/"
      aria-label={BAR_TEXT.settings}
      data-test="home-settings"
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button > 0) return;
        e.preventDefault();
        onSettings?.();
      }}
    >
      <GearIcon />
    </a>
  );
}

function Logo({ wide }) {
  return (
    <img
      class="lk-logo"
      src={LOGO}
      alt={BAR_TEXT.logo}
      width={wide ? 112 : 100}
      height={wide ? 56 : 50}
    />
  );
}

export function TopBar({ who, chips = null, onSignIn, onSettings, onChips }) {
  const state = who?.state ?? "unknown";
  return (
    <header class="lk-topbar" data-test="look-topbar">
      <Logo />
      <span class="lk-grow" />
      {(state === "in" || state === "no-card") && chips != null ? (
        <ChipsPill chips={chips} onChips={onChips} />
      ) : null}
      {state === "out" ? <SignIn onSignIn={onSignIn} /> : null}
      <Gear onSettings={onSettings} />
    </header>
  );
}

function tabArt(id, who, on, wide) {
  if (id === "play")
    return (
      <img
        class="lk-tab-king"
        src={KING_ART}
        alt=""
        width={wide ? 44 : 76}
        height={wide ? 44 : 76}
      />
    );
  if (id === "pitches") return <PitchArt h={wide ? 36 : on ? 44 : 36} />;
  const px = wide ? 36 : on ? 44 : 36;
  if (id === "you")
    return (
      <img
        class={`lk-tab-face${isGuestFace(who) ? " guest-face" : ""}`}
        src={faceSrc(who, px)}
        alt=""
        width={px}
        height={px}
      />
    );
  return (
    <img
      class="lk-tab-art"
      src={id === "locker" ? CHIP_ART : BADGE_ART}
      alt=""
      width={px}
      height={px}
    />
  );
}

function tabWords(id, who) {
  return id === "you" ? youName(who) : BAR_TEXT[id];
}

export function GameBar({ active = "play", who, tabs = null, onTab }) {
  tabs ??= tabsFor(who?.state);
  return (
    <nav
      class="lk-gamebar"
      aria-label={BAR_TEXT.main}
      data-test="look-gamebar"
      data-tabs={tabs.length}
    >
      <div class="lk-gamebar-ink">
        {tabs.map((id) => {
          const on = id === active;
          const words = tabWords(id, who);
          return (
            <button
              type="button"
              key={id}
              class={`lk-tab lk-tab-${id}${on ? " lk-on" : ""}`}
              aria-current={on ? "page" : undefined}
              aria-label={
                id === "you" && who?.state === "in"
                  ? BAR_TEXT.youLabel(words)
                  : words
              }
              data-tab={id}
              data-test={id === "you" ? youTest(who) : `tab-${id}`}
              onClick={() => onTab?.(id)}
            >
              <span class="lk-tab-plate">
                {tabArt(id, who, on, false)}
                {id === "play" ? null : (
                  <span
                    class="lk-tab-word"
                    data-test={
                      id === "you" && who?.state === "in"
                        ? "home-account-name"
                        : undefined
                    }
                  >
                    {words}
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}

export function WideBar({
  active = "play",
  who,
  chips = null,
  tabs = null,
  onTab,
  onSignIn,
  onSettings,
  onChips,
}) {
  const state = who?.state ?? "unknown";
  tabs ??= tabsFor(state);
  return (
    <header class="lk-widebar" data-test="look-widebar">
      {/* the two sides share what the pill leaves, so the pill stands in the
          middle of the bar whatever each side holds */}
      <span class="lk-wide-side">
        <Logo wide />
      </span>
      <nav class="lk-pill" aria-label={BAR_TEXT.main}>
        {tabs.map((id) => {
          const on = id === active;
          const words = tabWords(id, who);
          return (
            <button
              type="button"
              key={id}
              class={`lk-wtab lk-wtab-${id}${on ? " lk-on" : ""}`}
              aria-current={on ? "page" : undefined}
              aria-label={
                id === "you" && state === "in"
                  ? BAR_TEXT.youLabel(words)
                  : undefined
              }
              data-tab={id}
              data-test={id === "you" ? youTest(who) : `tab-${id}`}
              onClick={() => onTab?.(id)}
            >
              {tabArt(id, who, on, true)}
              <span
                data-test={
                  id === "you" && state === "in"
                    ? "home-account-name"
                    : undefined
                }
              >
                {words}
              </span>
            </button>
          );
        })}
      </nav>
      <span class="lk-wide-side lk-wide-end">
        {(state === "in" || state === "no-card") && chips != null ? (
          <ChipsPill chips={chips} onChips={onChips} wide />
        ) : null}
        {state === "out" ? <SignIn onSignIn={onSignIn} /> : null}
        <Gear onSettings={onSettings} wide />
      </span>
    </header>
  );
}
