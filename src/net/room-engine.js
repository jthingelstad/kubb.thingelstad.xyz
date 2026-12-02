// The door to the room's logic in the engine (vendor/engine/pitch/, its docs/PITCH.md):
// the shared document's reducers, who acts and how a client stays in step are Lua in
// kubb-engine, the same calls the iPhone app makes, so the two clients cannot drift.
// src/net/lobby.js, seats.js and sync.js are thin wrappers over these calls.
//
// The page carries one engine, the newest (docs/ENGINES.md): it is registered here
// under its major.minor. A call that names another major.minor throws, as one for
// an engine the page does not carry always has.
//
//   useRoomEngine(engine)        once, with the page's engine (src/main.js
//                                makeEngine); lobby.js's constants are read from it
//   roomCall(name, args, mm?)    kubbCall("pitch.<name>", JSON args) -> its `value`,
//                                on engine mm (a major.minor), the page's by default
//   roomEngine(mm?)              that engine, or null
//   roomMinor(version)           the major.minor a call for a match of `version`
//                                goes to: its own when registered, else the newest
//
// Every call encodes its arguments as JSON and decodes the result, so a call carries
// the whole document when it takes one. They are made when a document arrives or a
// player does something, never per frame: seats.js caches what the render loop asks.
const engines = new Map(); // major.minor -> engine
let newest = null;
let calls = 0;

const minorOf = (engine) =>
  typeof engine?.version === "string"
    ? engine.version.split(".").slice(0, 2).join(".")
    : "?";

// The page's newest engine: the one calls without a major.minor go to.
export function setRoomEngine(e) {
  newest = minorOf(e);
  engines.set(newest, e);
}

export const roomEngine = (mm = newest) => engines.get(mm) ?? null;

// A match's own engine when this page has it registered, else the newest.
export function roomMinor(version) {
  const mm =
    typeof version === "string"
      ? (version.match(/^\d+\.\d+/)?.[0] ?? null)
      : null;
  return mm && engines.has(mm) ? mm : newest;
}
export const roomEngineMinor = () => newest;

export function roomCall(name, args = {}, mm = newest) {
  const engine = engines.get(mm);
  if (!engine)
    throw new Error(
      newest
        ? `pitch.${name}: this page has no engine ${mm}`
        : `pitch.${name}: no engine yet (useRoomEngine first)`,
    );
  calls++;
  return engine.call(`pitch.${name}`, args).value;
}

// How many room calls this page has made (tests, and the bridge's call rate).
export const roomCallCount = () => calls;
