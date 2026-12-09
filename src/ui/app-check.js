// The sign-in check for the Apple apps (Throwing Wood 2.1). Turnstile runs only in a
// web page (Cloudflare's "Mobile implementation": a WebView loading a page of a domain
// the widget lists), so the iPhone and iPad app load /signin/#app=check on the game's
// host in a WKWebView and take the token from here. The page shows the widget alone and
// hands each token to the app's `turnstile` message handler; the app sends it with its
// account/start, as the web's sign-in sheet does (backend/api/API.md "Signing in").
//
// Only inside the app: without `window.webkit.messageHandlers.turnstile` the page is the
// ordinary /signin/ (a link's page). It asks the api nothing and keeps nothing.
//
//   appCheckAsked(hash)            true for #app=check
//   bootAppCheck(root, { turnstile, post, mount })
//                                  the widget; post({ token }) | ({ lost: true }) |
//                                  ({ error: "load" })
import { h } from "./dom.js";
import { mountTurnstile } from "../net/turnstile.js";

export const APP_CHECK_TEXT = {
  title: "One quick check",
  lead: "This keeps sign-in mail for people. It takes a moment.",
  failed: "The check could not load. Close this and try again.",
};
const T = APP_CHECK_TEXT;

export const appCheckAsked = (hash = globalThis.location?.hash ?? "") =>
  new URLSearchParams(String(hash).replace(/^#/, "")).get("app") === "check";

// The app's message handler, or null outside the app.
export function appHandler(win = globalThis) {
  const handler = win?.webkit?.messageHandlers?.turnstile;
  return handler && typeof handler.postMessage === "function" ? handler : null;
}

export async function bootAppCheck(
  root,
  { turnstile, post, mount = mountTurnstile },
) {
  const box = h("div.app-check-widget", { "data-test": "app-check-widget" });
  const said = h("p.account-status", {
    role: "status",
    "data-test": "app-check-status",
  });
  root.append(
    h(
      "div.scrim",
      h(
        "div.card.account-card",
        { "data-test": "app-check", role: "main" },
        h("h1.display", T.title),
        h("p", T.lead),
        box,
        said,
      ),
    ),
  );
  if (!turnstile?.sitekey || !turnstile?.script) {
    said.textContent = T.failed;
    post({ error: "load" });
    return { state: "failed" };
  }
  try {
    await mount(box, {
      sitekey: turnstile.sitekey,
      script: turnstile.script,
      onToken: (token) => post({ token }),
      onLost: () => post({ lost: true }),
    });
  } catch {
    said.textContent = T.failed;
    post({ error: "load" });
    return { state: "failed" };
  }
  return { state: "shown" };
}
