// The game engine for JavaScript (docs/ENGINE.md): kubb-engine (vendor/engine/,
// its core and session) in wasmoon's Lua 5.4, behind a few coarse calls that
// take and return plain objects. Browser and Node; no DOM.
//
//   import { Engine } from "../engine/index.js";
//   const engine = await Engine.create({ sources, wasmUrl, client: "web 0.1.0",
//     location: "throwingwood.com" });
//   const view = engine.newPractice({ surface: "grass" });
//   const out = engine.frame({ dt, arm, plan, move, walk });
//
// sources: the module map tools/lua-bundle.mjs writes ({ "core/world":
// "<lua>", "session/api": "<lua>", ... }), or a URL to fetch it from.
// wasmUrl: wasmoon's glue.wasm (the browser; Node finds it in node_modules
// when it is left out). Before anything else the engine is given its tune
// (the pointer's, the web's dial) and, when `client` is set, the label its
// game files carry ("web <package version>"; the engine's own otherwise).
// engine.version is the engine's version (version.lua), sent with records.
import { LuaFactory } from "wasmoon";

// The import shim (the Playdate's `import`): runs a module once, from the
// sources map. The session's one door is kubbCall (session/api.lua).
const BOOT = `
local imported = {}
function import(name)
  name = name:gsub("%.lua$", "")
  if imported[name] then return nil end
  imported[name] = true
  local s = __kubbSource(name)
  if not s then error("import: no module " .. name, 2) end
  return assert(load(s, "@" .. name))()
end
import "session/api"
`;

// Sliced throws (engine 1.7.0, its docs/SESSION.md "Sliced throws"): a throw computed a
// few milliseconds a frame instead of whole at the release. This is the one budget the
// page gives a slice, on the host's clock (`__kubbClock`): a quarter of a 60 Hz frame.
export const SLICE_MS = 4;

// What the engine takes while a job is in flight (its IN_FLIGHT_OK, the pure doors by
// prefix): read only, view settings and the job's own calls. Any other call needs the
// match whole, so the job is finished first (Engine.finish), exactly as an unsliced call
// would have computed it; `new`, `restore`, `restorePractice` and `replayLoad` replace the
// session and the engine drops the job with it, never completed.
const FLIGHT_OK = new Set([
  "advance",
  "finish",
  "flight",
  "showAt",
  "need",
  "view",
  "frameView",
  "aim",
  "aimState",
  "engineVersion",
  "scenes",
  "setWide",
  "setView",
  "setImpacts",
  "setClient",
  "recording",
  "sheet",
  "reasons",
  "replayInfo",
  "checkStart",
  "renameStart",
]);
const FLIGHT_DROPS = new Set([
  "new",
  "restore",
  "restorePractice",
  "replayLoad",
]);
// The pitch is fixed for a match (engine 1.10.0: no wear, no `groundRevision`, no
// `groundDelta`): its ground is fetched again only when a match, practice, restore or
// replay is installed (or a report's practice changes its surface: tools/reports.mjs),
// never while one is played or a replay is seeked.
const GROUND_REPLACES = new Set([
  ...FLIGHT_DROPS,
  "reset",
  "setSurface",
  "useTune",
]);
const FLIGHT_DOORS = /^(pitch|room|names|neighbours|record)\./;

export class EngineError extends Error {}
// A match from outside refused for its names (the engine's names.check): show "This
// match has a name the game did not make", never the message's places to a player.
export class NamesRefused extends EngineError {}

export class Engine {
  // Use Engine.create.
  constructor(lua, call) {
    this.lua = lua;
    this._kubbCall = call;
    this.version = null;
    this.features = [];
    // the sliced job in flight (sliced): { method, done }, or null
    this.job = null;
    // what the sliced calls have done in this Lua state: jobs that went in flight,
    // the slices they took and the longest (ms, the engine's own `worstMs`)
    this.flights = { jobs: 0, slices: 0, worstMs: 0 };
    // the budget of this engine's slices: SLICE_MS (a test may lower it, to keep a
    // throw in flight for many frames)
    this.sliceMs = SLICE_MS;
  }

  // Whether this engine offers `feature` (engineVersion's `features`, since 1.5.0).
  has(feature) {
    return this.features.includes(feature);
  }

