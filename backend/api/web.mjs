// The site api as an ordinary Node HTTP server, for the Lambda Web Function
// throwing-wood-web-api (main.mjs starts it). The same core.mjs answers as on the Lambda
// function: this file only turns a Node request into core's request and core's answer
// into a Node response, as handler.mjs's `fromEvent` and `toResult` do for a function
// URL's event.
import { LIMITS } from "./checks.mjs";
import { viewerIp } from "./handler.mjs";
import { logLine } from "../log.mjs";

// The most a request's body may carry: a Lambda function URL's own limit (6 MB), which
// the site api had before; core holds each route to its own, smaller limit.
export const BODY_LIMIT = LIMITS.pushBytes;

export class TooBig extends Error {}

// The request's body as one Buffer, refused (TooBig) past `limit` bytes, read no further.
export function readBody(req, limit = BODY_LIMIT) {
  const declared = Number(req.headers["content-length"]);
  if (Number.isFinite(declared) && declared > limit)
    return Promise.reject(new TooBig());
  return new Promise((resolve, reject) => {
    const parts = [];
    let size = 0;
    let done = false;
    req.on("data", (chunk) => {
      if (done) return;
      size += chunk.length;
      if (size > limit) {
        done = true;
        req.pause();
        return reject(new TooBig());
      }
      parts.push(chunk);
    });
    req.on("end", () => {
      if (done) return;
      done = true;
      resolve(Buffer.concat(parts, size));
    });
    req.on("error", (error) => {
      if (done) return;
      done = true;
      reject(error);
    });
  });
}

// A Node request (and its body) as core.mjs's request: method, path, query, lower-case
// headers (one string each), body and the viewer's address.
export function toRequest(req, body) {
  const headers = {};
  for (const [k, v] of Object.entries(req.headers))
    if (v !== undefined)
      headers[k.toLowerCase()] = Array.isArray(v) ? v.join(", ") : v;
  const url = String(req.url || "/");
  const q = url.indexOf("?");
  return {
    method: req.method ?? "GET",
    path: q === -1 ? url : url.slice(0, q),
    query: new URLSearchParams(q === -1 ? "" : url.slice(q + 1)),
    headers,
    body,
    ip: viewerIp(headers, req.socket?.remoteAddress ?? null),
  };
}

const JSON_TYPE = "application/json; charset=utf-8";

function send(res, status, headers, body) {
  res.writeHead(status, headers);
  res.end(body);
}

// The server's request listener around an api (createApi). A body past the limit is
// answered 413 `too-big` before the api sees it (as the function URL answered for
// itself), with its own `request` line; anything the api throws is a 500 `failed`.
export function webHandler(api, { limit = BODY_LIMIT, now = Date.now } = {}) {
  return async function serve(req, res) {
    const t0 = now();
    let body;
    try {
      body = await readBody(req, limit);
    } catch (error) {
      const big = error instanceof TooBig;
      logLine({
        event: "request",
        route: "other",
        method: ["GET", "POST", "PUT", "DELETE", "OPTIONS"].includes(req.method)
          ? req.method
          : "other",
        status: big ? 413 : 400,
        ms: Math.max(0, now() - t0),
        code: big ? "too-big" : "bad-message",
      });
      res.shouldKeepAlive = false;
      return send(
        res,
        big ? 413 : 400,
        { "content-type": JSON_TYPE, "cache-control": "no-store" },
        JSON.stringify(
          big
            ? { error: "too-big", message: "That request is too big." }
            : { error: "bad-message", message: "Send the whole request." },
        ),
      );
    }
    try {
      const out = await api.handle(toRequest(req, body));
      send(res, out.status, out.headers ?? {}, out.body ?? "");
    } catch (error) {
      logLine({ event: "error", error: "unhandled", name: error?.name });
      if (res.headersSent) return res.end();
      send(
        res,
        500,
        { "content-type": JSON_TYPE, "cache-control": "no-store" },
        JSON.stringify({ error: "failed", message: "Something went wrong." }),
      );
    }
  };
}

// AWS_LAMBDA_HTTP_ENDPOINT ("host:port", "[::1]:port") as { host, port }.
export function endpointOf(endpoint) {
  const match = /^(\[[^\]]+\]|[^:]+):(\d+)$/.exec(String(endpoint));
  if (!match) throw new Error(`Invalid AWS_LAMBDA_HTTP_ENDPOINT: ${endpoint}`);
  return { host: match[1].replace(/^\[|\]$/g, ""), port: Number(match[2]) };
}
