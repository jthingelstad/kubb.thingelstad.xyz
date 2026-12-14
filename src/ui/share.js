// SHARE on the end card of a match against the computer (docs/CHECKS.md "Sharing a
// match against the computer", docs/CLIENT.md "Sharing a match"): the share card it opens
// before anything is sent. GET THE LINK sends the match once (src/net/share.js); the
// answer's code is a finished pitch like any other, and the link card (cards.js
// openShareCard: the link and COPY LINK) takes over for it. A match shared once skips the
// share card: SHARE opens the link card.
//
//   const share = new Share({ root, game, url, settings });
//                       // game: the Game (engine, trail, need); settings: opens Settings
//   share.open()
//   share.destroy()
//
// The match is read from the Game when the share is made: its trail (the first snapshot
// and every action) and its `over` need. Like the link card, the share card is modal.
import { h, button, clear } from "./dom.js";
import { openShareCard } from "./cards.js";
import { EMBED_ORIGIN } from "./embed.js";
import { tagLink } from "../net/tags.js";
import { counter } from "../net/counts.js";
import { guestName } from "./settings.js";
import { profileName } from "../game/profile.js";
import {
  SHARE_WORDS,
  askShare,
  nameFromMatch,
  nameProblem,
  profileShareName,
  shareMessage,
  shareStart,
  shareStep,
  shareView,
} from "../net/share.js";

export class Share {
  // root: the element cards go in; game: the Game whose finished match this is; url:
  // the api's base (src/net/api.js); fetch: for tests.
  // settings: opens Settings, where a guest changes their name (Jamie, 2026-12-10: a
  // guest's name changes only in Settings), or null.
  constructor({ root, game, url, settings = null, fetch = null }) {
    Object.assign(this, { root, game, url, settings });
    this.ws = fetch ? { fetch } : {};
    this.trail = game.trail; // the match as it ended, kept if a rematch starts
    this.need = game.need;
    this.state = shareStart();
    // the name row's: the name the match was played under, a generated name (the
    // device's when that is not one)
    this.names = game.names;
    this.name = nameFromMatch(this.names, this.trail?.start, game.playerName);
    // signed in with a profile (src/game/profile.js): the profile's name, or the made
    // name a shared match carries for a typed one, with no picker (Jamie, 2026-12-10)
    this.profile = profileShareName(this.names, profileName());
    if (this.profile) this.name = this.profile.name;
    // a guest's name changed in Settings is the shared match's, while nothing is sent yet
    this.stopName =
      game.onPlayerName?.((v) => {
        if (this.profile || this.state.phase !== "idle") return;
        this.name = v;
        // the card shows the new name too (its draw is kept by phase alone)
        this.drawn = "";
        if (this.card) this.draw();
      }) ?? null;
    this.message = null; // the share as sent, sent again as it is on TRY AGAIN
    this.card = null;
    this.link = null; // once shared: the match's own link
    this.drawn = "";
  }

  get view() {
    return shareView(this.state);
  }

  dispatch(event) {
    const next = shareStep(this.state, event);
    if (next === this.state) return;
    this.state = next;
    if (next.phase === "shared") this.shared();
    else this.draw();
  }

  open() {
    if (this.link) return openShareCard(this.root, { link: this.link });
    this.dispatch({ type: "open" });
    if (!this.card) this.show();
    this.draw();
  }

  // GET THE LINK, and TRY AGAIN.
  send() {
    if (this.state.phase === "idle") {
      const name = this.name;
      if (nameProblem(this.names, name, this.profile?.name))
        return this.draw(true);
      let made;
      try {
        made = shareMessage({
          engine: this.game.engine,
          trail: this.trail,
          need: this.need,
          name,
        });
      } catch {
        made = { why: "does-not-replay" };
      }
      if (made.why) return this.dispatch({ type: "refuse", why: made.why });
      this.message = made.message;
    }
    this.dispatch({ type: "send" });
    if (this.state.phase !== "sending") return;
    // A share is idempotent on the server: the same match is answered the same code,
    // free, so sending it again after a lost answer gives one link, not two.
    askShare({ url: this.url, message: this.message, ...this.ws }).then(
      (answer) => this.dispatch({ type: "answer", answer }),
      (error) => this.dispatch({ type: "error", code: error?.code }),
    );
  }

  // The answer's code: the match's link (its tag's page, /t/<TAG>, when it has one,
  // 3.0), shown on the link card in place of the share card when that still is.
  shared() {
    const s = this.state;
    // GET THE LINK answered with a link (docs/ANALYTICS.md)
    counter().action("share_card_made");
    this.link = tagLink(EMBED_ORIGIN, s.tag) ?? `${EMBED_ORIGIN}/p/${s.code}`;
    const showing = !!this.card;
    this.close();
    if (showing) openShareCard(this.root, { link: this.link });
  }

