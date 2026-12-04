// The throw's nudge (Jamie, 2026-11-19: "A couple of users have had a lot of
// confusion on how to throw. It would be awesome if we see the user not
// making progress on a throw to animate a nudge in the screen on what to do.
// Have the UI show it not a separate how to page."): when a ghost of the one
// throw shows (render/throw-hud.js drawThrowGhost, ghostAt). Pure: no DOM, no
// engine. The Game feeds the trigger what the player does. It is drawing only:
// the ghost is never fed to the engine, sent or recorded. Tested in
// tests/game/nudge.test.mjs.

export const tune = {
  // when it starts
  learnedAt: 3, // throws ever made on this device before it counts as learned
  learnCap: 9, // the counter kept in prefs stops here (it only needs to pass learnedAt)
  wait: 8, // s in the aim without touching the meter before a new device is nudged
  idle: 30, // s with no input of any kind before a learned device is nudged
  fumbles: 2, // presses on the meter in a row that made no throw before a nudge
  fumbleDelay: 0.8, // s after the last of those before the nudge starts
  fadeOut: 0.15, // s the ghost takes to fade when it stops
};

// When the nudge shows. Fed by the Game:
//   aimBegan()          a throw is wanted (a new aim)
//   input()             any input: a press anywhere, a key, a plan button
//   meterPressed()      the throw's pull began (stops the nudge)
//   pressEnded(thrown)  a throw's tap was judged: with a throw or without
//   step(dt, eligible)  time passing; eligible: this player's own throw to
//                       make, nothing over the pitch, no pointer down
// step returns { show, t, alpha }: whether to draw, the ghost's time and
// the fade (1 while showing, falling to 0 over tune.fadeOut when it stops).
export class NudgeTrigger {
  constructor({ throws = 0, tn = tune } = {}) {
    this.tune = { ...tn }; // tests may shorten it (window.__kubb, test hosts only)
    this.throws = throws; // throws ever made on this device (capped)
    this.fumbles = 0; // presses on the meter in a row with no throw
    this.clock = 0; // s of eligible time: the waits run only while it may show
    this.meterAt = 0; // clock at the aim's start or the last press on the meter
    this.inputAt = 0; // clock at the last input of any kind
    this.endedAt = -Infinity; // clock at the last press that ended with no throw
    this.showing = false;
    this.shownAt = 0;
    this.fade = 0;
    this.lastT = 0;
  }

  get learned() {
    return this.throws >= this.tune.learnedAt;
  }

  aimBegan() {
    this.meterAt = this.clock;
    this.inputAt = this.clock;
  }

  input() {
    this.inputAt = this.clock;
  }

  meterPressed() {
    this.input();
    this.meterAt = this.clock;
    this.showing = false;
  }

  pressEnded(thrown) {
    this.input();
    this.meterAt = this.clock;
    this.showing = false;
    if (thrown) {
      this.fumbles = 0;
      this.endedAt = -Infinity;
      this.throws = Math.min(this.tune.learnCap, this.throws + 1);
    } else {
      this.fumbles++;
      this.endedAt = this.clock;
    }
  }

  // Whether it should start now (eligible time only).
  wanted() {
    const tn = this.tune;
    if (
      this.fumbles >= tn.fumbles &&
      this.clock - this.endedAt >= tn.fumbleDelay
    )
      return true;
    if (!this.learned) return this.clock - this.meterAt >= tn.wait;
    return this.clock - this.inputAt >= tn.idle;
  }

  step(dt, eligible) {
    if (!eligible) this.showing = false;
    else {
      this.clock += dt;
      if (!this.showing && this.wanted()) {
        this.showing = true;
        this.shownAt = this.clock;
      }
    }
    if (this.showing) {
      this.fade = 1;
      this.lastT = this.clock - this.shownAt;
    } else this.fade = Math.max(0, this.fade - dt / this.tune.fadeOut);
    return { show: this.fade > 0, t: this.lastT, alpha: this.fade };
  }
}
