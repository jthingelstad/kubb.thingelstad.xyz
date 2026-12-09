// The badge moment's engine work, off the page (src/net/badges.js badgeMoment): a match
// played again for its facts takes a few seconds, so it runs in a Web Worker of its own
// (src/engine/badges-worker.js) and the winner card, SKIP and NEXT GAME never wait on
// it. No DOM: Node's tests run it too.
//
//   const handle = badgesHost({ makeEngine });
//   const reply = await handle({ id, luaUrl, wasmUrl, method, args });
//     -> { id, text } (the engine's own JSON answer) or { id, error }
//
// Only the badges.* calls are taken. The engine is made on the first call for a Lua
// bundle (the match's own engine: the page passes its luaUrl) and kept.
import { Engine } from "./index.js";

export function badgesHost({
  makeEngine = ({ luaUrl, wasmUrl }) =>
    Engine.create({ sources: luaUrl, wasmUrl }),
} = {}) {
  const engines = new Map();
  let chain = Promise.resolve();
  const answer = async (m) => {
    const id = m?.id ?? 0;
    try {
      if (typeof m?.method !== "string" || !m.method.startsWith("badges."))
        return { id, error: "not a badges call" };
      const key = String(m.luaUrl ?? "");
      if (!engines.has(key))
        engines.set(key, makeEngine({ luaUrl: m.luaUrl, wasmUrl: m.wasmUrl }));
      const engine = await engines.get(key);
      return {
        id,
        text: engine.callText(m.method, JSON.stringify(m.args ?? {})),
      };
    } catch (err) {
      return { id, error: String(err?.message || err) };
    }
  };
  return (m) => {
    const next = chain.then(() => answer(m));
    chain = next.catch(() => {});
    return next;
  };
}

// The page's side: `call(method, args)` -> the engine's answer, parsed, from a worker
// at `workerUrl`, or from `engine` on the page itself when there is no worker (a test,
// or a browser without module workers: the page pauses for the facts).
export function badgesCaller({
  workerUrl = null,
  luaUrl = null,
  wasmUrl = null,
  engine = null,
  makeWorker = (url) => new Worker(url, { type: "module" }),
} = {}) {
  let worker = null;
  let next = 0;
  const waiting = new Map();
  const inline = (method, args) => {
    if (!engine) throw new Error("no engine for badges");
    return engine.call(method, args);
  };
  if (workerUrl && luaUrl) {
    try {
      worker = makeWorker(workerUrl);
      worker.onmessage = (e) => {
        const r = e.data ?? {};
        const w = waiting.get(r.id);
        if (!w) return;
        waiting.delete(r.id);
        if (r.error) w.reject(new Error(r.error));
        else w.resolve(JSON.parse(r.text));
      };
      worker.onerror = () => {
        for (const w of waiting.values()) w.reject(new Error("worker"));
        waiting.clear();
        worker = null;
      };
    } catch {
      worker = null;
    }
  }
  const call = (method, args) => {
    if (!worker) return Promise.resolve().then(() => inline(method, args));
    const id = ++next;
    return new Promise((resolve, reject) => {
      waiting.set(id, { resolve, reject });
      worker.postMessage({ id, luaUrl, wasmUrl, method, args });
    });
  };
  call.close = () => {
    worker?.terminate?.();
    worker = null;
  };
  return call;
}
