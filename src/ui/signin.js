// /signin/ (play.throwingwood.com): where the link in a sign-in mail lands (accounts,
// Throwing Wood 2.1; the plan's "Signing in": "The link's page shows which address it
// will sign in before you tap"). The address is /signin/#t=<token>: the token is in the
// fragment, so it never reaches a server log or the pages' cache, and it is taken out
// of the address bar as soon as it is read. The page asks the api whose link it is
// (GET account/link), shows "Sign in as <email>?", and SIGN IN uses the link
// (POST account/verify), which sets the sign-in cookie. A first sign-in, with no player
// card yet, opens the card editor; then the game's home.
//
// While accounts are off (socialOn("accounts"), src/net/social.js) the page says only
// that signing in is not open, and asks the api nothing.
import { h, button } from "./dom.js";
import { accountWords, linkToken } from "../net/account.js";
import { openCardEditor } from "./account.js";

export const SIGNIN_TEXT = {
  title: "Sign in",
  off: "Signing in is not open yet.",
  noLink:
    "This link is not complete. Open the newest sign-in mail again, or sign in from Settings.",
  checking: "Checking the link...",
  ask: (email) => `Sign in as ${email}?`,
  signIn: "SIGN IN",
  notNow: "NOT NOW",
  home: "HOME",
  done: "You are signed in.",
};
const T = SIGNIN_TEXT;

// engine(): loads the engine (the card editor's names and kings), only when needed.
// names(engine): its names door. deviceName(names), setDeviceName(names, text): the
// device's name (src/game/player-name.js), for a new card and to follow a saved one.
export async function bootSignIn(
  root,
  {
    on,
    api,
    engine,
    names,
    deviceName,
    setDeviceName,
    home,
    hash = globalThis.location?.hash ?? "",
    history = globalThis.history,
  },
) {
  const token = linkToken(hash);
  // the token leaves the address bar at once (and so the history and any screenshot)
  if (hash && history?.replaceState)
    history.replaceState(null, "", globalThis.location.pathname);
  const lead = h("p", { "data-test": "signin-page-lead" });
  const said = h("p.account-status", {
    role: "status",
    "data-test": "signin-page-status",
  });
  const row = h("div.card-foot");
  const card = h(
    "div.card.account-card",
    { "data-test": "signin-page", role: "main" },
    h("h1.display", T.title),
    lead,
    said,
    row,
  );
  root.append(h("div.scrim", card));
  const homeOnly = () =>
    row.replaceChildren(
      h("span"),
      button(T.home, home, "go", {
        "data-default": true,
        "data-test": "signin-page-home",
      }),
    );

  if (!on || !api) {
    lead.textContent = T.off;
    homeOnly();
    return { state: "off" };
  }
  if (!token) {
    lead.textContent = T.noLink;
    homeOnly();
    return { state: "no-link" };
  }
  lead.textContent = T.checking;
  let email;
  try {
    ({ email } = await api.link(token));
  } catch (err) {
    lead.textContent = accountWords(err);
    homeOnly();
    return { state: "failed" };
  }
  lead.textContent = T.ask(email);
  const go = button(T.signIn, () => signIn(), "go", {
    "data-default": true,
    "data-test": "signin-page-go",
  });
  row.replaceChildren(
    button(T.notNow, home, "quiet", { "data-test": "signin-page-later" }),
    go,
  );
  requestAnimationFrame(() => go.focus({ preventScroll: true }));

  let busy = false;
  async function signIn() {
    if (busy) return;
    busy = true;
    go.disabled = true;
    said.textContent = "Signing in...";
    let account;
    try {
      ({ account } = await api.verify({ token }));
    } catch (err) {
      said.textContent = accountWords(err);
      homeOnly();
      busy = false;
      return;
    }
    said.textContent = T.done;
    homeOnly();
    if (account?.card) return home();
    // a first sign-in: the player card, starting from this device's name
    try {
      const e = await engine();
      const n = names(e);
      openCardEditor(root, {
        api,
        names: n,
        engine: e,
        account,
        name: deviceName(n),
        first: true,
        onSaved: (acc) => {
          // the device keeps generated names alone (a typed card name is the card's)
          if (acc?.card?.name && n.passes("player", acc.card.name))
            setDeviceName(n, acc.card.name);
        },
        onClose: home,
      });
    } catch {
      home();
    }
  }
  return { state: "asked" };
}
