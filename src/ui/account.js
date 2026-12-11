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
//                   the sign-in sheet: email, "I'm 13 or older" (unticked; SEND stays
//                   off until it is ticked and the address looks right), the newsletter
//                   (unticked), the Turnstile check, then the six-digit code
//   openCardEditor(root, { api, names, engine, account, name, first, onSaved })
//                   the player card: the name row, the nine kings, a city search
//                   (optional since 2.1.2: REMOVE takes it off)
//
// Accounts are optional and for players 13 and older; no birth date is asked or kept.
// The card's name is generated, its king is picked, and its city is picked from the
// api's search answers. From 3.0, while socialOn("typedNames"), the player may type their
// name instead (src/ui/typed-name.js); the api judges it before it is kept, and nothing
// else typed here reaches another player.
import { h, button } from "./dom.js";
import { nameBuilder } from "./name-row.js";
import { typedNameField, TYPED_WORDS } from "./typed-name.js";
import { socialOn } from "../net/social.js";
import { segBar } from "./seg.js";
import { kingPicker, kingChoices } from "./king-picker.js";
import { avatarImg, avatarName } from "./art.js";
import { badgesRow, openBadges } from "./badges-board.js";
import { badgeList as servedBadges, loadBadgeList } from "../net/badge-list.js";
import {
  accountWords,
  canSend,
  cityText,
  validCode,
  validEmail,
} from "../net/account.js";
import { mountTurnstile } from "../net/turnstile.js";
import { tagLine } from "./tag-line.js";