  static async create({
    sources,
    wasmUrl,
    client,
    location,
    tune = "pointer",
  } = {}) {
    if (typeof sources === "string") {
      const res = await fetch(sources);
      if (!res.ok) throw new EngineError(`lua sources: ${res.status}`);
      sources = await res.json();
    }
    if (!sources || typeof sources !== "object")
      throw new EngineError("Engine.create needs the Lua sources map");
    const factory = new LuaFactory(wasmUrl);
    const lua = await factory.createEngine();
    // the host's clock, milliseconds: a sliced call's budget is spent on it (engine
    // 1.7.0; an older engine never reads it)
    lua.global.set("__kubbClock", () => performance.now());
    // undefined, not null, for a missing module: wasmoon turns it into nil
    lua.global.set("__kubbSource", (name) =>
      Object.hasOwn(sources, name) ? sources[name] : undefined,
    );
    await lua.doString(BOOT);
    const call = lua.global.get("kubbCall");
    if (typeof call !== "function")
      throw new EngineError("session/api did not load");
    const engine = new Engine(lua, call);
    // docs/SESSION.md "Starting" (vendor/engine): before the first new or restore.
    // `tune: null` gives none: the Tournament's neighbours (src/engine/neighbours-host.js)
    // run in an engine of their own that needs no tune and no client label.
    if (tune) engine.call("useTune", { name: tune });
    // `location` is the game file's Location line; without one the engine writes its own
    // ("Playdate"). It is in no snapshot or hash: only the files this page writes carry it.
    if (client)
      engine.call("setClient", {
        label: client,
        ...(location ? { location } : {}),
      });
    const v = engine.call("engineVersion");
    engine.version = v.version;
    // what this engine offers a shared match (since 1.5.0: applyFrom, rebuild,
    // togoBlind, reasons, snapshotEngine); [] for an older engine. Feature-detect with
    // engine.has(name), never by comparing versions (the engine's docs/CLIENTS.md "1.5").
    engine.features = Array.isArray(v.features) ? [...v.features] : [];
    // One model per engine instance. Replays can run a different minor.
    if (engine.has("pieceGeometry"))
      engine.geometry = engine.call("wood.geometry");
    return engine;
  }

  // The raw door: method name and argument text in, result text out.
  callText(method, argText = "") {
    let dropping = false;
    if (this.job) {
      if (FLIGHT_DROPS.has(method)) dropping = true;
      else if (!FLIGHT_OK.has(method) && !FLIGHT_DOORS.test(method)) {
        // finished, and any job its `done` started in turn, so this call meets no job
        // (a replay's NEXT THROW waiting on the throw goes on to the next one)
        for (let i = 0; this.job && i < 100; i++) this.finish();
      }
    }
    const text = this._kubbCall(method, argText);
    // the session goes, and the job and what waited on it with it: only once the
    // engine has taken the new one (a refused restore, a replay refused for its names,
    // leaves the session and its job as they were)
    if (dropping && typeof text === "string" && !text.startsWith('{"error":')) {
      this.job = null;
      this.idleWaiters = [];
    }
    if (
      GROUND_REPLACES.has(method) &&
      typeof text === "string" &&
      !text.startsWith('{"error":')
    )
      this.pitchGround = undefined;
    if (typeof text !== "string") throw new EngineError(`${method}: no result`);
    return text;
  }

  call(method, args) {
    const text = this.callText(
      method,
      args === undefined ? "" : JSON.stringify(args),
    );
    const out = JSON.parse(text);
    if (out && typeof out === "object" && !Array.isArray(out) && "error" in out)
      throw new EngineError(`${method}: ${out.error}`);
    return out;
  }

  // ---- sliced calls (engine 1.7.0, its docs/SESSION.md "Sliced throws") ----
  // `method` with `slice` on an engine that has `slices` and when `done` is given, else
  // the call as it always was. The first slice runs before it returns: an answer with
  // `inFlight: true` (a frame's release also carries its `action`) means the rest is
  // computed by advance (a slice a frame) or finish (now), and `done` is called with the
  // call's own answer, exactly the unsliced call's, once it is complete. Any other answer
  // is complete already and `done` is not called. One job at a time: a call made while
  // one is in flight that needs the match finishes it first (callText).
  sliced(method, args, done) {
    if (!done || !this.has("slices")) return this.call(method, args);
    const r = this.call(method, { ...args, slice: { budgetMs: this.sliceMs } });
    if (r?.inFlight === true && !r.flight?.done) {
      this.job = { method, done };
      this.flights.jobs += 1;
    } else this.noteFlight(r?.flight);
    return r;
  }

