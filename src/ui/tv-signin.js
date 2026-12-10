// /tv/ (play.throwingwood.com, Throwing Wood 3.0): where a phone signs in an Apple TV.
// The TV shows a code and a QR code of /tv/#<code> (backend/api/API.md "Signing in a
// TV"). The code is in the fragment, so it never reaches a server log, and it leaves the
// address bar as soon as it is read. Signed in, the page asks "Sign in the Apple TV as
// <name>?" and CONFIRM sends the code (POST account/tv/confirm); signed out, it
// offers the sign-in sheet first. With no code in the address, the code is typed.
//
// While accounts are off (socialOn("accounts")) the page says only that signing in is
// not open, and asks the api nothing.
import { h, button } from "./dom.js";
import { accountWords } from "../net/account.js";
import { openSignIn } from "./account.js";

export const TV_TEXT = {
  title: "Sign in a TV",
  off: "Signing in is not open yet.",
  checking: "Checking...",
  type: "Type the code your TV shows.",
  field: "TV code",
  next: "NEXT",
  signedOut: "Sign in on this phone first. Then this phone signs in the TV.",
  signIn: "SIGN IN",
  ask: (name) => `Sign in the Apple TV as ${name}?`,
  you: "you",
  note: "Only do this for a TV in front of you. It can then make and host pitches as you.",
  confirm: "SIGN IN THE TV",
  notNow: "NOT NOW",
  home: "HOME",
  busy: "Signing in the TV...",
  done: "Done. Your TV is signed in.",
  bad: "That is not a TV code. It has 8 letters and numbers.",
};
const T = TV_TEXT;

// The TV's code as the address or a person gives it: 8 of the tags' letters and
// numbers, spaces, dashes and "#" dropped; null when it is not one (the api checks
// again).
const ALPHABET = "23456789ABCDEFGHJKMNPQRSTVWXYZ";
export function tvCode(text) {
  const c = String(text ?? "")
    .replace(/^#/, "")
    .replace(/[\s#-]/g, "")
    .toUpperCase();
  return c.length === 8 && [...c].every((ch) => ALPHABET.includes(ch))
    ? c
    : null;
}
// The code shown back in two fours, as the TV shows it.
export const tvCodeShown = (c) => `${c.slice(0, 4)} ${c.slice(4)}`;

export async function bootTvSignIn(
  root,
  {
    on,
    api,
    turnstile = null,
    home,
    hash = globalThis.location?.hash ?? "",
    history = globalThis.history,
  },
) {
  let code = tvCode(hash);
  if (hash && history?.replaceState)
    history.replaceState(null, "", globalThis.location?.pathname ?? "/tv/");
  const lead = h("p", { "data-test": "tv-page-lead" });
  const note = h("p.account-status");
  const said = h("p.account-status", {
    role: "status",
    "data-test": "tv-page-status",
  });
  const middle = h("div");
  const row = h("div.card-foot");
  root.append(
    h(
      "div.scrim",
      h(
        "div.card.account-card",
        { "data-test": "tv-page", role: "main" },
        h("h1.display", T.title),
        lead,
        middle,
        note,
        said,
        row,
      ),
    ),
  );
  const homeOnly = () =>
    row.replaceChildren(
      h("span"),
      button(T.home, home, "go", {
        "data-default": true,
        "data-test": "tv-page-home",
      }),
    );

  if (!on || !api) {
    lead.textContent = T.off;
    homeOnly();
    return { state: "off" };
  }
  if (!code) return askCode();
  return askConfirm();

  function askCode() {
    lead.textContent = T.type;
    const field = h("input.account-field", {
      type: "text",
      autocomplete: "off",
      autocapitalize: "characters",
      spellcheck: "false",
      maxlength: "12",
      "aria-label": T.field,
      placeholder: "K7QM 3RXT",
      "data-test": "tv-page-code",
    });
    middle.replaceChildren(field);
    const next = button(
      T.next,
      () => {
        const c = tvCode(field.value);
        if (!c) {
          said.textContent = T.bad;
          return;
        }
        said.textContent = "";
        code = c;
        middle.replaceChildren();
        askConfirm();
      },
      "go",
      { "data-default": true, "data-test": "tv-page-next" },
    );
    row.replaceChildren(
      button(T.notNow, home, "quiet", { "data-test": "tv-page-later" }),
      next,
    );
    requestAnimationFrame(() => field.focus({ preventScroll: true }));
    return { state: "typing" };
  }

  async function askConfirm() {
    lead.textContent = T.checking;
    row.replaceChildren();
    let account;
    try {
      account = await api.me();
    } catch (err) {
      lead.textContent = accountWords(err);
      homeOnly();
      return { state: "failed" };
    }
    if (!account) {
      lead.textContent = T.signedOut;
      row.replaceChildren(
        button(T.notNow, home, "quiet", { "data-test": "tv-page-later" }),
        button(
          T.signIn,
          () =>
            openSignIn(root, {
              api,
              turnstile,
              onSignedIn: () => askConfirm(),
            }),
          "go",
          { "data-default": true, "data-test": "tv-page-signin" },
        ),
      );
      return { state: "signed-out" };
    }
    lead.textContent = T.ask(account.card?.name ?? T.you);
    middle.replaceChildren(
      h("p.display", { "data-test": "tv-page-shown" }, tvCodeShown(code)),
    );
    note.textContent = T.note;
    const go = button(T.confirm, () => confirm(), "go", {
      "data-default": true,
      "data-test": "tv-page-go",
    });
    row.replaceChildren(
      button(T.notNow, home, "quiet", { "data-test": "tv-page-later" }),
      go,
    );
    let busy = false;
    async function confirm() {
      if (busy) return;
      busy = true;
      go.disabled = true;
      said.textContent = T.busy;
      try {
        await api.confirmDevice(code);
      } catch (err) {
        said.textContent = accountWords(err);
        homeOnly();
        return;
      }
      note.textContent = "";
      said.textContent = T.done;
      homeOnly();
    }
    return { state: "asked" };
  }
}
