// Who is signed in, on the game's home (Jamie, 2026-12-09: "I want sign in status to be
// visible on the main screen not hidden in options"). Since the tabs (web 3.1.1,
// src/ui/look/shell.jsx) the bars draw it: SIGN IN in the top bar signed out, your face
// and name as the You tab signed in, and the chips beside the gear. This is the account
// half they draw from, while accounts are on:
//
//   const acct = await mountHomeAccount({ api, turnstile, root, openProfile, onAccount })
//   acct.signIn()      the sign-in sheet over the home; once signed in onAccount hears
//                      it, and a first sign-in goes on to the profile and its editor
//   acct.set(account)  the account changed elsewhere (the profile page)
//   acct.account()     the account (null signed out; undefined while not known)
//
// Until the api answers nothing is said, and an api that does not answer leaves the
// home as a guest's: it never waits on it. The email address is never shown on the home.
import { ACCOUNT_TEXT, openSignIn } from "./account.js";

export const HOME_ACCOUNT_TEXT = {
  signIn: "Sign in",
  makeCard: "MAKE YOUR PROFILE",
  // read by a screen reader for the signed-in face
  signedIn: (name) => `Signed in as ${name}. Your profile`,
  signedInNoCard: "Signed in. Make your profile",
};

// The bars' account state from an account: "unknown" (not heard), "out", "in" (with a
// profile) or "no-card" (signed in, no profile yet), with the profile's name and avatar
export function whoFrom(account) {
  if (account === undefined) return { state: "unknown" };
  if (account === null) return { state: "out" };
  const card = account.card ?? null;
  if (!card) return { state: "no-card" };
  return { state: "in", name: card.name, king: card.king };
}

export async function mountHomeAccount({
  api,
  turnstile = null,
  root,
  // openProfile(account, { first }): Your profile (the You tab)
  openProfile = null,
  // hears the account each time it is known: null signed out, else the account
  onAccount = null,
}) {
  if (!api) return null;
  let account;
  const tell = () => onAccount?.(account);
  const acct = {
    account: () => account,
    set(next) {
      account = next ?? null;
      tell();
    },
    signIn() {
      openSignIn(root, {
        api,
        turnstile,
        onSignedIn: (acc) => {
          account = acc ?? null;
          tell();
          // a first sign-in goes on to make the profile
          if (account && !account.card) openProfile?.(account, { first: true });
        },
      });
    },
  };
  try {
    // the account this page last heard at once, asked again behind it
    account =
      (await api.me({
        cached: true,
        onFresh: (a) => {
          account = a ?? null;
          tell();
        },
      })) ?? null;
  } catch {
    // no answer: say nothing rather than something wrong
    return acct;
  }
  tell();
  return acct;
}

// the words Settings uses for the same states, kept in step (tests/ui)
export const SAME_AS_SETTINGS = {
  signIn: ACCOUNT_TEXT.signIn,
  makeCard: ACCOUNT_TEXT.makeCard,
};