  // The job's next slice, within budgetMs of the host's clock. In flight: its answer
  // ({ inFlight, flight }); complete: the call's own answer, after `done` has had it. No
  // job: null.
  advance(budgetMs = this.sliceMs) {
    if (!this.job) return null;
    let r;
    try {
      r = this.call("advance", { budgetMs });
    } catch (err) {
      this.job = null; // the engine has dropped a job that failed
      throw err;
    }
    if (r?.inFlight === true && !r.flight?.done) return r;
    return this.complete(r);
  }

  // The job run to its end now, with no budget (a hidden tab, the page going away, a
  // call that needs the whole match): its answer, after `done` has had it. No job: null.
  finish() {
    if (!this.job) return null;
    let r;
    try {
      r = this.call("finish");
    } catch (err) {
      this.job = null;
      throw err;
    }
    return this.complete(r);
  }

  complete(r) {
    const j = this.job;
    this.job = null;
    this.noteFlight(r?.flight);
    // { idle } would be a job the engine no longer has (a session replaced): nothing
    // was completed, so nothing is told
    if (j && !r?.idle) j.done(r);
    // what waited for the match whole (whenIdle), once no job is in flight
    while (!this.job && this.idleWaiters?.length) this.idleWaiters.shift()();
    return r;
  }

  // fn now, or once the job in flight has completed (an action a player made while a
  // throw is still being computed: it goes in after it, as it would have whole).
  whenIdle(fn) {
    if (!this.job) return fn();
    (this.idleWaiters ??= []).push(fn);
  }

  noteFlight(f) {
    if (!f) return;
    this.flights.slices += f.slices || 0;
    if (f.worstMs > this.flights.worstMs) this.flights.worstMs = f.worstMs;
  }

  // ---- sessions ----
  newPractice(opts = {}) {
    return this.call("new", { ...opts, mode: "practice" });
  }
  newMatch(opts = {}) {
    return this.call("new", { ...opts, mode: "match" });
  }
  // snapshot: the text snapshot() gave (passed through untouched). This browser's own
  // snapshots only: one someone else sent goes through restoreChecked.
  restore(snapshot) {
    if (typeof snapshot !== "string")
      throw new EngineError("restore takes the snapshot text");
    const out = JSON.parse(this.callText("restore", snapshot));
    if (out && "error" in out) throw new EngineError(`restore: ${out.error}`);
    return out;
  }
  // A snapshot from outside (a pitch's, a kept match's) through the engine's strict
  // door (since 0.13.4, its docs/SESSION.md "Names"): refused, with nothing changed,
  // when a name or line in it is not one the game makes. The error is a NamesRefused,
  // whose message names places only, never the text.
  restoreChecked(snapshot) {
    if (typeof snapshot !== "string")
      throw new EngineError("restore takes the snapshot text");
    // since 1.5.0 also `strict`: a top-level field the engine never writes is refused
    const out = JSON.parse(
      this.callText(
        "restore",
        JSON.stringify({
          snap: snapshot,
          names: "check",
          ...(this.has("snapshotEngine") ? { strict: true } : {}),
        }),
      ),
    );
    if (out && "error" in out) {
      const E = /names not allowed/.test(out.error)
        ? NamesRefused
        : EngineError;
      throw new E(`restore: ${out.error}`);
    }
    return out;
  }
  // The canonical match as JSON text (the save, replay and hash input).
  snapshot() {
    const text = this.callText("snapshot");
    if (text.startsWith('{"error":'))
      throw new EngineError(`snapshot: ${JSON.parse(text).error}`);
    return text;
  }
  // A canonical match head whose score history is too large for the pitch wire.
  // Only the engine changes its representation, and only for engines that support it.
  snapshotTransfer(snapshot) {
    return this.has("snapshotTransfer")
      ? this.call("snapshotTransfer", { snap: snapshot }).snap
      : snapshot;
  }
  // Keep the canonical snapshot opaque, including the Lua number spellings.
  snapshotWithHash() {
    if (this.has("snapshotWithHash")) return this.call("snapshotWithHash");
    return { snap: this.snapshot(), ...this.hash() };
  }
  hash() {
    return this.call("hash");
  }

  // Fixed pitch coordinates in metres, sampled terrain heights in millimetres,
  // fetched once a match (GROUND_REPLACES says when it is fetched again).
  // A sliced rebuild can replace the match. Wait for it to finish naturally
  // before asking for its pitch; drawing must never finish a pending throw.
  ground() {
    if (!this.has("ground")) return null;
    if (!this.job && this.pitchGround === undefined) {
      const result = this.call("ground", { step: 0.5 });
      this.pitchGround = result.on ? result.pitch : null;
    }
    return this.pitchGround ?? null;
  }

