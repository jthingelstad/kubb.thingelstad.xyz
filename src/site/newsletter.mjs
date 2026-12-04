// The newsletter sign-up, written once: big at the end of / (the owner kept the
// block there with the 1.0 design, 2026-11-21: "Keep the block"), small at the
// foot of every other page that sells or explains the game (NEWSLETTER_PAGES; Jamie,
// 2026-12-04: "we need more ways to get people to sign up for email updates"), NEWS
// in the header (to /'s block) and "Newsletter" in the footer. Not on the game pages,
// the launcher, /privacy/, /support/, the 404 or Pitchside's pages (another app).
//
// A plain form that posts to Buttondown (NEWSLETTER_ACTION in src/site/site.mjs)
// and lands on Buttondown's own page in the same tab. No script: it works with
// JavaScript off, and the site keeps and counts nothing about a sign-up. The
// CSP's form-action allows that one origin (src/site/csp.mjs). /privacy/ says
// where the address goes.
import { esc } from "./layout.mjs";
import { NEWSLETTER_ACTION, NEWSLETTER_REFER } from "./site.mjs";

export const NEWSLETTER_PAGES = [
  "/",
  "/ios/",
  "/playdate/",
  "/engine/",
  "/rules/",
  "/changelog/",
  "/kubb/",
  "/throw/",
  "/play-together/",
  "/scenes/",
  "/faq/",
  "/press/",
];

const LEDE = {
  big: "Sign up and we’ll tell you when there is something new to throw. No spam. Just kubb.",
  small: "Sign up and we’ll tell you when there is something new to throw.",
};

export function signup({ size = "small" } = {}) {
  const big = size === "big";
  return `<section class="frame news${big ? " news--big" : ""}" aria-labelledby="news" data-test="newsletter">
  <div class="news__inner">
    <h2 class="display" id="news">News from the pitch</h2>
    <p class="news__lede">${esc(LEDE[big ? "big" : "small"])}</p>
    <form class="news__form" action="${esc(NEWSLETTER_ACTION)}" method="post">
      <label class="label" for="news-email">Your email</label>
      <div class="news__row">
        <input class="news__input" id="news-email" type="email" name="email" autocomplete="email" required spellcheck="false" autocapitalize="off">
        <button class="button" type="submit">Sign me up</button>
      </div>
    </form>
    <p class="news__small">Every email has a link to stop them. <a href="/privacy/#newsletter">Where your address goes</a>.</p>
    <p class="news__small"><a href="${esc(NEWSLETTER_REFER)}" rel="noopener">Powered by Buttondown.</a></p>
  </div>
</section>`;
}
