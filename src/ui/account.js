// Accounts on the web game (Throwing Wood 2.1; the plan's "Accounts": Making an account,
// Signing in, The player card, Leaving; Jamie, 2026-12-08). Everything here is shown
// only while socialOn("accounts") (src/net/social.js); with it off, nothing about
// accounts shows anywhere. The api is src/net/account.js; docs/CLIENT.md "Accounts".
//
//   accountSection({ root, api, names, engine, turnstile, device, onCard, onAccount })
//                   Settings' Account rows: SIGN IN, or the card with EDIT CARD, the
//                   newsletter, SIGN OUT, SIGN OUT EVERYWHERE, DOWNLOAD MY DATA and
//                   DELETE ACCOUNT
//   openSignIn(root, { api, turnstile, onSignedIn })
//                   the sign-in sheet: email (SEND stays off until the address looks
//                   right), the newsletter (unticked), the Turnstile check, then the
//                   six-digit code
//   openCardEditor(root, { api, names, engine, account, name, first, onSaved })
//                   the player card: the name row, the nine kings, a city search
//                   (optional since 2.1.2: REMOVE takes it off)
//
// Accounts are optional, and nothing about age is asked (Jamie, 2026-12-11). The card's name is generated, its king is picked, and its city is picked from the
// api's search answers. From 3.0, while socialOn("typedNames"), the player may type their
// name instead (src/ui/typed-name.js); the api judges it before it is kept, and nothing
// else typed here reaches another player.
import { h, button } from "./dom.js";
import { nameBuilder } from "./name-row.js";
import { typedNameField, TYPED_WORDS } from "./typed-name.js";
import { socialOn } from "../net/social.js";
import { segBar } from "./seg.js";
import { kingPicker, kingChoices } from "./king-picker.js";
import { avatarChoices, avatarName } from "./art.js";
import { badgesModel, openBadges } from "./badges-board.js";
import {
  PROFILE_PITCHES,
  SCENE_NAMES,
  YOU_TEXT,
  badgeShelf,
  confirmSheet,
  kingLine,
  openYourPitches,
  pitchRow,
  profileLine,
  profileNote,
  playedMost,
  profileTop,
  sectionHead,
  shareTag,
} from "./you.js";
import { openPitchCard } from "./pitch-card.js";
import { badgeList as servedBadges, loadBadgeList } from "../net/badge-list.js";
import {
  accountWords,
  canSend,
  cityText,
  cleanCode,
  validCode,
  validEmail,
} from "../net/account.js";
import { mountTurnstile } from "../net/turnstile.js";
import { chipsShown } from "../net/chips.js";
import { chipsSection } from "./chips.js";
import { emotesBought, emotesFavSaved, notePreview } from "../net/emotes.js";
import { mostUsedSection, openEmoteShop, shopRow } from "./emotes.js";