  // ---- reading ----
  view() {
    return this.call("view");
  }
  // The view in the thrower's frame even in the wide view (reports).
  frameView() {
    return this.call("frameView");
  }
  need() {
    return this.call("need");
  }
  aim() {
    return this.call("aim");
  }
  recording() {
    return this.call("recording");
  }
  // The score sheet: { text, name, shown: [line, ...], done } for a match ({} in
  // practice). text is the game file in Planet Kubb Notation, positions included
  // (from 0.13.1 Notation 2's "@" and "*" position lines; before, "(@ ...)" comments on
  // the turn lines); shown is the file without them, as the screen shows it.
  sheet() {
    return this.call("sheet");
  }

  // ---- each frame ----
  // done: slice a release (sliced, above): its answer then has the `action` and
  // `inFlight`, no recording, and done gets the release's whole answer.
  frame(input = {}, done = null) {
    const a = { dt: input.dt ?? 1 / 60 };
    if (input.arm !== undefined && input.arm !== null) a.arm = input.arm;
    if (input.touch) a.touch = input.touch;
    if (input.plan) a.plan = true;
    if (input.move) a.move = input.move;
    if (input.walk) a.walk = input.walk;
    // the stamp on the action this frame makes (engine 0.18.0: a match's length)
    if (input.at) a.at = input.at;
    // the computer's throws and tip-ups run at 2 or 4 times (engine 1.4.0, solo only)
    if (input.speed === 2 || input.speed === 4) a.speed = input.speed;
    return this.sliced("frame", a, done);
  }

  // The computer's whole turn played at once (engine 1.4.0, docs/SESSION.md "The
  // computer's turn, fast"): { steps, need, view }; a solo match only. done: sliced.
  cpuPlay(opts = {}, done = null) {
    const a = {};
    if (opts.at) a.at = opts.at;
    if (opts.recordings) a.recordings = true;
    return this.sliced("cpuPlay", a, done);
  }
  showAt(t) {
    return this.call("showAt", { t });
  }

  // ---- a replay (session/replay.lua) ----
  // data: { setup, h0, log: [{ a, h }] } (src/net/lobby.js replayOf), or `start` (the
  // match's first snapshot) in place of `setup` (a share's start). Every result
  // carries `replay`: { i, total, turn, thrown, throws, differs, done }. While a
  // replay is loaded every action from outside is refused; new or restore ends it.
  // Every replay the web loads came from outside (a pitch's kept match, a share), so it
  // goes through the engine's strict door: refused, a NamesRefused, when a name in it
  // is not one the game makes (`snap` and `players` are checked when given).
  replayLoad(data) {
    try {
      return this.call("replayLoad", {
        setup: data.start ? undefined : data.setup,
        start: data.start ?? undefined,
        h0: data.h0 ?? undefined,
        log: data.log,
        snap: data.snap ?? undefined,
        players: data.players ?? undefined,
        names: "check",
      });
    } catch (err) {
      if (/names not allowed/.test(err?.message))
        throw new NamesRefused(err.message);
      throw err;
    }
  }
  // done: sliced (an engine without `slices` steps as it always did)
  replayStep(done = null) {
    if (!done || !this.has("slices")) return this.call("replayStep");
    return this.sliced("replayStep", {}, done);
  }
  replayBack() {
    return this.call("replayBack");
  }
  replayRewind() {
    return this.call("replayRewind");
  }
  // { ...info, held }: held while a computer's throw waits at its release
  replayInfo() {
    return this.call("replayInfo");
  }
  replayEnd() {
    return this.call("replayEnd");
  }

  // ---- the wide view (session/wide.lua) ----
  // box { left, top, right, bottom } in frame px turns it on: every camera
  // after this is the wide one and the pitch comes in the world frame.
  // null turns it off. Returns { camera, kind, farPx } or {}.
  setWide(box, kind) {
    return this.call("setWide", box ? { box, kind } : {});
  }
  // A view from one side (engine 1.4.0, docs/SESSION.md "A view from one side"): every
  // output in that side's frame, the other side's throws from its end; null turns it
  // off. The wide view wins while it is on. watch (engine 1.13.2): the camera the other
  // side's throws are watched through, "tv", "near", "side" or "target"; null, the end
  // camera.
  setView(side, box, watch = null) {
    if (!side) return this.call("setView", {});
    const a = { side };
    if (box) a.box = box;
    if (watch) a.watch = watch;
    return this.call("setView", a);
  }

