// Who is signed in, on the game's home (Jamie, 2026-12-09: "I want sign in status to be
// visible on the main screen not hidden in options"). Beside the Settings gear in the
// home's title, while accounts are on (socialOn("accounts")):
//
//   signed in, with a card   the card's king (with its adornment while badges are on) and
//                            its name, a link to Settings, where the Account rows are
//   signed in, no card       MAKE YOUR CARD, the same link
//   signed out               SIGN IN, which opens the sign-in sheet over the home; once
//                            signed in the status is drawn again
//
// Until the api answers nothing shows, and an api that does not answer leaves it hidden:
// the home never waits on it. The email address is never shown here (it is in Settings).
import { h, clear } from "./dom.js";
import { drawKing } from "./king-picker.js";
import { ACCOUNT_TEXT, openSignIn } from "./account.js";

export const HOME_ACCOUNT_TEXT = {
  signIn: "SIGN IN",
  makeCard: "MAKE YOUR CARD",
  // read by a screen reader for the signed-in link
  signedIn: (name) => `Signed in as ${name}. Account settings`,
  signedInNoCard: "Signed in. Make your player card in Settings",
};

export async function mountHomeAccount({
  el,
  api,
  badges = null,
  turnstile = null,
  root,
  settingsHref = "/settings/",
}) {
  if (!el || !api) return null;
  let account;
  let adorn = 0;

  function draw() {
    clear(el);
    if (account === undefined) {
      el.hidden = true;
      return;
    }
    el.hidden = false;
    if (account === null) {
      el.dataset.state = "out";
      el.append(
        h(
          "button.btn.quiet.home-signin",
          {
            type: "button",
            "data-test": "home-signin",
            onclick: () =>
              openSignIn(root, {
                api,
                turnstile,
                onSignedIn: (acc) => {
                  account = acc ?? null;
                  refreshAdorn().then(draw);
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
          "a.btn.quiet.home-signin",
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
    const king = h("canvas.home-account-king", {
      width: 64,
      height: 64,
      "aria-hidden": "true",
      "data-adorn": adorn,
    });
    drawKing(king, card.king, { adorn });
    el.append(
      h(
        "a.home-account-card",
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

  async function refreshAdorn() {
    if (!badges || !account) return;
    try {
      const mine = await badges.mine();
      adorn = Number.isInteger(mine?.adornment) ? mine.adornment : 0;
    } catch {
      // the king without its adornment
    }
  }

  draw();
  try {
    account = (await api.me()) ?? null;
  } catch {
    // no answer: say nothing rather than something wrong
    return { el, account: () => undefined };
  }
  await refreshAdorn();
  draw();
  return { el, account: () => account };
}

// the words Settings uses for the same states, kept in step (tests/ui)
export const SAME_AS_SETTINGS = {
  signIn: ACCOUNT_TEXT.signIn,
  makeCard: ACCOUNT_TEXT.makeCard,
};
