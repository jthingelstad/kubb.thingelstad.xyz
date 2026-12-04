// The game on the screen (docs/CLIENT.md): one engine, the canvas, the
// pointer and keys, the HUD, playback, sound and the cards, run by one
// requestAnimationFrame loop in the engine's per-frame pattern (ENGINE.md
// "The frame").
//
// THE MULTIPLAYER SEAM. A Game knows nothing of networks. It is told who may
// act here (the seat), reports every action taken here, and plays actions
// taken elsewhere:
//
//   const game = new Game({ engine, canvas, ui, sound, seat, onAction });
//   seat      { sides: ["A"], cpu: true }  the sides this browser plays, and
//             whether it runs the computer's side (engine.setControl); an
//             optional mayAct(need) overrides the engine's need.local
//   onAction  (action, snapshotText, hash) => void, after every action
//             applied here (a throw, the computer's throw when cpu is true,
//             a raise, a punishment kubb, a resignation)
//   game.applyRemote(action, trust?)  an action taken elsewhere: played back
//                             here (queued while a throw plays back); with
//                             trust { from, ctx } on an engine with applyFrom
//                             (1.5.0) it is checked for its sender and held to
//                             the dial first, and a refusal changes nothing;
//                             with then(answer), a throw computed in slices
//                             (engine 1.7.0) answers { inFlight } and then gets
//                             the answer once it is complete
//   game.showRemoteAim(state) someone else's aim (their aimState())
//   game.adopt(snapshotText)  take a committed snapshot as it is
//   game.aimState()           this browser's aim, to send while aiming
//   game.whoActs(need)        optional { text, mine } for the HUD (a shared
//                             pitch, src/net/pitch.js)
//   game.trail                what a report replays from (src/net/report.js):
//                             a match's starting snapshot and every action
//                             applied here since (with the engine's hash
//                             after each), the snapshot before the
//                             last one; practice's options and every throw
//                             and pitch change since it was set out
//
// Solo is only this: the local seat owns team A and runs the computer, B.
// The computer against itself: the seat owns no side and runs the computer,
// and `unattended` is set, so the match goes on in a hidden tab too.
import { GameLoop } from "./game-loop.js";
import { stampOn } from "./clock.js";
import {
  drawDial,
  drawMinimap,
  drawBurst,
  burstLength,
  dialGeometry,
  armAt,
  hitTest,
  trackHit,
  drawLinear,
  linearGeometry,
  armAtY,
  armY,
  linearTune,
  drawNudge,
  fingerAt,
  projectView,
  project,
} from "./draw.js";
import { plate } from "../render/dial.js";
import {
  drawThrowHud,
  drawThrowGhost,
  ghostAt,
  hudTune,
} from "../render/throw-hud.js";
import { groundUnder, terrainView } from "../render/terrain.js";
import { playbackProjectileIds, Stage } from "../render/scenes.js";
import {
  Neighbours,
  neighboursWanted,
  pitchFrameOf,
  tune as neighboursTune,
} from "./neighbours.js";
import { optionRows } from "../net/lobby.js";
import { flagFor, togoWords } from "./rulings.js";
import { viewFit } from "../render/camera.js";
import { FreeCamera } from "./free-camera.js";
import {
  blendCams,
  pitchCamera,
  planSwing,
  smooth as easeSwing,
  standsInFor,
  tune as pitchTune,
} from "./pitch-view.js";
import {
  directGrip,
  directPaint,
  directPieceAt,
  drawDirect,
  drawDirectFlight,
  drawDirectInkast,
} from "../render/direct.js";
import {
  beginDirect,
  directFlight,
  directPlan,
  directRelease,
  readDirectNeutral,
  keepDirectNeutral,
  directSamples,
  directTarget,
  throwControl,
  trackDirect,
} from "./direct.js";
import {
  beginTimed,
  startTimed,
  timedArm,
  timedLate,
  timedOff,
  timedPrompt,
  timedRelease,
  timedSamples,
  timedTune,
  timedWords,
  trackTimed,
} from "./timed.js";

import {
  layoutFor,
  meterRoom,
  linearFirst,
  inLinearZone,
  worldFit,
  panFor,
  isTall,
  stillFit,
  verdictBox,
  wideBox,
  tune as layoutTune,
} from "./layout.js";
import {
  settleItems,
  raiseCamera,
  punishCamera,
  poseItem,
  punishNearY,
  lookAt,
} from "./scenes.js";
import {
  raiseGeometry,
  onKubb,
  dragOf,
  allowedEnd,
  tiltItem,
  pickEnd,
  numberedEndAt,
  tune as raiseTune,
} from "./raise-touch.js";
import { Hud } from "./hud.js";
import { FONT, TEAM } from "../render/palette.js";
import {
  controlOf,
  releaseAt,
  sideStepAt,
  sideStepOf,
  valueAt,
  isDrive,
} from "./plan-sliders.js";
import { standSpan, groundAt } from "./stand-pad.js";
import { prefs } from "./prefs.js";
import { pacing } from "./pacing.js";
import { loadName, saveName } from "./player-name.js";
import { namesOf } from "./names.js";
import { loadThrowLevel, loadThrow, saveThrow } from "./throw-level.js";
import { NudgeTrigger, timeline, swingOf, captionFor } from "./nudge.js";
import { coachFor, slowVerdict, shortDrive, withKing } from "./coach.js";
import { holdEnd } from "./held-end.js";
import { cuesOf } from "./sound.js";
import { targetRing, onRing, zoneNarrows } from "./target-ring.js";
import {
  gainFor,
  panFor as neighbourPan,
  rateFor,
  tune as neighbourSoundTune,
} from "./neighbour-sound.js";
import {
  actionClip,
  settledClips,
  liftPace,
  raiseNeedFor,
  tune as liftTune,
} from "./lift.js";
import {
  newAutoRaise,
  setGame,
  restOfTurn,
  refused,
  reset as resetAutoRaise,
  step as stepAutoRaise,
} from "./auto-raise.js";

// The Kid line to draw from an aim view (engine 0.15's `kidY`), or null. It is on the
// thrower's side of the middle, within 4 m of their line (`lineY`). Engine 0.15.0's wide
// view turned `lineY` for Team B but not `kidY`; 0.15.1 turns both, so the far side's
// line is drawn too. The guard stays: a kidY that is not near its line is not drawn
// rather than drawn on the wrong end (JS never turns it).
// The far baseline's frame y in an aim camera (the thrower's view frame: y = 8), held
// to a sane range; null without one (layout.js worldFit's own anchor then).
export function farFrameOf(camera) {
  if (!camera) return null;
  const p = project(camera, 0, 8, 0);
  if (!p || !Number.isFinite(p[1])) return null;
  return Math.max(40, Math.min(180, p[1]));
}

export function kidLineOf(aim) {
  const k = aim?.kidY;
  if (k == null) return null;
  return Math.abs(k - (aim.lineY ?? 0)) <= 4 ? k : null;
}

export const tune = {
  // a scene tile's postcard camera (sceneThumb): lookAt's eye, target, focal length
  thumbCam: [[0.6, -5.2, 1.5], [0, 9, 0.9], 330],
  maxDt: 1 / 20, // s: a longer frame (a hitch, a background tab) is cut to this
  holdAfter: pacing.restAfterThrow, // s the pitch rests after a throw (src/game/pacing.js)
  raiseZoom: 1.8, // a tall canvas's raise scene, over the whole frame across
  grabTouch: 56, // px round the target circle a finger grabs it
  grabMouse: 30,
  tapSlop: 10, // px a press may move and still be a tap
  // a finger's aim drag moves the circle this much of its own travel (finger
  // 2 : circle 1, the iPhone's; a tester, 2026-11-19: aiming is "very touchy
  // and hard to place")
  touchAim: 0.5,
  // s the side view stays out after a plan slider is let go, so the player
  // sees what the change did without a second button
  slidePeek: 0.5,
  // The linear meter's throw zone (Jamie, 2026-11-19: "if you can have the
  // control and the touch be slightly distant from each other"): a drag
  // that starts this far down the canvas or lower drives the knob as a grab
  // of the knob does, so the finger works away from the meter it watches.
  // Targets are always in the far half of the pitch: on a phone held
  // upright the centre line is at 0.54 of the height (0.59 in the browser
  // with its bars showing), so below 0.6 is the near half, where there is
  // nothing to aim at. On a wide canvas the view is all far half (the
  // centre line is below the bottom edge), so field kubbs may lie in the
  // zone there; only a drag throws, and a tap still aims, so nothing is lost.
  zoneFrom: 0.6,
  panEase: 5, // 1/s: how quickly a tall view pans after the circle
  remoteAimFresh: 1.5, // s a remote aim stays shown without news
  // s a result flag and its verdict chips stay up after the throw comes to rest
  // (6 until web 0.17.0; the owner, 2026-11-22: "the display stays on the screen for
  // a while keeping the player from being able to aim at times"): long enough to read
  // the flag and four chips, about 2.7 s of the next aim after the pitch's 0.8 s rest.
  // The first aim input takes it away at once (Game.aimInput).
  flagFor: 3.5,
  keyMove: 1, // the move and walk axes from keys
  keyPullDps: 120, // the throw's wind back from a held key, degrees a second
  standPeek: 1, // s STAND's caption stays up after it is let go
  holdFeed: 1 / 30 - 0.002, // s: a held pointer's arm is fed again after this
  hiddenEvery: 1, // s between steps of an unattended game in a hidden tab
  hiddenCatchUp: 90, // s of missed time one such step makes up, at most
  wideMinPx: 6, // CSS px: the wide view only where its smallest base kubb is this tall
  // a watcher's (Game.observing): lower, because the free camera can come closer
  // (a phone held upright gets the wide view and its free camera; docs/OBSERVER.md)
  observeMinPx: 2,
  wideBurst: 0.16, // the wide view's bursts, of the window's short side (else 0.3)
};

const ZERO = { dx: 0, dy: 0 };

// The engine's prompts are the crank's; on the linear meter they read as
// its own motion.
const LINEAR_WORDS = {
  "WIND BACK": "DRAW BACK",
  "FLICK!": "FLING!",
  "CRANK DOWN": "BACK TO MIDDLE",
};

// Whether an engine plays the computer's turn at once (engine 1.4's `cpuPlay`): the
// computer's skip and a resignation against it that takes at once.
const cpuPlays = (engine) => {
  const [maj, min] = String(engine?.version ?? "")
    .split(".")
    .map(Number);
  return maj > 1 || (maj === 1 && min >= 4);
};

// The raise view's camera: engine 1.4's own (`need.camera`, the whole group from the
// raiser's end), else the close-up drawn round the kubb (scenes.js raiseCamera).
const raiseCam = (n) => n?.camera ?? raiseCamera(n);

// The throw to go while this browser has no baton of its own to throw (engine 1.4):
// whose it waits for, and nothing of a baton already thrown.
// An action queued behind a playback with what its checked apply needs (applyRemote).
class Queued {
  constructor(a, trust) {
    this.a = a;
    this.trust = trust;
  }
}