  // ---- aiming ----
  setTarget(x, y, snap = false) {
    return this.call("setTarget", { x, y, snap });
  }
  nudgeTarget(dx, dy) {
    return this.call("nudgeTarget", { dx, dy });
  }
  // setStance() with no arguments: the stance follows the target again.
  setStance(x, y) {
    return this.call("setStance", x === undefined ? {} : { x, y });
  }
  stepArc(step) {
    return this.call("stepArc", { step });
  }
  setArc(deg) {
    return this.call("setArc", { deg });
  }
  stepSide(step) {
    return this.call("stepSide", { step });
  }
  // Since 0.9 (docs/SESSION.md "The controls"): a baton's tilt in degrees or a kubb's
  // spin in taps, any value, clamped by the engine. An older engine has neither (its
  // aim has no `controls`): Game.applySlide steps instead.
  setTilt(deg) {
    return this.call("setTilt", { deg });
  }
  setSpin(spin) {
    return this.call("setSpin", { spin });
  }
  freshPlan() {
    return this.call("freshPlan");
  }
  setLevel(level) {
    return this.call("setLevel", { level });
  }

  // ---- practice ----
  setDrill(on) {
    return this.call("setDrill", { on: !!on });
  }
  reset() {
    return this.call("reset");
  }
  // Ground impacts (since 0.14, the engine's docs/SESSION.md "Ground impacts"): while
  // on, each recording's timeline carries `impacts`, where the pieces met the ground
  // hard (Techno's rings, Beach's and Minnesota's puffs). This Lua state's, like the
  // wide view; in no snapshot, action or hash. False where the engine has no such call.
  setImpacts(on = true) {
    try {
      return !!this.call("setImpacts", { on: !!on }).on;
    } catch {
      return false;
    }
  }
  setSurface(surface) {
    return this.call("setSurface", { surface });
  }

  // ---- a match among browsers ----
  setControl(control) {
    return this.call("setControl", control);
  }
  aimState() {
    return this.call("aimState");
  }
  showAim(state) {
    return this.call("showAim", state);
  }
  // done: sliced (the engine's `apply { a, slice }`); an action that computes a throw
  // (a baton to go's reveal, the last baton in) then comes back in flight.
  apply(action, done = null) {
    if (!done || !this.has("slices")) return this.call("apply", action);
    return this.sliced("apply", { a: action }, done);
  }
  // ---- a match you do not have to trust (engine 1.5.0, its docs/SESSION.md) ----
  // An action another member sent, checked before anything changes: `from` the member
  // the pitch says sent it (the act frame's `m`), `ctx.host` the host as of that frame
  // (or every host of the match), `check` the live check (a person's throw held to the
  // dial, the computer's made again). apply's answer, or { ok: false, refused, why }
  // with the match as it was. The action is passed as it came, every field kept (a
  // throw's `launch.tip` among them).
  // done: sliced (the check and the throw computed a slice a frame).
  applyFrom({ a, from, ctx, check = true }, done = null) {
    return this.sliced("applyFrom", { a, from, ctx, check }, done);
  }
  // The match made again from its start (the first snapshot, or `setup`) and its log
  // ([{ a, from, h }]) under applyFrom's checks, stopping at the first refused action;
  // `head` { h, snap } is verified against it, never taken. { ok, applied, total, hash,
  // snap, over, outOfStep, refusedAt?, why?, refused?, differsAt?, h0ok, verified? }.
  // done: sliced (the match made again a slice a frame).
  rebuild(args, done = null) {
    if (args.use !== true) return this.sliced("rebuild", args, done);
    // Only a rebuild that adopts its result replaces the live session. A
    // partial rebuild still shows the previous pitch until the final slice.
    const r = this.sliced(
      "rebuild",
      args,
      done &&
        ((full) => {
          this.pitchGround = undefined;
          done(full);
        }),
    );
    if (!r.inFlight) this.pitchGround = undefined;
    return r;
  }
  // A blind throw to go's held baton sealed with `salt` (32 to 128 lowercase hex, from
  // crypto.getRandomValues): { ok, action (the togoCommit, applied here), reveal, need }.
  togoSeal(salt) {
    return this.call("togoSeal", { salt });
  }
  // `frame`: the frame x, y are in (a punish need's `frame`, engine 1.4.0), when set
  checkPunish(x, y, frame) {
    return this.call("checkPunish", frame ? { x, y, frame } : { x, y });
  }
}
