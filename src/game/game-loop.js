// The visible pitch advances on animation frames. A watched computer match can
// also advance while hidden, without drawing. Both clocks call the same game tick.
export class GameLoop {
  constructor(game, tune) {
    this.game = game;
    this.tune = tune;
    this.running = false;
    this.raf = null;
    this.hiddenTimer = null;
    this.lastT = 0;
    this.visibilityChanged = () => {
      this.lastT = performance.now();
      if (document.hidden) {
        // A hidden tab gets no animation frames to finish its sliced throw.
        this.game.finishJob();
        this.game.releaseAll();
      }
      this.background();
    };
    this.pageHidden = () => this.game.finishJob();
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.lastT = performance.now();
    const step = (now) => {
      if (!this.running) return;
      this.raf = requestAnimationFrame(step);
      if (document.hidden) {
        if (!this.game.unattended) this.lastT = now;
        return;
      }
      const dt = Math.min(
        this.tune.maxDt,
        Math.max(0, (now - this.lastT) / 1000),
      );
      this.lastT = now;
      try {
        this.game.tick(dt, now);
      } catch (err) {
        this.stop();
        this.game.onError?.(err);
      }
    };
    this.raf = requestAnimationFrame(step);
    // The same listener is registered once, including across stop and restart.
    document.addEventListener("visibilitychange", this.visibilityChanged);
    window.addEventListener("pagehide", this.pageHidden);
    this.background();
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.raf);
    this.background();
  }

  // A hidden tab gets no animation frames. An unattended game (the computer
  // against itself) is stepped there by a timer instead, drawing nothing and
  // skipping each throw's playback, so the match keeps its pace. Browsers run
  // a hidden tab's timer about once a second, or once a minute after a few
  // minutes; each step makes up the time since, up to this.tune.hiddenCatchUp.
  background() {
    const want = this.running && this.game.unattended && document.hidden;
    if (want && !this.hiddenTimer) {
      this.hiddenTimer = setInterval(
        () => this.hiddenStep(),
        this.tune.hiddenEvery * 1000,
      );
    } else if (!want && this.hiddenTimer) {
      clearInterval(this.hiddenTimer);
      this.hiddenTimer = null;
    }
  }

  hiddenStep(now = performance.now()) {
    let left = Math.min(
      this.tune.hiddenCatchUp,
      Math.max(0, (now - this.lastT) / 1000),
    );
    this.lastT = now;
    this.game.quiet = true;
    try {
      while (left > 1e-6 && this.running) {
        const dt = Math.min(this.tune.maxDt, left);
        left -= dt;
        this.game.tick(dt, now);
      }
    } catch (err) {
      this.stop();
      this.game.onError?.(err);
    } finally {
      this.game.quiet = false;
    }
  }

  destroy() {
    this.stop();
    document.removeEventListener("visibilitychange", this.visibilityChanged);
    window.removeEventListener("pagehide", this.pageHidden);
  }
}
