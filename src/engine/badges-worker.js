// The Web Worker the badge moment's engine runs in (src/engine/badges-host.js says the
// messages; the page side is src/net/badges.js and src/ui/badge-moment.js). Built by
// esbuild as its own hashed module under /assets/ (tools/build.mjs), as the neighbours'
// worker is, so the CSP's worker-src 'self' lets it in.
import { badgesHost } from "./badges-host.js";

const handle = badgesHost();
self.onmessage = async (e) => {
  self.postMessage(await handle(e.data));
};
