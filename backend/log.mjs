// One log line from a function, as an object: { event, ... }.
//
// A Lambda function whose log format is JSON keeps an object passed to console as
// fields of its own (`message.event`, `message.route`), which is what the dashboards'
// queries read; the runtime says which format it has in AWS_LAMBDA_LOG_FORMAT. A Web
// Function's logs are always JSON and keep an object the same way (a string stays one
// escaped string there); it is the one runtime that sets AWS_LAMBDA_HTTP_ENDPOINT. Anywhere
// else (plain text logs, a terminal) the line is the object as one line of JSON, as it
// always was. An error line goes out at the error level, with any email address in its
// text taken out (an error's message can quote one: a mail service naming the address it
// refused), so a log line never says who.
export function logLine(entry) {
  const error = entry?.event === "error" || entry?.step === "error";
  const out = error ? console.error : console.log;
  const line = error ? scrubbed(entry) : entry;
  out(
    process.env.AWS_LAMBDA_LOG_FORMAT === "JSON" ||
      process.env.AWS_LAMBDA_HTTP_ENDPOINT
      ? line
      : JSON.stringify(line),
  );
}

// An email address, wherever it stands in a line's text.
const ADDRESS = /[^\s@<>()"',;:]+@[^\s@<>()"',;:]+\.[a-z]{2,}/gi;
export const noAddresses = (text) =>
  typeof text === "string" ? text.replace(ADDRESS, "<address>") : text;

function scrubbed(entry) {
  const out = {};
  for (const [k, v] of Object.entries(entry)) out[k] = noAddresses(v);
  return out;
}

// Where an error came from, for its error line: the first STACK_LINES lines of its
// stack after the message, at most STACK_CHARS, or undefined when it has none (a plain
// value thrown, a string). The message itself is the line's `message`.
export const STACK_LINES = 8;
export const STACK_CHARS = 1500;
export function stackOf(error) {
  const stack = typeof error?.stack === "string" ? error.stack : "";
  const frames = stack
    .split("\n")
    .filter((l) => /^\s+at\s/.test(l))
    .slice(0, STACK_LINES)
    .map((l) => l.trim());
  return frames.length ? frames.join("\n").slice(0, STACK_CHARS) : undefined;
}

// The error line for a failure of ours: where it happened, and the error's name, message
// and stack.
export const errorLine = (where, error) => ({
  event: "error",
  error: where,
  name: error?.name,
  message: error?.message ?? (error == null ? undefined : String(error)),
  stack: stackOf(error),
});