  // ---------- the card ----------

  show() {
    const body = h("div.card.sheet.share-card", {
      "data-test": "share-card",
    });
    const scrim = h("div.scrim.sheet-scrim", body);
    scrim.addEventListener("pointerdown", (e) => {
      if (e.target === scrim) this.close();
    });
    // Escape in Settings opened over the card (SETTINGS by the name) closes Settings
    // alone, back to the card
    const esc = (e) => {
      if (e.key !== "Escape") return;
      if (
        scrim.nextElementSibling ||
        document.querySelector("[data-test=settings]")
      )
        return;
      this.close();
    };
    this.root.append(scrim);
    const quieted = [...this.root.children].filter(
      (el) => el !== scrim && !el.inert,
    );
    for (const el of quieted) el.inert = true;
    window.addEventListener("keydown", esc);
    if (this.game) this.game.modal++;
    this.card = { scrim, body, esc, quieted };
    this.drawn = "";
  }

  close() {
    const c = this.card;
    if (!c) return;
    this.card = null;
    c.scrim.remove();
    for (const el of c.quieted) el.inert = false;
    window.removeEventListener("keydown", c.esc);
    if (this.game) this.game.modal = Math.max(0, this.game.modal - 1);
  }

  destroy() {
    this.stopName?.();
    this.close();
  }

  // tried: GET THE LINK was pressed with a name the share cannot take (say why).
  draw(tried = false) {
    const c = this.card;
    if (!c) return;
    const s = this.state;
    const v = this.view;
    const key = `${s.phase}|${s.why}`;
    if (key === this.drawn && !tried) return;
    this.drawn = key;
    const W = SHARE_WORDS;
    const body = clear(c.body);
    body.dataset.share = s.phase;
    body.append(h("h2.display", W.title));
    if (v.form) return this.drawForm(body, tried);
    if (v.line)
      body.append(h("p.share-line", { "data-test": "share-line" }, v.line));
    if (v.bar)
      body.append(
        h(
          "div.share-bar",
          {
            role: "progressbar",
            "aria-label": v.line,
            "data-test": "share-bar",
          },
          h("span"),
        ),
      );
    if (v.text)
      body.append(h("p.share-text", { "data-test": "share-text" }, v.text));
    const actions = [];
    if (v.retry)
      actions.push(
        button("TRY AGAIN", () => this.send(), "go", {
          "data-default": true,
          "data-test": "share-retry",
        }),
      );
    actions.push(
      button("BACK", () => this.close(), actions.length ? "" : "go", {
        "data-default": !actions.length,
        "data-test": "share-back",
      }),
    );
    body.append(h("div.row", actions));
    requestAnimationFrame(() =>
      body.querySelector("[data-default]")?.focus({ preventScroll: true }),
    );
  }

  drawForm(body, tried) {
    const W = SHARE_WORDS;
    // a guest's generated name as plain text, changed only in Settings (SETTINGS), so the
    // server's check (backend/reels/check.mjs) is never what stops an honest page;
    // signed in with a profile, the name as plain text and where it comes from
    const row = this.profile
      ? {
          el: h(
            "div.you-profile",
            { "data-test": "share-profile" },
            h(
              "span.name-text",
              { "data-test": "share-profile-name" },
              this.profile.name,
            ),
            h(
              "p.opt-note",
              this.profile.typed ? W.madeForProfile : W.fromProfile,
            ),
          ),
        }
      : guestName("share", this.name, this.settings);
    const say = h("p.share-text.share-say", {
      role: "status",
      "data-test": "share-say",
    });
    const go = button(W.share, () => this.send(), "go", {
      "data-test": "share-send",
    });
    const check = (loud) => {
      const problem = nameProblem(this.names, this.name, this.profile?.name);
      go.disabled = !!problem;
      go.setAttribute("aria-disabled", String(!!problem));
      say.textContent = problem && loud ? W.name[problem] : "";
    };
    body.append(
      h("p.share-text", W.about),
      h("div.opt.share-name", h("span.opt-label", W.label), row.el),
      h("p.share-text", W.sides),
      h("p.share-text.share-when", W.when),
      say,
      h(
        "div.row",
        go,
        button(W.notNow, () => this.close(), "", { "data-test": "share-back" }),
      ),
    );
    check(tried);
    // not from under Settings (SETTINGS beside a guest's name redraws this card as a
    // name is picked there): the focus stays on what is picked
    requestAnimationFrame(() => {
      if (!document.querySelector("[data-test=settings]"))
        go.focus({ preventScroll: true });
    });
  }
}