// The words, in one place (docs/SYSTEM.md "Words", Accounts).
export const ACCOUNT_TEXT = {
  section: "Account",
  // the pitches you play on most (Jamie, 2026-12-11), SEE ALL for every one
  pitches: "Pitches you play on most",
  earnTitle: "Earn badges",
  signedOut:
    "Sign in to use your own name, earn badges, keep your pitches and play as you on any device.",
  signIn: "SIGN IN",
  sheetTitle: "Sign in",
  sheetLead:
    "We send a six-digit code to your email. No player ever sees your email.",
  email: "Email",
  newsletter: "Send me the newsletter",
  send: "SEND CODE",
  notNow: "NOT NOW",
  back: "BACK",
  codeTitle: "Check your email",
  codeLead: (email) =>
    `We sent a code to ${email}. Type it here, or tap the link in the email.`,
  code: "Six-digit code",
  codeWorks: "The code works for 15 minutes.",
  newCode: "Send a new one",
  newCodeNow: "Send a new code",
  codeWrong: "That code didn't work. Check the newest email.",
  signedInAs: (email) => `Signed in as ${email}.`,
  linkCopied: "Your profile's link is copied.",
  editCard: "EDIT",
  makeCard: "MAKE YOUR PROFILE",
  noCard: "No profile yet. Make one so players see your name and king.",
  newsletterRow: "Newsletter",
  signOut: "SIGN OUT",
  signOutEverywhere: "SIGN OUT EVERYWHERE",
  download: "DOWNLOAD MY DATA",
  remove: "DELETE ACCOUNT",
  // asking first (the Confirms board)
  removeTitle: "Delete your account?",
  removeGoes: "Your name, profile, badges and pitches go for good.",
  removeStays: (tag) =>
    `Games you played stay in the other players' logs under your tag, ${tag}.`,
  removeFinal: "This can't be undone.",
  everywhereTitle: "Sign out everywhere?",
  everywhereLead:
    "Every phone and browser signed in as you signs out. Your games and badges stay.",
  cardTitle: "Your profile",
  cardLead: "This is what other players see.",
  name: "Your name",
  nameNote: "Your real name or a nickname. We check every name is kind.",
  unkind: "Pick another name. That one isn't kind.",
  king: "Your king",
  kingNote: (name, n) =>
    name
      ? `${name}. ${n} to pick from, swipe for more.`
      : `${n} to pick from, swipe for more.`,
  city: "City",
  skip: "(you can skip it)",
  cityRemove: "REMOVE",
  cityPrompt: "Search for your city",
  cityNone: "No city by that name. Try another spelling.",
  save: "SAVE",
  later: "LATER",
};
const T = ACCOUNT_TEXT;

// How many avatars there are to pick from
const avatarCount = (choices) => avatarChoices(choices).length;

const NEWSLETTER = [
  ["on", "On"],
  ["off", "Off"],
];

// A card over everything under `root`, modal: the rest is inert while it is open,
// Escape and a tap outside close it, and the keyboard goes back where it was.
export function overlay(root, body, { onClose = null, test = null } = {}) {
  const opener = document.activeElement;
  const scrim = h("div.scrim.account-scrim", test ? { "data-test": test } : {});
  scrim.append(body);
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    scrim.remove();
    for (const el of quieted) el.inert = false;
    onClose?.();
    if (opener && opener !== document.body && opener.isConnected)
      opener.focus({ preventScroll: true });
  };
  scrim.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    // the card's own: the Settings card and the menu under it keep theirs
    e.stopPropagation();
    close();
  });
  scrim.addEventListener("pointerdown", (e) => {
    if (e.target === scrim) close();
  });
  scrim.closeLayer = close;
  root.append(scrim);
  const quieted = [...root.children].filter((el) => el !== scrim && !el.inert);
  for (const el of quieted) el.inert = true;
  requestAnimationFrame(() =>
    (
      body.querySelector("[data-first]") ??
      body.querySelector("[data-default]:not([disabled])")
    )?.focus({ preventScroll: true }),
  );
  return { close, scrim };
}

const status = (test) =>
  h("p.account-status", { role: "status", "data-test": test });

function check(label, test) {
  const input = h("input.account-check", {
    type: "checkbox",
    "data-test": test,
  });
  return {
    input,
    el: h("label.account-check-row", input, h("span", label)),
  };
}

// ---------- signing in ----------

