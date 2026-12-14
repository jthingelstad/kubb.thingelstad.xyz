// Emotes where there is no pitch server (web 3.0.28; docs/EMOTES.md "Off a pitch",
// docs/CLIENT.md "Emotes"): a match against bots (the Backyard), practice and watching
// the computer. The same button, picker and favorites as on a pitch, from the account's
// own emotes (GET account/emotes), for a signed-in player while emotes are on. A send
// plays here only: at your place (near) when you play, at the crowd's when you only
// watch, with its sound by the same rules. Nothing goes anywhere and nothing is counted
// in Most used (for now); the bots do not answer. A match's own emotes ride along in the
// REPLAY its end card offers (kept the way a pitch keeps them), never in its record or
// its share.
//
//   new LocalEmotes({ game, ui, base, place, when })
//     place()   "near" or "crowd": where your emotes play
//     when()    whether this page is in a match you are in now (the button may show)
//   .tick()     each 100 ms (start() runs it): the button shown or not, the account's
//               emotes asked when someone signs in
//   .keptFor(trail)   the emotes sent in that match, as a replay keeps them, or null
import {
  EmoteBar,
  EmotePlaces,
  coveredByCard,
  prefetchQuick,
} from "../ui/emotes.js";
import {
  emotesOn,
  emoteCatalog,
  emotesApi,
  emoteTune,
  learnPreview,
  onEmotesBought,
  onEmotesFavSaved,
  onEmotesGate,
} from "../net/emotes.js";
import { socialOn } from "../net/social.js";
import { profileSignedIn } from "./profile.js";

export const localEmotesTune = { tickMs: 100 };

export class LocalEmotes {
  constructor({
    game,
    ui,
    base = null,
    place = () => "near",
    when = () => true,
    fetch = null,
    signedIn = profileSignedIn,
    accounts = () => socialOn("accounts"),
    catalog = emoteCatalog(),
    now = Date.now,
  }) {
    Object.assign(this, {
      game,
      ui,
      base,
      place,
      when,
      fetch,
      signedIn,
      accounts,
      catalog,
      now,
    });
    this.mine = null; // the account's emotes answer (the picker's favorites)
    this.ask = 0;
    this.was = null; // signed in at the last tick
    this.kept = null; // { start, list }: this match's emotes for its replay
    this.acts = 0; // the match's actions at the last tick, and when that changed
    this.actAt = now();
    this.places = new EmotePlaces({ catalog, sound: game?.sound ?? null });
    this.bar = new EmoteBar({
      ui,
      catalog,
      mine: () => this.mine,
      send: (id) => this.send(id),
    });
    ui.append(this.places.el, this.bar.bar);
    this.stops = [
      onEmotesGate(() => {
        if (!this.on()) this.places.clearAll();
        else this.load();
      }),
      onEmotesFavSaved((mine) => {
        if (mine && this.on()) this.mine = mine;
      }),
      onEmotesBought(() => this.load()),
    ];
  }

  start() {
    this.tick();
    this.timer = setInterval(() => this.tick(), localEmotesTune.tickMs);
    return this;
  }

  // Emotes shown for this player at all: the switch (or the preview), accounts on and
  // signed in, with an api to ask for their emotes
  on() {
    return (
      !!this.base && this.accounts() && emotesOn() && this.signedIn() === true
    );
  }

  // May this browser send one now: emotes on, and a match (or practice) is on the pitch
  may() {
    return this.on() && !!this.when();
  }

  tick() {
    const signed = this.signedIn() === true;
    if (signed !== this.was) {
      this.was = signed;
      this.mine = null;
      if (signed && this.base && this.accounts()) {
        // the switch off: the chips answer says whether this account sees them first
        if (!socialOn("emotes"))
          learnPreview({
            base: this.base,
            ...(this.fetch ? { fetch: this.fetch } : {}),
          }).then(() => this.load());
        else this.load();
      }
    }
    const may = this.may();
    this.bar.show(may);
    // a card over the pitch, a sheet, the menu or a replay: no button (the end card
    // leaves the pitch above it, so the button stays)
    this.bar.quiet(coveredByCard(this.ui));
    if (!may) this.places.clearAll();
    this.track();
  }

  // The match's actions, so an emote is kept after the last one, `d` ms on
  track() {
    const trail = this.game?.trail;
    const n = trail?.kind === "match" ? (trail.actions?.length ?? 0) : 0;
    if (n !== this.acts) {
      this.acts = n;
      this.actAt = this.now();
    }
  }

  // The account's emotes: the favorites for the picker, the quick eight fetched ahead
  async load() {
    const n = ++this.ask;
    if (!this.on()) return;
    try {
      const mine = await emotesApi({
        base: this.base,
        ...(this.fetch ? { fetch: this.fetch } : {}),
      }).mine();
      if (n !== this.ask) return;
      this.mine = mine;
      if (mine) {
        await this.catalog.load();
        prefetchQuick(this.catalog, mine, {
          sounds: !!this.game?.sound && !this.game.sound.muted,
        });
      }
    } catch {
      // the free eight until it answers
    }
  }

  // One from the picker: it plays here, at your place, and goes nowhere
  send(id) {
    if (!this.may() || this.bar.resting()) return;
    // a tap: the game's sound may start (browsers ask for a gesture)
    this.game?.sound?.unlock();
    this.bar.rest();
    const place = this.place();
    this.places.play(place, id, null);
    this.keep(place, id);
  }

  // Kept for the REPLAY on the end card, as a pitch keeps one: after action s, d ms on,
  // by your side (A) or "w" when you only watch; never once the match is over
  keep(place, id) {
    const trail = this.game?.trail;
    if (trail?.kind !== "match" || this.game.need?.kind === "over") return;
    this.track();
    if (this.kept?.start !== trail.start)
      this.kept = { start: trail.start, list: [] };
    if (this.kept.list.length >= emoteTune.kept) return;
    this.kept.list.push({
      s: this.acts,
      d: Math.max(0, this.now() - this.actAt),
      by: place === "crowd" ? "w" : "A",
      id,
    });
  }

  keptFor(trail) {
    return trail && this.kept?.start === trail.start && this.kept.list.length
      ? this.kept.list.slice()
      : null;
  }

  destroy() {
    clearInterval(this.timer);
    for (const stop of this.stops) stop();
    this.bar.destroy();
    this.places.destroy();
  }
}