// The words, in one place (docs/SYSTEM.md "Words", Accounts).
export const ACCOUNT_TEXT = {
  section: "Account",
  pitchesMost: "PITCHES YOU PLAY ON MOST",
  pitchGames: (n) => (n === 1 ? "1 game" : `${n} games`),
  signedOut:
    "Optional. An account keeps your profile and your badges. Your email is never shown to other players.",
  signIn: "SIGN IN",
  sheetTitle: "Sign in",
  sheetLead:
    "We will send a link and a six-digit code to your email. No other player ever sees it.",
  email: "Email",
  over13: "I'm 13 or older",
  newsletter: "Send me the Throwing Wood newsletter",
  send: "SEND",
  back: "BACK",
  codeTitle: "Check your mail",
  codeLead: (email) =>
    `We sent a link and a six-digit code to ${email}. Both work for 15 minutes.`,
  code: "Six-digit code",
  newCode: "SEND A NEW CODE",
  signedInAs: (email) => `Signed in as ${email}. No other player sees it.`,
  editCard: "EDIT PROFILE",
  makeCard: "MAKE YOUR PROFILE",
  noCard: "No profile yet.",
  newsletterRow: "Newsletter",
  signOut: "SIGN OUT",
  signOutEverywhere: "SIGN OUT EVERYWHERE",
  download: "DOWNLOAD MY DATA",
  remove: "DELETE ACCOUNT",
  removeTitle: "Delete your account?",
  removeLead:
    "This removes your email, your profile and everything kept with them, and takes your address off the newsletter. Matches you played stay, with no link to you. It cannot be undone.",
  keep: "KEEP IT",
  // SIGN OUT EVERYWHERE asks first, as DELETE ACCOUNT does (QA 2026-12-10)
  everywhereTitle: "Sign out everywhere?",
  everywhereLead:
    "This signs you out on every phone and browser, this one too. Your account and profile stay. Sign in again with your email.",
  stay: "STAY SIGNED IN",
  cardTitle: "Your profile",
  cardLead:
    "Everyone on a pitch with you sees your profile. Players who are not regulars on your pitches see only your country.",
  name: "Name",
  king: "Avatar",
  city: "City",
  cityOptional: "Optional.",
  cityRemove: "REMOVE",
  cityPrompt: "Search for your city",
  cityNone: "No city by that name. Try another spelling.",
  save: "SAVE",
  later: "LATER",
};
const T = ACCOUNT_TEXT;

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
  const body = h("div.card.account-card", {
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
    const over13 = check(T.over13, "signin-13");
    const news = check(T.newsletter, "signin-newsletter");
    const box = h("div.account-turnstile", { "data-test": "signin-turnstile" });
    const said = status("signin-status");
    const send = button(T.send, () => go(), "go", {
      "data-default": true,
      "data-test": "signin-send",
      disabled: true,
    });
    const update = () => {
      send.disabled = !canSend({
        email: email.value,
        over13: over13.input.checked,
        turnstile: token,
      });
    };
    email.addEventListener("input", update);
    email.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !send.disabled) go();
    });
    over13.input.addEventListener("change", update);
    body.replaceChildren(
      h("h2.display", T.sheetTitle),
      h("p.opt-note", T.sheetLead),
      h(
        "label.account-label",
        { for: "signin-email" },
        h("span.opt-label", T.email),
      ),
      email,
      over13.el,
      news.el,
      box,
      said,
      h(
        "div.card-foot",
        button(T.back, () => ov.close(), "quiet", {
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
          over13: over13.input.checked,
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

  function askCode(address) {
    const code = h("input.account-field.account-code", {
      type: "text",
      inputmode: "numeric",
      autocomplete: "one-time-code",
      maxlength: "7",
      spellcheck: "false",
      "data-test": "signin-code",
      "data-first": true,
      id: "signin-code",
    });
    const said = status("signin-status");
    const enter = button(T.signIn, () => go(), "go", {
      "data-default": true,
      "data-test": "signin-verify",
      disabled: true,
    });
    code.addEventListener("input", () => {
      enter.disabled = !validCode(code.value);
    });
    code.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !enter.disabled) go();
    });
    body.replaceChildren(
      h("h2.display", T.codeTitle),
      h("p.opt-note", { "data-test": "signin-sent" }, T.codeLead(address)),
      h(
        "label.account-label",
        { for: "signin-code" },
        h("span.opt-label", T.code),
      ),
      code,
      said,
      h(
        "div.card-foot",
        button(T.newCode, () => askEmail(address), "quiet", {
          "data-test": "signin-again",
        }),
        enter,
      ),
    );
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
        said.textContent = accountWords(err);
        enter.disabled = !validCode(code.value);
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
  const body = h("div.card.account-card", {
    "data-test": "card-editor",
    role: "dialog",
    "aria-label": T.cardTitle,
  });
  const ov = overlay(root, body, { onClose });
  // The name: the picker as Settings has it (src/ui/name-row.js: a button per word,
  // four names to take and SHUFFLE THESE; the canvas's Names board, option A), which
  // gives a generated name's text.
  // A typed name (3.0) opens on the field; a generated one on the picker.
  const cardTyped =
    typeof card?.name === "string" && !names.passes("player", card.name);
  const nameText = cardTyped ? name : (card?.name ?? name);
  const row = nameBuilder({
    names,
    kind: "player",
    text: nameText,
    label: "Your name",
    key: "card-name",
  });
  let typing = false;
  const field = typed
    ? typedNameField({
        names,
        kind: "player",
        text: cardTyped ? card.name : "",
        label: "Your name",
        key: "card-name",
        onPicker: () => showTyping(false),
      })
    : null;
  const swap = typed
    ? button("", () => showTyping(!typing), "small quiet", {
        "data-test": "card-name-swap",
      })
    : null;
  function showTyping(on) {
    typing = !!on && !!field;
    if (!field) return;
    row.el.hidden = typing;
    field.el.hidden = !typing;
    swap.textContent = typing ? TYPED_WORDS.pick : TYPED_WORDS.type;
    if (typing) field.focus();
  }
  const said = status("card-status");
  const save = button(T.save, () => go(), "go", {
    "data-default": true,
    "data-test": "card-save",
    disabled: true,
  });
  let king = card?.king ?? null;
  const update = () => {
    // a name and a king; the city is optional
    save.disabled = !king;
  };
  const kings = kingPicker({
    choices: kingChoices(engine),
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
    h("p.opt-note", T.cardLead),
    h(
      "div.opt.opt-name",
      { "data-test": "card-name-row" },
      h("span.opt-label", T.name),
      row.el,
      field?.el,
      swap,
    ),
    h(
      "div.opt",
      { "data-test": "card-king" },
      h("span.opt-label", { id: "card-king-label" }, T.king),
      kings.el,
    ),
    h(
      "div.opt",
      { "data-test": "card-city-row" },
      h("span.opt-label", T.city),
      h("p.opt-note", T.cityOptional),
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
  if (field) showTyping(cardTyped);
  let busy = false;
  async function go() {
    if (busy || save.disabled) return;
    if (typing && !field.check()) return;
    busy = true;
    save.disabled = true;
    said.textContent = "Saving...";
    try {
      const r = await api.saveCard({
        name: typing ? field.text : row.text,
        king,
        city: city.value() ?? null,
      });
      onSaved?.(r.account);
      ov.close();
    } catch (err) {
      // a typed name the api refused: said under the field, with its suggestions; when
      // it sent the player back to the picker, said here
      if (typing && field.refused(err))
        said.textContent = typing
          ? ""
          : (TYPED_WORDS.why[err.body.why] ?? err.message);
      else said.textContent = accountWords(err);
      update();
    } finally {
      busy = false;
    }
  }
  return ov;
}

// ---------- leaving ----------

export function confirmDelete(root, { api, onGone }) {
  const said = status("delete-status");
  const body = h(
    "div.card.account-card",
    {
      "data-test": "delete-confirm",
      role: "alertdialog",
      "aria-label": T.removeTitle,
    },
    h("h2.display", T.removeTitle),
    h("p", T.removeLead),
    said,
  );
  const ov = overlay(root, body);
  const remove = button(
    T.remove,
    async () => {
      remove.disabled = true;
      said.textContent = "Deleting...";
      try {
        await api.remove();
        ov.close();
        onGone?.();
      } catch (err) {
        said.textContent = accountWords(err);
        remove.disabled = false;
      }
    },
    "go",
    { "data-test": "delete-yes" },
  );
  body.append(
    h(
      "div.card-foot",
      button(T.keep, () => ov.close(), "", {
        "data-default": true,
        "data-test": "delete-no",
      }),
      remove,
    ),
  );
  return ov;
}

// SIGN OUT EVERYWHERE's question (DELETE ACCOUNT's pattern): STAY SIGNED IN first and
// the default, SIGN OUT EVERYWHERE the go. onYes() does it.
export function confirmSignOutAll(root, { onYes }) {
  const body = h(
    "div.card.account-card",
    {
      "data-test": "signout-all-confirm",
      role: "alertdialog",
      "aria-label": T.everywhereTitle,
    },
    h("h2.display", T.everywhereTitle),
    h("p", T.everywhereLead),
  );
  const ov = overlay(root, body);
  body.append(
    h(
      "div.card-foot",
      button(T.stay, () => ov.close(), "", {
        "data-default": true,
        "data-test": "signout-all-no",
      }),
      button(
        T.signOutEverywhere,
        () => {
          ov.close();
          onYes();
        },
        "go",
        { "data-test": "signout-all-yes" },
      ),
    ),
  );
  return ov;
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

// The pitches you play on most: account/pitches' `plays`, most first, then the latest
// game, three at most; none you have not played on.
export function topPlayed(list, n = 3) {
  return (Array.isArray(list) ? list : [])
    .filter((p) => Number.isSafeInteger(p?.plays) && p.plays > 0)
    .sort((a, b) => b.plays - a.plays || (b.last ?? 0) - (a.last ?? 0))
    .slice(0, n);
}

// root: where the sheets open (the page's #ui). device: the device's settings
// (src/ui/settings.js prefsDevice or the game's), for the name a new card starts from
// and to take the card's name when it is saved. save(name, data): a download (tests).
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
  // card's avatar and the BADGES row under it show
  badges = null,
  // the pitch record's calls (src/net/finding.js findingApi), while pitches are on
  // (socialOn("pitches")): the profile's pitches played on most show
  pitches = null,
}) {
  const el = h("div.account", { "data-test": "account" });
  let account;
  let mine = null; // the api's badges answer, once in
  let played = []; // the pitches the account plays on most (3.0), once in
  const said = status("account-status");

  const kingName = (id) => (id ? avatarName(id, kingChoices(engine)) : null);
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

  function draw() {
    const rows = [h("span.opt-label", T.section)];
    if (account === undefined) {
      rows.push(h("p.opt-note", "Checking..."));
    } else if (account === null) {
      rows.push(
        h("p.opt-note", T.signedOut),
        h(
          "div.row",
          button(T.signIn, () => signIn(), "", {
            "data-test": "account-signin",
          }),
        ),
      );
    } else {
      const c = account.card;
      let king = null;
      if (c && badges) {
        king = avatarImg(c.king, 64);
        king.classList.add("account-king");
        king.dataset.test = "account-king";
      }
      rows.push(
        c
          ? h(
              "div.account-summary",
              { "data-test": "account-card" },
              king,
              h("span.account-name", c.name),
              // the player's tag (3.0), small under the name, with COPY
              tagLine(account.tag, { test: "account-tag" }),
              h(
                "span.account-detail",
                [kingName(c.king), cityText(c.city)]
                  .filter(Boolean)
                  .join(" · "),
              ),
            )
          : h("p.opt-note", T.noCard),
        // the four newest coins and ALL BADGES (the Badges board)
        badges && mine && badgeList()
          ? badgesRow({
              list: badgeList(),
              mine,
              onAll: (start) =>
                openBadges(root, { list: badgeList(), mine, start }),
            })
          : null,
        // the pitches you play on most: your games there, top three (3.0)
        played.length
          ? h(
              "div.account-pitches",
              { "data-test": "account-pitches" },
              h("span.opt-label", T.pitchesMost),
              h(
                "ul.find-list",
                played.map((p) =>
                  h(
                    "li.find-row",
                    h("span.find-text", p.name),
                    h("span.opt-note", T.pitchGames(p.plays)),
                  ),
                ),
              ),
            )
          : null,
        h(
          "p.opt-note",
          { "data-test": "account-email" },
          T.signedInAs(account.email),
        ),
        h(
          "div.row",
          button(c ? T.editCard : T.makeCard, () => editCard(false), "", {
            "data-test": "account-edit",
          }),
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
          "div.menu-grid.account-grid",
          button(T.signOut, () => signOut(false), "", {
            "data-test": "account-signout",
          }),
          button(
            T.signOutEverywhere,
            () => confirmSignOutAll(root, { onYes: () => signOut(true) }),
            "",
            {
              "data-test": "account-signout-all",
            },
          ),
          button(T.download, () => download(), "", {
            "data-test": "account-download",
          }),
        ),
        h(
          "div.row",
          button(
            T.remove,
            () =>
              confirmDelete(root, {
                api,
                onGone: () => set(null, "Your account is deleted."),
              }),
            "quiet",
            { "data-test": "account-delete" },
          ),
        ),
      );
    }
    rows.push(said);
    // a row not there (the badges before they are read) is left out, never "null"
    el.replaceChildren(...rows.filter(Boolean));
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
        loadPlayed(null);
        set(null, accountWords(err));
      }
    }
  }

  function signIn() {
    openSignIn(root, {
      api,
      turnstile,
      onSignedIn: (acc) => {
        loadPlayed(acc);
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

  // The pitches played on most belong to one account: cleared when it changes, fetched
  // for the new one, and an earlier account's late answer is dropped.
  let playedFor = 0;
  function loadPlayed(acc) {
    const mine = ++playedFor;
    played = [];
    if (!acc || !pitches) return;
    pitches
      .myPitches()
      .then((list) => {
        if (mine !== playedFor) return;
        played = topPlayed(list);
        if (account) draw();
      })
      .catch(() => {});
  }

  async function signOut(everywhere) {
    try {
      await api.signOut(everywhere);
      loadPlayed(null);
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
      loadPlayed(acc);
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
    get account() {
      return account;
    },
  };
}
