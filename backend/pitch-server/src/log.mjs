// The pitch server's own log lines: one object a line, so Workers Logs indexes every
// field (README.md "Operate"). `event` names what happened; the rest are small facts
// about it. A line may name the pitch's code and a push's key. It never carries a name,
// a member id, a frame or anything a player sent.
//
// The lines that say something went wrong are always written. The rest (who came and
// went, a pitch wiped, a connection refused) are written only when the Worker's LOG is
// "1", which the deployed Worker sets and `wrangler dev` and the tests do not.
//
// Nothing is logged on the relay path (a frame in, frames out): a line there would cost
// every throw, and the api's `push` lines already count the actions.
export const LOG_EVENTS = Object.freeze({
  join: "log", // a socket opened on a pitch: { pitch, sockets }
  leave: "log", // a socket closed: { pitch, sockets }
  wipe: "log", // a pitch was wiped, idle or by the dev op: { pitch }
  abandoned: "log", // a running match nobody of it was on, ended by the pitch: { pitch, n, seq }
  "own-away": "log", // a player back on another device, its own away member gave up its place: { pitch }
  refused: "log", // a connection refused, by the Worker or the pitch: { status, why }
  "push-recovered": "log", // a push got through after failing: { pitch, k, topic, tries }
  "push-failed": "warn", // a push was not taken: { pitch, k, topic, status, tries }
  "push-dropped": "warn", // a push given up, refused for good or tried too often: { pitch, k, topic, status, tries }
  "keep-too-long": "warn", // a finished match's replay too big to keep, not pushed: { pitch, n, acts, bytes }
  "outbox-full": "warn", // the outbox at its bound, the oldest pushes dropped: { pitch, dropped, held }
  "push-capped": "warn", // a start or act not pushed, the pitch's day of pushes spent: { pitch, k, capped }
  "listing-failed": "warn", // the open games list did not take a report: { pitch, message }
  "record-failed": "warn", // the api did not answer the pitch's record read (the pitch opens without it): { pitch, status }
  "lobby-failed": "warn", // a Watch a pitch `lobby` push was not taken (never retried): { pitch, status, message? }
  "alarm-failed": "error", // the alarm could not be set or cleared: { pitch, message }
  exception: "error", // an error nothing caught, in the Worker or a pitch: { where, pitch?, name, message }
});

// Runs `run` and, when it throws, writes the `exception` line and throws again: the
// runtime then does what it does with an uncaught error (an alarm is tried again, a
// request is answered 500), and the log says why. Workers Logs keeps only the lines
// the code writes (`invocationLogs` is off), so without this an uncaught error leaves
// a count in Cloudflare's analytics and no cause.
export async function caught(env, where, fields, run, out = console) {
  try {
    return await run();
  } catch (err) {
    say(
      env,
      "exception",
      { where, ...fields, name: err?.name, message: short(err) },
      out,
    );
    throw err;
  }
}

export function say(env, event, fields = {}, out = console) {
  const level = LOG_EVENTS[event];
  if (!level) return false;
  if (level === "log" && env?.LOG !== "1") return false;
  out[level]({ event, ...fields });
  return true;
}

// An error's message, short enough for a line.
export const short = (err) => String(err?.message ?? err ?? "").slice(0, 200);
