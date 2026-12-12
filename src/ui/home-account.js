// Who is signed in, on the game's home (Jamie, 2026-12-09: "I want sign in status to be
// visible on the main screen not hidden in options"). Beside NEW PITCH on Pick a pitch
// (3.0 polish: your face opens your profile), while accounts are on:
//
//   signed in, with a card   the card's avatar (and its first name where the head has
//                            room), opening Your profile, a page of its own
//                            (src/ui/profile-page.js; Jamie, 2026-12-11)
//   signed in, no card       MAKE YOUR PROFILE, the same page
//   signed out               SIGN IN, which opens the sign-in sheet over the home; once
//                            signed in the status is drawn again, and a first sign-in
//                            goes on to the profile page and its card editor
//
// Settings is the gear beside it, for every player, signed in or not.
//
// Until the api answers nothing shows, and an api that does not answer leaves it hidden:
// the home never waits on it. The email address is never shown here (it is on the profile).
import { h, clear } from "./dom.js";
import { avatarImg } from "./art.js";
import { ACCOUNT_TEXT, openSignIn } from "./account.js";

export const HOME_ACCOUNT_TEXT = {
  signIn: "SIGN IN",
  makeCard: "MAKE YOUR PROFILE",
  makeCardShort: "PROFILE",
  // read by a screen reader for the signed-in link
  signedIn: (name) => `Signed in as ${name}. Your profile`,
  signedInNoCard: "Signed in. Make your profile",
};

export async function mountHomeAccount({
  el,
  api,
  turnstile = null,
  root,
  // openProfile(account, { first }): Your profile's page
  openProfile = null,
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
                  // a first sign-in goes on to make the profile, on its page
                  if (account && !account.card)
                    openProfile?.(account, { first: true });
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
          "button.btn.home-signin",
          {
            type: "button",
            onclick: () => openProfile?.(account),
            "data-test": "home-make-card",
            "aria-label": HOME_ACCOUNT_TEXT.signedInNoCard,
          },
          // a phone shows the short word, so the head's title stays on one line
          h("span.home-make-long", HOME_ACCOUNT_TEXT.makeCard),
          h("span.home-make-short", HOME_ACCOUNT_TEXT.makeCardShort),
        ),
      );
      return;
    }
    const king = avatarImg(card.king, 34);
    king.classList.add("home-account-king");
    king.setAttribute("aria-hidden", "true");
    el.append(
      h(
        "button.btn.home-account-card",
        {
          type: "button",
          onclick: () => openProfile?.(account),
          "data-test": "home-account-card",
          "aria-label": HOME_ACCOUNT_TEXT.signedIn(card.name),
        },
        king,
        h(
          "span.home-account-name",
          { "data-test": "home-account-name" },
          // the first name, as the Pitches board's chip ("Marta"); the whole name is
          // the label's. A phone shows the face alone (public/game.css)
          firstName(card.name),
        ),
      ),
    );
  }

  draw();
  try {
    account = (await api.me()) ?? null;
  } catch {
    // no answer: say nothing rather than something wrong
    return { el, account: () => undefined, set };
  }
  draw();
  return { el, account: () => account, set };
  // the account changed elsewhere (signed out or deleted on the profile page, a
  // profile saved there)
  function set(next) {
    account = next ?? null;
    draw();
  }
}

// "Marta Lindqvist" -> "Marta"; a one-word name whole
export function firstName(name) {
  const n = String(name ?? "").trim();
  return n.split(/\s+/)[0] || n;
}

// the words Settings uses for the same states, kept in step (tests/ui)
export const SAME_AS_SETTINGS = {
  signIn: ACCOUNT_TEXT.signIn,
  makeCard: ACCOUNT_TEXT.makeCard,
};
