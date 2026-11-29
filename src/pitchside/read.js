// The stats page reads one local sheet at a time. Each parser has its own worker;
// changing files or reaching the native reader's deadline discards that worker.
export const MAX_BYTES = 256 * 1024;
export const MAX_LINE_BYTES = 8 * 1024;
export const TOO_LARGE = "Choose a score sheet of 256 KiB or less.";

export function readReport(text, workerURL, { signal } = {}) {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    if (typeof text !== "string" || text.length > MAX_BYTES)
      throw new Error(TOO_LARGE);
    const worker = new Worker(workerURL, { type: "module" });
    const abort = () =>
      finish(
        null,
        signal.reason ?? new DOMException("Reading cancelled.", "AbortError"),
      );
    const timer = setTimeout(
      () => finish(null, new Error("This score sheet took too long to read.")),
      10000,
    );
    function finish(report, error) {
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      worker.terminate();
      if (error) reject(error);
      else resolve(report);
    }
    signal?.addEventListener("abort", abort, { once: true });
    worker.onmessage = ({ data }) =>
      data.error ? finish(null, new Error(data.error)) : finish(data.report);
    worker.onerror = () =>
      finish(null, new Error("The score sheet reader could not start."));
    worker.postMessage(text);
  });
}
