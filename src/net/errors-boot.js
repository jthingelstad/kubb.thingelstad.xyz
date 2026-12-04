// Starts the game's error reports (src/net/errors.js) before anything else in the page
// runs: src/main.js imports this first, so an error while the game's other modules load
// is caught too. On 127.0.0.1 and localhost nothing is sent and a test reads what would
// have gone in `window.__kubbErrors`.
import { pitchCode, readConfig } from "../site/config.js";
import { ErrorReporter, errorsEnabled, modeOf, platformOf } from "./errors.js";

try {
  const config = readConfig();
  const host = location.hostname;
  const testing = host === "127.0.0.1" || host === "localhost";
  const caught = testing ? (window.__kubbErrors = []) : null;
  const installed =
    !!globalThis.matchMedia?.("(display-mode: standalone)").matches ||
    navigator.standalone === true;
  new ErrorReporter({
    on: !testing && errorsEnabled(config.errors, host),
    base: config.apiUrl,
    context: {
      version: config.version,
      commit: config.commit,
      engine: config.engine,
      mode: modeOf(config.mode, location.search),
      ...platformOf(navigator.userAgent, navigator.maxTouchPoints ?? 0),
      installed,
      // this page's pitch code, taken out of anything sent (errors.js errorReport)
      codes: [pitchCode(location.pathname)].filter(Boolean),
    },
    onReport: caught ? (r) => caught.push(r) : null,
  }).listen(window);
} catch {
  // a page with no config (or no window) reports nothing
}