// A blind baton's salt: 16 bytes from the platform's secure source, as 32 lowercase
// hex characters (the engine makes none: docs/SESSION.md "The blind throw to go").
export function randomSalt() {
  const b = new Uint8Array(16);
  globalThis.crypto.getRandomValues(b);
  return [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
}

function togoWaiting(n) {
  const owe = (n.owe || []).map((s) => n.teams?.[s] || `Team ${s}`);
  return {
    text: owe.length ? `WAITING FOR ${owe.join(" AND ").toUpperCase()}` : "",
    mine: false,
  };
}

export class Game {
  constructor({
    engine,
    canvas,
    ui,
    sound = null,
    swipeEnabled = false,
    seat = { sides: ["A"], cpu: true },
    onAction = null,
    cards = null,
    look = null,
    neighbours = null,
  }) {
    this.engine = engine;
    // The Tournament's live neighbours (src/game/neighbours.js): { workerUrl, luaUrl,
    // wasmUrl } where the page can run them, else null (the still pitches). `nb` is
    // the field while one is live, `nbSeed` the match's seed it is opened with (null:
    // read it again), `lastThrower` the side of the last throw set up (the frame the
    // pitch stands in between throws: pitchFrame).
    this.nbOpts =
      neighbours?.workerUrl && typeof Worker === "function" ? neighbours : null;
    this.nb = null;
    this.nbFailed = false;
    this.nbSeed = null;
    this.lastThrower = "A";
    // the scenes draw where pieces strike the ground (src/render/impacts.js)
    engine?.setImpacts?.(true);
    // the match's scene (src/render/scenes.js), from its view's `scene`;
    // a scene being picked (showScene) or a look given here (useLook) is
    // kept over it
    this.stage = new Stage({ skin: true });
    this.pinnedLook = false;
    this.shownScene = null;
    if (look) this.useLook(look);
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.ui = ui;
    this.sound = sound;
    this.seat = seat;
    this.onAction = onAction;
    this.cards = cards; // the card host (src/ui/cards.js), set by main
    this.mode = null; // "practice" | "match"
    // what the page's header row holds beside MENU (layout.js headerPlates):
    // "practice" (its tray), "watch" (the view tray) or null; main sets it
    this.header = null;
    this.phase = "idle"; // aim | play | raise | punish | over | idle
    this.need = null;
    this.viewData = null;
    this.out = null;
    this.items = [];
    this.queue = [];
    this.modal = 0; // cards and overlays open: no input, no engine time
    this.keys = new Set();
    // the engine's plan view, which the screen calls the side view: held
    // (Shift), shown while ARC's plate is open (the tray, src/game/tray.js;
    // SIDE VIEW is no longer a button), or while a plan slider is dragged and
    // `tune.slidePeek` after (`slidePeekUntil`)
    this.planHeld = false;
    this.planOpen = false;
    this.slide = null; // a plan slider held: { what, f, dirty }
    this.slidePeekUntil = 0;
    this.slideLast = null; // the last slider held: its caption shows through the peek
    // STAND held (src/game/stand-pad.js): { span, fx, fy, dirty }; its
    // caption stays up `tune.standPeek` after it is let go
    this.standDrag = null;
    this.standPeekUntil = 0;
    this.swipeEnabled = swipeEnabled;
    this.swipeLayout =
      swipeEnabled &&
      (matchMedia("(any-pointer: coarse)").matches ||
        navigator.maxTouchPoints > 0);
    this.touchPrompts =
      this.swipeLayout && matchMedia("(pointer: coarse)").matches;
    this.touchSamples = [];
    this.ptr = null; // the pointer that is pressed: { id, kind, x, y, ... }
    this.dialArm = null;
    this.dialNext = null; // a stroke's arm waiting for its press (at 0) to be fed
    this.dialAcc = 0;
    this.dialFresh = false;
    this.remote = null;
    this.result = null; // the last throw's flag, verdicts, rest text
    this.coachSlow = false; // this player's last throw was SLOW (coach.js)
    this.coachShort = false; // ... was a drive that fell SHORT (coach.js)
    this.shownCards = new Set();
    this.listeners = [];
    this.panX = 200;
    // the device's stored throw level (src/game/throw-level.js): no longer picked
    // (from engine 0.13 a person throws on one meter whatever level is named), but
    // still passed and kept, so a match on a carried 0.9 engine, a shared pitch's
    // presence and older records see the value they always had
    this.level = loadThrowLevel(prefs);
    // the person's own throw (engine 1.3 on: Easy, Standard or Hard, the meter's bars),
    // this device's (src/game/throw-level.js): Settings, MENU, the solo card and the
    // lobby pick it and hear a change through onThrowLevel
    this.throwLevel = loadThrow(prefs);
    this.throwWatch = new Set();
    // the computer's turn against the computer (startSolo sets `fastCpu`): watched at
    // 1x, 2x or 4x (`cpuSpeed`, kept on the device), or skipped to the person's next
    // throw (skipCpu, the engine's cpuPlay)
    this.fastCpu = false;
    this.cpuSpeed = [1, 2, 4].includes(prefs.get("cpuSpeed", 1))
      ? prefs.get("cpuSpeed", 1)
      : 1;
    // the view from one side (engine 1.4 `setView`): the side this browser plays in a
    // match (`localSide`, set by main and the pitch), whoever throws; the other side's
    // throws come from the end camera. Off in practice, for a watcher and in the wide
    // view (which wins). `sideKey` is what the engine was last told.
    this._localSide = null;
    this.sideKey = null;
    // the raise screen's kubb (engine 1.4: any of the lying kubbs, in any order): the
    // id picked, or null for the engine's first (raiseNeed)
    this.raiseKubb = null;
    // the player's name, this device's too (src/game/player-name.js): a generated
    // name, rolled on the first run (the engine's names.*, src/game/names.js); the
    // solo card, the lobby and MENU hear a change through onPlayerName
    this.names = namesOf(this.engine);
    this.playerName = loadName(prefs, this.names);
    this.nameWatch = new Set();
    // The one throw (the owner, 2026-12-04: "a single throwing mechanism (no more
    // clock, linear)... and have one display"): the timed release (src/game/timed.js),
    // pull back for distance, let go to start the swing, tap to release, on one bar
    // (the linear meter's, render/linear.js; the clock where a screen has no room for
    // it, layout.js). Clock, Linear and Direct are gone: a kept `meter` pref is not read.
    this.meter = "linear";
    this.timed = true;
    this.timedLast = null;
    this.timedSwing = null; // a stroke let go and sweeping, waiting for the tap
    this.timedPrevArm = null;
    this.timedSweep = null;
    // On touch the bar is hidden while aiming (the owner: "On touch I'd like the
    // throwing controls to not be on screen all the time"): a press low on the screen
    // that pulls down summons it under the finger, and it goes once the throw is away
    // (timedVisible). With a mouse or keys it stays at its home spot. Set below, from
    // the pointer.
    this.timedHidden = false;
    this.summon = null; // { dx, dy, side }: the summoned bar's offset from its home
    this.timedVisible = false;
    this.timedAlpha = 1;
    // the throw from the keyboard: Space held is the pull, let go swings, Space again
    // is the tap; One key (Settings) makes the pull's end a press too, for a switch or
    // anyone who cannot hold a key (keyPull: the stroke being wound back)
    this.oneKey = !!prefs.get("oneKey", false);
    this.keyPull = null;
    // and the screen edge it sits at (MENU, Side), for either hand
    this.meterSide =
      prefs.get("meterSide", "right") === "left" ? "left" : "right";
    // a touchscreen: the clock on a tall canvas leaves room round its rim
    // for a finger (layout.js track)
    this.coarse =
      typeof matchMedia === "function" &&
      matchMedia("(pointer: coarse)").matches;
    this.timedHidden = this.coarse;
    // the throw's nudge (src/game/nudge.js): a ghost throw on the meter for
    // a player who is stuck; `nudgeEnd`: a press on the meter has ended and
    // the next engine frame says whether it threw; `nudgeFreeze`: a fixed
    // time on its timeline (tests only, through window.__kubb)
    this.nudge = new NudgeTrigger({ throws: prefs.get("throwsMade", 0) });
    this.nudgeEnd = false;
    this.nudgeFreeze = null;
    this.nudgeShown = null;
    this.reducedMotion =
      typeof matchMedia === "function"
        ? matchMedia("(prefers-reduced-motion: reduce)")
        : null;
    this.raiseFromThrower = false;
    this.raiseSel = null;
    // the raise screen's touch (src/game/raise-touch.js): `raiseDrag` the kubb being
    // tipped up, { i, t }; `raiseHint` the allowed end lit after a tap on a refused one
    this.raiseDrag = null;
    this.raiseHint = null;
    this.autoRaise = newAutoRaise(); // src/game/auto-raise.js
    // a raise being watched (src/game/lift.js): { clips, k, t, lead, beat, then }
    // while the phase is "lift"; liftSkip: the player skipped it, so the rest of this
    // turn's automatic raises stand at once
    this.liftState = null;
    this.liftSkip = false;
    // () => number: actions a shared pitch holds behind a watched raise (src/net/pitch.js)
    this.backlog = null;
    this.punishAt = null;
    this.quiet = false; // stepping without drawing
    this.loop = new GameLoop(this, tune);
    this.zen = null; // a calm pace for watching (main's watchTune.zen), or null
    this.zenPause = 0; // s still to wait before the computer's next throw
    this.zenLast = null;
    this.unattended = false; // nobody plays here: keep going while hidden
    this.W = 0;
    this.H = 0;
    this.dpr = 1;
    this.onNeed = null; // (need) => void: main shows the winner card etc.
    this.whoActs = null; // (need) => { text, mine } | null: a shared pitch's HUD line
    this.trail = null; // see the seam above; reset by newPractice, newMatch, adopt
    // The wide view (docs/CLIENT.md "The wide view"): wanted (watching the
    // computer, by the viewer's choice), and shown when the window is big
    // enough for it: { kind, key } while the engine hands out its camera.
    this.wideWanted = false;
    this.wide = null;
    this.engineWide = false; // the engine hands out the wide camera
    this.onWide = null; // () => void: main's control follows what is shown
    // A watcher's free camera (docs/OBSERVER.md): `observing` is set by whoever runs a
    // watched match (watching the computer, a watcher on a shared pitch, a replay);
    // while it is on and the wide view shows, the canvas's pointers, the wheel and the
    // camera keys move the view, and the pitch is drawn through freeCam.camera().
    this.observing = false;
    this.wideCam = null; // the engine's wide camera, the free camera's lens
    this.freeCam = new FreeCamera({ reduced: this.reducedMotion });
    // The whole pitch in the thrower's view (a trial, ?view=pitch; pitch-view.js): the
    // thrower's own aim and throws drawn through the page's camera, not the engine's.
    this.pitchView = prefs.get("view", null) === "pitch";
    this.pitchCam = {};
    this.planCam = {}; // the pitch camera swung toward the side view
    this.planMix = 0; // how far (0..1, before its ease)
    // A replay (src/replay/player.js) drives the Game from outside: the time it
    // runs at, frozen while paused, no engine cards, and its own step each tick.
    this.timeScale = 1;
    this.frozen = false;
    this.noCards = false;
    this.driver = null; // (dt) => void, after each tick with the replay's dt
    // A shared pitch (src/net/pitch.js): someone else's aim to draw, asked each frame of
    // their throw (null: nothing new), and this browser's aim just before its throw went.
    this.remoteFeed = null; // () => aimState | null
    this.onRelease = null; // (aimState | null) => void, before onAction

    this.hud = new Hud(ui, {
      slide: (what, f, phase) => this.planSlide(what, f, phase),
      step: (what, s, fine) => this.planStep(what, s, fine),
      skip: () => this.skip(),
      speed: () => this.stepCpuSpeed(),
      skipCpu: () => this.skipCpu(),
      cpuTurn: () => this.cpuTurn(),
      cpuSpeedNow: () => this.cpuSpeed,
      stand: (fx, fy, phase) => this.standAt(fx, fy, phase),
      standKey: (dx, dy) => this.standStep(dx, dy),
      open: (key) => this.plateOpened(key),
      railHeight: (h) => this.setRailH(h),
    });
    this.bindInput();
    this.resize();
  }

  // ---------- starting ----------

  newPractice(opts = {}) {
    this.directNeutral = null;
    this.mode = "practice";
    this.nbSeed = null;
    const t = { level: this.level, throw: this.throwLevel };
    const v = this.engine.newPractice({ ...t, ...opts });
    this.engine.setLevel(this.level);
    this.trail = {
      kind: "practice",
      opts: { ...t, drill: false, ...opts },
      ops: [],
    };
    this.applySideView();
    this.enter(this.engine.view() || v);
  }

  newMatch(opts) {
    this.directNeutral = null;
    this.mode = "match";
    this.nbSeed = null;
    this.forgetBlind();
    // MENU's Raising row is shown for a match that raises by hand (src/ui/menu.js)
    this.matchRaising = opts?.raising === "auto" ? "auto" : "hand";
    this.engine.newMatch(opts);
    this.engine.setControl(this.seat);
    this.applySideView();
    this.startTrail();
    this.shownCards.clear();
    this.result = null;
    resetAutoRaise(this.autoRaise);
    this.enter(this.engine.view());
  }

  setSeat(seat) {
    this.seat = seat;
    if (this.mode === "match") this.engine.setControl(seat);
    this.enter(this.engine.view());
  }

  // Draw from another engine (a replay of a match from an older engine the site
  // carries, docs/ENGINES.md), or back from it. The engine left keeps its session;
  // the one taken is told the wide box afresh.
  useEngine(engine) {
    if (!engine || engine === this.engine) return;
    // a throw in flight on the engine left is completed there first
    this.finishJob();
    if (this.engineWide) {
      try {
        this.engine.setWide(null);
      } catch {
        // the engine has gone
      }
      this.engineWide = false;
    }
    this.directNeutral = null;
    this.cancelSwipe();
    this.engine = engine;
    engine?.setImpacts?.(true);
    this.wide = null;
    this.sideKey = null; // the engine taken is told the side view afresh
    this.applyWide();
    this.applySideView();
  }

  // ---------- the view from one side (engine 1.4 setView) ----------

  get localSide() {
    return this._localSide;
  }

  set localSide(side) {
    this._localSide = side === "A" || side === "B" ? side : null;
    this.applySideView();
  }

  // Tell the engine the side this browser plays (every output in its frame; the other
  // side's throws, raises and inkasts from this end, fitted to the window as the wide
  // view's box), or that there is none (practice, a watcher). An engine before 1.4 has
  // no side view: the match is drawn as it always was.
  // Aiming for the other side (a host standing in for a player who left): the aim calls
  // (setTarget, setStance) take the thrower's frame, so that throw is seen from the
  // thrower's side, and the view goes back to this browser's own after it.
  applySideView(need = this.need, { refetch = true } = {}) {
    let side = this.mode === "match" ? this._localSide : null;
    // (engine 1.4.1) a raise by hand made here for the other side likewise, so the held
    // raise camera stands over that side's kubbs from the raiser's own side, not from
    // this end (the iPhone app's PR 65)
    if (
      side &&
      (need?.kind === "throw" ||
        need?.kind === "togo" ||
        need?.kind === "raise") &&
      (need.side === "A" || need.side === "B") &&
      need.side !== side &&
      this.mayAct(need)
    )
      side = need.side;
    if (
      this.raiseFromThrower &&
      need?.kind === "raise" &&
      !need.kid &&
      this.mayAct(need)
    )
      side = need.side === "A" ? "B" : "A";
    const box =
      side && this.W > 0 ? wideBox(this.W, this.H, this.L?.safe) : null;
    const key = side
      ? `${side}:${box ? [box.left, box.top, box.right, box.bottom].map((v) => v.toFixed(2)).join(",") : ""}`
      : "";
    if (key === this.sideKey) return false;
    this.sideKey = key;
    try {
      const b = box
        ? { left: box.left, top: box.top, right: box.right, bottom: box.bottom }
        : undefined;
      this.engine?.setView?.(side, b);
    } catch {
      return false; // an older engine, or none yet
    }
    if (refetch) this.refetch();
    return true;
  }

  // ---------- the wide view ----------

  // Ask for the wide view (watching) or the thrower's view. What shows also
  // depends on the window: see applyWide.
  setWide(on) {
    this.wideWanted = !!on;
    this.applyWide();
  }

  // Tell the engine the box the wide camera fills (the window as the frame
  // sees it, less the HUD's margins), or turn it off. Called on every resize.
  // The engine gives every camera and the pitch in its fixed view from then
  // on (vendor/engine/session/wide.lua); what this Game already holds is fetched again.
  applyWide() {
    let next = null;
    if (this.wideWanted && this.W > 0) {
      const box = wideBox(this.W, this.H, this.L?.safe);
      const key = [box.left, box.top, box.right, box.bottom]
        .map((v) => v.toFixed(2))
        .join(",");
      if (this.wide && this.wide.key === key) return;
      const r = this.engine.setWide(box);
      this.engineWide = true;
      // a window too small for it (a phone held upright) keeps the thrower's
      const min = this.observing ? tune.observeMinPx : tune.wideMinPx;
      if (r.farPx * box.k >= min)
        next = { kind: r.kind, key, camera: r.camera };
    }
    if (!next && this.engineWide) {
      this.engine.setWide(null);
      this.engineWide = false;
    }
    const was = this.wide;
    this.wide = next;
    this.freeCam.setLens(next?.camera ?? null);
    if (was?.key !== next?.key) this.refetch();
    this.placeRoom();
    this.onWide?.(this);
  }

  // A watched match (docs/OBSERVER.md): the free camera may move the wide view. The
  // gate for the wide view is lower for a watcher, so it is asked again.
  setObserving(on) {
    on = !!on;
    if (this.observing === on) return;
    this.observing = on;
    if (!on) this.freeCam.cancel();
    this.wide = null; // the gate changed: applyWide decides afresh
    this.applyWide();
  }

  // The free camera takes the pointers and keys: a watcher, in the wide view, with no
  // card over the pitch.
  freeOn() {
    return this.observing && !!this.wide && !this.modal;
  }

  // The camera the pitch is drawn through: the free camera's while a watcher has moved
  // it in the wide view, else the one given (the engine's).
  viewCam(c) {
    return this.observing && this.wide ? this.freeCam.camera(c) : c;
  }

  // The whole pitch shows in place of the engine's thrower's camera (pitch-view.js).
  pitchOn() {
    return this.pitchView && !this.wide;
  }

  setPitchView(on) {
    this.pitchView = !!on;
    this.resize?.();
  }

  // The camera a thrower's aim or throw is drawn and un-projected through: the pitch
  // camera where the trial is on and the engine's camera is the thrower's own
  // (pitch-view.js standsInFor), else the engine's.
  // While ARC or TILT is open the engine swings its camera out to the side view
  // (its shoulder camera); the pitch camera swings out to it and back the same way
  // (planMix, eased in drawAim), so the side view is kept.
  shownAim(c) {
    if (!this.pitchOn() || !standsInFor(c)) return c;
    const p = pitchCamera(this.W, this.H, this.pitchCam);
    if (!(this.planMix > 0)) return p;
    return blendCams(this.planCam, p, c, easeSwing(this.planMix));
  }

  // The pitch camera's swing toward the side view, a frame of dt s on.
  swingPlan(dt) {
    const to = this.pitchOn() && this.planWanted() ? 1 : 0;
    const step = dt > 0 ? dt / planSwing : 1;
    this.planMix =
      to > this.planMix
        ? Math.min(1, this.planMix + step)
        : Math.max(0, this.planMix - step);
  }

  // What is shown now, the wide view or the thrower's: "wide" | "thrower".
  get viewName() {
    return this.wide ? "wide" : "thrower";
  }

  // Fetch again what this Game holds from the engine in one view's frame
  // and camera: the aim and the pieces, and a throw playing back's bursts.
  refetch() {
    if (!this.mode) return;
    let v;
    try {
      v = this.engine.view();
    } catch {
      return; // no session yet
    }
    if (this.out) this.out = { ...this.out, aim: v.aim, camera: v.camera };
    const p = this.play;
    if (p) {
      const rec = this.engine.recording();
      const bs = rec?.timeline?.bursts || [];
      p.bursts.forEach((b, i) => {
        if (bs[i]?.anchor) b.anchor = bs[i].anchor;
      });
      // a new box: a held end camera is fitted to it afresh (held-end.js)
      p.heldEnd = null;
      p.last = this.shownAt(p);
      this.stage.clear();
    } else {
      this.adoptView(v);
      this.items = v.items || [];
      if (this.need?.kind === "raise" && v.need?.kind === "raise") {
        this.need = v.need;
        this.fit = this.raiseFromThrower ? this.throwerRaiseFit(v.need) : null;
      }
    }
  }

  // ---------- the seam ----------

  // The timed throw feeds the engine only at the tap (timedSamples), so while it is
  // pulled and swinging its arm is the client's: sent in the engine's own words
  // (swing.lua's phases), so a watcher's display follows the pull and the swing.
  aimState() {
    const st = this.engine.aimState();
    const stroke =
      (this.ptr?.kind === "timed" ? this.ptr.stroke : null) ||
      this.keyPull?.stroke ||
      this.timedSwing;
    if (stroke && st) {
      st.arm = timedArm(stroke, performance.now() / 1000);
      st.phase = stroke.phase === "swing" ? "swinging" : "winding";
      st.back = stroke.back;
    }
    return st;
  }

  showRemoteAim(state) {
    if (this.phase !== "aim" || this.mayAct()) return;
    try {
      const r = this.engine.showAim(state);
      this.remote = { ...r, at: performance.now() };
    } catch {
      this.remote = null;
    }
  }

  // then: with an applyFrom that went in flight (engine 1.7.0's sliced throws), the
  // answer returned is { inFlight } and `then(answer)` is called with apply's own answer
  // once the throw is computed (src/net/pitch.js goes on from there). Else not called.
  applyRemote(action, trust = null, then = null) {
    if (action instanceof Queued)
      return this.applyRemote(action.a, action.trust, then);
    if (this.phase === "play" || this.phase === "lift" || this.engine.job) {
      this.queue.push(trust ? new Queued(action, trust) : action);
      return;
    }
    const before = this.need;
    // engine 1.5.0's checked apply (src/net/pitch.js passes the sender and the host):
    // an action from a member who may not send it, or a throw the dial cannot make, is
    // refused here with nothing changed. The action goes in as it came, every field
    // kept (a throw's launch.tip). An older engine applies it as before. A throw is
    // computed in slices where the engine has them (Engine.sliced): its playback starts
    // at once from what is computed, and the rest of this goes on when it is complete.
    if (trust && this.engine.has?.("applyFrom")) {
      const r = this.engine.applyFrom(
        { a: action, from: trust.from, ctx: trust.ctx, check: true },
        this.sliceable()
          ? (full) => then?.(this.remoteApplied(action, before, full))
          : null,
      );
      if (r?.inFlight) {
        this.startPlayback(null, false);
        return r;
      }
      return this.remoteApplied(action, before, r);
    }
    return this.remoteApplied(action, before, this.engine.apply(action));
  }

  // The rest of applyRemote once the action is in: `r` is apply's (or applyFrom's) answer.
  remoteApplied(action, before, r) {
    const pending = this.play?.pending ? this.play : null;
    if (r && r.ok === false) {
      // nothing changed: the match as it stood before the throw came
      if (pending) {
        this.dropPending();
        this.enter(this.engine.view());
      }
      return r;
    }
    this.track(action);
    this.remote = null;
    if (r.recording) this.landPlayback(r.recording, false);
    else if (pending) {
      this.dropPending();
      this.showAction(before, action, this.engine.view());
    } else if (
      (action?.type === "togo" || action?.type === "togoCommit") &&
      this.keepAiming()
    )
      return r;
    else this.showAction(before, action, this.engine.view());
    return r;
  }

  // ---------- the blind throw to go (engine 1.5.0) ----------

  // The batons this browser sealed this match, by round and side: { commit, reveal }.
  // Kept in memory beside the match (a pitch's, never in the snapshot): the commitment
  // is sent at the release, the reveal once every person's side has committed.
  forgetBlind() {
    this.blindKept = new Map();
  }

  // A blind baton's release (`frame` held it, no action): sealed with a fresh salt from
  // crypto.getRandomValues, its commitment applied here and sent, its reveal kept.
  sealHeld(held) {
    this.blindKept ??= new Map();
    const r = this.engine.togoSeal(randomSalt());
    if (r?.ok && r.action && r.reveal) {
      this.blindKept.set(`${held.round}:${held.side}`, {
        commit: r.action,
        reveal: r.reveal,
      });
      // kept beyond this page first (a pitch's: Pitch.keepBlind), so a reload between
      // the commitment and its reveal can still reveal
      this.onBlindKept?.(this.blindKept);
      this.emit(r.action);
    }
    this.enter(this.engine.view());
  }

  // On every need of a blind throw to go: a reveal this browser holds goes once every
  // person's side has committed (applied here, as every member applies it, then sent),
  // and a commitment the match no longer holds (the pitch took the other side's in its
  // seq first, and the match was made again from the pitch's log) is applied and sent
  // again. Returns whether it acted.
  blindStep() {
    const n = this.need;
    if (this.mode !== "match" || n?.kind !== "togo" || !n.blind) return false;
    if (!this.blindKept?.size) return false;
    const committed = n.blind.committed || {};
    const thrown = n.thrown || {};
    const all = ["A", "B"].every(
      (s) => thrown[s] || committed[s] || n.throwers?.[s]?.cpu,
    );
    for (const side of ["A", "B"]) {
      const kept = this.blindKept.get(`${n.round}:${side}`);
      if (!kept || thrown[side]) continue;
      const action = !committed[side] ? kept.commit : all ? kept.reveal : null;
      if (!action) continue;
      const r = this.applyOwn(action);
      if (r?.ok === false) continue;
      return true;
    }
    return false;
  }

  // An action this browser makes and applies itself that may compute a throw (a baton
  // to go's reveal, or the last baton in): in slices where it may be (engine 1.7.0), its
  // playback begun from what is computed, and emitted once it is complete. Returns
  // apply's first answer.
  applyOwn(action) {
    const land = (r) => {
      if (r?.ok === false) {
        if (this.play?.pending) {
          this.dropPending();
          this.enter(this.engine.view());
        }
        return;
      }
      if (r.recording) {
        this.landPlayback(r.recording, true);
        this.emit(action);
      } else {
        this.emit(action);
        this.dropPending();
        this.enter(this.engine.view());
      }
    };
    const r = this.engine.apply(action, this.sliceable() ? land : null);
    if (r?.inFlight) {
      this.startPlayback(null, true);
      return r;
    }
    if (r?.ok !== false) land(r);
    return r;
  }

  // The other side's baton to go came in while this browser aims its own (both throw at
  // once, blind): the aim goes on as it was, only the need is the newer one. Nothing of
  // that baton shows until both are in (the engine's view leaves it out).
  keepAiming() {
    if (this.phase !== "aim" || this.need?.kind !== "togo") return false;
    const v = this.engine.view();
    if (v.need?.kind !== "togo" || v.need.side !== this.need.side) return false;
    this.need = v.need;
    this.adoptView(v);
    return true;
  }

  // ---------- watching a raise (src/game/lift.js) ----------

  // Whether a raise is shown being made: in a match that is drawn (not a hidden tab's
  // quiet steps), unless the player skipped this turn's.
  watchLifts() {
    return this.mode === "match" && !this.quiet && !this.liftSkip;
  }

  get reduced() {
    return !!this.reducedMotion?.matches;
  }

  // After an action that did not throw: a raise is watched, one kubb tipped up, then
  // `view` is entered; anything else enters `view` at once.
  showAction(before, action, view, { lead = 0 } = {}) {
    if (
      action?.type === "raise" &&
      before?.kind === "raise" &&
      this.watchLifts()
    ) {
      const clip = actionClip(before, action, { reduced: this.reduced });
      if (clip) {
        const { beat } = liftPace(before.of);
        return this.startLifts([clip], { lead, beat }, view);
      }
    }
    this.enter(view);
  }

  startLifts(clips, { lead = 0, beat }, then, cpu = false) {
    this.liftState = { clips, k: 0, t: 0, lead, beat, then, cpu };
    this.phase = "lift";
    this.raiseDrag = null;
    this.raiseSel = null;
    this.cards?.tick?.(this);
  }

  // One frame of a raise being watched: the lead, then each kubb's beat; a hidden tab
  // ends it at once. Actions waiting behind it hurry it (lift.js tune.catchUp), so a
  // shared pitch never falls behind the browser that raised.
  liftFrame(dt) {
    const L = this.liftState;
    if (!L) return;
    if (this.quiet) return this.finishLifts();
    // actions waiting here, or in a shared pitch's own queue (src/net/pitch.js `backlog`)
    const waiting = this.queue.length + (this.backlog?.() || 0);
    const k = 1 + liftTune.catchUp * waiting;
    let step = dt * k;
    if (L.lead > 0) {
      const used = Math.min(L.lead, step);
      L.lead -= used;
      step -= used;
    }
    L.t += step;
    while (L.t >= L.beat) {
      L.t -= L.beat;
      L.k += 1;
      if (L.k >= L.clips.length) return this.finishLifts();
    }
    this.drawLift(L.clips[L.k], L.lead > 0 ? 0 : L.t / L.beat);
  }

  drawLift(clip, u) {
    if (this.quiet) return;
    const v = this.viewData || {};
    this.fit = clip.need?.camera
      ? null
      : stillFit(this.W, this.H, tune.raiseZoom);
    this.begin();
    this.world(raiseCam(clip.need), {
      surface: v.surface,
      set: v.set,
      items: clip.items(u),
      footprints: clip.footprints,
    });
    this.css();
    this.cards?.tick?.(this);
    this.hud.update({
      aim: null,
      need: this.need,
      watching: false,
      practice: false,
      layout: this.L,
      who: null,
      wide: !!this.wide,
    });
  }

  // The watched raise is over (or skipped): the view after it, and any actions that
  // came in meanwhile.
  finishLifts() {
    const L = this.liftState;
    this.liftState = null;
    if (!L) return;
    this.phase = "idle";
    this.enter(L.then || this.engine.view());
    while (this.queue.length && this.phase !== "play" && this.phase !== "lift")
      this.applyRemote(this.queue.shift());
  }

  // A tap or a key while a raise is watched: to its end, and the rest of this turn's
  // automatic raises at once.
  skipLifts() {
    if (this.phase !== "lift") return false;
    this.liftSkip = true;
    this.finishLifts();
    return true;
  }

  // (A match's snapshot: the seam is for matches.)
  // A snapshot the pitch hands over goes through the engine's strict door: one whose
  // names the game did not make throws a NamesRefused and changes nothing.
  // trail: the match's own trail to carry on with (a kept match, resumeMatch): checked
  // against the restored hash and in place before the view is entered, so a listener
  // that runs on entering (a match that is over records itself) sees the whole match.
  adopt(snapshotText, trail = null) {
    this.engine.restoreChecked(snapshotText);
    this.directNeutral = readDirectNeutral(prefs, this.engine.hash().hash);
    this.mode = "match";
    this.nbSeed = null;
    try {
      const snap = JSON.parse(snapshotText);
      // the frame a restored pitch stands in until its next throw (Session.frameSide)
      this.lastThrower = snap?.side === "B" ? "B" : "A";
      const r = snap?.opts?.raising;
      if (r) this.matchRaising = r === "auto" ? "auto" : "hand";
    } catch {
      // the snapshot was checked by the engine; a raising it does not say is by hand
    }
    this.engine.setControl(this.seat);
    this.applySideView();
    if (trail) {
      if (
        trail.hashes.length &&
        this.engine.hash().hash !== trail.hashes.at(-1)
      )
        throw new Error("the kept match does not end on its own hash");
      this.trail = trail;
    } else {
      // A shared head may have arrived with its score sheet compacted for the wire.
      // The restored engine writes the canonical snapshot for the local trail.
      const start = this.engine.has?.("snapshotTransfer")
        ? this.engine.snapshot()
        : snapshotText;
      this.startTrail(start);
    }
    this.queue.length = 0;
    this.play = null;
    this.enter(this.engine.view());
  }

  emit(action) {
    if (!action) return;
    const snap = this.track(action);
    if (!this.onAction) return;
    const hash =
      this.mode === "match"
        ? (this.trail?.hashes?.at(-1) ?? this.engine.hash().hash)
        : null;
    this.onAction(action, snap, hash);
  }

  // ---------- the trail (what a report replays from) ----------

  startTrail(snapshotText = this.engine.snapshot()) {
    this.trail = {
      kind: "match",
      start: snapshotText,
      actions: [],
      hashes: [],
      before: null,
      now: snapshotText,
    };
  }

  // An action applied to the engine (here or elsewhere). Returns a match's
  // snapshot after it.
  track(action) {
    const t = this.trail;
    if (!t) return null;
    if (t.kind === "practice") {
      t.ops.push(action);
      return null;
    }
    const snap = this.engine.snapshot();
    t.actions.push(action);
    const hash = this.engine.hash().hash;
    t.hashes.push(hash);
    if (action.type === "throw" && this.directNeutral)
      keepDirectNeutral(prefs, hash, this.directNeutral);
    t.before = t.now;
    t.now = snap;
    this.onTracked?.();
    return snap;
  }

  // A kept match against the computer, back (src/game/solo-save.js): its snapshot through
  // the engine's strict door (adopt), and its trail from the match's own start, so the
  // record it sends when it ends is the whole match. Throws when the snapshot is refused
  // or does not end on the kept hash; the caller drops the save then.
  // The match's start table (its first snapshot's opts.start), or null.
  matchStart() {
    const text = this.trail?.start ?? null;
    if (this.startOf?.text === text) return this.startOf.start;
    let start = null;
    try {
      start = JSON.parse(text ?? "null")?.opts?.start ?? null;
    } catch {
      start = null;
    }
    this.startOf = { text, start };
    return start;
  }

  // The stamp an action made now carries (engine 0.18.0, its docs/SESSION.md "Actions"
  // `at`): the sender's UTC clock on the start's basis (clock.js stampOn), or undefined
  // where none can be true (practice, a start with no offset). Every frame passes it, so
  // the throws the engine makes (a person's, the computer's) carry it; the raise, punish
  // and resign actions the page makes carry it themselves. One place: here.
  stamp() {
    if (this.mode !== "match") return undefined;
    return stampOn(this.matchStart()) ?? undefined;
  }

  // ---------- the computer's turn, fast (engine 1.4) ----------

  // How fast the computer's turn goes now: the speed button's 1, 2 or 4 against the
  // computer (solo), else 1. Its think and swing go faster in the engine (frame's
  // `speed`); its playback and its raises here.
  cpuFactor() {
    return this.fastCpu && this.mode === "match" ? this.cpuSpeed : 1;
  }

  stepCpuSpeed() {
    const next = { 1: 2, 2: 4, 4: 1 }[this.cpuSpeed] ?? 1;
    this.cpuSpeed = next;
    prefs.set("cpuSpeed", next);
    return next;
  }

  // Whether the computer's turn is on now (the speed and skip buttons show).
  cpuTurn() {
    if (!this.fastCpu || this.mode !== "match") return false;
    if (this.phase === "aim" || this.phase === "wait") return !!this.need?.cpu;
    if (this.phase === "play") return !!this.play?.cpu;
    if (this.phase === "lift") return !!this.liftState?.cpu;
    return false;
  }

  // Skip the rest of the computer's turn (engine 1.4 cpuPlay): the engine plays it out
  // to the person's next need, and each action it made is kept as if it had been seen.
  // Its throws are computed in slices where the engine has them (engine 1.7.0): the
  // pitch stands still meanwhile (phase "idle") and the turn is entered once complete.
  skipCpu() {
    if (!this.cpuTurn()) return false;
    let r;
    try {
      r = this.engine.cpuPlay(
        { at: this.stamp() },
        this.sliceable() ? (full) => this.cpuPlayed(full) : null,
      );
    } catch {
      return false;
    }
    if (!r || r.ok === false) return false;
    this.play = null;
    this.liftState = null;
    this.queue.length = 0;
    this.stage.clear();
    this.result = null;
    if (r.inFlight) {
      this.phase = "idle";
      return true;
    }
    return this.cpuPlayed(r);
  }

  cpuPlayed(r) {
    if (!r || r.ok === false) {
      this.enter(this.engine.view());
      return false;
    }
    this.trackSteps(r.steps || []);
    this.enter(r.view ?? this.engine.view());
    return true;
  }

  // Whether a throw may be computed in slices now: a page that is drawn. A hidden tab's
  // quiet steps have no frames to give, so they compute it whole (the engine's
  // docs/CLIENTS.md "1.7.0" item 6).
  sliceable() {
    return !this.quiet && !(typeof document !== "undefined" && document.hidden);
  }

  trackSteps(steps) {
    const t = this.trail;
    if (!t || t.kind === "practice" || !steps.length) return;
    for (const st of steps) {
      t.actions.push(st.a);
      t.hashes.push(st.h);
    }
    t.before = t.now;
    t.now = this.engine.snapshot();
    this.onTracked?.();
  }

  // ---------- the person's throw level (engine 1.3 on) ----------

  setThrowLevel(v) {
    const t = saveThrow(prefs, v);
    if (t === this.throwLevel) return t;
    this.throwLevel = t;
    for (const f of this.throwWatch) f(t);
    this.practiceThrowLevel();
    return t;
  }

  // Practice throws on the level from the next throw: practice set up again on it, as
  // a scene picked there is (practiceScene). Changed while a throw plays (MENU,
  // Settings), it is set up once that throw has played out (endPlayback's afterPlay),
  // the throw left to finish.
  practiceThrowLevel() {
    if (this.mode !== "practice") return;
    if (this.phase === "play" && this.play) {
      this.afterPlay = () => this.practiceThrowLevel();
      return;
    }
    if (this.phase !== "aim") return;
    try {
      this.newPractice({
        surface: this.viewData?.surface ?? this.trail?.opts?.surface,
        ...(this.viewData?.scene ? { scene: this.viewData.scene } : {}),
        ...(this.need?.drill ? { drill: true } : {}),
      });
    } catch {
      // kept for the next practice
    }
  }

  onThrowLevel(f) {
    this.throwWatch.add(f);
    return () => this.throwWatch.delete(f);
  }

  // ---------- raising in any order (engine 1.4) ----------

  // The raise need for the kubb picked (raiseKubb), as the engine's own raise need
  // would be with that kubb first: the one the engine names when none is picked.
  raiseNeed() {
    const n = this.need;
    if (n?.kind !== "raise") return n;
    if (this.raiseMemo?.n === n && this.raiseMemo.k === this.raiseKubb)
      return this.raiseMemo.v;
    const v = raiseNeedFor(n, this.raiseKubb);
    this.raiseMemo = { n, k: this.raiseKubb, v };
    return v;
  }

  turnRaiseView() {
    this.raiseFromThrower = !this.raiseFromThrower;
    this.raiseHint = null;
    this.applySideView(this.need, { refetch: false });
    const view = this.engine.view();
    this.adoptView(view);
    this.need = view.need;
    this.fit = this.raiseFromThrower ? this.throwerRaiseFit(view.need) : null;
  }

  resumeMatch(save) {
    this.shownCards.clear();
    this.result = null;
    resetAutoRaise(this.autoRaise);
    this.adopt(save.snap, {
      kind: "match",
      start: save.start,
      actions: [...save.actions],
      hashes: [...save.hashes],
      before: null,
      now: save.snap,
      recorded: false,
    });
  }

  mayAct(need = this.need) {
    if (!need) return false;
    if (this.mode === "practice") return true;
    if (this.seat.mayAct) return !!this.seat.mayAct(need);
    return !!need.local && !need.cpu;
  }

  // ---------- states ----------

  // The view on screen and its pitch, which is fixed for the match (engine
  // 1.10.0): the engine fetches it once when a match, practice, restore or replay
  // is installed.
  adoptView(view) {
    this.viewData = view;
    this.pitch = this.engine?.ground?.();
  }

  // Park can be implicit in a ground descriptor. Match it to the scene in
  // the same committed view, including when a menu previews another scene.
  pitchForScene(id) {
    return (this.pitch?.scene ?? this.viewData?.scene) === id
      ? this.pitch
      : undefined;
  }

  // Take the engine's view and go where its need says.
  enter(view) {
    // the side view for this need (applySideView: a throw aimed for the other side is
    // seen from the thrower's); a change re-reads the view in the new frame
    if (this.applySideView(view?.need, { refetch: false }))
      view = this.engine.view();
    this.liftState = null;
    this.adoptView(view);
    this.need = view.need;
    this.items = view.items || [];
    this.out = {
      aim: view.aim,
      camera: view.camera,
      dial: view.dial,
    };
    this.remote = null;
    this.dialArm = null;
    this.dialNext = null;
    this.cancelSwipe();
    const n = this.need;
    const neutral = this.directNeutral;
    if (neutral) {
      const sameTurn =
        n.kind === "throw" &&
        n.side === neutral.side &&
        n.turn === neutral.turn;
      if (sameTurn && this.mayAct()) {
        if (neutral.spin != null && view.aim?.controls?.spin)
          this.aimResult(this.engine.setSpin(neutral.spin));
        if (neutral.marker)
          this.aimResult(
            this.engine.setTarget(
              neutral.marker.x,
              neutral.marker.y,
              !!neutral.marker.on,
            ),
          );
        if (neutral.autoStance) this.aimResult(this.engine.setStance());
      }
      if (!sameTurn || this.mayAct()) this.directNeutral = null;
    }
    if (n.kind !== "raise") this.liftSkip = false;
    // the last throw set up: the pitch's frame between throws (pitchFrame)
    if (n.kind === "throw" && n.side) this.lastThrower = n.side;
    // the throw to go (engine 1.4): this browser's baton is aimed as a throw; with
    // none of its own to throw it waits for the others' (nothing of a baton already
    // thrown is shown until both are in)
    const togo = n.kind === "togo";
    const aimTogo = togo && !!n.side && this.mayAct();
    // where its aim camera puts the far baseline (frame y), so a tall canvas fits
    // that line at layout.js anchorAt whoever throws from where (worldFit)
    if (n.kind === "throw" || aimTogo) this.farFrameY = farFrameOf(view.camera);
    if (n.kind !== "raise") {
      this.raiseKubb = null;
      this.raiseFromThrower = false;
    }
    if (n.kind === "throw" || aimTogo) {
      this.phase = "aim";
      this.nudge.aimBegan();
      this.zenPause = this.zenPauseFor(n);
      if (this.mode === "match" && this.mayAct() && !togo)
        this.engine.setLevel(this.level);
    } else if (togo) {
      this.phase = "wait";
    } else if (n.kind === "raise") {
      this.phase = "raise";
      this.raiseSel = null;
      this.raiseDrag = null;
      this.raiseHint = null;
      // the kubb picked stays picked while it still lies (another was raised first)
      if (!n.lying?.some((e) => e.id === this.raiseKubb)) this.raiseKubb = null;
      if (this.mode === "match" && !this.mayAct()) this.phase = "wait";
    }
    // the raise screen labels the canvas with its ends (describeRaise)
    if (n.kind !== "raise" && this.canvas?.dataset.raiseLabel) {
      delete this.canvas.dataset.raiseLabel;
      this.canvas.setAttribute("aria-label", "The pitch");
    }
    if (n.kind === "punish") {
      this.phase = "punish";
      this.punishAt = { ...n.cursor };
      this.punishCheck = this.engine.checkPunish(
        n.cursor.x,
        n.cursor.y,
        n.frame === "A" || n.frame === "B" ? n.frame : undefined,
      );
      if (this.mode === "match" && !this.mayAct()) this.phase = "wait";
    } else if (n.kind === "over") {
      this.phase = "over";
    }
    this.cards?.tick?.(this);
    this.showCard();
    this.onNeed?.(n, this);
    // a blind throw to go's reveal (or a commitment to send again): once what is
    // running now is done (a shared pitch checks each action's hash right after it is
    // applied), so what it sends follows on from it
    if (togo && n.blind && this.blindKept?.size)
      Promise.resolve().then(() => {
        if (this.need === n && this.phase !== "play") this.blindStep();
      });
  }

  // Watching at a calm pace: how long the computer stands before this throw.
  // A person looks, steps up and settles; longer when the turn changes hands
  // (the walk to the other baseline) and when the kubbs are in and the batons
  // come out. Nothing here touches the match: only when the throw is shown.
  zenPauseFor(n) {
    const z = this.zen;
    if (!z || !n.cpu) return 0;
    const proj = n.setup?.projectile ?? null;
    const last = this.zenLast;
    this.zenLast = { side: n.side, proj };
    const between = (a) => a[0] + Math.random() * (a[1] - a[0]);
    let t = between(z.before);
    if (!last || last.side !== n.side) t += between(z.turn);
    else if (last.proj !== proj) t += between(z.change);
    return t;
  }

  // The engine's cards (hand-off, pass, settle), each shown once.
  showCard() {
    const n = this.need;
    if (!n || !this.cards || this.noCards) return;
    // the throw to go has no engine card: this browser's own baton gets one
    if (n.kind === "togo" && n.side && this.phase === "aim") {
      const key = `togo:${n.round}:${n.side}`;
      if (this.shownCards.has(key) || !this.cards.togoCard) return;
      this.shownCards.add(key);
      this.cards.togoCard(n, this);
      return;
    }
    if (!n.card) return;
    const key = `${n.turn}:${n.throws}:${n.kind}:${n.card.kind}`;
    if (this.shownCards.has(key)) return;
    this.shownCards.add(key);
    this.cards.engineCard(n.card, n, this);
  }

  // ---------- the loop ----------

  get running() {
    return this.loop.running;
  }

  get hiddenTimer() {
    return this.loop.hiddenTimer;
  }

  start() {
    this.loop.start();
  }

  stop() {
    this.loop.stop();
  }

  // The engine's sliced job, if one is in flight, run to its end now (Engine.finish).
  finishJob() {
    try {
      this.engine?.finish?.();
    } catch (err) {
      this.onError?.(err);
    }
  }

  destroy() {
    this.finishJob();
    this.loop.destroy();
    this.endNeighbours();
    for (const [el, ev, fn, o] of this.listeners)
      el.removeEventListener(ev, fn, o);
    this.listeners = [];
  }

  tick(dt, now) {
    // a kept match reopened with its resignation against the computer waiting ends now
    if (
      this.need?.resignPending &&
      !this.resigning &&
      this.resignationWaits()
    ) {
      this.endResignation();
      return;
    }
    // a throw in flight (engine 1.7.0's sliced throws): its next slice first, so what is
    // drawn below has the most computed; a hidden tab's quiet step finishes it
    if (this.engine.job) {
      if (this.quiet) this.engine.finish();
      else this.engine.advance();
    }
    if (!this.quiet) this.resizeIfNeeded();
    this.sceneryTick(this.frozen ? 0 : dt);
    if (!this.quiet && this.observing) {
      // real time: a paused or sped-up replay's camera moves as the viewer does
      this.freeCam.k = viewFit(this.view).k;
      this.freeCam.tick(dt);
    }
    dt = this.frozen ? 0 : dt * this.timeScale;
    if (this.phase !== "play") this.stage.tick(dt);
    // (while a job not shown here is in flight, a pitch's rebuild, the aim would need
    // the match whole: the pitch stands still until it completes)
    if (this.phase === "aim" && !this.engine.job) this.aimFrame(dt, now);
    else if (this.phase === "play")
      this.playFrame(dt * (this.play?.cpu ? this.cpuFactor() : 1), now);
    else if (this.phase === "lift")
      this.liftFrame(dt * (this.liftState?.cpu ? this.cpuFactor() : 1));
    else this.drawStill();
    this.autoRaiseTick(dt);
    if (this.result) this.result.age += dt;
    this.driver?.(dt);
  }

  // ---------- aiming ----------

  aimFrame(dt, now) {
    const may = this.mayAct();
    const input = { dt };
    // the computer's think and swing at 2x or 4x (solo: the speed button)
    const fast = this.need?.cpu ? this.cpuFactor() : 1;
    if (fast > 1) input.speed = fast;
    if (this.zenPause > 0) {
      // a hidden tab keeps the match's pace for the data, not the watcher's
      if (this.quiet || !this.zen) this.zenPause = 0;
      else this.zenPause -= dt;
    }
    // the pause holds the engine still: a zero dt would not (the session
    // reads it as a sixtieth), so the aim as it stands is drawn again
    const paused = this.zenPause > 0 || this.frozen;
    if (this.modal || !may || paused) this.cancelSwipe();
    if (!this.modal && may && !paused) {
      if (this.touchSamples.length) input.touch = this.touchSamples.splice(0);
      if (this.ptr?.kind === "dial") input.arm = this.dialArm;
      this.applySlide();
      this.applyStand();
      input.plan = this.planWanted();
      const m = this.keyAxes("ArrowLeft", "ArrowRight", "ArrowDown", "ArrowUp");
      const w = this.keyAxes("KeyA", "KeyD", "KeyS", "KeyW");
      if (m.dx || m.dy) input.move = m;
      if (w.dx || w.dy) input.walk = w;
      if (this.ptr?.kind === "direct" || this.directPending) {
        input.plan = false;
        // The press owns its target and plan until lift or cancellation.
        delete input.move;
        delete input.walk;
      }
    }
    // While the dial is held, the engine is fed once per pointer sample
    // (with the time since the last), not once per display frame: a pointer
    // that reports at half the frame rate (a busy page, a 120 Hz screen)
    // would otherwise read as a stop-start, shaky swing. A pointer held still
    // sends nothing, so after `holdFeed` the same arm is fed again: the stop.
    let out;
    let fed = false; // the engine was fed with no arm: a press's end is judged
    // the aim as it stood before this frame, for the release's own cast (onRelease):
    // on a dial or swipe frame, and on the frame after the finger lifted from the clock
    // or the meter (nudgeEnd), which is the one that throws
    if (this.directPending) {
      const { stroke, plan } = this.directPending;
      this.directPending = null;
      const { controls, marker, thrower } = stroke.aim;
      if (plan.heading) {
        const target = directTarget(stroke, plan.heading);
        if (!thrower.set)
          this.aimResult(this.engine.setStance(thrower.x, thrower.y));
        this.aimResult(this.engine.setTarget(target.x, target.y, false));
      }
      if (plan.stop !== controls.arc.value || plan.stop < 1)
        this.aimResult(this.engine.setArc(plan.stop));
      if (
        plan.heading ||
        (controls.spin && plan.spin !== controls.spin.value)
      ) {
        this.directNeutral = {
          side: this.need.side,
          turn: this.need.turn,
          spin: controls.spin?.value,
          marker: plan.heading ? marker : null,
          autoStance: plan.heading && !thrower.set,
        };
      }
      if (controls.spin) {
        if (plan.spin !== controls.spin.value)
          this.aimResult(this.engine.setSpin(plan.spin));
      } else if (controls.tilt && plan.tilt !== controls.tilt.value) {
        this.aimResult(this.engine.setTilt(plan.tilt));
      }
      input.touch = directSamples(stroke, plan);
    }
    const pre =
      this.onRelease &&
      may &&
      !paused &&
      (input.arm != null || input.touch || this.directPending || this.nudgeEnd)
        ? this.engine.aimState()
        : null;
    if (paused) out = { ...this.out, event: undefined };
    else if (this.modal && may) out = this.out;
    else if (input.arm != null) {
      this.dialAcc += dt;
      if (this.dialFresh || this.dialAcc >= tune.holdFeed) {
        out = this.engine.frame(
          { ...input, dt: this.dialAcc, at: this.stamp() },
          this.releaseSliced(),
        );
        this.dialAcc = 0;
        this.dialFresh = false;
        // a stroke's press was fed at 0: now where the finger is
        if (this.dialNext != null) {
          this.dialArm = this.dialNext;
          this.dialNext = null;
          this.dialFresh = true;
        }
      } else out = { ...this.out, event: undefined };
    } else {
      this.dialAcc = 0;
      out = this.engine.frame(
        { ...input, at: this.stamp() },
        this.releaseSliced(),
      );
      fed = true;
    }
    if (out.event === "release" && out.held && !out.action) {
      // a blind throw to go (engine 1.5.0): the baton is held until it is sealed
      if (may && (this.nudgeEnd || this.ptr?.kind === "dial"))
        this.nudgeThrown();
      if (may) this.onRelease?.(pre);
      this.sealHeld(out.held);
      return;
    }
    if (out.event === "release" && out.action) {
      if (may && (this.nudgeEnd || this.ptr?.kind === "dial"))
        this.nudgeThrown();
      if (may) this.onRelease?.(pre);
      // engine 1.7.0's sliced throw: the release came back with its action and no
      // recording; the playback starts now from what is computed, and the action is
      // emitted (tracked, hashed, sent) once the throw is complete (releaseLanded)
      if (out.inFlight) {
        this.startPlayback(null, may, out);
        return;
      }
      this.emit(out.action);
      // a baton to go with the other side's still to come: nothing plays yet
      if (out.recording) this.startPlayback(out.recording, may, out);
      else this.enter(this.engine.view());
      return;
    }
    if (this.nudgeEnd && fed) {
      // a press on the meter ended with no throw: a fumble
      this.nudgeEnd = false;
      this.nudge.pressEnded(false);
    }
    if (!out.event) this.out = out;
    else this.out = { ...this.out, ...out };
    if (out.dial && out.dial.phase !== "idle") this.aimInput();

    if (!may && this.remoteFeed) {
      const s = this.remoteFeed();
      if (s) this.showRemoteAim(s);
    }
    let aim = out.aim,
      camera = out.camera,
      dial = out.dial;
    const remote =
      this.remote && now - this.remote.at < tune.remoteAimFresh * 1000
        ? this.remote
        : null;
    if (!may && remote) {
      aim = remote.aim || aim;
      camera = remote.camera || camera;
      dial = remote.dial || dial;
    }
    this.drawAim(aim, camera, dial, may, dt);
  }

  // A release's `done` for Engine.frame where the throw may be computed in slices
  // (sliceable), else null (computed whole at the release, as before). The throw to go's
  // batons are never sliced: each is one baton at the king, cheap whole, and a blind one
  // is sealed at its release (sealHeld).
  releaseSliced() {
    if (!this.sliceable()) return null;
    return (full) => this.releaseLanded(full);
  }

  // A sliced release complete: `full` is the release's own answer (its recording, need,
  // aim, camera), as frame gave it unsliced. The playback takes the recording, then the
  // action is emitted as the release did before.
  releaseLanded(full) {
    const p = this.play?.pending ? this.play : null;
    if (p && full?.recording) this.fillPlayback(full.recording);
    else if (p) {
      // a baton to go with the other side's still to come: nothing plays yet
      this.dropPending();
      this.emit(full?.action);
      this.enter(this.engine.view());
      return;
    }
    this.emit(full?.action);
  }

  // STAND (src/game/stand-pad.js): pressed, dragged, let go at (fx, fy) on
  // its picture of the line, or cancelled. The place is kept and aimFrame
  // sends it once a frame (applyStand) as the engine's setStance, the same
  // call a drag of the thrower on the pitch makes. The ground the picture
  // shows is fixed at the press, so it never shifts under the finger.
  // Returns false when the press is not taken.
  // The player has started to aim (a press on the pitch, the meter or a tray plate,
  // a slider, STAND or an aim key): the last throw's verdict goes at once, so it never
  // stands over what is aimed at (docs/SYSTEM.md "The verdict").
  aimInput() {
    if (this.phase === "aim" && this.result && this.mayAct())
      this.result.age = Math.max(this.result.age, tune.flagFor);
  }

  standAt(fx, fy, phase) {
    this.aimInput();
    if (phase === "down") {
      this.cancelDirect();
      if (this.phase !== "aim" || !this.mayAct() || this.modal) return false;
      this.sound?.unlock();
      this.nudge.input();
      this.standDrag = { span: standSpan(this.out?.aim), fx, fy, dirty: true };
      return true;
    }
    const d = this.standDrag;
    if (!d) return false;
    if (phase === "cancel") {
      this.standDrag = null;
      return true;
    }
    d.fx = fx;
    d.fy = fy;
    d.dirty = true;
    if (phase === "up") {
      this.applyStand();
      this.standDrag = null;
      this.standPeekUntil = performance.now() + tune.standPeek * 1000;
    }
    return true;
  }

  applyStand() {
    const d = this.standDrag;
    if (!d || !d.dirty) return;
    d.dirty = false;
    if (this.phase !== "aim" || !this.mayAct()) return;
    const g = groundAt(d.span, d.fx, d.fy);
    this.aimResult(this.engine.setStance(g.x, g.y));
  }

  // STAND's arrow keys: a step along the line (dx) or up and back (dy), m.
  standStep(dx, dy) {
    this.cancelDirect();
    this.aimInput();
    if (this.phase !== "aim" || !this.mayAct() || this.modal) return;
    this.nudge.input();
    const t = this.out?.aim?.thrower;
    if (!t) return;
    this.aimResult(this.engine.setStance(t.x + dx, t.y + dy));
    this.standPeekUntil = performance.now() + tune.standPeek * 1000;
  }

  keyAxes(left, right, down, up) {
    const k = this.keys;
    const dx = (k.has(right) ? 1 : 0) - (k.has(left) ? 1 : 0);
    const dy = (k.has(up) ? 1 : 0) - (k.has(down) ? 1 : 0);
    return dx || dy ? { dx: dx * tune.keyMove, dy: dy * tune.keyMove } : ZERO;
  }

  // A step of ARC or TILT/SPIN (R/F, Q/E, PageUp/PageDown on a slider), or with
  // `fine` a tick (an arrow key on a slider) where the engine has ticks (0.9 on,
  // `aim.controls`); an older engine steps.
  planStep(what, step, fine = false) {
    this.cancelDirect();
    this.aimInput();
    if (this.phase !== "aim" || !this.mayAct()) return;
    this.nudge.input();
    const aim = this.out?.aim;
    const kubb = aim?.projectile === "kubb";
    const c = fine ? controlOf(aim?.controls, what, kubb) : null;
    const r = c
      ? this.setControl(what, kubb, (c.value ?? c.default) + step * c.tick)
      : what === "arc"
        ? this.engine.stepArc(step)
        : this.engine.stepSide(step);
    if (r && r.aim) this.out = { ...this.out, aim: r.aim, camera: r.camera };
  }

  // A value for ARC, TILT or SPIN, any in range (engine 0.9 on; it clamps).
  setControl(what, kubb, v) {
    if (what === "arc") return this.engine.setArc(v);
    return kubb ? this.engine.setSpin(v) : this.engine.setTilt(v);
  }

  // Is the side view (the engine's plan view) wanted this frame?
  planWanted(now = performance.now()) {
    return (
      this.planHeld ||
      this.planOpen ||
      !!this.slide ||
      now < this.slidePeekUntil
    );
  }

  // A throw begins (a press on the meter, its finger track or throw zone):
  // the side view goes at once, an open plate's and the half second after a
  // slider's. The engine takes no swing while the plan view is wanted
  // (session/throw aimFrame), so a throw started right after a slider was
  // let go would lose its backswing otherwise. (A press outside the tray has
  // already closed an open plate: tray.js.)
  planOff() {
    if (this.planOpen) this.hud.tray.setOpen(null);
    this.planOpen = false;
    this.slidePeekUntil = 0;
  }

  // A plate opened or closed in the tray (key: "arc", "side", "stand" or
  // null): ARC open is the side view, until it closes.
  plateOpened(key) {
    if (key) this.cancelDirect();
    this.aimInput();
    this.sound?.unlock();
    this.nudge.input();
    this.planOpen = key === "arc";
  }

  // The header's height as the page draws it (hud.js): the minimap stands
  // under it (layout.js minimapBox), so a new height lays the screen out again.
  setRailH(h) {
    if (!(h > 0) || h === this.railH) return;
    this.railH = h;
    if (this.W) this.resize();
  }

  // A plan slider (src/game/plan-sliders.js): pressed, dragged, let go at f
  // on its track, or cancelled (hidden while held). Nothing reaches the engine here: aimFrame applies the
  // latest place once a frame (applySlide), so a fast drag costs one engine
  // call a frame at most. Returns false when the press is not taken.
  planSlide(what, f, phase) {
    this.aimInput();
    if (phase === "down") {
      this.cancelDirect();
      if (this.phase !== "aim" || !this.mayAct() || this.modal) return false;
      this.sound?.unlock();
      this.nudge.input();
      this.slide = { what, f, dirty: true };
      this.slideLast = what;
      return true;
    }
    if (!this.slide || this.slide.what !== what) return false;
    if (phase === "cancel") {
      // the slider went away under the finger (MENU, a throw): the plan
      // stays where the last frame left it, and no peek
      this.slide = null;
      return true;
    }
    this.slide.f = f;
    this.slide.dirty = true;
    if (phase === "up") {
      this.applySlide();
      this.slide = null;
      this.slidePeekUntil = performance.now() + tune.slidePeek * 1000;
    }
    return true;
  }

  // The held slider's place, to the engine. Engine 0.9 on gives each control's
  // range (`aim.controls`) and takes any value in it: setArc, setTilt, setSpin.
  // Before 0.9, ARC is setArc's release, a continuous value; TILT and SPIN have
  // only steps (stepSide), so the nearest detent is reached by the steps between
  // it and the plan's own.
  applySlide() {
    const sl = this.slide;
    if (!sl || !sl.dirty) return;
    sl.dirty = false;
    if (this.phase !== "aim" || !this.mayAct()) return;
    const aim = this.out?.aim;
    const kubb = aim?.projectile === "kubb";
    const c = controlOf(aim?.controls, sl.what, kubb);
    let r = null;
    if (c) r = this.setControl(sl.what, kubb, valueAt(c, sl.f));
    else if (sl.what === "arc") r = this.engine.setArc(releaseAt(sl.f));
    else {
      const d = sideStepAt(sl.f, kubb) - sideStepOf(aim?.plan, kubb);
      if (d) r = this.engine.stepSide(d);
    }
    if (r && r.aim) this.out = { ...this.out, aim: r.aim, camera: r.camera };
  }

  // ---------- playback ----------

  // rec null: a throw in flight (engine 1.7.0's sliced throws), drawn from what is
  // computed (shownAt) until its recording comes (fillPlayback): no knocks, bursts or
  // length yet.
  startPlayback(rec, local, out = null) {
    this.liftState = null;
    const pending = !rec;
    rec ??= { timeline: {}, duration: Infinity };
    const tl = rec.timeline || {};
    const pid = rec.projectile && rec.projectile.id;
    const aim = this.out?.aim;
    this.play = {
      rec,
      pending,
      local,
      // the computer's throw (solo: played at the speed button's pace)
      cpu: !local && !!this.need?.cpu,
      // a drive (engine 0.16, ARC under its knee): its SHORT verdict is coached
      drive: !!local && isDrive(aim?.plan, aim?.controls?.arc),
      t: 0,
      done: false,
      hold: 0,
      // the throw's sounds in the scene's voices (src/game/sound.js cuesOf)
      knocks: cuesOf(tl, pid, this.viewData?.scene),
      ki: 0,
      bursts: (tl.bursts || []).map((b) => ({ ...b, realAt: null })),
      slow: false,
      last: null,
      // reduced motion: the end camera held for the whole throw (held-end.js)
      heldEnd: null,
    };
    this.stage.watch(rec);
    this.phase = "play";
    this.planOff();
    this.slide = null;
    this.standDrag = null;
    this.dialArm = null;
    this.dialNext = null;
    if (["dial", "swipe", "direct", "timed"].includes(this.ptr?.kind))
      this.ptr = null;
    this.timedSwing = null;
    this.touchSamples.length = 0;
    this.result = null;
  }

  // The recording of the throw in flight, now it is complete: its knocks, bursts and
  // length from it, as startPlayback takes them. A knock whose time is already shown
  // sounds now, once; a burst whose start is past starts now (playFrame).
  fillPlayback(rec) {
    const p = this.play;
    if (!p?.pending) return false;
    const tl = rec.timeline || {};
    const pid = rec.projectile && rec.projectile.id;
    p.rec = rec;
    p.pending = false;
    p.knocks = cuesOf(tl, pid, this.viewData?.scene);
    p.ki = 0;
    while (p.ki < p.knocks.length && p.knocks[p.ki].t < p.t) p.ki += 1;
    if (p.ki > 0 && !this.quiet && !p.skipped) {
      this.sound?.cue(p.knocks[p.ki - 1], this.viewData?.scene);
      this.ownKnockAt = performance.now();
    }
    p.bursts = (tl.bursts || []).map((b) => ({ ...b, realAt: null }));
    this.stage.watch(rec);
    if (p.skipWanted) this.skip();
    return true;
  }

  // A recording for the playback: the throw in flight's, or a new playback.
  landPlayback(rec, local) {
    if (!this.fillPlayback(rec)) this.startPlayback(rec, local);
  }

  // The throw in flight turned out to have nothing to play (a refused action, a baton
  // to go waiting for the other's): no playback.
  dropPending() {
    if (!this.play?.pending) return;
    this.play = null;
    this.phase = "idle";
  }

  // The playback at its time, as it is drawn: the engine's showAt, but for reduced
  // motion, which holds the other side's end camera at its first frame's for the whole
  // throw (engine 1.4.1 turns it toward the projectile; held-end.js).
  shownAt(p) {
    const r = holdEnd(this.engine.showAt(p.t), p.heldEnd, {
      reduced: this.reduced,
      first: () => this.engine.showAt(0)?.camera,
    });
    p.heldEnd = r.held;
    return r.shown;
  }

  // A watcher (an observer, a member with no side) with others' actions waiting behind
  // the one playing plays it skipped, until it is within one throw of live, then at
  // full length again: players SKIP and move on, and a watcher who played every throw
  // through fell turns behind (QA, 2026-11-22). Players are never hurried.
  catchingUp() {
    if (this.mode !== "match" || this.localSide || this.seat?.sides?.length)
      return false;
    return (this.backlogOf?.() ?? 0) + this.queue.length > 0;
  }

  skip() {
    let p = this.play;
    if (!p) return;
    // a throw in flight has no length until it is computed: skipped once its recording
    // comes, still in slices (fillPlayback); a hidden tab's quiet step finishes it now
    if (p.pending) {
      if (!this.quiet && this.engine.job) {
        p.skipWanted = true;
        return;
      }
      this.engine.finish();
    }
    p = this.play;
    if (!p || p.pending) return;
    p.t = p.rec.duration;
    p.knocks.length = 0;
    for (const b of p.bursts) b.realAt = -1;
    p.skipped = true;
    this.stage.clear();
  }

  playFrame(dt, now) {
    let p = this.play;
    // a throw in flight whose job is gone (the session was replaced under it): nothing
    // will complete it
    if (p.pending && !this.engine.job) {
      this.dropPending();
      return this.enter(this.engine.view());
    }
    if (this.quiet && !p.skipped) this.skip();
    else if (!p.skipped && !p.local && this.catchingUp()) this.skip();
    p = this.play;
    if (!p) return;
    if (!p.done) {
      const s = this.shownAt(p);
      // in flight with nothing computed to draw yet: the pitch as it stood
      if (s.pending) {
        if (p.last && !this.quiet) this.drawPlay(p.last, now);
        else if (!this.quiet) this.drawStill();
        return;
      }
      p.last = s;
      if (!this.quiet) this.stage.observe(s.items, p.t);
      p.slow = s.speed < 0.99;
      // the knocks: one each, at each piece's first touch (and, where the scene
      // has one, the floor's sound at each strike on the ground)
      while (p.ki < p.knocks.length && p.knocks[p.ki].t <= p.t) {
        this.sound?.cue(p.knocks[p.ki++], this.viewData?.scene);
        this.ownKnockAt = performance.now();
      }
      for (const b of p.bursts) {
        if (b.realAt === null && p.t >= b.start) {
          b.realAt = now;
          if (b.kind === "king") this.sound?.king(this.viewData?.scene);
        }
      }
      if (s.done) {
        p.done = true;
        const r = p.rec.result || {};
        // the throw to go's: who goes first, or throw again, and how near each was
        const tg = r.togo ? togoWords(r, this.need?.teams) : null;
        this.result = {
          flag: tg ? tg.flag : flagFor(r),
          verdicts: r.togo
            ? (r[this._localSide]?.verdicts ?? null)
            : p.local
              ? r.verdicts
              : null,
          restText: tg ? tg.rest : r.restText,
          directInkast:
            this.meter === "direct" &&
            this.mode === "practice" &&
            r.restX != null
              ? {
                  first: { x: r.landX, y: r.landY },
                  rest: { x: r.restX, y: r.restY },
                }
              : null,
          age: 0,
        };
        if (p.local) {
          this.coachSlow = slowVerdict(r.verdicts);
          this.coachShort = shortDrive(r.verdicts, p.drive);
        }
      } else {
        p.t += dt * (s.speed || 1);
        // a throw in flight: the picture never runs ahead of what is computed; past it
        // the newest computed frame holds (showAt's `held`) until more is
        if (s.provisional && Number.isFinite(s.computed))
          p.t = Math.min(p.t, s.computed);
      }
    } else {
      p.hold += dt;
      p.slow = false;
      this.stage.tick(dt);
      const burstsLive = p.bursts.some(
        (b) => b.realAt > 0 && (now - b.realAt) / 1000 < burstLength(b.kind),
      );
      // the calm rest is for a watcher: a hidden tab keeps the match's
      const rest = (!this.quiet && this.zen?.holdAfter) || tune.holdAfter;
      if (p.hold >= rest && !burstsLive) return this.endPlayback();
    }
    const s = p.last;
    if (s && !this.quiet) this.drawPlay(s, now);
  }

  endPlayback() {
    const p = this.play;
    this.play = null;
    this.phase = "idle";
    const v = this.engine.view();
    // the kubbs the engine raised itself before the next throw (Raising: Automatic, the
    // computer's own raises, watching the computer) are watched being raised
    const clips = this.settledLifts(p, v);
    if (clips.length) {
      this.startLifts(clips, liftPace(clips.length), v, !!p?.cpu);
      return;
    }
    this.enter(v);
    // actions that came in while the throw played
    while (this.queue.length && this.phase !== "play") {
      this.applyRemote(this.queue.shift());
    }
    // a practice press made while the throw played (whilePlaying)
    const after = this.afterPlay;
    this.afterPlay = null;
    if (after && this.phase === "aim") after();
  }

  // The engine's own raises between the throw just played and the next, as clips, from
  // the engine's `setup.settled` (lift.js settledClips); the page never works them out
  // by turning the pitch itself. Since engine 0.17.0 each entry carries its own
  // surroundings (`others`, `king`), drawn as given; `around` (the view's items where
  // they are in the list's frame, else the king alone) is for an entry without them.
  settledLifts(p, v) {
    const n = v?.need;
    if (!p || n?.kind !== "throw" || !this.watchLifts()) return [];
    const st = n.setup?.settled;
    if (!st?.list?.length) return [];
    const items = v.items || [];
    const world = !!this.wide && st.list.every((e) => e.frame === "world");
    // the stakes stand alike in either frame (lift.js); the king on the centre likewise
    const around = world
      ? items
      : items.filter((it) => it.id === "king" || it.kind === "stake");
    return settledClips(st, {
      around,
      reduced: this.reduced,
      heightAt: (frame, x, y) =>
        terrainView(this.pitch, frame)?.height(x, y) ?? 0,
    });
  }

  // ---------- raise and punishment ----------

  raiseAt(x, y) {
    const n = this.raiseNeed();
    let best = null,
      bd = 0.45;
    (n.ends || []).forEach((e, i) => {
      const d = Math.hypot(e.pose.x - x, e.pose.y - y);
      if (d < bd) {
        bd = d;
        best = i;
      }
    });
    return best;
  }

  // The lying kubb as drawn on the raise screen (CSS px), or null.
  raiseShape() {
    const n = this.raiseNeed();
    if (!n || n.kind !== "raise") return null;
    return raiseGeometry(this.view, raiseCam(n), n, this.shownTerrain());
  }

  // Engine 1.4 (raise in any order): the lying kubb, other than the one picked, drawn
  // under (x, y), or null. Its id becomes the one picked (raiseKubb).
  otherLyingAt(x, y) {
    const n = this.raiseNeed();
    if (n?.kind !== "raise" || !Array.isArray(n.lying)) return null;
    const cam = raiseCam(n);
    for (const e of n.lying) {
      if (!e?.id || e.id === (this.raiseKubb ?? n.kubb)) continue;
      const g = raiseGeometry(
        this.view,
        cam,
        raiseNeedFor(n, e.id),
        this.shownTerrain(),
      );
      if (onKubb(g, x, y)) return e.id;
    }
    return null;
  }

  // Which end a tap at (x, y) means: a number's own circle, the drawn kubb (the end
  // nearer the tap), a number within reach, a finger's width round the kubb
  // (raise-touch.js pickEnd, the order engine 1.4.1's close raise camera wants), or near
  // an end's footprint on the ground. null for a tap on none of them.
  raisePick(x, y) {
    const i = pickEnd(this.raiseShape(), this.endPoints(), x, y);
    if (i != null) return i;
    const p = this.ground(x, y, raiseCam(this.raiseNeed()));
    return p ? this.raiseAt(p.x, p.y) : null;
  }

  // A tap or a drag let go on end i: stand it there, or, when the rules
  // refuse that end, light the one they allow for a moment and send nothing.
  raiseTap(i) {
    const pick = allowedEnd(this.raiseNeed(), i);
    if (pick.ok) return this.raise(pick.i);
    if (pick.i != null)
      this.raiseHint = {
        i: pick.i,
        until: performance.now() + raiseTune.hintMs,
      };
    return null;
  }

  // A drag that started on the kubb: tip it up toward the end the finger
  // moves to (never toward a refused end: that lights the allowed one).
  raiseDragTo(p) {
    const g = p.raiseShape;
    const d = dragOf(g, p.x0, p.y0, p.x, p.y);
    const n = this.raiseNeed();
    if (n.ends[d.i]?.ok === false) {
      this.raiseDrag = null;
      this.raiseSel = null;
      const pick = allowedEnd(n, d.i);
      if (pick.i != null)
        this.raiseHint = {
          i: pick.i,
          until: performance.now() + raiseTune.hintMs,
        };
      return;
    }
    this.raiseDrag = d;
    // past half way the footprint it will stand on is lit
    this.raiseSel = d.t >= raiseTune.stand ? d.i : null;
  }

  // Stand the kubb on end i (an index into need.ends), or the engine's own
  // choice with null.
  raise(i, { watch = false, lead = 0 } = {}) {
    const before = this.need;
    const n = this.raiseNeed();
    if (this.phase !== "raise") return;
    let action;
    // AUTO on engine 1.4: the kubb picked, on the engine's choice of end (an
    // unnamed raise would stand the engine's first lying kubb instead)
    if (i == null)
      action =
        Array.isArray(n.lying) && n.kubb != null
          ? { type: "raise", kubb: n.kubb }
          : { type: "raise" };
    else {
      const end = n.ends[i];
      if (!end || end.ok === false) return;
      if (Array.isArray(n.lying)) {
        // engine 1.4: the kubb picked and its end, by name (any order)
        action = { type: "raise", kubb: n.kubb, which: end.which };
      } else {
        const ci = (n.choices || []).findIndex((c) => c.which === end.which);
        action = { type: "raise", choice: ci >= 0 ? ci + 1 : undefined };
      }
    }
    const at = this.stamp();
    if (at) action.at = at;
    const r = this.engine.apply(action);
    if (r.ok === false) {
      // a team-mate raised that kubb first (a pitch): the raise as it now stands
      if (r.why === "not lying" || r.why === "not raising") {
        this.raiseKubb = null;
        this.enter(this.engine.view());
      }
      return r;
    }
    this.raiseKubb = null;
    this.emit(action);
    // an automatic raise is watched (lift.js); one by hand was already seen
    if (watch) this.showAction(before, action, this.engine.view(), { lead });
    else this.enter(this.engine.view());
    return r;
  }

  // The raise panel's AUTO: this kubb, on the engine's choice, watched.
  raiseAuto() {
    return this.raise(null, { watch: true });
  }

  // The raise panel's BY HAND and REST OF GAME: "auto" raises
  // every kubb of this match on the engine's choice (src/game/auto-raise.js).
  setRaise(v) {
    setGame(this.autoRaise, v === "auto");
    this.cards?.clearPanel?.();
  }

  // AUTO ALL: this kubb and the rest of this turn's, the engine's choice.
  raiseRest() {
    if (this.phase !== "raise") return;
    restOfTurn(this.autoRaise);
    this.cards?.clearPanel?.();
  }

  autoRaiseTick(dt) {
    const st = {
      phase: this.phase,
      need: this.need,
      modal: this.modal,
      rush: this.liftSkip || this.quiet,
    };
    if (!stepAutoRaise(this.autoRaise, dt, st)) return;
    const r = this.raise(null, { watch: true });
    if (r && r.ok === false) {
      refused(this.autoRaise);
      this.cards?.clearPanel?.();
    }
  }

  punishMove(x, y) {
    const n = this.need;
    const b = n.bounds;
    if (b) {
      x = Math.max(b.xMin, Math.min(b.xMax, x));
      y = Math.max(b.yMin, Math.min(b.yMax, y));
    }
    this.punishAt = { x, y };
    // engine 1.4's view from one side: x, y are in the need's `frame`
    this.punishCheck = this.engine.checkPunish(x, y, n.frame);
  }

  punish() {
    if (this.phase !== "punish" || !this.punishAt) return;
    const { x, y } = this.punishAt;
    const at = this.stamp();
    const action = { type: "punish", x, y };
    // engine 1.4's view from one side: x, y are in the need's `frame` (said so only
    // when the view is on, so an engine 1.0 match sends what it always did)
    const fr = this.need?.frame;
    if (fr === "A" || fr === "B") action.frame = fr;
    if (at) action.at = at;
    const r = this.engine.apply(action);
    if (r.ok === false) {
      this.punishCheck = r;
      return r;
    }
    this.emit(action);
    this.enter(this.engine.view());
    return r;
  }

  // This browser's baton to go again, as it was released (a pitch: both batons were
  // released at once and the pitch took the other's commit first, so ours was refused
  // and the pitch's state adopted). Applied only while the need still owes that side's
  // baton in that round and this browser throws it; then committed as a new action.
  // Returns whether it went in.
  reapplyTogo(action) {
    const n = this.need;
    if (
      this.mode !== "match" ||
      action?.type !== "togo" ||
      n?.kind !== "togo" ||
      n.round !== action.round ||
      !(n.owe || []).includes(action.side) ||
      !this.mayAct({ ...n, side: action.side })
    )
      return false;
    const r = this.applyOwn(action);
    return r?.ok !== false;
  }

  // A resign carries the clock (`at`): the sender's UTC clock on the match's start's
  // basis (src/game/clock.js stampOn: the host's offset at the start, which the start
  // carries), so the length is right whoever resigns and wherever they are; a start
  // without that offset, or a stamp that cannot be true, sends none. The engine takes it
  // as the finish, and every browser on a pitch applies the same stamp (it is part of
  // the action). Since engine 0.18.0 the throws the engine makes carry one too, from the
  // `at` every frame passes (Game.stamp).
  //
  // Against the computer (solo, engine 1.4 on) RESIGN ends the match at once: the owner,
  // 2026-11-27, with the iPhone app's (`PitchSession.endResignation`): "they should not
  // have to watch the computer play out its turn". The engine takes a resignation only
  // on the side's own turn and holds it as `need.resignPending` until then, so what
  // stands between is made now with no frames (endResignation). On a pitch, at the throw
  // to go and on an engine before 1.4 the resignation waits for the side's turn, as
  // before.
  resign(side) {
    // a throw still being computed goes in first, then the resignation (engine 1.7.0)
    if (this.engine.job) {
      this.engine.whenIdle(() => this.resign(side));
      return { ok: true, waiting: true };
    }
    const at = this.stamp();
    const action = at ? { type: "resign", side, at } : { type: "resign", side };
    const r = this.engine.apply(action);
    if (r.ok === false) return r;
    this.emit(action);
    if (this.resignationWaits(r.need ?? this.engine.need())) {
      this.endResignation();
      return r;
    }
    if (this.phase !== "play") this.enter(this.engine.view());
    return r;
  }

  // Whether a resignation against the computer is still to take, with something between
  // it and the side's turn the person would otherwise watch or make: a throw playing, a
  // raise watched, the computer to throw, or this side's own raise or punishment kubb.
  // Never on a pitch (`fastCpu` is solo's), at the throw to go (only a person throws
  // their own baton; once it is out the match ends the same way) or on an engine
  // without `cpuPlay` (before 1.4).
  resignationWaits(n = this.need) {
    if (!this.fastCpu || this.mode !== "match" || !cpuPlays(this.engine))
      return false;
    if (!n?.resignPending || n.kind === "over" || n.kind === "togo")
      return false;
    return (
      this.phase === "play" ||
      this.phase === "lift" ||
      n.kind === "raise" ||
      n.kind === "punish" ||
      (n.kind === "throw" && !!n.cpu)
    );
  }

  // The resignation taken now: whatever plays is cut (the throw, a watched raise, the
  // engine's own raises, the verdict; no more knocks), then what stands between it and
  // the side's turn is made with no frames, each action into the trail with the hash
  // after it, as a watched turn would make them: the computer's throws as its skip makes
  // them (`cpuPlay`, no recordings; the engine's own raises among its steps), this side's
  // raises by the engine's choice (AUTO's action) and a punishment kubb on the engine's
  // own spot (the need's `cursor`). Then the winner card.
  endResignation() {
    this.play = null;
    this.liftState = null;
    this.liftSkip = false;
    this.queue.length = 0;
    this.afterPlay = null;
    this.stage.clear();
    this.result = null;
    this.planOff();
    this.slide = null;
    this.standDrag = null;
    this.raiseDrag = null;
    this.raiseSel = null;
    this.dialArm = null;
    this.dialNext = null;
    this.ptr = null;
    this.touchSamples.length = 0;
    this.cancelSwipe();
    this.resigning = true;
    this.resignSteps(0);
  }

  // endResignation's actions from pass i: the computer's throws (cpuPlay) computed in
  // slices where they may be (engine 1.7.0), the pitch standing still meanwhile (phase
  // "idle"), each pass going on when its answer is complete.
  resignSteps(i) {
    // each pass makes at least one action or stops; a match has far fewer than this
    for (; i < 200; i++) {
      const n = this.engine.need();
      if (!n || n.kind === "over" || !n.resignPending) break;
      if (n.kind === "throw" && n.cpu) {
        const at = i;
        const land = (r) => {
          const steps = r?.ok === false ? [] : r?.steps || [];
          if (!steps.length) return this.resigned();
          this.trackSteps(steps);
          this.resignSteps(at + 1);
        };
        let r;
        try {
          r = this.engine.cpuPlay(
            { at: this.stamp() },
            this.sliceable() ? land : null,
          );
        } catch {
          break;
        }
        if (r?.inFlight) {
          this.phase = "idle";
          return;
        }
        const steps = r?.ok === false ? [] : r?.steps || [];
        if (!steps.length) break;
        this.trackSteps(steps);
      } else if (n.kind === "raise" || n.kind === "punish") {
        const action =
          n.kind === "raise"
            ? Array.isArray(n.lying) && n.kubb != null
              ? { type: "raise", kubb: n.kubb }
              : { type: "raise" }
            : { type: "punish", x: n.cursor?.x, y: n.cursor?.y };
        if (n.kind === "punish") {
          if (!n.cursor) break;
          if (n.frame === "A" || n.frame === "B") action.frame = n.frame;
        }
        const at = this.stamp();
        if (at) action.at = at;
        const r = this.engine.apply(action);
        if (r?.ok === false) break;
        this.emit(action);
      } else break;
    }
    this.resigned();
  }

  resigned() {
    this.resigning = false;
    this.enter(this.engine.view());
  }

  // ---------- practice ----------

  // op: what fn does, for the trail ({ type: "reset" }, { type: "drill", on },
  // { type: "surface", surface }).
  // done: called once the change is made (the practice tray marks its buttons).
  practiceDo(fn, op = null, done = null) {
    if (this.mode !== "practice") return;
    if (this.whilePlaying(() => this.practiceDo(fn, op, done))) return;
    if (this.phase !== "aim") return;
    const v = fn();
    if (op && this.trail?.kind === "practice") this.trail.ops.push(op);
    this.result = null;
    this.enter(v && v.need ? v : this.engine.view());
    done?.();
  }

  // A practice press (BATONS, KUBBS, RESET, a scene) while a throw plays:
  // the throw is skipped to its end and the press made then, never dropped unseen.
  whilePlaying(fn) {
    if (this.phase !== "play" || !this.play) return false;
    this.afterPlay = fn;
    this.skip();
    return true;
  }

  // The practice pitch in another scene (MENU's Scene). The engine keeps a scene
  // from the start and has no setter for a look, so the practice starts again in
  // it, on the scene's own surface (engine 1.10.0: one unit), throwing what it threw.
  practiceScene(scene) {
    if (this.mode !== "practice") return;
    if (this.whilePlaying(() => this.practiceScene(scene))) return;
    if (this.phase !== "aim") return;
    this.newPractice({
      scene,
      ...(this.need?.drill ? { drill: true } : {}),
    });
  }

  // The device's name, picked in a name row (src/ui/name-row.js): Settings, the solo
  // card or the lobby. Only a generated name is kept.
  setPlayerName(text) {
    const name = saveName(prefs, this.names, text);
    if (name === this.playerName) return;
    this.playerName = name;
    for (const f of this.nameWatch) f(name);
  }

  // f(name) on every change of the device's name; returns the way to stop.
  onPlayerName(f) {
    this.nameWatch.add(f);
    return () => this.nameWatch.delete(f);
  }

  // One key (Settings): the throw from Space or a switch alone, three presses.
  setOneKey(on) {
    this.oneKey = !!on;
    this.keyPull = null;
    prefs.set("oneKey", this.oneKey);
  }

  setTimedHidden(on) {
    this.timedHidden = !!on;
    this.summon = null;
    this.timedLast = null;
  }

  hiddenOn() {
    return this.timedOn() && this.timedHidden;
  }

  // Where the clock is drawn: its home, or where a press summoned it.
  meterRect() {
    const d = this.L.dial;
    return this.summon && this.hiddenOn()
      ? { ...d, x: d.x + this.summon.dx, y: d.y + this.summon.dy }
      : d;
  }

  // Summon the clock above a press at (x, y): its centre 1.35 radii above the
  // finger, so the pull down uncovers it, kept on the screen.
  summonAt(x, y) {
    // the heads-up display is the bar's, whatever the screen's room (throw-hud.js)
    if (this.L.meter === "linear" || this.hiddenOn())
      return this.summonBar(x, y);
    const g = dialGeometry(this.L.dial);
    const s = this.L.safe;
    const pad = 8;
    const r = g.r;
    const cx = Math.max(
      s.left + r + pad,
      Math.min(this.W - s.right - r - pad, x),
    );
    // never over the target: the clock and its prompt stay under the circle
    const mark = this.screenOf(this.out?.aim?.marker);
    const floor = Math.max(s.top + r * 1.7 + pad, mark ? mark.y + r * 1.6 : 0);
    const cy = Math.min(
      this.H - s.bottom - r * 1.1,
      Math.max(floor, y - r * 1.35),
    );
    this.summon = { dx: cx - g.cx, dy: cy - g.cy };
  }

  // Summon the bar (Jamie, 2026-12-04: "the bar to show the throw and release
  // visually looks better as a linear bar"): its knob's home level with the press and
  // beside it, toward the screen's middle (hudTune.offset: "it appears right under
  // your finger"), so the pull draws the knob down beside the finger, never under it,
  // and the bar kept on the screen, its prompt toward the middle.
  summonBar(x, y) {
    this.summon = this.barAt(x, y);
  }

  // Where a press at (x, y) summons the bar: { dx, dy, side } from its home box.
  barAt(x, y) {
    const side = x > this.W / 2 ? "right" : "left";
    const d = this.L.dial;
    const g = linearGeometry(d, side);
    const s = this.L.safe;
    const pad = 8;
    const beside = side === "right" ? -hudTune.offset : hudTune.offset;
    let dx = x + beside - g.cx;
    let dy = y - g.y0;
    dx = Math.max(
      s.left + pad - d.x,
      Math.min(this.W - s.right - pad - (d.x + d.width), dx),
    );
    dy = Math.max(
      s.top + pad - d.y,
      Math.min(this.H - s.bottom - pad - (d.y + d.height), dy),
    );
    return { dx, dy, side };
  }

  // The side the meter's body is drawn at: the summoned bar's, else the player's.
  meterSideNow() {
    return (
      (this.summon && this.hiddenOn() && this.summon.side) || this.L.meterSide
    );
  }

  // The hidden meter, aiming or in the flight: the summoned clock while it is
  // held, swinging or holding the tap's arm (fading at the end), else the plate.
  drawTimedMeter(st, { ghost = false } = {}) {
    this.timedDial(st);
    // with a mouse or keys the display stays at its home spot (a pointer hides
    // nothing), in full while aiming; the idle ghost draws it while it shows
    if (!this.hiddenOn()) {
      if (ghost && !this.timedVisible) return;
      return this.drawHudMeter(st, this.timedVisible ? this.timedAlpha : 1);
    }
    if (!this.timedVisible) return this.drawSummonHint(st);
    const fade = this.timedAlpha < 1;
    if (fade) {
      this.ctx.save();
      this.ctx.globalAlpha = this.timedAlpha;
    }
    if (this.summon) {
      if (fade) this.ctx.restore();
      return this.drawHudMeter(st);
    }
    this.drawMeter(st);
    if (this.timedSweep) this.drawTimedSweep();
    if (fade) this.ctx.restore();
  }

  // The summoned throw as a heads-up display (render/throw-hud.js): light marks over
  // the pitch on the bar's geometry, fading with the rest.
  drawHudMeter(st, alpha = this.timedAlpha) {
    const g = linearGeometry(this.meterRect(), this.meterSideNow());
    const mono = (this.shownScene ?? this.viewData?.scene) === "bw";
    this.meterShown = {
      prompt: st.prompt || null,
      distance: st.distance || null,
      faded: !!st.faded,
      promptFill: st.promptFill || null,
      hud: true,
    };
    drawThrowHud(this.ctx, g, st, { alpha, mono, width: this.W });
  }

  // With the meter hidden: a small plate at the foot says what to do (until the
  // device has thrown a few times), the last throw's timing, or the distance.
  drawSummonHint(st) {
    const last = this.timedLast;
    const now = performance.now();
    const words =
      last?.words && now - last.at < 3000
        ? last.words
        : this.nudge.throws < 3
          ? "PULL DOWN TO THROW"
          : null;
    const text = [words, st.distance].filter(Boolean).join(" · ");
    this.meterShown = {
      prompt: words,
      distance: st.distance || null,
      faded: false,
      hidden: true,
    };
    if (!text) return;
    // light words at the foot's right, clear of the tray at the left, as the
    // heads-up display writes its own (render/throw-hud.js)
    const ctx = this.ctx;
    const y = this.H - this.L.safe.bottom - 24;
    const right = this.W - this.L.safe.right - 14;
    ctx.save();
    ctx.globalAlpha = words ? 1 : 0.85;
    ctx.font = `${hudTune.text}px ${FONT.display}`;
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#000000";
    ctx.lineWidth = 3.5;
    ctx.strokeText(text, right, y);
    ctx.fillStyle = "#ffffff";
    ctx.fillText(text, right, y);
    ctx.restore();
  }

  // The pull's scale: pullPerUnit degrees per short screen edge, but never so slow
  // that the whole pull (maxBack) needs more room than the window has under the press
  // (Codex on PR 240: a mouse on a 1920 by 1080 window, pressing on the bar's knob,
  // reached only 87 degrees before the window's foot). Pulling from low down is
  // quicker; a press at the very foot still has a little room (a quarter).
  pullUnit(y) {
    const { pullPerUnit, maxBack } = timedTune;
    const short = Math.min(this.W, this.H);
    const room = Math.max(
      this.H - y - 8,
      short * 0.25 * (maxBack / pullPerUnit),
    );
    return Math.min(short, (room * pullPerUnit) / maxBack);
  }
  timedOn() {
    return this.timed;
  }

  // What the header row holds beside MENU ("practice", "watch" or null):
  // a linear meter that moves the row in must leave it room (layoutFor).
  setHeader(header) {
    this.header = header || null;
    if (this.W) this.resize();
  }

  // The screen edge the meter sits at: "right" or "left" (left-handed
  // players may want it there). The linear meter goes to that edge; the
  // clock does on a wide canvas, and is centred on a tall one either way.
  setMeterSide(side) {
    this.meterSide = side === "left" ? "left" : "right";
    prefs.set("meterSide", this.meterSide);
    if (this.W) this.resize();
  }

  // The linear meter's geometry as it is drawn (its side included).
  linearG() {
    return linearGeometry(this.L.dial, this.L.meterSide);
  }

  // ---------- drawing ----------

  // The meter on the screen: the linear one where the player chose it and it
  // has room (layout.js), else the clock.
  drawMeter(st) {
    // what the meter says, for the HUD's stand-ins (a screen reader, the
    // keyboard's Tab order) and for tests (window.__kubb.game.meterShown)
    this.meterShown = {
      prompt:
        this.L.meter === "linear"
          ? LINEAR_WORDS[st.prompt] || st.prompt || null
          : st.prompt || null,
      distance: st.distance || null,
      faded: !!st.faded,
      promptFill: st.promptFill || null,
    };
    if (this.L.meter !== "linear")
      return drawDial(this.ctx, this.meterRect(), {
        ...st,
        track: this.summon && this.hiddenOn() ? false : this.L.track,
      });
    const prompt = LINEAR_WORDS[st.prompt] || st.prompt;
    return drawLinear(
      this.ctx,
      this.meterRect(),
      { ...st, prompt },
      this.meterSideNow(),
    );
  }

  // The clock while the timed release is held or sweeping: the pull, then the
  // sweep, drawn from the stroke (the engine hears nothing until the tap).
  timedDial(st) {
    const p = this.ptr?.kind === "timed" ? this.ptr : null;
    this.keyPullTrack();
    const stroke = p?.stroke || this.keyPull?.stroke || this.timedSwing;
    const now = performance.now() / 1000;
    if (stroke) {
      if (timedLate(stroke, now)) {
        this.timedLast = {
          words: timedWords({ why: "late" }),
          at: performance.now(),
        };
        if (p) {
          if (this.canvas.hasPointerCapture?.(p.id))
            this.canvas.releasePointerCapture(p.id);
          this.ptr = null;
        }
        this.timedSwing = null;
      } else {
        const arm = timedArm(stroke, now);
        // the ground the arm swept since the last frame, drawn as a wedge, so a
        // slow display (30 frames a second in Low Power Mode) still shows it cross
        // the release band
        const prev = this.timedPrevArm;
        this.timedSweep =
          stroke.phase === "swing" && prev != null && prev < arm
            ? { from: Math.max(prev, arm - 40), to: arm }
            : null;
        this.timedPrevArm = stroke.phase === "swing" ? arm : null;
        st.phase = stroke.phase === "swing" ? "swinging" : "winding";
        st.arm = arm;
        st.crank = arm;
        st.back = stroke.back;
        st.grabbed = true;
        st.prompt = timedPrompt(stroke, st);
        this.timedVisible = true;
        this.timedAlpha = 1;
        return;
      }
    }
    this.timedPrevArm = null;
    this.timedSweep = null;
    const last = this.timedLast;
    // the tap's arm stays where the tap stopped it while the throw is worked out
    const since = last ? performance.now() - last.at : Infinity;
    // hidden: the clock stays while the tap's arm is held, then fades away
    this.timedVisible = last?.stop != null && since < 1600;
    this.timedAlpha = since < 1200 ? 1 : Math.max(0, (1600 - since) / 400);
    if (!this.timedVisible && this.hiddenOn()) this.summon = null;
    if (last?.stop != null && since < 1200) {
      st.phase = "swinging";
      st.arm = last.stop;
      st.crank = last.stop;
      st.back = last.back;
    }
    if (last?.words && performance.now() - last.at < 3000)
      st.prompt = last.words;
    else if (st.prompt === "PULL DOWN ↓" || st.prompt === "WIND BACK")
      st.prompt = "PULL, LET GO, TAP";
  }

  drawTimedSweep() {
    const { from, to } = this.timedSweep;
    const ctx = this.ctx;
    if (this.L.meter === "linear") {
      // the stretch of the bar the knob crossed since the last frame
      const b = linearGeometry(this.meterRect(), this.meterSideNow());
      const y0 = armY(b, to);
      const y1 = armY(b, from);
      ctx.save();
      ctx.fillStyle = "rgba(22, 19, 15, 0.28)";
      ctx.fillRect(b.chanX, y0, b.chanW, Math.max(1, y1 - y0));
      ctx.restore();
      return;
    }
    const g = dialGeometry(this.meterRect());
    const a = (deg) => Math.PI / 2 - (deg * Math.PI) / 180;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(g.cx, g.cy);
    ctx.arc(g.cx, g.cy, g.r * 0.92, a(from), a(to), true);
    ctx.closePath();
    ctx.fillStyle = "rgba(22, 19, 15, 0.28)";
    ctx.fill();
    ctx.restore();
  }

  // ---------- the nudge (src/game/nudge.js) ----------

  // Step the nudge's trigger and say what to draw: null, or the timeline's
  // frame. It may show only while this player's own throw waits with
  // nothing over the pitch and nothing held (a slider through the side view
  // it brings, STAND by its own drag). Its caption goes on the plate
  // (st.prompt) when the plate has the engine's idle words.
  nudgeFor(dt, st, mine) {
    const eligible =
      mine &&
      this.phase === "aim" &&
      !this.modal &&
      !this.cards?.open &&
      !this.wide &&
      !this.driver &&
      !this.frozen &&
      !this.unattended &&
      !this.swipeEnabled &&
      this.meter !== "direct" &&
      !this.ptr &&
      !this.nudgeEnd &&
      !this.planWanted() &&
      !this.standDrag &&
      !(this.zenPause > 0) &&
      !this.timedSwing &&
      !this.keyPull &&
      (st.phase ?? "idle") === "idle";
    const s = this.nudge.step(dt, eligible);
    this.nudgeShown = null;
    if (!s.show) return null;
    // the one throw's ghost (render/throw-hud.js drawThrowGhost)
    if (this.timedOn())
      return { timed: true, t: this.nudgeFreeze ?? s.t, alpha: s.alpha };
    const swing = swingOf(st);
    const reduced = !!this.reducedMotion?.matches;
    const t = this.nudgeFreeze ?? s.t;
    const f = timeline(t, swing, { reduced });
    const frame = { ...f, alpha: f.alpha * s.alpha };
    if (!(frame.alpha > 0)) return { frame, swing, caption: null };
    const caption = captionFor(f.step);
    if (caption && this.nudge.showing && st.prompt === "WIND BACK")
      st.prompt = caption;
    return { frame, swing, caption };
  }

  drawNudgeOn({ frame, swing }, st) {
    const linear = this.L.meter === "linear";
    const caption = linear ? LINEAR_WORDS[st.prompt] || st.prompt : st.prompt;
    const opts = {
      swing,
      finger: this.coarse ? "touch" : "mouse",
      zoneFrom: tune.zoneFrom,
      // the target's ring in the upright zone: the zone is the meter's half, and the
      // fingertip strokes there (target-ring.js zoneNarrows)
      narrow: zoneNarrows(this.L, this.targetRing(), tune.zoneFrom),
      // the header row's foot: the fingertip stays under it on a wide canvas
      ceiling: this.L.safe.top + layoutTune.railH + layoutTune.margin * 1.5,
      caption,
    };
    drawNudge(this.ctx, this.L, frame, opts);
    this.nudgeShown = {
      ...frame,
      caption: st.prompt,
      finger: fingerAt(this.L, frame, opts),
    };
  }

  // The one throw's idle ghost: on touch where a thumb on the player's side would pull
  // (the bar beside it, as a pull summons it), with a mouse on the bar at its home.
  drawGhostOn({ t, alpha }, st) {
    const reduced = !!this.reducedMotion?.matches;
    const sweep = timedTune.sweep[this.throwLevel] ?? timedTune.sweep.standard;
    const f = ghostAt(t, st, sweep, { reduced });
    const mono = (this.shownScene ?? this.viewData?.scene) === "bw";
    let g;
    let beside = 0;
    if (this.hiddenOn()) {
      const right = this.L.meterSide !== "left";
      const b = this.barAt(this.W * (right ? 0.72 : 0.28), this.H * 0.55);
      const d = this.L.dial;
      g = linearGeometry({ ...d, x: d.x + b.dx, y: d.y + b.dy }, b.side);
      beside = b.side === "right" ? hudTune.offset : -hudTune.offset;
    } else g = linearGeometry(this.L.dial, this.L.meterSide);
    drawThrowGhost(this.ctx, g, st, f, { alpha, mono, width: this.W, beside });
    this.nudgeShown = { ghost: true, step: f.step, arm: f.arm, alpha };
  }

  // A throw made by this player's own press: the nudge's count goes up
  // (kept on the device, capped) and its fumbles are forgotten.
  nudgeThrown() {
    this.nudgeEnd = false;
    this.nudge.pressEnded(true);
    prefs.set("throwsMade", this.nudge.throws);
  }

  // What the nudge is doing, for tests (window.__kubb.game).
  nudgeState() {
    const n = this.nudge;
    return {
      showing: !!this.nudgeShown,
      learned: n.learned,
      throws: n.throws,
      fumbles: n.fumbles,
      frame: this.nudgeShown,
    };
  }

  get view() {
    return { width: this.W, height: this.H, dpr: this.dpr, fit: this.fit };
  }

  layout() {
    return this.L;
  }

  resize() {
    const r = this.canvas.getBoundingClientRect();
    const W = Math.max(1, Math.round(r.width || window.innerWidth));
    const H = Math.max(1, Math.round(r.height || window.innerHeight));
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    if (W !== this.W || H !== this.H) this.cancelSwipe();
    this.W = W;
    this.H = H;
    this.dpr = dpr;
    this.canvas.width = Math.round(W * dpr);
    this.canvas.height = Math.round(H * dpr);
    const cs = getComputedStyle(document.documentElement);
    const inset = (n) => parseFloat(cs.getPropertyValue(n)) || 0;
    const was = this.L?.meter;
    const wasSide = this.L?.meterSide;
    this.L = layoutFor(
      W,
      H,
      {
        top: inset("--safe-top"),
        right: inset("--safe-right"),
        bottom: inset("--safe-bottom"),
        left: inset("--safe-left"),
      },
      this.swipeLayout && this.meter !== "direct",
      this.meter,
      {
        side: this.meterSide,
        coarse: this.coarse,
        header: this.header,
        railH: this.railH,
      },
    );
    // a held knob is let go when the meter under it changes (a phone turned
    // on its side mid-swing): its place on one is no angle on the other
    if (
      was &&
      (was !== this.L.meter || wasSide !== this.L.meterSide) &&
      this.ptr?.kind === "dial"
    ) {
      this.ptr = null;
      this.dialArm = null;
      this.dialNext = null;
    }
    this.fit = this.pitchOn()
      ? null
      : worldFit(W, H, this.panX, this.farFrameY);
    if (this.engine) {
      this.applyWide();
      this.applySideView();
    }
    this.placeRoom();
  }

  // The top corner's plates (MENU and the practice tray, or the rail and the
  // shouts) move in beside a wide canvas's linear meter where it comes up
  // into the header row (layout.js meterRoom; game.css --meter-l, --meter-r).
  // The wide view draws no meter, so they stay put there.
  placeRoom() {
    const root = typeof document !== "undefined" && document.documentElement;
    if (!root?.style) return;
    const r = this.wide ? { left: 0, right: 0 } : meterRoom(this.L);
    // the header's fixed width (layout.js headerBox): the minimap stands
    // under its right end
    const rw = this.L?.header ? Math.round(this.L.header.width) : null;
    // the flag and the verdicts keep off the header, the minimap, the tray and the
    // meter, and above what is aimed at (layout.js verdictBox)
    const vb = this.wide ? null : verdictBox(this.L, { adv: !!this.advShown });
    const verdictCompactW = layoutTune.verdictCompactW;
    const cl = vb ? vb.x : null;
    const cw = vb ? vb.width : null;
    const ct = vb ? vb.y : null;
    const ck =
      cl == null ? "" : `${Math.round(cl)}:${Math.round(cw)}:${Math.round(ct)}`;
    const L = this.L;
    const key = `${r.left}:${r.right}:${rw}:${L?.tall}:${L?.meter}:${L?.meterSide}:${ck}:${!!this.advShown}`;
    if (this.roomKey === key) return;
    this.roomKey = key;
    root.classList?.toggle("center-placed", !!ck);
    // a wide screen lays the flag and its chips in a row, so the verdict is short; a
    // narrow box (beside the tray upright) takes the compact chips (game.css)
    root.classList?.toggle("verdict-row", !!vb && !L?.tall);
    root.classList?.toggle(
      "verdict-compact",
      !!vb && vb.width < verdictCompactW,
    );
    if (ck) {
      root.style.setProperty("--center-l", `${Math.round(cl)}px`);
      root.style.setProperty("--center-w", `${Math.round(cw)}px`);
      root.style.setProperty("--center-t", `${Math.round(ct)}px`);
    }
    if (rw) root.style.setProperty("--rail-w", `${rw}px`);
    // upright, SKIP takes the bottom corner away from a linear meter
    root.classList?.toggle(
      "skip-left",
      !!this.L?.tall &&
        this.L.meter === "linear" &&
        this.L.meterSide === "right",
    );
    root.classList?.toggle("meter-room", !!(r.left || r.right));
    root.style.setProperty("--meter-l", `${r.left}px`);
    root.style.setProperty("--meter-r", `${r.right}px`);
  }

  resizeIfNeeded() {
    const r = this.canvas.getBoundingClientRect();
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    if (
      Math.round(r.width) !== this.W ||
      Math.round(r.height) !== this.H ||
      dpr !== this.dpr
    )
      this.resize();
  }

  // Pan a tall view after frame x fx (eased; frozen while dragging).
  pan(fx, dt, center = false) {
    if (this.wide || this.pitchOn() || !isTall(this.W, this.H)) {
      this.fit = null;
      return;
    }
    if (!(this.ptr && this.ptr.kind === "target")) {
      const want = center ? 200 : panFor(this.W, this.H, fx);
      const a = dt > 0 ? Math.min(1, dt * tune.panEase) : 1;
      this.panX += (want - this.panX) * a;
    }
    this.fit = worldFit(this.W, this.H, this.panX, this.farFrameY);
  }

  // A scene id shown over the pitch's own while it is being picked (the solo
  // card, the lobby), so the pitch and the page show what the choice will
  // look like; null goes back to the view's scene.
  showScene(id) {
    this.shownScene = id ?? null;
    // the practice pitch behind a card is started again in the scene, so it stands
    // on the scene's own ground too (engine 0.14: a scene decides the surface)
    if (
      id &&
      this.mode === "practice" &&
      this.phase === "aim" &&
      this.viewData &&
      this.viewData.scene !== id
    ) {
      try {
        this.practiceScene(id);
      } catch {
        // the look alone, as before
      }
    }
  }

  // The pitch as it stands, drawn small in scene `id` into `canvas` through a Stage
  // of its own (the solo card's scene tiles: the game's own picture of each scene,
  // not a sketch). W x H CSS px at 2x. False when there is no picture yet (before
  // the first frame), so the caller may try again.
  sceneThumb(canvas, id, W = 96, H = 56) {
    // a postcard of the scene: from behind the near baseline, low, looking down the
    // pitch to past the far end, so its sky and what stands round it show
    const camera = this.out?.camera ? lookAt(...tune.thumbCam) : null;
    if (!camera || !canvas?.getContext) return false;
    const dpr = 2;
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    const ctx = canvas.getContext("2d");
    if (!ctx) return false;
    const stage = new Stage({ skin: false, reduced: true });
    stage.use(id);
    const v = this.viewData || {};
    // the scene on its own ground and with its own set (engine 0.14: the scene
    // decides them), the surface shown where the scene allows it
    let ground = { surface: v.surface, set: v.set };
    try {
      const card = optionRows(id);
      const row = card.rows.find(([k]) => k === "surface");
      ground = {
        surface: row?.[2].some(([s]) => s === v.surface)
          ? v.surface
          : (card.defaults?.surface ?? v.surface),
        set: card.defaults?.set ?? v.set,
      };
    } catch {
      // no room engine: the pitch's own
    }
    // A menu tile can show the actual obstacles when this is its live pitch.
    // Other tiles have no pitch of their own and never replace the session.
    const pitch = this.pitchForScene(id);
    stage.draw(ctx, { width: W, height: H, dpr }, camera, {
      ...ground,
      pitchFrame: this.pitchFrame(),
      pitch,
      items: this.items,
    });
    return true;
  }

  // A look object kept over the match's own scene (tests and tools).
  useLook(look) {
    this.pinnedLook = !!look;
    this.stage.useLook(look);
  }

  // The pitch through a camera in the match's scene: the day is exactly
  // drawWorld's picture (tests/render/scene-day.test.mjs).
  world(camera, scene) {
    camera = this.viewCam(camera);
    if (!this.pinnedLook)
      this.stage.use(this.shownScene ?? this.viewData?.scene);
    // the live neighbours, turned with the pitch while it is in Team B's frame
    const field =
      this.nb && this.stage.id === "tournament"
        ? this.nb.field(this.pitchFrame() === "B")
        : null;
    if (field) scene = { ...scene, neighbours: field };
    const pitch = this.pitchForScene(this.stage.id);
    if (
      pitch ||
      this.stage.id === "beach" ||
      this.stage.id === "night" ||
      this.stage.id === "tournament"
    )
      scene = {
        ...scene,
        pitch,
        pitchFrame: this.pitchFrame(),
      };
    if (this.stage.id === "snow" || this.stage.id === "minnesota")
      scene = { ...scene, weatherWind: this.weatherWind };
    // the whole pitch (pitch-view.js) leaves out the tiniest grass tufts far off
    if (camera?.kind === "pitch")
      scene = { ...scene, tuftMin: pitchTune.tuftMin };
    this.nbDrawn = field ? { camera, field } : null;
    this.stage.draw(
      this.ctx,
      this.view,
      camera,
      scene,
      performance.now() / 1000,
    );
  }

  // ---------- the Tournament's neighbours ----------

  // Once a tick, with the match's own dt (0 while a replay is paused): open the live
  // field on entering a Tournament match, practice, replay or watch; close it, and end
  // its worker, on leaving; post the clock, stopped under a card and in a hidden tab
  // (whose ticks are `quiet`, or none at all). docs/SCENES.md "Tournament".
  sceneryTick(dt) {
    const scene = this.pinnedLook
      ? this.stage.id
      : (this.shownScene ?? this.viewData?.scene);
    const want = neighboursWanted({
      scene,
      mode: this.mode,
      reduced: !!this.reducedMotion?.matches,
      available: !!this.nbOpts,
      failed: this.nbFailed,
      modal: this.modal > 0,
      open: !!this.nb,
    });
    if (!want) return this.endNeighbours();
    if (this.nbSeed == null) this.nbSeed = this.seedNow();
    const key = String(this.nbSeed);
    if (!this.nb) this.nb = new Neighbours(this.nbOpts);
    if (this.nb.key !== key)
      this.nb.open({ seed: this.nbSeed, layout: neighboursTune.layout }, key);
    this.nb.tick(this.modal > 0 || this.quiet ? 0 : dt);
    this.neighbourSounds();
    if (this.nb.failed) {
      this.nbFailed = true;
      this.endNeighbours();
    }
  }

  // The other pitches heard (src/game/neighbour-sound.js): the cues due by the match
  // clock, quiet and far, panned from where each pitch lies in the view. Taken every
  // tick; played only with the Sound on, in a visible tab, with no card up, not paused
  // and not within ownGap of this pitch's own knock.
  neighbourSounds(now = performance.now()) {
    const cues = this.nb?.takeCues?.() || [];
    if (!cues.length || !this.sound || this.sound.muted) return 0;
    if (this.quiet || this.modal > 0 || this.frozen) return 0;
    if (typeof document !== "undefined" && document.hidden) return 0;
    if (this.ownKnockNear(now)) return 0;
    const turned = this.pitchFrame() === "B";
    const cam = this.nbDrawn?.camera || null;
    let n = 0;
    for (const c of cues) {
      if (!c.offset) continue;
      const g =
        gainFor(Math.hypot(c.offset.x, c.offset.y), c.kind) * (c.level ?? 1);
      if (!g) continue;
      const x = turned ? -c.offset.x : c.offset.x;
      const y = (turned ? -c.offset.y : c.offset.y) + 4;
      if (this.sound.distant(g, neighbourPan(cam, x, y), rateFor(c.kind)))
        n += 1;
    }
    return n;
  }

  // This pitch's own knock just sounded or is about to (half of ownGap either side).
  ownKnockNear(now = performance.now()) {
    const half = neighbourSoundTune.ownGap / 2;
    if (now - (this.ownKnockAt ?? -Infinity) < half * 1000) return true;
    const p = this.play;
    return !!(
      p &&
      !p.done &&
      p.ki < p.knocks.length &&
      p.knocks[p.ki].t - p.t < half
    );
  }

  // Where each live neighbour's piece in the air is on the canvas, CSS px, as last
  // drawn: [{ id, kind, x, y }] (the tests and the screenshots look for a throw).
  neighboursInFlight() {
    const d = this.nbDrawn;
    if (!d || !this.view) return [];
    const out = [];
    for (const p of d.field) {
      const rec = this.nb?.fieldData?.byId.get(p.id)?.rec;
      if (!rec) continue;
      for (const q of p.pieces) {
        if (q.z < 0.2) continue;
        const v = projectView(this.view, d.camera, p.x + q.x, p.y + q.y, q.z);
        if (v && v[0] >= 0 && v[1] >= 0 && v[0] <= this.W && v[1] <= this.H)
          out.push({ id: p.id, kind: q.kind, x: v[0], y: v[1] });
      }
    }
    return out;
  }

  endNeighbours() {
    if (!this.nb) return;
    this.nb.destroy();
    this.nb = null;
  }

  // The match's seed, so a shared match's phones can show the same tournament; 1
  // where there is none to read (practice).
  seedNow() {
    try {
      const seed = JSON.parse(this.engine.snapshot())?.opts?.seed;
      if (Number.isInteger(seed)) return seed;
    } catch {
      // practice, or no session yet
    }
    return 1;
  }

  // The frame the pitch is drawn in now, "A" or "B": one decision for every drawing
  // path (pitchFrameOf in src/game/neighbours.js says which is which).
  pitchFrame() {
    return pitchFrameOf({
      need:
        this.phase === "lift" && this.liftState
          ? this.liftState.clips[this.liftState.k]?.need || this.need
          : this.need,
      wide: !!this.wide,
      mode: this.mode,
      thrower: this.lastThrower,
    });
  }

  begin() {
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  css() {
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  drawAim(aim, camera, dial, may, dt) {
    if (this.quiet) return;
    const v = this.viewData || {};
    const wide = !!this.wide;
    const direct = this.meter === "direct" && may && !aim.watching;
    const stroke =
      direct && this.ptr?.kind === "direct" ? this.ptr.stroke : null;
    this.swingPlan(dt);
    if (stroke) camera = stroke.camera;
    else camera = this.shownAim(camera);
    // the wide view leaves out the thrower's tools: the circle, the arc, the
    // dial and the minimap (the whole pitch is in view)
    const marker =
      !wide && aim.marker && aim.marker.shown !== false ? aim.marker : null;
    // Keep the pitch under the contact while the session works out its new
    // aim and stance. Resume the regular camera when the contact is over.
    if (!stroke) {
      if (marker) {
        const p = project(camera, marker.x, marker.y, 0);
        this.pan(p ? p[0] : 200, dt);
      } else this.pan(200, dt, true);
    }
    this.begin();
    // The engine gives wind in the thrower's local axes. Its stance supplies
    // their orientation in the current camera's pitch frame.
    const facing = aim.thrower?.facing === -1 ? -1 : 1;
    this.weatherWind = aim.wind
      ? { x: facing * (aim.wind.x ?? 0), y: facing * (aim.wind.y ?? 0) }
      : null;
    const guide = stroke ? directPlan(stroke) : null;
    const arc =
      !wide && (!direct || this.planWanted()) && Array.isArray(aim.arc)
        ? aim.arc.map((q) => (Array.isArray(q) ? q : [q.x, q.y, q.z]))
        : null;
    this.world(camera, {
      surface: v.surface,
      set: v.set,
      items: this.items,
      advantageY: aim.advY ?? null,
      // the Kid line (a Kid match, engine 0.15): dots and two cones
      kidY: kidLineOf(aim),
      marker: marker ? { x: marker.x, y: marker.y, r: marker.r } : null,
      arc,
      thrower: aim.thrower
        ? { x: aim.thrower.x, y: aim.thrower.y, facing: aim.thrower.facing }
        : null,
    });
    this.css();
    const watching = !may || !!aim.watching;
    let coach = null;
    // a card that dims the pitch (the hand-off, the lobby, the options card):
    // nothing of the aim's controls round it, the meter included
    const covered = this.modal > 0 || !!(this.cards?.open && this.cards.dims);
    if (!wide && covered) {
      this.drawMap(aim, this.viewData?.minimap?.pieces || this.items);
      this.meterShown = null;
    } else if (!wide) {
      this.drawMap(aim, this.viewData?.minimap?.pieces || this.items);
      const st = {
        ...dial,
        grabbed: this.ptr?.kind === "dial" || this.ptr?.kind === "swipe",
        // a finger holding the clock from beside the ring (the track)
        finger:
          this.ptr?.kind === "dial" && this.ptr.outside
            ? [this.ptr.x, this.ptr.y]
            : null,
      };
      const nudge = this.nudgeFor(dt, st, may && !watching);
      if (this.touchPrompts && !watching && this.L.meter !== "linear") {
        if (st.prompt === "WIND BACK") st.prompt = "PULL DOWN ↓";
        if (st.prompt === "FLICK!") st.prompt = "FLICK UP!";
      }
      if (watching && !st.prompt) st.prompt = "WATCH";
      if (watching) {
        // a turn this player watches (the computer's, or someone else's on
        // a shared pitch): the meter faded, its WATCH on the thrower's team
        // colour (the 1.0 design: "the header, a WATCH tab in the computer's
        // colour and the faded meter")
        const team = TEAM[this.need?.side];
        st.faded = true;
        if (team && st.prompt === "WATCH") {
          st.promptFill = team.fill;
          st.promptInk = team.text;
        }
      } else st.distance = distanceWords(aim);
      if (direct) {
        const paint = directPaint(v.scene);
        this.meterShown = {
          distance: st.distance,
          prompt: "Touch, draw, swipe",
          faded: false,
          direct: true,
        };
        const inkast =
          this.result?.age < tune.flagFor && this.result.directInkast;
        if (inkast && !stroke) {
          drawDirectInkast(
            this.ctx,
            this.screenOf(inkast.first),
            this.screenOf(inkast.rest),
            paint,
          );
        }
        drawDirectFlight(
          this.ctx,
          this.view,
          camera,
          stroke && directFlight(stroke, guide),
          paint,
        );
        drawDirect(
          this.ctx,
          this.L,
          this.meterSide,
          aim.projectile === "kubb",
          stroke,
          guide,
          paint,
        );
      } else {
        // the one throw's heads-up display (render/throw-hud.js): this player's
        // own, or the computer's and another player's swing as the engine draws it
        if (this.timedOn() && !watching)
          this.drawTimedMeter(st, { ghost: !!nudge?.timed });
        else if (this.timedOn()) this.drawHudMeter(st, st.faded ? 0.55 : 1);
        else this.drawMeter(st);
      }
      if (nudge?.timed) this.drawGhostOn(nudge, st);
      else if (nudge) this.drawNudgeOn(nudge, st);
      // the coach is words for the thrower: not while watching, nor over
      // the nudge's ghost, which shows the same stroke
      coach =
        watching || direct || this.nudgeShown || this.timedOn()
          ? null
          : coachFor({
              throws: this.nudge.throws,
              slow: this.coachSlow,
              short: this.coachShort,
              dial,
            });
      // the king in the line (engine 1.13.0): this player's own aim only, on every
      // meter, Direct included, and over the nudge too (coach.js withKing)
      if (!watching) coach = withKing(coach, { king: !!aim.kingInLine, dial });
    }
    const res =
      this.result && this.result.age < tune.flagFor ? this.result : null;
    this.hud.update({
      aim,
      need: this.need,
      aiming: !this.modal && !this.cards?.open,
      mayAct: may && !watching,
      practice: this.mode === "practice",
      watching,
      // the meter says WATCH itself (on the thrower's colour): no pill too
      meterWatch: watching && !wide,
      meter: wide ? null : this.meterShown,
      flag: res && res.flag,
      verdicts: res && res.verdicts,
      restText: res && res.restText,
      layout: this.L,
      who: this.whoActs?.(this.need) ?? null,
      wide,
      caption: this.captionWanted(),
      coach,
      noStand: this.timedOn(),
      // the king as drawn, for the words to keep off it (hud.js showCoach)
      kingBox: coach?.king
        ? this.pieceBox(this.items?.find((it) => it.kind === "king"))
        : null,
    });
    // the Kid or advantage line's chip under the header: the verdict stands under it
    const adv = !wide && !!aim?.advText;
    if (adv !== !!this.advShown) {
      this.advShown = adv;
      this.placeRoom();
    }
  }

  // Which slider's caption shows: the one held, or the last one through the
  // side view's peek after it is let go (hud.js showCaption).
  captionWanted(now = performance.now()) {
    if (this.standDrag) return "stand";
    if (this.slide) return this.slide.what;
    if (now < this.standPeekUntil) return "stand";
    return now < this.slidePeekUntil ? this.slideLast : null;
  }

  drawMap(aim, pieces, extra = {}) {
    // not drawn where a narrow wide canvas has no room for it (layout.js planAt)
    if (!this.L.minimap) return;
    const v = this.viewData || {};
    const mapPaint = this.stage.look?.mapPaint;
    drawMinimap(this.ctx, this.L.minimap, {
      ...(mapPaint ? { mapPaint, terrain: this.shownTerrain() } : {}),
      items: pieces,
      thrower: aim?.thrower || null,
      aim: aim?.marker ? { x: aim.marker.x, y: aim.marker.y } : null,
      marker: aim?.marker?.shown !== false ? aim?.marker : null,
      advantageY: aim?.advY ?? v.minimap?.advY ?? null,
      kidY: aim ? kidLineOf(aim) : (v.minimap?.kidY ?? null),
      wind: aim?.wind || v.minimap?.wind || null,
      surface: v.surface,
      ...extra,
    });
  }

  drawPlay(s, now) {
    const p = this.play;
    const v = this.viewData || {};
    // a tall view keeps the pan it had at the release
    this.pan(this.panX, 0);
    this.begin();
    // a throw is never watched from the side view
    this.planMix = 0;
    const shot = this.shownAim(s.camera);
    this.world(shot, {
      surface: v.surface,
      set: v.set,
      items: s.items,
      projectileIds: playbackProjectileIds(s, p.rec),
      reduced: this.reduced,
      advantageY: this.out?.aim?.advY ?? null,
      kidY: kidLineOf(this.out?.aim),
    });
    this.css();
    const wide = !!this.wide;
    if (!wide) {
      const pid = p.rec.projectile && p.rec.projectile.id;
      const proj = s.items.find((it) => it.id === pid);
      this.drawMap(null, s.items, {
        baton: proj ? { x: proj.x, y: proj.y } : null,
        advantageY: this.out?.aim?.advY ?? null,
        kidY: kidLineOf(this.out?.aim),
        wind: this.out?.aim?.wind || null,
      });
      if (s.dial && this.meter !== "direct") {
        // the hidden meter holds the tap's arm, then fades, through the flight too
        if (this.timedOn()) this.drawTimedMeter({ ...s.dial, prompt: null });
        else this.drawMeter({ ...s.dial, prompt: null });
      }
    }
    // the bursts at their anchors, in real time (smaller over the whole pitch)
    const size = wide
      ? Math.max(70, Math.min(this.W, this.H) * tune.wideBurst)
      : Math.max(90, Math.min(this.W, this.H) * 0.3);
    for (const b of p.bursts) {
      if (!(b.realAt > 0)) continue;
      const pt = projectView(
        this.view,
        this.viewCam(shot),
        b.anchor.x,
        b.anchor.y,
        b.anchor.z,
      );
      if (!pt) continue;
      drawBurst(this.ctx, pt[0], pt[1], b.kind, (now - b.realAt) / 1000, {
        size,
      });
    }
    const res = this.result;
    this.hud.update({
      aim: this.out?.aim,
      need: this.need,
      playing: !p.done,
      slow: p.slow,
      practice: this.mode === "practice",
      flag: res && res.flag,
      verdicts: res && res.verdicts,
      restText: res && res.restText,
      layout: this.L,
      wide,
    });
  }

  // Crop the engine's baseline perspective around the inkasts. Leave room for
  // the end numbers and neighbouring standing kubbs on all four sides.
  throwerRaiseFit(need) {
    const points = (need.lying || [])
      .map(({ pose }) => project(need.camera, pose.x, pose.y, 0))
      .filter(Boolean);
    if (!points.length) return null;
    const xs = points.map(([x]) => x);
    const ys = points.map(([, y]) => y);
    const left = Math.min(...xs),
      right = Math.max(...xs);
    const top = Math.min(...ys),
      bottom = Math.max(...ys);
    const k = Math.min(
      5 * Math.min(this.W / 400, this.H / 240),
      (this.W * 0.8) / (right - left + 32),
      (this.H * 0.4) / (bottom - top + 24),
    );
    return {
      k,
      ox: this.W / 2 - (k * (left + right)) / 2,
      oy: this.H * 0.45 - (k * (top + bottom)) / 2,
    };
  }

  drawStill() {
    const n = this.raiseNeed();
    if (!n || this.quiet) return;
    const v = this.viewData || {};
    const still = n.kind === "raise" || n.kind === "punish";
    // engine 1.4's raise camera (the whole group, from the raiser's end) is fitted to
    // the box the view was given: the frame's own fit
    if (n.kind === "raise" && n.camera) {
      this.fit =
        this.raiseFromThrower && n.camera.kind === "end"
          ? this.throwerRaiseFit(n)
          : null;
    } else if (still)
      this.fit = stillFit(
        this.W,
        this.H,
        n.kind === "raise" ? tune.raiseZoom : 1,
        // a phone on its side: the near baseline above the panel's bar
        n.kind === "punish"
          ? { lowest: punishNearY(), bottom: this.L?.safe?.bottom || 0 }
          : undefined,
      );
    else this.pan(200, 0, true);
    this.begin();
    if (n.kind === "raise") {
      if (this.raiseHint && performance.now() > this.raiseHint.until)
        this.raiseHint = null;
      const hint = this.raiseHint?.i ?? null;
      const sel = this.raiseSel ?? hint;
      const drag = this.raiseDrag;
      // the kubb: tipped part way up while it is dragged, else lying
      const items = settleItems(n, drag ? null : n.pose);
      if (drag) items.push(tiltItem(n, drag.i, drag.t));
      this.world(raiseCam(n), {
        surface: v.surface,
        set: v.set,
        items,
        footprints: (n.ends || []).map((e, i) => ({
          x: e.pose.x,
          y: e.pose.y,
          angle: e.pose.angle,
          chosen: i === sel,
          allowed: e.ok !== false,
        })),
      });
      this.css();
      this.drawEndLabels(n, sel);
      if (this.phase === "raise") this.describeRaise(n);
    } else if (n.kind === "punish") {
      const at = this.punishAt || n.cursor;
      const ok = !this.punishCheck || this.punishCheck.ok !== false;
      const items = settleItems(n, null);
      items.push(
        poseItem(n.kubb, "kubb", {
          x: at.x,
          y: at.y,
          standing: true,
          angle: 0,
        }),
      );
      this.world(punishCamera(n), {
        surface: v.surface,
        set: v.set,
        items,
        keepOut: (n.keepOut || []).map((k) => ({ x: k.x, y: k.y, r: k.r })),
        footprints: [{ x: at.x, y: at.y, angle: 0, chosen: true, allowed: ok }],
      });
      this.css();
    } else {
      this.world(v.camera || this.out?.camera, {
        surface: v.surface,
        set: v.set,
        items: this.items,
      });
      this.css();
    }
    this.cards?.tick?.(this);
    this.hud.update({
      aim: n.kind === "throw" ? this.out?.aim : null,
      need: n,
      watching: this.phase === "wait",
      practice: this.mode === "practice",
      layout: this.L,
      who: n.kind === "togo" ? togoWaiting(n) : (this.whoActs?.(n) ?? null),
      wide: !!this.wide,
    });
  }

  // The ends' numbers beside their footprints on the raise screen; `lit`
  // the end drawn chosen (a drag past half way, or the allowed end's hint).
  drawEndLabels(n, lit = this.raiseSel) {
    // a watcher's moved camera shows the whole pitch, not the close-up they label
    if (this.viewCam(null) !== null) return;
    const ctx = this.ctx;
    this.endPoints().forEach((q, i) => {
      const e = n.ends[i];
      if (!q) return;
      const pt = [q.lx, q.ly];
      const r = raiseTune.labelR0;
      ctx.fillStyle = "#16130f";
      ctx.beginPath();
      ctx.arc(pt[0] + 3, pt[1] + 3, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle =
        e.ok === false ? "#c9c2b0" : i === lit ? "#f2b705" : "#fbf6ea";
      ctx.beginPath();
      ctx.arc(pt[0], pt[1], r, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = "#16130f";
      ctx.stroke();
      ctx.fillStyle = "#16130f";
      ctx.font = `22px "Londrina Solid", system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(i + 1), pt[0], pt[1] + 1);
    });
  }

  // Where the ends' footprints (x, y) and their numbered labels (lx, ly)
  // sit in view px (for taps and tests).
  endPoints() {
    const n = this.raiseNeed();
    if (!n || n.kind !== "raise") return [];
    const cam = raiseCam(n);
    return (n.ends || []).map((e) => {
      const p = projectView(this.view, cam, e.pose.x, e.pose.y, 0);
      // the label: just past the footprint's outer edge, along the kubb from its
      // middle, its circle clear of the footprint (raiseTune.labelGap px) however
      // small the camera draws it
      const dx = e.pose.x - n.pose.x,
        dy = e.pose.y - n.pose.y;
      const l = Math.hypot(dx, dy) || 1;
      const q = projectView(
        this.view,
        cam,
        e.pose.x + (dx / l) * 0.035,
        e.pose.y + (dy / l) * 0.035,
        0,
      );
      if (!p || !q) return null;
      const ex = q[0] - p[0],
        ey = q[1] - p[1];
      const el = Math.hypot(ex, ey) || 1;
      const out = raiseTune.labelR0 + raiseTune.labelGap;
      return {
        x: p[0],
        y: p[1],
        lx: q[0] + (ex / el) * out,
        ly: q[1] + (ey / el) * out,
        ok: e.ok !== false,
      };
    });
  }

  // The canvas's label while raising, for a screen reader: which end lies
  // where, which the rules refuse, and how to choose.
  describeRaise(n) {
    const pts = this.endPoints();
    const parts = (n.ends || []).map((e, i) => {
      const q = pts[i];
      const other = pts[1 - i];
      const where =
        q && other ? (q.lx < other.lx ? " on the left" : " on the right") : "";
      return `end ${i + 1}${where}${e.ok === false ? ` (${(e.why || "blocked").toLowerCase()})` : ""}`;
    });
    const label = `The pitch. A kubb lying, to be stood up: ${parts.join(", ")}. Tap the kubb nearer the end to stand it on, or use the END buttons.`;
    if (this.canvas.getAttribute("aria-label") !== label) {
      this.canvas.setAttribute("aria-label", label);
      this.canvas.dataset.raiseLabel = "1";
    }
  }

  // ---------- input ----------

  listen(el, ev, fn, opts) {
    el.addEventListener(ev, fn, opts);
    this.listeners.push([el, ev, fn, opts]);
  }

  bindInput() {
    const c = this.canvas;
    if (this.swipeLayout) {
      this.listen(c, "pointerover", (e) => {
        this.touchPrompts = e.pointerType === "touch";
      });
    }
    this.listen(c, "pointerdown", (e) => this.down(e));
    this.listen(c, "pointermove", (e) => this.move(e));
    this.listen(c, "pointerup", (e) => this.up(e, false));
    this.listen(c, "pointercancel", (e) => this.up(e, true));
    this.listen(c, "lostpointercapture", (e) => {
      if (this.ptr && this.ptr.id === e.pointerId) this.up(e, true);
    });
    this.listen(c, "contextmenu", (e) => e.preventDefault());
    this.listen(c, "wheel", (e) => this.wheel(e), { passive: false });
    this.listen(window, "keydown", (e) => this.keyDown(e));
    this.listen(window, "keyup", (e) => {
      this.keys.delete(e.code);
      if (
        this.keyPull &&
        !this.oneKey &&
        (e.code === "Space" || e.code === "Enter")
      )
        this.keySwing(e.timeStamp / 1000);
      this.freeCam.key(e.code, false);
    });
    this.listen(window, "blur", () => this.releaseAll());
    this.listen(window, "resize", () => this.resize());
    this.listen(window, "orientationchange", () => this.resize());
  }

  pos(e) {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  down(e) {
    this.sound?.unlock();
    // the timed release: while the swing sweeps, a press anywhere is the tap
    if (this.timedSwing) {
      e.preventDefault();
      const stroke = this.timedSwing;
      this.timedSwing = null;
      if (!this.modal && this.phase === "aim" && this.mayAct())
        this.timedTap(stroke, e.timeStamp / 1000);
      return;
    }
    // a second finger: where the thrower stands, by two fingers swiped left or right
    if (this.ptr && this.twoFingers(e)) return;
    if (this.modal || this.ptr || this.directPending) return;
    // a watched raise: a tap skips to its end
    if (this.phase === "lift" && !this.freeOn()) {
      e.preventDefault();
      this.skipLifts();
      return;
    }
    this.aimInput();
    const { x, y } = this.pos(e);
    // a watcher's free camera takes every press on the pitch (docs/OBSERVER.md)
    if (this.freeOn()) {
      const mouse = e.pointerType === "mouse";
      if (
        this.freeCam.down({
          id: e.pointerId,
          x,
          y,
          button: e.button,
          shift: e.shiftKey,
          mouse,
        })
      ) {
        e.preventDefault();
        try {
          this.canvas.setPointerCapture(e.pointerId);
        } catch {
          /* a synthetic pointer has nothing to capture */
        }
        return;
      }
    }
    const touch = e.pointerType !== "mouse";
    let kind = null;
    let grab = 0;
    let outside = false;
    let raiseShape = null;
    let stroke = null;
    if (this.phase === "aim" && this.mayAct() && this.meter === "direct") {
      if (e.button !== 0 || this.frozen || this.zenPause > 0) return;
      const aim = this.out?.aim;
      // the camera the pitch is drawn through (the pitch camera with ?view=pitch), so the
      // piece picked is the one under the finger and the stroke keeps that picture
      const camera = this.shownAim(this.out?.camera);
      if (
        !camera ||
        !aim?.controls?.arc ||
        !aim.plan ||
        !aim.marker ||
        !aim.thrower
      )
        return;
      const fixedTarget = this.need.kind === "togo";
      const grip = directGrip(this.W, this.H, this.meterSide, this.L.safe);
      const onGrip = Math.abs(x - grip.x) <= 26 && Math.abs(y - grip.y) <= 32;
      if (!onGrip && !fixedTarget) {
        const piece =
          aim.projectile === "baton"
            ? directPieceAt(this.view, camera, this.items, x, y)
            : null;
        const spot = piece || this.ground(x, y);
        if (!spot || (!piece && !this.aimable(x, y))) return;
        this.aimResult(this.engine.setTarget(spot.x, spot.y, !!piece));
      }
      kind = "direct";
      this.planOff();
      this.slide = null;
      this.standDrag = null;
      stroke = beginDirect(
        x,
        y,
        e.timeStamp / 1000,
        this.W,
        this.H,
        this.out.aim,
        fixedTarget,
      );
      stroke.camera = { ...camera };
      this.nudge.meterPressed();
    } else if (this.phase === "aim" && this.mayAct()) {
      this.nudge.input();
      const linear = this.L.meter === "linear";
      const g = linear ? this.linearG() : dialGeometry(this.L.dial);
      const aim = this.out?.aim || {};
      const swipe = !linear && this.swipeEnabled && e.pointerType === "touch";
      // The painted control is in front of the pitch. Its face keeps the
      // press even where the projected stance or target lies underneath it.
      // The linear meter is grabbed by its knob, which is home: the press is
      // the arm at 6 wherever on the knob it lands, and the rest of the body
      // only keeps the press from the pitch.
      // On a wide canvas a finger grabs the knob across its channel only, and
      // the rest of the body is throw zone (layout.js linearFirst).
      const onLinear = linear
        ? linearFirst(this.L, g, x, y, {
            touch,
            reach: touch ? linearTune.grabTouch : linearTune.grabMouse,
          })
        : null;
      const onDial = linear
        ? onLinear === "dial"
        : swipe
          ? Math.hypot(x - g.cx, y - g.cy) <= g.r
          : hitTest(g, x, y);
      // the target's ring (target-ring.js): a press on it is the aim's, whatever the
      // linear meter's body, its zone or the clock's outer reach would make of it; only
      // the knob and the clock's ring come before it (the owner, 2026-11-27)
      const ring = this.targetRing();
      if (onDial) kind = swipe ? "swipe" : "dial";
      else if (onRing(ring, x, y)) kind = "target";
      else if (onLinear) kind = onLinear;
      else if (
        this.near(aim.marker, x, y, touch ? tune.grabTouch : tune.grabMouse)
      )
        kind = "target";
      else if (this.near(aim.thrower, x, y, touch ? 44 : 26)) kind = "stance";
      else if (swipe && y >= this.H / 2) kind = "swipe";
      // a finger beside the clock's ring, where it hides nothing: the arm is
      // the angle about the centre as on the ring (touch only)
      // Where a tap could aim (the far half of the pitch lies under the
      // track on a wide canvas) the press waits to see which it is: a tap
      // still aims, a drag turns the arm (move).
      else if (!linear && !swipe && touch && trackHit(g, x, y)) {
        kind = this.aimable(x, y) ? "track" : "dial";
        outside = true;
      }
      // the linear meter's throw zone: a tap there aims as any tap does; a
      // drag becomes the stroke (move)
      else if (
        linear &&
        inLinearZone(this.L, x, y, {
          touch,
          zoneFrom: tune.zoneFrom,
          narrow: zoneNarrows(this.L, ring, tune.zoneFrom),
        })
      )
        kind = "zone";
      else kind = "tap";
      // the hidden meter: a press anywhere on the pitch (the owner, 2026-12-04: "when
      // you start pulling down, then it just kind of automatically starts doing that")
      // waits to see whether it pulls down (the throw, the heads-up display summoned
      // over the press) or is a tap or another drag (the aim, as ever)
      if (
        this.hiddenOn() &&
        (kind === "dial" ||
          kind === "swipe" ||
          kind === "track" ||
          kind === "zone" ||
          kind === "none" ||
          kind === "tap")
      )
        kind = "summon";
      // the timed release: a press on the clock, beside it, or low on a touchscreen
      // (where there is nothing to aim at) is the pull; a tap higher up still aims
      else if (
        this.timedOn() &&
        (kind === "dial" ||
          kind === "swipe" ||
          kind === "track" ||
          kind === "zone" ||
          kind === "none" ||
          (touch && kind === "tap" && y >= this.H * 0.6))
      ) {
        kind = "timed";
        stroke = beginTimed(
          y,
          e.timeStamp / 1000,
          this.pullUnit(y),
          this.throwLevel,
        );
        this.timedLast = null;
        this.planOff();
        this.nudge.meterPressed();
      }
      if (kind === "swipe") {
        this.sampleTouch(e, "down");
        this.planOff();
      }
      // the nudge stops on any press on the meter, the finger track or the
      // throw zone
      if (kind === "dial" || kind === "swipe") this.nudge.meterPressed();
      else if (kind === "none") this.nudge.meterPressed();
      else if (kind === "zone" || kind === "track") this.nudge.zonePressed();
      if (kind === "dial") {
        if (linear) grab = y - g.y0;
        this.dialArm = linear ? 0 : armAt(g, x, y);
        this.dialNext = null;
        this.dialFresh = true;
        this.dialAcc = 0;
        this.planOff();
      }
    } else if (this.phase === "raise" || this.phase === "punish") {
      kind = this.phase;
      if (kind === "punish") this.punishPointer(x, y);
      // a press on the kubb may become a drag that tips it up (move)
      if (kind === "raise") {
        let g = this.raiseShape();
        // engine 1.4: a press on another lying kubb picks it (raise in any order)
        if (
          !onKubb(g, x, y) &&
          this.mayAct() &&
          numberedEndAt(this.endPoints(), x, y) == null
        ) {
          const id = this.otherLyingAt(x, y);
          if (id) {
            this.raiseKubb = id;
            this.cards?.clearPanel?.();
            g = this.raiseShape();
          }
        }
        raiseShape = onKubb(g, x, y) ? g : null;
      }
    } else if (this.phase === "play") kind = "none";
    if (!kind) return;
    e.preventDefault();
    // a finger moves the circle relatively, at half its own travel, from
    // where the circle was: it never jumps under the finger and the finger
    // never hides it (relAim). Kept: the circle's screen point and the camera
    // at the press. A mouse drags the circle itself, as before.
    let rel = null;
    if (touch && (kind === "target" || kind === "tap" || kind === "summon")) {
      const at = this.screenOf(this.out?.aim?.marker);
      if (at) rel = { x: at.x, y: at.y, cam: this.aimCameraShown() };
    }
    this.ptr = {
      id: e.pointerId,
      kind,
      x0: x,
      y0: y,
      x,
      y,
      moved: false,
      grab,
      outside,
      meter: this.phase === "aim" && kind === "none",
      rel,
      raiseShape,
      stroke,
      t0: e.timeStamp / 1000,
    };
    try {
      this.canvas.setPointerCapture(e.pointerId);
    } catch {
      /* a synthetic pointer has nothing to capture */
    }
  }

  shownTerrain() {
    const pitch = this.pitchForScene(this.stage?.id);
    return pitch ? terrainView(pitch, this.pitchFrame()) : null;
  }

  aimCameraShown() {
    return this.ptr?.kind === "direct"
      ? this.ptr.stroke.camera
      : this.shownAim(this.out?.camera);
  }

  // A ground point's place on the screen (CSS px) under the displayed aim camera.
  screenOf(pt) {
    const camera = this.aimCameraShown();
    if (!pt || !camera) return null;
    const p = projectView(
      this.view,
      camera,
      pt.x,
      pt.y,
      this.shownTerrain()?.height(pt.x, pt.y) ?? 0,
    );
    return p ? { x: p[0], y: p[1] } : null;
  }

  // A standing piece's box on the screen (CSS px) under the displayed aim camera:
  // its foot and its top, hw either side of its middle (the king: 0.3 m tall with its
  // crown, 0.09 m across), or null.
  pieceBox(pt, { hw = 0.06, h = 0.34 } = {}) {
    const camera = this.aimCameraShown();
    if (!pt || !camera) return null;
    const xs = [];
    const ys = [];
    for (const dx of [-hw, hw])
      for (const dy of [-hw, hw])
        for (const z of [0, h]) {
          const p = projectView(this.view, camera, pt.x + dx, pt.y + dy, z);
          if (p) (xs.push(p[0]), ys.push(p[1]));
        }
    if (!xs.length) return null;
    const x = Math.min(...xs);
    const y = Math.min(...ys);
    return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
  }

  // The target's ring on the screen as the aim draws it (target-ring.js), or null.
  targetRing() {
    const cam = this.aimCameraShown();
    if (!cam) return null;
    const terrain = this.shownTerrain();
    return targetRing(this.out?.aim?.marker, (x, y) =>
      projectView(this.view, cam, x, y, terrain?.height(x, y) ?? 0),
    );
  }

  near(pt, x, y, r) {
    const p = this.screenOf(pt);
    return !!p && Math.hypot(p.x - x, p.y - y) <= r;
  }

  // Would a tap at (x, y) put the target circle there?
  aimable(x, y) {
    const g = this.ground(x, y);
    return !!g && g.y > 0.5;
  }

  ground(x, y, cam = this.aimCameraShown()) {
    return cam ? groundUnder(this.view, cam, x, y, this.shownTerrain()) : null;
  }

  // Where a finger's aim drag puts the circle: the circle's screen point at
  // the press plus half the finger's travel since (tune.touchAim), on the
  // ground under the camera of the press (the aim camera follows the circle,
  // so the press's camera keeps the drag steady). As the iPhone's: a tap
  // places, a drag nudges.
  relAim(p) {
    const k = tune.touchAim;
    return this.ground(
      p.rel.x + (p.x - p.x0) * k,
      p.rel.y + (p.y - p.y0) * k,
      p.rel.cam,
    );
  }

  move(e) {
    if (this.freeCam.pointers.has(e.pointerId)) {
      const { x, y } = this.pos(e);
      if (this.freeOn()) this.freeCam.move({ id: e.pointerId, x, y });
      e.preventDefault();
      return;
    }
    const p = this.ptr;
    if (p?.kind === "two") return this.twoMove(p, e);
    if (!p || p.id !== e.pointerId) return;
    if (p.kind === "timed") {
      for (const sample of e.getCoalescedEvents?.() || [])
        trackTimed(p.stroke, this.pos(sample).y);
      trackTimed(p.stroke, this.pos(e).y);
      return;
    }
    if (p.kind === "summon") {
      const { x, y } = this.pos(e);
      const dx = x - p.x0;
      const dy = y - p.y0;
      if (Math.hypot(dx, dy) <= tune.tapSlop) return;
      if (dy > Math.abs(dx) * 0.6 && this.phase === "aim" && this.mayAct()) {
        // a pull down: the throw, the clock summoned over the press
        p.kind = "timed";
        p.moved = true;
        p.stroke = beginTimed(p.y0, p.t0, this.pullUnit(p.y0), this.throwLevel);
        this.summonAt(p.x0, p.y0);
        this.timedLast = null;
        this.planOff();
        this.nudge.meterPressed();
        trackTimed(p.stroke, y);
        return;
      }
      // any other drag nudges the aim, as a drag on the pitch does
      p.kind = "tap";
    }
    if (p.kind === "direct") {
      for (const sample of e.getCoalescedEvents?.() || [])
        this.directMove(p, sample);
      this.directMove(p, e);
      return;
    }
    if (p.kind === "swipe") {
      const samples = e.getCoalescedEvents?.() || [];
      for (const sample of samples) this.sampleTouch(sample);
      // Some browsers omit the dispatched event from the coalesced list.
      const last = samples.at(-1);
      if (
        !last ||
        last.timeStamp !== e.timeStamp ||
        last.clientX !== e.clientX ||
        last.clientY !== e.clientY
      )
        this.sampleTouch(e);
      return;
    }
    // The dial uses the latest event once a frame.
    const { x, y } = this.pos(e);
    p.x = x;
    p.y = y;
    if (Math.hypot(x - p.x0, y - p.y0) > tune.tapSlop) p.moved = true;
    if (p.kind === "zone" && p.moved) {
      // the stroke: from here on the press drives the knob relatively, as a
      // grab of the knob does (the press point is the knob's home). The
      // engine is fed the press, arm 0, first, then where the finger is
      // (aimFrame), so a stroke down arms the swing as a grab does.
      const g = this.linearG();
      p.kind = "dial";
      p.grab = p.y0 - g.y0;
      this.nudge.meterPressed();
      this.dialArm = 0;
      this.dialNext = armAtY(g, y - p.grab);
      this.dialFresh = true;
      this.dialAcc = 0;
      this.planOff();
    } else if (p.kind === "track" && p.moved) {
      // a drag beside the ring after all: the engine is fed the press where
      // it landed, then where the finger is, as a press on the ring is
      const g = dialGeometry(this.L.dial);
      p.kind = "dial";
      this.nudge.meterPressed();
      this.dialArm = armAt(g, p.x0, p.y0);
      this.dialNext = armAt(g, x, y);
      this.dialFresh = true;
      this.dialAcc = 0;
      this.planOff();
    } else if (p.kind === "dial") {
      const arm =
        this.L.meter === "linear"
          ? armAtY(this.linearG(), y - p.grab)
          : armAt(dialGeometry(this.L.dial), x, y);
      if (this.dialNext != null) this.dialNext = arm;
      else this.dialArm = arm;
      this.dialFresh = true;
    } else if (p.kind === "tap" && p.moved && p.rel) {
      // a finger's drag anywhere on the pitch moves the circle (relAim)
      p.kind = "target";
      const g = this.relAim(p);
      if (g) this.aimResult(this.engine.setTarget(g.x, g.y, false));
    } else if (p.kind === "target") {
      if (p.rel && !p.moved) return; // a finger on the circle: a tap, so far
      const g = p.rel ? this.relAim(p) : this.ground(x, y);
      if (g) this.aimResult(this.engine.setTarget(g.x, g.y, false));
    } else if (p.kind === "stance") {
      const g = this.ground(x, y);
      if (g) this.aimResult(this.engine.setStance(g.x, g.y));
    } else if (p.kind === "punish") this.punishPointer(x, y);
    else if (p.kind === "raise" && p.moved && p.raiseShape) this.raiseDragTo(p);
  }

  up(e, cancelled) {
    if (this.freeCam.up({ id: e.pointerId })) return;
    const p = this.ptr;
    if (p?.kind === "two") {
      // either finger lifted ends the stance swipe
      if (p.at.has(e.pointerId)) {
        this.ptr = null;
        this.standPeekUntil = performance.now() + tune.standPeek * 1000;
      }
      return;
    }
    if (!p || p.id !== e.pointerId) return;
    if (p.kind === "direct") {
      if (!cancelled && !this.modal && this.phase === "aim" && this.mayAct()) {
        this.directMove(p, e);
        const plan = directRelease(p.stroke, e.timeStamp / 1000);
        if (plan) {
          this.directPending = { stroke: p.stroke, plan };
          this.nudgeEnd = true;
        }
      }
    }
    // the timed release: letting go of the pull starts the swing
    if (p.kind === "timed" && !cancelled && !this.modal) {
      if (this.phase === "aim" && this.mayAct()) {
        trackTimed(p.stroke, this.pos(e).y);
        if (startTimed(p.stroke, e.timeStamp / 1000))
          this.timedSwing = p.stroke;
        else
          this.timedLast = {
            words: timedWords({ why: "pull" }),
            at: performance.now(),
          };
      }
    }
    if (p.kind === "swipe") {
      if (cancelled) this.cancelSwipe();
      else this.sampleTouch(e, "up");
    }
    this.ptr = null;
    if (p.kind === "dial") {
      this.dialArm = null; // the release
      this.dialNext = null;
      // the next engine frame says whether it threw (aimFrame)
      if (this.phase === "aim") this.nudgeEnd = true;
    } else if (p.meter) {
      // the linear meter's body away from its knob: never a throw
      this.nudge.pressEnded(false);
    } else if (p.kind === "target" && !cancelled) {
      // a finger's tap on the circle places it there, as any tap does
      const g = p.rel && p.moved ? this.relAim(p) : this.ground(p.x, p.y);
      if (g && (p.moved || !p.rel || this.aimable(p.x, p.y)))
        this.aimResult(this.engine.setTarget(g.x, g.y, true));
    } else if (
      ["tap", "zone", "track", "summon"].includes(p.kind) &&
      !p.moved &&
      !cancelled
    ) {
      // a tap on the pitch puts the circle there
      const g = this.ground(p.x, p.y);
      if (this.aimable(p.x, p.y))
        this.aimResult(this.engine.setTarget(g.x, g.y, true));
    } else if (p.kind === "raise") {
      // a drag on the kubb: past half way it stands on the end it was tipped
      // toward; short of that it lies back down and nothing is sent
      const drag = this.raiseDrag;
      this.raiseDrag = null;
      this.raiseSel = null;
      if (cancelled || this.phase !== "raise") return;
      if (!p.moved) {
        const i = this.raisePick(p.x, p.y);
        if (i != null) this.raiseTap(i);
      } else if (drag && drag.t >= raiseTune.stand) this.raiseTap(drag.i);
    }
  }

  punishPointer(x, y) {
    const g = this.ground(x, y, punishCamera(this.need));
    if (g) this.punishMove(g.x, g.y);
  }

  aimResult(r) {
    if (r && r.aim) this.out = { ...this.out, aim: r.aim, camera: r.camera };
  }

  sampleTouch(e, phase) {
    const { x, y } = this.pos(e);
    const unit = Math.min(this.W, this.H);
    this.touchSamples.push({
      phase,
      x: x / unit,
      y: y / unit,
      t: e.timeStamp / 1000,
    });
  }

  // The tap: the throw as touch samples, fed on the next frame as a swipe's are.
  timedTap(stroke, t) {
    const r = timedRelease(stroke, t);
    const plan = this.out?.aim?.plan;
    const off = r.why ? null : timedOff(stroke, r.stop, plan);
    this.timedLast = {
      words: timedWords(r, off),
      off,
      back: stroke.back,
      stop: r.stop,
      at: performance.now(),
    };
    if (r.why) return;
    this.touchSamples.push(...timedSamples(r));
    this.nudgeEnd = true;
  }

  directMove(p, e) {
    const { x, y } = this.pos(e);
    trackDirect(p.stroke, x, y, e.timeStamp / 1000);
  }

  cancelDirect() {
    if (this.ptr?.kind === "direct") {
      const { id } = this.ptr;
      this.ptr = null;
      if (this.canvas.hasPointerCapture(id))
        this.canvas.releasePointerCapture(id);
    }
    if (this.directPending) {
      this.directPending = null;
      this.nudgeEnd = false;
    }
  }

  cancelSwipe() {
    this.cancelDirect();
    // a timed swing let go and sweeping belongs to the input being cancelled
    this.timedSwing = null;
    this.keyPull = null;
    if (this.ptr?.kind === "swipe" || this.touchSamples.length) {
      if (this.ptr?.kind === "swipe") this.ptr = null;
      this.touchSamples = [{ phase: "cancel" }];
    }
  }

  // The wheel over the pitch: the free camera's closer and farther, and nothing else.
  // Where the thrower stands without a control (the owner, 2026-12-04: "stand, we're
  // going to make a 2-finger scroll, and ... left and right scroll on the web for
  // that"): two fingers swiped across the screen, or a sideways scroll (a trackpad's
  // two fingers, a mouse's tilt wheel), walk the stance along the line, the whole
  // screen's width the whole line. With the timed release (src/game/timed.js).
  standWanted() {
    return (
      this.timedOn() &&
      this.phase === "aim" &&
      !this.modal &&
      this.mayAct() &&
      !this.freeOn() &&
      !this.out?.aim?.watching
    );
  }

  // px sideways along the line; py up the screen steps forward (toward the
  // advantage line), down steps back: the screen's width is the line, its height the
  // ground from the farthest back to the farthest forward
  standBy(px, py = 0) {
    const span = standSpan(this.out?.aim);
    this.standStep(
      (px / Math.max(1, this.W)) * (span.x1 - span.x0),
      (-py / Math.max(1, this.H)) * (span.yFront - span.yBack),
    );
  }

  // A second finger down while the first is on the pitch: the first's press is let
  // go of (a pull not yet let go throws nothing), and the two walk the stance.
  twoFingers(e) {
    if (e.pointerType !== "touch" || e.pointerId === this.ptr.id) return false;
    if (!this.standWanted()) return false;
    const first = this.ptr;
    if (
      !["timed", "summon", "tap", "zone", "track", "dial", "none"].includes(
        first.kind,
      )
    )
      return false;
    e.preventDefault();
    const { x, y } = this.pos(e);
    const at = new Map([
      [first.id, [first.x ?? first.x0 ?? x, first.y ?? first.y0 ?? y]],
      [e.pointerId, [x, y]],
    ]);
    this.timedLast = null;
    this.summon = null;
    this.ptr = { kind: "two", id: first.id, at };
    this.nudge.input();
    return true;
  }

  twoMove(p, e) {
    if (!p.at.has(e.pointerId)) return;
    e.preventDefault();
    const { x, y } = this.pos(e);
    const [x0, y0] = p.at.get(e.pointerId);
    p.at.set(e.pointerId, [x, y]);
    // the middle of the two moves by half of one finger's move
    if ((x !== x0 || y !== y0) && this.standWanted())
      this.standBy((x - x0) / 2, (y - y0) / 2);
  }

  wheel(e) {
    if (
      !this.freeOn() &&
      Math.abs(e.deltaX) > Math.abs(e.deltaY) &&
      this.standWanted()
    ) {
      e.preventDefault();
      const px = e.deltaMode === 1 ? e.deltaX * 16 : e.deltaX;
      this.standBy(px);
      return;
    }
    if (!this.freeOn()) return;
    e.preventDefault();
    this.freeCam.wheel(e.deltaY, e.deltaMode);
  }

  releaseAll() {
    this.freeCam.cancel();
    this.cancelSwipe();
    this.keys.clear();
    this.planHeld = false;
    this.slide = null;
    if (this.ptr) {
      this.ptr = null;
      this.dialArm = null;
      this.dialNext = null;
    }
  }

  // Space or Enter on the throw: true when the key was the throw's. Space on a
  // focused button or field is that control's, never a throw.
  keyThrow(e) {
    const t = e.target;
    if (
      isTyping(t) ||
      (t &&
        t !== document.body &&
        t !== this.canvas &&
        t.closest?.("button, a, select, [role=button], [role=slider]"))
    )
      return false;
    if (e.repeat) {
      if (this.keyPull || this.timedSwing) e.preventDefault();
      return !!(this.keyPull || this.timedSwing);
    }
    const t1 = e.timeStamp / 1000;
    if (this.timedSwing) {
      e.preventDefault();
      const stroke = this.timedSwing;
      this.timedSwing = null;
      if (this.phase === "aim" && this.mayAct()) this.timedTap(stroke, t1);
      return true;
    }
    if (this.keyPull) {
      // One key: the second press ends the wind back
      e.preventDefault();
      this.keySwing(t1);
      return true;
    }
    if (
      this.phase !== "aim" ||
      !this.mayAct() ||
      this.ptr ||
      this.out?.aim?.watching
    )
      return false;
    e.preventDefault();
    this.cancelSwipe();
    this.keyPull = {
      stroke: beginTimed(0, t1, 1, this.throwLevel),
      at: performance.now(),
    };
    this.timedLast = null;
    this.planOff();
    this.nudge.meterPressed();
    return true;
  }

  // The keys' wind back, by time held: keyPullDps degrees a second to the most.
  keyPullTrack(now = performance.now()) {
    const k = this.keyPull;
    if (!k) return;
    k.stroke.back = Math.min(
      timedTune.maxBack,
      (tune.keyPullDps * Math.max(0, now - k.at)) / 1000,
    );
  }

  // The key let go (or One key's second press): the swing starts.
  keySwing(t) {
    const k = this.keyPull;
    this.keyPull = null;
    if (!k) return;
    this.keyPullTrack();
    if (startTimed(k.stroke, t)) this.timedSwing = k.stroke;
    else
      this.timedLast = {
        words: timedWords({ why: "pull" }),
        at: performance.now(),
      };
  }

  keyDown(e) {
    if (this.modal || e.metaKey || e.ctrlKey || e.altKey) return;
    const code = e.code;
    // the throw from the keyboard: Space (or Enter) held winds back, let go swings,
    // pressed again is the tap; with One key the wind back ends on a press too
    if ((code === "Space" || code === "Enter") && this.keyThrow(e)) return;
    if (
      code === "Escape" &&
      (this.ptr?.kind === "direct" || this.directPending)
    ) {
      this.cancelSwipe();
      e.preventDefault();
      return;
    }
    // a watched raise: a key skips to its end
    if (
      this.phase === "lift" &&
      !isTyping(e.target) &&
      !e.repeat &&
      !["Tab", "ShiftLeft", "ShiftRight"].includes(code)
    ) {
      if (this.skipLifts()) {
        e.preventDefault();
        return;
      }
    }
    // a watcher's camera keys (docs/OBSERVER.md); never while typing
    if (this.freeOn() && !isTyping(e.target) && this.freeCam.key(code, true)) {
      e.preventDefault();
      return;
    }
    const aimKeys = [
      "ArrowLeft",
      "ArrowRight",
      "ArrowUp",
      "ArrowDown",
      "KeyA",
      "KeyD",
      "KeyW",
      "KeyS",
    ];
    this.nudge.input();
    if (!isTyping(e.target)) this.aimInput();
    if (aimKeys.includes(code)) {
      this.keys.add(code);
      e.preventDefault();
      return;
    }
    if (e.repeat) return;
    if (code === "KeyR") this.planStep("arc", 1);
    else if (code === "KeyF") this.planStep("arc", -1);
    else if (code === "KeyQ") this.planStep("side", -1);
    else if (code === "KeyE") this.planStep("side", 1);
    else if (code === "ShiftLeft" || code === "ShiftRight" || code === "KeyB") {
      this.planHeld = true;
      const up = (u) => {
        if (u.code === code) {
          this.planHeld = false;
          window.removeEventListener("keyup", up);
        }
      };
      window.addEventListener("keyup", up);
    } else if (code === "Space" && this.phase === "play") this.skip();
    else return;
    e.preventDefault();
  }
}

// The throw's distance as the meter shows it beside the prompt, on an inverted
// tab: the plan's own distance, from the stance to the circle (session aimView's
// plan.dist), else the two points' (an older engine), in the canvas's capitals.
// metresWords says how it is rounded.
export function distanceWords(aim) {
  const p = aim?.plan;
  let d = Number.isFinite(p?.dist) ? p.dist : null;
  if (d == null && aim?.marker && aim?.thrower)
    d = Math.hypot(aim.marker.x - aim.thrower.x, aim.marker.y - aim.thrower.y);
  return metresWords(d);
}

// A distance in metres as the meter's tab writes it: to the tenth under
// `tenthsUnder` (a field kubb close in, where half a metre is a third of the
// throw: 1.5 m was read "2 M", a QA note of 2026-11-22), as the rail's "TARGET
// 2.3 M" and STAND's "0.8 M RIGHT" write theirs; to the whole metre from there
// out ("8 M"), where a tenth changes nothing a thrower does. Never under 0.1 M;
// null for no distance.
export const tenthsUnder = 5;
export function metresWords(d) {
  if (!Number.isFinite(d) || d <= 0) return null;
  const tenth = Math.max(0.1, Math.round(d * 10) / 10);
  return tenth < tenthsUnder ? `${tenth.toFixed(1)} M` : `${Math.round(d)} M`;
}

// A key pressed in a text box is the text's, not the camera's.
function isTyping(t) {
  const tag = t?.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || !!t?.isContentEditable;
}