export function openSignIn(
  root,
  {
    api,
    turnstile = null,
    onSignedIn = null,
    onClose = null,
    email: startEmail = "",
  },
) {
  const body = h("div.card.account-card.you-form", {
    "data-test": "signin-sheet",
    role: "dialog",
    "aria-label": T.sheetTitle,
  });
  let widget = null;
  const ov = overlay(root, body, {
    onClose: () => {
      widget?.remove();
      onClose?.();
    },
  });
  askEmail(startEmail);

  function askEmail(value) {
    let token = null;
    const email = h("input.account-field", {
      type: "email",
      autocomplete: "email",
      inputmode: "email",
      spellcheck: "false",
      autocapitalize: "off",
      maxlength: "254",
      "data-test": "signin-email",
      "data-first": true,
      id: "signin-email",
    });
    email.value = value;
    const news = check(T.newsletter, "signin-newsletter");
    const box = h("div.account-turnstile", { "data-test": "signin-turnstile" });
    const said = status("signin-status");
    // SEND CODE is plain until it can send, then the go button
    const send = button(T.send, () => go(), "", {
      "data-default": true,
      "data-test": "signin-send",
      disabled: true,
    });
    const update = () => {
      send.disabled = !canSend({
        email: email.value,
        turnstile: token,
      });
      send.classList.toggle("go", !send.disabled);
    };
    email.addEventListener("input", update);
    email.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !send.disabled) go();
    });
    body.replaceChildren(
      h("h2.display", T.sheetTitle),
      h("p.you-muted", T.sheetLead),
      h(
        "label.account-label",
        { for: "signin-email" },
        h("span.opt-label", T.email),
      ),
      email,
      news.el,
      box,
      said,
      h(
        "div.card-foot",
        button(T.notNow, () => ov.close(), "quiet", {
          "data-test": "signin-back",
        }),
        send,
      ),
    );
    widget?.remove();
    widget = null;
    if (turnstile?.sitekey && turnstile?.script)
      mountTurnstile(box, {
        sitekey: turnstile.sitekey,
        script: turnstile.script,
        onToken: (t) => {
          token = t;
          update();
        },
        onLost: () => {
          token = null;
          update();
        },
      })
        .then((w) => (widget = w))
        .catch(() => {
          said.textContent =
            "The check before we send could not load. Check the connection and try again.";
        });
    else said.textContent = "Signing in is not available here.";

    let sending = false;
    async function go() {
      if (sending || send.disabled) return;
      sending = true;
      send.disabled = true;
      said.textContent = "Sending...";
      const address = email.value.trim();
      try {
        await api.start({
          email: address,
          turnstile: token,
          newsletter: news.input.checked,
        });
        widget?.remove();
        widget = null;
        askCode(address);
      } catch (err) {
        said.textContent = accountWords(err);
        token = null;
        widget?.reset();
        update();
      } finally {
        sending = false;
      }
    }
  }

  // The code: six boxes over one real field (it takes a paste and the code a phone
  // offers), the next box ringed in marigold
  function askCode(address) {
    const code = h("input.account-code-input", {
      type: "text",
      inputmode: "numeric",
      autocomplete: "one-time-code",
      maxlength: "7",
      spellcheck: "false",
      "aria-label": T.code,
      "data-test": "signin-code",
      "data-first": true,
      id: "signin-code",
    });
    const cells = Array.from({ length: 6 }, () => h("span.account-code-box"));
    const boxes = h(
      "div.account-code-boxes",
      { "data-test": "signin-boxes" },
      cells,
      code,
    );
    const paint = () => {
      const digits = cleanCode(code.value).replace(/\D/g, "").slice(0, 6);
      cells.forEach((c, i) => {
        c.textContent = digits[i] ?? "";
        c.classList.toggle(
          "next",
          document.activeElement === code && i === Math.min(digits.length, 5),
        );
      });
    };
    const said = h("p.account-ink", {
      role: "status",
      "data-test": "signin-status",
    });
    const again = button(
      T.newCode,
      () => askEmail(address),
      "quiet you-inline",
      {
        "data-test": "signin-again",
      },
    );
    const enter = button(T.signIn, () => go(), "go", {
      "data-default": true,
      "data-test": "signin-verify",
      disabled: true,
    });
    const update = () => {
      enter.disabled = !validCode(code.value);
      paint();
    };
    code.addEventListener("input", () => {
      said.textContent = "";
      update();
    });
    code.addEventListener("focus", paint);
    code.addEventListener("blur", paint);
    code.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !enter.disabled) go();
    });
    const works = h(
      "p.you-muted",
      { "data-test": "signin-works" },
      T.codeWorks,
      " ",
      again,
    );
    body.replaceChildren(
      h("h2.display", T.codeTitle),
      h("p.you-muted", { "data-test": "signin-sent" }, T.codeLead(address)),
      boxes,
      said,
      works,
      h(
        "div.card-foot",
        button(T.back, () => askEmail(address), "quiet", {
          "data-test": "signin-code-back",
        }),
        enter,
      ),
    );
    paint();
    let busy = false;
    async function go() {
      if (busy || enter.disabled) return;
      busy = true;
      enter.disabled = true;
      said.textContent = "Signing in...";
      try {
        const { account } = await api.verify({
          email: address,
          code: code.value,
        });
        ov.close();
        onSignedIn?.(account);
      } catch (err) {
        // a wrong code and an old one get the same line, the boxes empty, and SEND A
        // NEW CODE sits right under it
        if (err?.code === "bad-code" || err?.code === "expired") {
          said.textContent = T.codeWrong;
          code.value = "";
          again.textContent = T.newCodeNow;
          works.replaceChildren(again);
          code.focus();
          update();
        } else {
          said.textContent = accountWords(err);
          enter.disabled = !validCode(code.value);
        }
      } finally {
        busy = false;
      }
    }
  }
  return ov;
}

