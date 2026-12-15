// Your profile, a page of its own (Jamie, 2026-12-11, from the live 3.0.6 on an iPhone:
// "It is jarring when you are in the first page and you tap your profile and it loads
// into the whole game experience. I think, contrary to my earlier statement, your
// profile and the game settings should be two diff things. And then I should be able to
// easily see my profile and login and such on the list of pitches.").
//
// Opened from the face on Pick a pitch's head. Pick a pitch's paper, full screen, with
// "Profile" and BACK in the head and its own history entry, as a pitch's card (the
// browser's back and BACK both return to the list). It holds what is the player's and
// nothing of the game's settings (those are Settings, behind the gear): the face, name,
// tag with COPY and SHARE, the avatar's line and the city, the badges with ALL, the
// pitches they play on most, then who is signed in, the newsletter, SIGN OUT, SIGN OUT
// EVERYWHERE, DOWNLOAD MY DATA and DELETE ACCOUNT (src/ui/account.js accountSection).
// Signing out or deleting the account closes it.
//
//   openProfilePage(root, { section, first, onClose, reopen, tab })
//     section  accountSection's answer (src/ui/account.js): its `top` and `tail`
//     first    a first sign-in from the head: once the account shows with no card, the
//              card editor opens over the page (the SignIn board's step 3)
//     tab      the new look's You tab: no BACK, no history entry, no slide
//   -> { el, close }
import { youSheet } from "./you.js";

export const PROFILE_TEXT = {
  kicker: "Profile",
  back: "BACK",
};

export function openProfilePage(
  root,
  { section, first = false, onClose = null, reopen, tab = false },
) {
  let stop = null;
  const sheet = youSheet(root, {
    kicker: PROFILE_TEXT.kicker,
    // as the You tab of the new look (src/ui/look/shell.js) the tab bar leaves it
    close: tab ? [null, null] : [PROFILE_TEXT.back, "profile-back"],
    test: "profile-page",
    page: reopen,
    tab,
    body: [section.top, section.tail],
    onClose: (why) => {
      stop?.();
      onClose?.(why);
    },
  });
  sheet.sheet.classList.add("you-profile");
  // signed out (or the account deleted): the page has nothing left to show
  let seen = false;
  let asked = !first;
  const heard = () => {
    const a = section.account;
    if (a) {
      seen = true;
      if (!asked && !a.card) section.editCard?.(true);
      asked = true;
    } else if (seen && a === null) sheet.close?.("signed-out");
  };
  stop = section.listen?.(heard) ?? null;
  heard();
  return sheet;
}
