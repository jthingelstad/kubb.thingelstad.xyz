// Settings over the tabs (the canvas's GSettings board; web 3.1.3), opened by the gear
// in the top bar for every player and by You's "Settings and account". The round back
// button and "Settings" on the sky, then white sections of rows, each its label, its
// value and a chevron; a tap opens a centered card with the choices (never a sheet from
// below):
//
//   a guest     Your name for now: the guest's face, the generated name, SHUFFLE
//   This device Sound, Haptics (on a device that can vibrate: web 3.1.29), Throw side
//   Your games  Throw (the meter's bars)
//   Account     signed in: who, the newsletter, DOWNLOAD MY DATA; SIGN OUT, EVERYWHERE,
//               and DELETE ACCOUNT quiet at the end (src/ui/account.js accountModel)
//
// and the version at the foot. The same settings are MENU's in a match and the
// /settings/ page's (src/ui/settings.js settingsCard, deviceRows); the rows here write
// the same prefs (prefsDevice).
//
//   openSettingsTab(host, { dev, model, release, onBack, onClose })
//     dev    src/ui/settings.js prefsDevice
//     model  the account (accountModel), or null while accounts are off
//   -> { el, close(why) }
import { useEffect, useState } from "preact/hooks";
import { faceImg } from "../art.js";
import { onProfile } from "../../game/profile.js";
import { THROWS, THROW_NOTE } from "../../game/throw-level.js";
import { SETTINGS_TEXT, SIDES, SOUND } from "../settings.js";
import { ACCOUNT_TEXT, NEWSLETTER } from "../account.js";
import { BigButton, Card } from "./parts.jsx";
import { Art, Chevron, TabPage, mountScreen, useModel } from "./page.jsx";

export const SETTINGS_TAB_TEXT = {
  title: SETTINGS_TEXT.title,
  back: "Back",
  nameForNow: SETTINGS_TEXT.nameForNow,
  shuffle: SETTINGS_TEXT.shuffle,
  nameNote: SETTINGS_TEXT.nameNote,
  device: "This device",
  games: "Your games",
  account: "Account",
  sound: "Sound",
  haptics: "Haptics",
  side: "Throw side",
  throw: "Throw",
  signedInAs: "Signed in as",
  newsletter: ACCOUNT_TEXT.newsletterRow,
  download: "Download my data",
  signOut: ACCOUNT_TEXT.signOut,
  everywhere: "EVERYWHERE",
  everywhereLabel: ACCOUNT_TEXT.signOutEverywhere,
  remove: ACCOUNT_TEXT.remove,
};
const T = SETTINGS_TAB_TEXT;

const wordOf = (choices, v) => choices.find(([k]) => k === v)?.[1] ?? "";

// One row: the label, the value, the chevron; `test` names it as deviceRows did
function Row({ label, value, onClick, test }) {
  return (
    <button class="lk-set-row" type="button" data-test={test} onClick={onClick}>
      <span class="lk-set-label">{label}</span>
      <span class="lk-set-value" data-test={`${test}-value`}>
        {value}
      </span>
      <Chevron size={20} />
    </button>
  );
}

function Section({ title, children, test }) {
  return (
    <section class="lk-set-sec" data-test={test}>
      <h2 class="lk-set-head">{title}</h2>
      <div class="lk-set-rows">{children}</div>
    </section>
  );
}

// A choice's card: one button a choice, the picked one ink; a tap picks it and closes
function Choice({ pick, onClose }) {
  return (
    <Card title={pick.label} onClose={onClose} test={`${pick.test}-pick`}>
      <div class="lk-choices" role="radiogroup" aria-label={pick.label}>
        {pick.choices.map(([v, word]) => (
          <button
            key={v}
            class="lk-choice"
            type="button"
            role="radio"
            aria-checked={String(v === pick.value)}
            data-value={v}
            onClick={() => {
              pick.onPick(v);
              onClose();
            }}
          >
            {word}
          </button>
        ))}
      </div>
      {pick.note ? <p class="lk-card-sub">{pick.note}</p> : null}
    </Card>
  );
}

function GuestName({ dev, redraw }) {
  const shuffle = () => {
    let next = null;
    try {
      next = dev.names?.roll("player")?.text ?? null;
    } catch {
      next = null;
    }
    if (typeof next === "string" && next) {
      dev.setName(next);
      redraw();
    }
  };
  return (
    <section class="lk-set-sec lk-set-name" data-test="settings-name-row">
      <h2 class="lk-set-head">{T.nameForNow}</h2>
      <div class="lk-set-guest">
        <Art cls="you-face" make={() => faceImg({}, 40)} keys={[]} />
        <span class="lk-set-guest-name" data-test="settings-name-text">
          {dev.name}
        </span>
        <BigButton kind="plain" onClick={shuffle} test="settings-name-shuffle">
          {T.shuffle}
        </BigButton>
      </div>
      <p class="lk-set-note">{T.nameNote}</p>
    </section>
  );
}