// ---------- the player card ----------

// A city search: a field, the api's answers as buttons, the city picked. Only a picked
// answer is ever kept: the typed text is a search and goes nowhere else.
export function citySearch({
  api,
  value = null,
  onPick = null,
  delayMs = 300,
  // REMOVE beside a picked city (the profile's, optional since 2.1.2): onPick(null)
  removable = false,
}) {
  let picked = value;
  const field = h("input.account-field", {
    type: "search",
    autocomplete: "off",
    spellcheck: "false",
    maxlength: "80",
    placeholder: T.cityPrompt,
    "aria-label": T.cityPrompt,
    "data-test": "card-city-search",
  });
  const shown = h("p.account-city", { "data-test": "card-city" });
  const list = h("div.account-places", { "data-test": "card-places" });
  const said = status("card-city-status");
  // REMOVE: no city on the card (optional since 2.1.2: the profile's "city optional")
  const remove = button(
    T.cityRemove,
    () => {
      picked = null;
      draw();
      onPick?.(null);
    },
    "quiet small",
    { "data-test": "card-city-remove" },
  );
  const draw = () => {
    shown.textContent = picked ? cityText(picked) : "";
    shown.hidden = !picked;
    remove.hidden = !removable || !picked;
  };
  let timer = 0;
  let asked = 0;
  field.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(search, delayMs);
  });
  async function search() {
    const q = field.value;
    const mine = ++asked;
    if (q.trim().length < 2) {
      list.replaceChildren();
      said.textContent = "";
      return;
    }
    try {
      const places = await api.places(q);
      if (mine !== asked) return;
      said.textContent = places.length ? "" : T.cityNone;
      list.replaceChildren(
        ...places.map((p, i) =>
          button(
            cityText(p),
            () => {
              picked = p;
              list.replaceChildren();
              field.value = "";
              draw();
              onPick?.(p);
            },
            "small",
            { "data-test": `card-place-${i}` },
          ),
        ),
      );
    } catch (err) {
      if (mine === asked) said.textContent = accountWords(err);
    }
  }
  draw();
  return {
    el: h(
      "div.account-city-search",
      h("div.account-city-picked", shown, remove),
      field,
      said,
      list,
    ),
    value: () => picked,
  };
}

