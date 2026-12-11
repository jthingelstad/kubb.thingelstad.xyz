// Who is signed in, on the game's home (Jamie, 2026-12-09: "I want sign in status to be
// visible on the main screen not hidden in options"). Beside NEW PITCH on Pick a pitch
// (3.0 polish: your face opens your profile), while accounts are on:
//
//   signed in, with a card   the card's avatar and its name,
//                           , a link to /settings/, which is then Your profile
//   signed in, no card       MAKE YOUR CARD, the same link
//   signed out               SIGN IN, which opens the sign-in sheet over the home; once
//                            signed in the status is drawn again
//
// Until the api answers nothing shows, and an api that does not answer leaves it hidden:
// the home never waits on it. The email address is never shown here (it is in Settings).
import { h, clear } from "./dom.js";
import { avatarImg } from "./art.js";
import { ACCOUNT_TEXT, openSignIn } from "./account.js";

export const HOME_ACCOUNT_TEXT = {
  signIn: "SIGN IN",
  makeCard: "MAKE YOUR PROFILE",
  // read by a screen reader for the signed-in link
  signedIn: (name) => `Signed in as ${name}. Your profile`,
  signedInNoCard: "Signed in. Make your profile in Settings",
};

export async function mountHomeAccount({
  el,
  api,
  turnstile = null,
  root,
  settingsHref = "/settings/",
  // hears the account each time it is known: null signed out, else the account
  onAccount = null,
}) {
  if (!el || !api) return null;
  let account;

  function draw() {
    clear(el);
    if (account === undefined) {
      el.hidden = true;
      return;
    }
    el.hidden = false;
    onAccount?.(account);
    if (account === null) {
      el.dataset.state = "out";
      el.append(
        h(
          "button.btn.home-signin",
          {
            type: "button",
            "data-test": "home-signin",
            onclick: () =>
              openSignIn(root, {
                api,
                turnstile,
                onSignedIn: (acc) => {
                  account = acc ?? null;
                  draw();
                },
              }),
          },
          HOME_ACCOUNT_TEXT.signIn,
        ),
      );
      return;
    }
    const card = account.card ?? null;
    el.dataset.state = card ? "in" : "no-card";
    if (!card) {
      el.append(
        h(
          "a.btn.home-signin",
          {
            href: settingsHref,
            "data-test": "home-make-card",
            "aria-label": HOME_ACCOUNT_TEXT.signedInNoCard,
          },
          HOME_ACCOUNT_TEXT.makeCard,
        ),
      );
      return;
    }
    const king = avatarImg(card.king, 34);
    king.classList.add("home-account-king");
    king.setAttribute("aria-hidden", "true");
    el.append(
      h(
        "a.btn.home-account-card",
        {
          href: settingsHref,
          "data-test": "home-account-card",
          "aria-label": HOME_ACCOUNT_TEXT.signedIn(card.name),
        },
        king,
        h(
          "span.home-account-name",
          { "data-test": "home-account-name" },
          card.name,
        ),
      ),
    );
  }

  draw();
  try {
    account = (await api.me()) ?? null;
  } catch {
    // no answer: say nothing rather than something wrong
    return { el, account: () => undefined };
  }
  draw();
  return { el, account: () => account };
}

// the words Settings uses for the same states, kept in step (tests/ui)
export const SAME_AS_SETTINGS = {
  signIn: ACCOUNT_TEXT.signIn,
  makeCard: ACCOUNT_TEXT.makeCard,
};