export function Settings({ dev, model, release, onBack }) {
  const [, bump] = useState(0);
  const redraw = () => bump((n) => n + 1);
  const [pick, setPick] = useState(null);
  useModel(model);
  // signing in or out turns the guest's name row on or off
  useEffect(() => onProfile(redraw), []);
  const set = (fn) => (v) => {
    fn(v);
    redraw();
  };
  const choose = (p) => () => setPick(p);
  const a = model?.account ?? null;
  const rows = {
    sound: {
      label: T.sound,
      test: "mute",
      choices: SOUND,
      value: dev.muted ? "off" : "on",
      onPick: set((v) => dev.setMuted(v === "off")),
    },
    haptics: dev.setHaptics && {
      label: T.haptics,
      test: "haptics",
      choices: SOUND,
      value: dev.haptics ? "on" : "off",
      onPick: set((v) => dev.setHaptics(v === "on")),
    },
    side: {
      label: T.side,
      test: "menu-side",
      choices: SIDES,
      value: dev.meterSide,
      onPick: set((v) => dev.setMeterSide(v)),
    },
    throw: {
      label: T.throw,
      test: "menu-throw",
      choices: THROWS,
      value: dev.throwLevel,
      note: THROW_NOTE,
      onPick: set((v) => dev.setThrowLevel(v)),
    },
    newsletter: a && {
      label: T.newsletter,
      test: "account-newsletter",
      choices: NEWSLETTER,
      value: a.newsletter ? "on" : "off",
      onPick: (v) => model.setNewsletter(v === "on"),
    },
  };
  const row = (r) => (
    <Row
      label={r.label}
      value={wordOf(r.choices, r.value)}
      onClick={choose(r)}
      test={r.test}
    />
  );
  return (
    <TabPage
      title={T.title}
      test="settings-over"
      cls="lk-settings"
      back={{ label: T.back, onClick: onBack, test: "settings-back" }}
      over={pick ? <Choice pick={pick} onClose={() => setPick(null)} /> : null}
    >
      <div class="lk-set" data-test="settings">
        {dev.profile ? null : <GuestName dev={dev} redraw={redraw} />}
        <Section title={T.device} test="settings-device">
          {row(rows.sound)}
          {rows.haptics ? row(rows.haptics) : null}
          {row(rows.side)}
        </Section>
        <Section title={T.games} test="settings-games">
          {row(rows.throw)}
        </Section>
        {a ? (
          <>
            <Section title={T.account} test="settings-account">
              <div class="lk-set-row lk-set-static" data-test="account-email">
                <span class="lk-set-label">{T.signedInAs}</span>
                <span class="lk-set-value">{a.email}</span>
              </div>
              {row(rows.newsletter)}
              <Row
                label={T.download}
                value=""
                onClick={() => model.download()}
                test="account-download"
              />
            </Section>
            <div class="lk-set-acts">
              <BigButton
                kind="plain"
                onClick={() => model.signOut()}
                test="account-signout"
              >
                {T.signOut}
              </BigButton>
              <BigButton
                kind="plain"
                label={T.everywhereLabel}
                onClick={() => model.signOutAll()}
                test="account-signout-all"
              >
                {T.everywhere}
              </BigButton>
            </div>
            <button
              class="lk-set-delete"
              type="button"
              data-test="account-delete"
              onClick={() => model.remove()}
            >
              {T.remove}
            </button>
          </>
        ) : null}
        {model?.said ? (
          <p class="lk-said" role="status" data-test="account-status">
            {model.said}
          </p>
        ) : null}
        {release?.text ? (
          <p class="lk-set-version" data-test="settings-version">
            {release.text}
          </p>
        ) : null}
      </div>
    </TabPage>
  );
}

export function openSettingsTab(
  host,
  { dev, model = null, release = null, onBack, onClose = null },
) {
  let closed = false;
  const screen = mountScreen(
    host,
    <Settings dev={dev} model={model} release={release} onBack={onBack} />,
    { cls: "lk-screen lk-screen-over" },
  );
  return {
    el: screen.el,
    close(why = "tab") {
      if (closed) return;
      closed = true;
      screen.close();
      onClose?.(why);
    },
  };
}