export function openCardEditor(
  root,
  {
    api,
    names,
    engine,
    account,
    name,
    first = false,
    onSaved = null,
    onClose = null,
    typed = socialOn("typedNames"),
  },
) {
  const card = account?.card ?? null;
  const body = h("div.card.account-card.you-form", {
    "data-test": "card-editor",
    role: "dialog",
    "aria-label": T.cardTitle,
  });
  const ov = overlay(root, body, { onClose });
  // The name (the SignIn board's step 3): a field to type it, judged by the api, while
  // typed names are on; else the picker the game's own names come from
  // (src/ui/name-row.js), which gives a generated name's text.
  const row = typed
    ? null
    : nameBuilder({
        names,
        kind: "player",
        text: card?.name ?? name,
        label: T.name,
        key: "card-name",
      });
  const field = typed
    ? typedNameField({
        names,
        kind: "player",
        text: card?.name ?? "",
        label: T.name,
        key: "card-name",
        hint: T.nameNote,
        why: { words: T.unkind, judged: T.unkind, never: T.unkind },
      })
    : null;
  const said = status("card-status");
  // SAVE is plain until a name passes and a king is picked, then the go button
  const save = button(T.save, () => go(), "", {
    "data-default": true,
    "data-test": "card-save",
    disabled: true,
  });
  let king = card?.king ?? null;
  const choices = kingChoices(engine);
  const kingSaid = h("p.you-muted", { "data-test": "card-king-said" });
  const update = () => {
    const named = field ? field.text != null : !!row?.text;
    save.disabled = !king;
    save.classList.toggle("go", !!king && named);
    kingSaid.textContent = T.kingNote(
      king ? avatarName(king, choices) : null,
      avatarCount(choices),
    );
  };
  field?.el.addEventListener("input", update);
  const kings = kingPicker({
    choices,
    value: king,
    onPick: (v) => {
      king = v;
      update();
    },
  });
  const city = citySearch({
    api,
    value: card?.city ?? null,
    onPick: update,
    removable: true,
  });
  update();
  body.replaceChildren(
    h("h2.display", T.cardTitle),
    h("p.you-muted", T.cardLead),
    h(
      "div.opt.opt-name",
      { "data-test": "card-name-row" },
      h("label.opt-label", { for: "card-name-typed" }, T.name),
      row?.el,
      field?.el,
    ),
    h(
      "div.opt.you-kings",
      { "data-test": "card-king" },
      h("span.opt-label", { id: "card-king-label" }, T.king),
      kings.el,
      kingSaid,
    ),
    h(
      "div.opt",
      { "data-test": "card-city-row" },
      h("span.opt-label", T.city, " ", h("span.you-aside", T.skip)),
      city.el,
    ),
    said,
    h(
      "div.card-foot",
      button(first ? T.later : T.back, () => ov.close(), "quiet", {
        "data-test": "card-back",
      }),
      save,
    ),
  );
  kings.el.setAttribute("aria-labelledby", "card-king-label");
  let busy = false;
  async function go() {
    if (busy || save.disabled) return;
    if (field && !field.check()) return;
    busy = true;
    save.disabled = true;
    said.textContent = "Saving...";
    try {
      const r = await api.saveCard({
        name: field ? field.text : row.text,
        king,
        city: city.value() ?? null,
      });
      onSaved?.(r.account);
      ov.close();
    } catch (err) {
      // a typed name the api refused: said under the field, in one friendly line
      if (field?.refused(err)) said.textContent = "";
      else said.textContent = accountWords(err);
      update();
    } finally {
      busy = false;
    }
  }
  return ov;
}

// ---------- leaving ----------

// DELETE ACCOUNT asks first (the Confirms board): what goes, what stays, CANCEL quiet
// and DELETE ACCOUNT plain, never marigold.
export function confirmDelete(root, { api, onGone, tag = null }) {
  return confirmSheet(root, {
    title: T.removeTitle,
    lines: [
      T.removeGoes,
      tag ? T.removeStays(tag) : null,
      T.removeFinal,
    ].filter(Boolean),
    act: T.remove,
    test: "delete",
    sayFail: (err) => accountWords(err),
    onAct: async () => {
      await api.remove();
      onGone?.();
    },
  });
}

// SIGN OUT EVERYWHERE asks first, the same way. onYes() does it.
export function confirmSignOutAll(root, { onYes }) {
  return confirmSheet(root, {
    title: T.everywhereTitle,
    lines: [T.everywhereLead],
    act: T.signOutEverywhere,
    test: "signout-all",
    onAct: async () => onYes(),
  });
}

