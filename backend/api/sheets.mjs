// A game's score sheet (API.md "A game's score sheet"; Jamie, 2026-12-12: Kubb:
// Pitchside shows every Throwing Wood game of a signed-in player as a full score sheet):
// GET account/sheet?game=<TAG> answers the Planet Kubb Notation file of one game in the
// caller's own games log, as the engine's sheet() writes it.
//
// Where it comes from, the first time:
//
//   a game on a pitch, played or watched   its kept replay (the pitches table's game
//                    item, kept a year), played again by the reel function on its own
//                    engine ({ sheet: <replay> }, backend/reels/sheet.mjs)
//   a match on one device                  its private recording in the games bucket
//                    (the log row's `record`, written since this call came): its own
//                    `file` when the device sent one (the web does), else the reel
//                    function plays its start and actions ({ sheet: <recording> })
//
// Then it is kept on the account, `acct#<id>` `sheet#<TAG8>` { tag, name, text, at }, so
// a second read is one read. It goes with the account; nothing of it is public.
//
//   createSheets({ store, tags, pitches, readGame, renderSheet, engines, ... })
//     readGame(key) -> the recording's text ({ t, game } JSON) | null   (the games bucket)
//     renderSheet(input) -> the reel function's answer { ok, name, text } | { ok, why };
//                    throws when it could not be asked (busy, failing)
//     engines        the engine major.minors the reel function carries (REEL_ENGINES)
//   Without readGame or renderSheet, a game that needs one answers 503 unavailable.
import { ApiError, isObject } from "./checks.mjs";
import { tagOf } from "./tags.mjs";
import { majorMinor } from "../reels/tag.mjs";
import { openGate } from "./social-writes.mjs";

// The largest sheet kept on the account (DynamoDB holds 400 KB an item); a larger one
// is answered and made again next time.
export const SHEET_KEEP_BYTES = 300 * 1024;

const noGame = () =>
  new ApiError("no-game", "You have no game with that tag.", 404);
const noSheet = () =>
  new ApiError("no-sheet", "That game has no score sheet to give.", 404);
const unavailable = () =>
  new ApiError(
    "unavailable",
    "The score sheet could not be made. Try again later.",
  );

const sheetKey = (tag) => `sheet#${tag.slice(1)}`;

// The engine a replay or recording says it was played on, as major.minor, or null.
function engineOf(input) {
  let r = input;
  if (typeof r === "string") {
    try {
      r = JSON.parse(r);
    } catch {
      return null;
    }
  }
  return majorMinor(r?.engine);
}

export function createSheets({
  store,
  tags,
  pitches = null,
  readGame = null,
  renderSheet = null,
  engines = [],
  now = Date.now,
  failed = () => {},
}) {
  // The caller's log row for a game, by what its tag names, or null.
  async function logRowOf(id, target) {
    const rows = await store.query(`acct#${id}`, "log#");
    if (typeof target.mk === "string") {
      if (target.acct !== id) return null;
      const tail = `#device#${target.mk}`;
      return (
        rows.find((r) => r.kind === "device" && r.sk.endsWith(tail)) ?? null
      );
    }
    return (
      rows.find(
        (r) =>
          (r.kind === "pitch" || r.kind === "watched") &&
          r.pitch === target.code &&
          r.made === target.made &&
          r.n === target.n,
      ) ?? null
    );
  }

  // The reel function's sheet of a replay or recording, or a refusal.
  async function rendered(input) {
    const mm = engineOf(input);
    if (!mm || !engines.includes(mm)) throw noSheet();
    if (!renderSheet) throw unavailable();
    let out;
    try {
      out = await renderSheet(input);
    } catch (error) {
      failed("sheet render", error);
      throw unavailable();
    }
    if (
      out?.ok === true &&
      typeof out.text === "string" &&
      out.text &&
      typeof out.name === "string"
    )
      return { name: out.name, text: out.text };
    // a reel function that does not know the ask yet answers something else
    if (out?.ok === false && typeof out.why === "string") {
      if (out.why === "engine-error")
        failed("sheet render", { message: out.why });
      throw noSheet();
    }
    throw unavailable();
  }

  // A game on a pitch, played or watched: its kept replay, while it is kept.
  async function fromPitch(target) {
    if (!pitches?.getGame) throw unavailable();
    let item;
    try {
      item = await pitches.getGame(target.code, target.n);
    } catch (error) {
      failed("sheet replay", error);
      throw unavailable();
    }
    if (!item || item.made !== target.made || typeof item.data !== "string")
      throw noSheet();
    if (Number.isFinite(item.exp) && item.exp * 1000 <= now()) throw noSheet();
    return rendered(item.data);
  }

  // A match on one device: its recording, its own file when it has one.
  async function fromDevice(row) {
    if (typeof row.record !== "string" || !row.record) throw noSheet();
    if (!readGame) throw unavailable();
    let raw;
    try {
      raw = await readGame(row.record);
    } catch (error) {
      failed("sheet recording", error);
      throw unavailable();
    }
    if (raw == null) throw noSheet();
    let g = null;
    try {
      g = JSON.parse(raw)?.game ?? null;
    } catch {
      g = null;
    }
    if (!isObject(g)) throw noSheet();
    if (g.options?.rules === "kid") throw noSheet();
    if (typeof g.file === "string" && g.file && typeof g.name === "string")
      return { name: g.name, text: g.file };
    if (
      typeof g.start !== "string" ||
      g.start === "-" ||
      !Array.isArray(g.actions)
    )
      throw noSheet();
    return rendered({
      engine: g.engine,
      start: g.start,
      actions: g.actions,
      hashes: Array.isArray(g.hashes) ? g.hashes : null,
    });
  }

  // GET account/sheet?game=<TAG>, for the signed-in account `id` (accounts.mjs has
  // checked the session and the hour's limit).
  async function sheet(id, raw) {
    if (typeof raw !== "string" || !raw)
      throw new ApiError("bad-message", "Give the game's tag as `game`.");
    const tag = tagOf(raw);
    if (!tag) throw noGame();
    let target, row, kept;
    try {
      target = await tags.resolve(tag);
      if (!target || target.kind !== "game") throw noGame();
      row = await logRowOf(id, target);
      if (!row) throw noGame();
      kept = await store.get(`acct#${id}`, sheetKey(tag));
    } catch (error) {
      if (error instanceof ApiError) throw error;
      failed("sheet read", error);
      throw unavailable();
    }
    if (kept && typeof kept.text === "string" && typeof kept.name === "string")
      return { tag, name: kept.name, text: kept.text };
    const out =
      row.kind === "device" ? await fromDevice(row) : await fromPitch(target);
    if (out.text.length + out.name.length <= SHEET_KEEP_BYTES) {
      try {
        await store.put(
          {
            pk: `acct#${id}`,
            sk: sheetKey(tag),
            tag,
            name: out.name,
            text: out.text,
            at: now(),
          },
          { guard: openGate(id) },
        );
      } catch (error) {
        failed("sheet keep", error); // answered all the same; made again next time
      }
    }
    return { tag, name: out.name, text: out.text };
  }

  return { sheet };
}
