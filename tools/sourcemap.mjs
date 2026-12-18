// Web stack frames back to the source (`npm run errors:show`): the deploy build's bundles
// carry linked source maps (tools/build.mjs `sourcemap: "linked"`), served beside them and
// never removed, so a frame at /assets/main-<hash>.js:<line>:<col> of any release maps to
// src/<file>:<line>:<col> through /assets/main-<hash>.js.map. A small reader of source
// map version 3 (base64 VLQ mappings); no dependency.
//
// A report's stack is untrusted: only frames on the game's own hosts, in /assets/, are
// mapped (MAP_HOSTS), so a report can never make this fetch another address.

import fs from "node:fs/promises";
import path from "node:path";

export const MAP_HOSTS = Object.freeze([
  "play.throwingwood.com",
  "throwingwood.com",
]);

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const DIGIT = new Map([...B64].map((c, i) => [c, i]));

// One segment's numbers from base64 VLQ.
export function decodeVlq(text) {
  const out = [];
  let value = 0;
  let shift = 0;
  for (const c of text) {
    const d = DIGIT.get(c);
    if (d === undefined) throw new Error(`not base64 VLQ: ${c}`);
    value += (d & 31) << shift;
    if (d & 32) shift += 5;
    else {
      out.push(value & 1 ? -(value >>> 1) : value >>> 1);
      value = 0;
      shift = 0;
    }
  }
  return out;
}

// The map's mappings as lines of [generatedColumn, source, line, column, name?] (all
// 0-based, absolute).
export function decodeMappings(mappings) {
  const lines = [];
  let src = 0;
  let line = 0;
  let col = 0;
  let name = 0;
  for (const text of String(mappings).split(";")) {
    const segs = [];
    let gen = 0;
    if (text)
      for (const part of text.split(",")) {
        if (!part) continue;
        const v = decodeVlq(part);
        gen += v[0];
        if (v.length >= 4) {
          src += v[1];
          line += v[2];
          col += v[3];
          if (v.length >= 5) {
            name += v[4];
            segs.push([gen, src, line, col, name]);
          } else segs.push([gen, src, line, col]);
        }
      }
    lines.push(segs);
  }
  return lines;
}

// Where a generated place (line 1-based, column 1-based, as a stack gives them) came
// from: { source, line, column, name? } (1-based), or null.
export function originalPosition(map, line, column) {
  map.decoded ??= decodeMappings(map.mappings);
  const segs = map.decoded[line - 1];
  if (!segs?.length) return null;
  const col = column - 1;
  let hit = null;
  for (const s of segs) {
    if (s[0] > col) break;
    hit = s;
  }
  if (!hit) return null;
  const source = String(map.sources?.[hit[1]] ?? "?")
    .replace(/^(\.\.\/)+/, "")
    .replace(/^webpack:\/\/\//, "");
  const out = { source, line: hit[2] + 1, column: hit[3] + 1 };
  if (hit.length >= 5 && map.names?.[hit[4]]) out.name = map.names[hit[4]];
  return out;
}

// A frame's bundle address and place: { url, line, column }, only on the game's hosts
// and in /assets/, else null.
export function frameAddress(frame) {
  const m =
    /(https:\/\/([a-z0-9.-]+)(\/assets\/[A-Za-z0-9._-]+\.m?js)):(\d+):(\d+)\)?\s*$/.exec(
      String(frame ?? ""),
    );
  if (!m || !MAP_HOSTS.includes(m[2])) return null;
  return { url: m[1], line: Number(m[4]), column: Number(m[5]) };
}

// Maps fetched once and kept under `dir` (build/sourcemaps), by the bundle's name.
export function mapStore({
  dir = "build/sourcemaps",
  fetch = globalThis.fetch,
} = {}) {
  const held = new Map();
  return async function mapFor(url) {
    const name = path.basename(new URL(url).pathname) + ".map";
    if (held.has(name)) return held.get(name);
    const file = path.join(dir, name);
    let map = null;
    try {
      map = JSON.parse(await fs.readFile(file, "utf8"));
    } catch {
      try {
        const res = await fetch(`${url}.map`, { redirect: "error" });
        if (res.ok) {
          const text = await res.text();
          map = JSON.parse(text);
          await fs.mkdir(dir, { recursive: true });
          await fs.writeFile(file, text);
        }
      } catch {
        map = null;
      }
    }
    if (map && (map.version !== 3 || typeof map.mappings !== "string"))
      map = null;
    held.set(name, map);
    return map;
  };
}

// A stack's lines with each web frame on the game's hosts followed by where it is in
// the source: "    → src/game/game.js:812:9 (applyFrom)".
export async function mapStack(stack, mapFor) {
  const out = [];
  for (const line of String(stack ?? "").split("\n")) {
    out.push(line);
    const at = frameAddress(line);
    if (!at) continue;
    const map = await mapFor(at.url);
    const pos = map ? originalPosition(map, at.line, at.column) : null;
    if (pos)
      out.push(
        `  → ${pos.source}:${pos.line}:${pos.column}${pos.name ? ` (${pos.name})` : ""}`,
      );
  }
  return out;
}