// Everything the api keeps about the account, as a file.
export function saveFile(name, data) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2) + "\n"], {
      type: "application/json",
    }),
  );
  const a = h("a", { href: url, download: name, hidden: true });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---------- Settings' Account rows ----------

// root: where the sheets open (the page's #ui). device: the device's settings
// (src/ui/settings.js prefsDevice or the game's), for the name a new card starts from
// and to take the card's name when it is saved. save(name, data): a download (tests).
//
// The 3.0 polish (the canvas's Profile and Settings boards) splits it in two, which
// Settings places around the device's rows (src/ui/settings.js settingsCard):
//   top    signed in: "What players see" with EDIT, the face, name, king and city, the
//          tag with COPY and SHARE; the badges' shelf; Pitches (three, SEE ALL). Signed
//          out: the "Earn badges" card with SIGN IN.
//   tail   signed in: "Account": who is signed in, the newsletter, SIGN OUT, SIGN OUT
//          EVERYWHERE, DOWNLOAD MY DATA, and DELETE ACCOUNT quiet at the end. Signed
//          out: nothing.
// `el` holds both, for a caller that places them together. listen(fn) runs fn each time
// they are drawn again.
export function accountSection({
  root,
  api,
  names,
  engine,
  turnstile = null,
  device = null,
  onCard = null,
  // onAccount(account|null): each time the account the rows show changes (the first
  // answer, signing in or out, a profile saved, deleting); the page's profile name
  // (src/game/profile.js setProfile) follows it
  onAccount = null,
  save = saveFile,
  // badges (src/net/badges.js badgesApi), while they are on (socialOn("badges")): the
  // badges' shelf shows
  badges = null,
  // the pitch record's calls (src/net/finding.js findingApi), while pitches are on
  // (socialOn("pitches")): the profile's Pitches show
  pitches = null,
  // chips (src/net/chips.js chipsApi), while badges are on: the Chips section shows
  // under the shelf while socialOn("chips"), or for an account the api lets see them
  // first (its answer's `preview`)
  chips = null,
  // emotes (src/net/emotes.js emotesApi), while badges are on: the Emotes row (the
  // shop) under Chips and Most used, shown as chips are: while socialOn("emotes"), or
  // for an account the chips answer lets see them first
  emotes = null,
  // no longer needed: every scene's picture is src/ui/scene-picture.js's
  game = null,
  // a pitch's link from its code (the page's local overrides carried)
  pitchHref = (code) => `/p/${code}`,
}) {
  const top = h("div.account.account-top", { "data-test": "account" });
  const tail = h("div.account.account-tail", { "data-test": "account-tail" });
  const el = h("div.account-both", top, tail);
  let account;
  let mine = null; // the api's badges answer, once in
  let listed = null; // account/pitches (3.0), once in
  let earned = null; // account/chips, once in
  const said = status("account-status");
  const listeners = new Set();

  const sceneNames = () => {
    try {
      return engine ? kingChoices(engine) : SCENE_NAMES;
    } catch {
      return SCENE_NAMES;
    }
  };
  // every badge: the served list (/badges.json, src/net/badge-list.js) once it is in,
  // else the newest engine's (badges.list, read once)
  let defs;
  const badgeList = () => {
    if (defs === undefined) {
      try {
        const r = engine?.call("badges.list", {}) ?? null;
        defs = r?.badges ? r : (r?.value ?? null);
      } catch {
        defs = null;
      }
    }
    return servedBadges(defs);
  };

  const openCard = (p) =>
    openPitchCard(root, {
      code: p.code,
      api: pitches,
      game,
      href: pitchHref(p.code),
      onFaded: () => loadPitches(account),
      onChanged: () => loadPitches(account),
    });

  function drawTop() {
    if (account === undefined)
      return [
        h("p.you-muted", { "data-test": "account-checking" }, "Checking..."),
      ];
    if (account === null)
      return [
        h(
          "section.you-earn",
          { "data-test": "account-earn" },
          h("h3.display", T.earnTitle),
          h("p", T.signedOut),
          button(T.signIn, () => signIn(), "", {
            "data-test": "account-signin",
          }),
        ),
      ];
    const c = account.card;
    const parts = [
      c
        ? profileTop({
            name: c.name,
            king: c.king,
            line: kingLine(c.king, c.city, sceneNames()),
            tag: account.tag,
            edit: () => editCard(false),
            share: async () => {
              const got = await shareTag(account.tag);
              if (got === "copied") said.textContent = T.linkCopied;
            },
            test: "account-card",
          })
        : h(
            "div.you-top",
            { "data-test": "account-card" },
            h("p.you-top-head", h("span.you-label", YOU_TEXT.whatPlayersSee)),
            h("p", T.noCard),
            button(T.makeCard, () => editCard(true), "", {
              "data-test": "account-edit",
            }),
          ),
    ];
    if (badges && mine && badgeList()) {
      const list = badgeList();
      const model = badgesModel(list, mine);
      parts.push(
        badgeShelf({
          model,
          own: true,
          onAll: () => openBadges(root, { list, mine }),
          onBadge: (id) => openBadges(root, { list, mine, start: id }),
        }),
      );
    }
    if (chips && chipsShown(earned, socialOn("chips"))) {
      const named = new Map(
        (badgeList()?.badges ?? []).map((b) => [b.id, b.name]),
      );
      parts.push(chipsSection(earned, { badgeName: (id) => named.get(id) }));
    }
    if (emotes && earned && (socialOn("emotes") || earned.preview === true)) {
      parts.push(shopRow({ onOpen: () => openShop() }));
      parts.push(
        mostUsedSection(account.emotes, { test: "account-emotes-used" }),
      );
    }
    if (pitches && listed) {
      const rows = playedMost(listed, PROFILE_PITCHES);
      parts.push(
        h(
          "section.you-section",
          { "data-test": "account-pitches" },
          sectionHead(T.pitches, listed.length ? String(listed.length) : null),
          rows.length
            ? h(
                "ul.you-rows",
                rows.map((p) =>
                  pitchRow(p, {
                    line: profileLine(p),
                    note: profileNote(p),
                    open: openCard,
                    test: "account-pitch",
                  }),
                ),
              )
            : h("p.you-empty", YOU_TEXT.noPitchesOwn),
          listed.length > PROFILE_PITCHES
            ? button(
                YOU_TEXT.seeAll(listed.length),
                () => openYourPitches(root, { list: listed, open: openCard }),
                "you-wide",
                { "data-test": "account-pitches-all" },
              )
            : null,
        ),
      );
    }
    return parts;
  }

  function drawTail() {
    if (!account) return [said];
    return [
      h(
        "section.you-section.account-section",
        h("h3.you-label.you-ink.settings-heading", T.section),
        h(
          "p.you-muted",
          { "data-test": "account-email" },
          T.signedInAs(account.email),
        ),
        h(
          "div.opt",
          { "data-test": "account-newsletter" },
          h("span.opt-label", T.newsletterRow),
          segBar({
            choices: NEWSLETTER,
            value: account.newsletter ? "on" : "off",
            onPick: (v) => run(() => api.setNewsletter(v === "on")),
            key: "newsletter",
            label: T.newsletterRow,
          }).el,
        ),
        h(
          "div.account-stack",
          button(T.signOut, () => signOut(false), "", {
            "data-test": "account-signout",
          }),
          button(
            T.signOutEverywhere,
            () => confirmSignOutAll(root, { onYes: () => signOut(true) }),
            "",
            { "data-test": "account-signout-all" },
          ),
          button(T.download, () => download(), "", {
            "data-test": "account-download",
          }),
          button(
            T.remove,
            () =>
              confirmDelete(root, {
                api,
                tag: account?.tag,
                onGone: () => set(null, "Your account is deleted."),
              }),
            "quiet",
            { "data-test": "account-delete" },
          ),
        ),
      ),
      said,
    ];
  }

  function draw() {
    // a part not there (the badges before they are read) is left out, never "null"
    top.replaceChildren(...drawTop().filter(Boolean));
    tail.replaceChildren(...drawTail().filter(Boolean));
    for (const fn of listeners) fn();
  }

  function set(next, words = "") {
    account = next;
    draw();
    said.textContent = words;
    onAccount?.(account ?? null);
  }

  async function run(fn) {
    try {
      const r = await fn();
      set(r.account ?? account);
    } catch (err) {
      said.textContent = accountWords(err);
      if (err?.code === "signed-out") {
        loadPitches(null);
        set(null, accountWords(err));
      }
    }
  }

  // The emote shop (docs/EMOTES.md "The shop"): a purchase asks the pitch in this page
  // for a new card, and the balance here is read again; saved favorites go to its picker
  function openShop() {
    openEmoteShop(root, {
      api: emotes,
      onChanged: (mine, { bought }) => {
        if (!bought) return emotesFavSaved(mine);
        emotesBought();
        loadChips(account);
      },
    });
  }

  function signIn() {
    openSignIn(root, {
      api,
      turnstile,
      onSignedIn: (acc) => {
        loadPitches(acc);
        set(acc);
        if (!acc?.card) editCard(true);
      },
    });
  }

  function editCard(first) {
    openCardEditor(root, {
      api,
      names,
      engine,
      account,
      name: device?.name,
      first,
      onSaved: (acc) => {
        set(acc);
        // the device keeps generated names alone: a typed card name stays the card's
        if (acc?.card?.name && names?.passes?.("player", acc.card.name))
          device?.setName?.(acc.card.name);
        onCard?.(acc);
      },
    });
  }

  // The pitches belong to one account: cleared when it changes, fetched for the new one,
  // and an earlier account's late answer is dropped.
  let pitchesFor = 0;
  function loadPitches(acc) {
    loadChips(acc);
    const ask = ++pitchesFor;
    listed = null;
    if (!acc || !pitches) return;
    pitches
      .myPitches()
      .then((list) => {
        if (ask !== pitchesFor) return;
        listed = list;
        if (account) draw();
      })
      .catch(() => {});
  }

  // Chips the same way, one account's at a time.
  let chipsFor = 0;
  function loadChips(acc) {
    const ask = ++chipsFor;
    earned = null;
    if (!chips) return;
    if (!acc) {
      // signed out: no preview of emotes on this device
      if (acc === null) notePreview(null);
      return;
    }
    chips
      .mine()
      .then((answer) => {
        if (ask !== chipsFor) return;
        earned = answer;
        notePreview(answer);
        if (account) draw();
      })
      .catch(() => {});
  }

  async function signOut(everywhere) {
    try {
      await api.signOut(everywhere);
      loadPitches(null);
      set(null, everywhere ? "Signed out on every device." : "Signed out.");
    } catch (err) {
      said.textContent = accountWords(err);
    }
  }

  async function download() {
    try {
      save("throwing-wood-account.json", await api.exportData());
      said.textContent = "Saved throwing-wood-account.json.";
    } catch (err) {
      said.textContent = accountWords(err);
    }
  }

  draw();
  api
    .me()
    .then((acc) => {
      loadPitches(acc);
      set(acc);
      if (acc && badges) {
        badges
          .mine()
          .then((b) => {
            mine = b;
            if (account) draw();
          })
          .catch(() => {});
        loadBadgeList().then((l) => {
          if (l && mine && account) draw();
        });
      }
    })
    .catch((err) => {
      set(null);
      said.textContent = accountWords(err);
    });
  return {
    el,
    top,
    tail,
    get account() {
      return account;
    },
    // the card editor; first: a first sign-in's card (the SignIn board's step 3)
    editCard: (first = false) => editCard(first),
    listen(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}
