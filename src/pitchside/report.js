// GameStats, GameStatsView, ScoreSheet and NotationReader in Kubb: Pitchside
// supply the words and two derived figures. All other counts are kubb.js's.
import { analyze } from "../../vendor/pk-kubb-score/kubb.js";
import { parse } from "../../vendor/pk-kubb-score/notation-parser.js";
import { MAX_BYTES, MAX_LINE_BYTES, TOO_LARGE } from "./read.js";

const sides = ["A", "B"];
const oneDecimal = new Intl.NumberFormat("en", {
  maximumFractionDigits: 1,
  roundingMode: "halfEven",
});
const other = (side) => (side === "A" ? "B" : "A");
const percent = (fraction) =>
  fraction == null ? "-" : Math.round(fraction * 100) + "%";
const countOf = (n, word) => n + " " + word + (n === 1 ? "" : "s");

function checkText(text) {
  if (typeof text !== "string")
    throw new Error("Choose a UTF-8 Planet Kubb Notation file.");
  if (text.length > MAX_BYTES) throw new Error(TOO_LARGE);
  const bytes = new TextEncoder().encode(text);
  if (bytes.length > MAX_BYTES) throw new Error(TOO_LARGE);
  let length = 0;
  for (const byte of bytes) {
    if (byte === 10 || byte === 13) length = 0;
    else if (++length > MAX_LINE_BYTES)
      throw new Error("A line exceeds the 8 KiB limit for a score sheet.");
  }
}

function resultDetail({ winHow, endTurn }) {
  if (winHow === "Win header") return "Winner recorded in the file header";
  const turn = endTurn == null ? "" : " in turn " + endTurn;
  const endings = new Map([
    ["king", "King down"],
    ["resigned (G)", "Resignation"],
    ["called (W)", "Game called"],
    ["illegal king", "King felled early"],
    ["illegal king (inkast)", "A thrown kubb felled the king"],
    ["illegal king (kubb hit the king)", "A felled kubb knocked over the king"],
  ]);
  return endings.has(winHow)
    ? endings.get(winHow) + turn
    : "Over" + turn + (winHow ? " · " + winHow : "");
}

function thrown(b) {
  return !b.void && !["unthrown", "win", "resign"].includes(b.kind);
}
function hit(b) {
  return b.kind === "king" || (b.kind === "hit" && !b.e);
}

function turnReport(row, extra) {
  const first = [],
    felled = [];
  if (row.inkast > 0) first.push(row.inkast + " in");
  if (row.ink) {
    for (const [key, word] of [
      ["R", "rethrow"],
      ["P", "punishment"],
      ["Q", "rescue"],
      ["Y", "failed rescue"],
    ]) {
      if (row.ink[key] > 0) first.push(countOf(row.ink[key], word));
    }
    if (row.ink.N) first.push(row.ink.N + " rested on another kubb");
    if (row.ink.E) first.push("king felled during inkast");
  }
  const batons = row.batons.filter(thrown);
  let field = row.startField,
    base = row.startBase,
    knockedField = 0,
    knockedBase = 0;
  for (const [i, b] of batons.entries()) {
    if (field === 0 && !row.advantage) {
      extra.batons++;
      if ((b.kind === "hit" && b.b > 0 && !b.e) || b.kind === "king")
        extra.hits++;
    }
    if (b.kind === "hit") {
      knockedField += b.f || 0;
      knockedBase += b.b || 0;
      field = Math.max(0, field - (b.f || 0));
      base = Math.max(0, base - (b.b || 0));
      if (b.b && base === 0 && !extra.zero)
        extra.zero = { turn: row.turn, baton: i + 1 };
    }
  }
  if (knockedField) felled.push(knockedField + " field");
  if (knockedBase)
    felled.push(
      !knockedField && !first.length
        ? countOf(knockedBase, "base kubb")
        : knockedBase + " base",
    );
  if (batons.some((b) => b.kind === "king")) felled.push("king");
  if (batons.some((b) => b.kind === "illegalking" || b.e))
    felled.push("king felled early");
  const missedKing = batons.filter((b) => b.kind === "kingmiss").length;
  if (missedKing)
    felled.push(
      missedKing === 1
        ? "missed king shot"
        : countOf(missedKing, "missed king shot"),
    );
  const illegal = batons.filter((b) => b.kind === "illegal").length;
  if (illegal)
    felled.push(
      illegal === 1 ? "illegal throw" : countOf(illegal, "illegal throw"),
    );
  if (row.batons.some((b) => !b.void && b.kind === "resign"))
    felled.push("resigned");
  if (row.batons.some((b) => !b.void && b.kind === "win"))
    felled.push("game called");
  if (!felled.length && !row.ink?.E) felled.push("nothing felled");
  const parts = [
    first.join(", "),
    row.advantage && "advantage",
    felled.join(", "),
  ].filter(Boolean);
  return {
    turn: row.turn,
    side: row.team,
    summary: parts.join(" · "),
    hits: batons.filter(hit).length,
    batons: batons.length,
    note: row.note || null,
  };
}

function metrics(a, extra) {
  function metric(label, help, value) {
    return { label, help, A: value(a.stats.A, "A"), B: value(a.stats.B, "B") };
  }
  return [
    metric(
      "Hit %",
      "Batons that hit, of batons thrown.",
      (s) => `${s.hits} of ${s.batons} · ${percent(s.hitPct)}`,
    ),
    metric(
      "1st baton efficiency",
      "Field kubbs felled by the first baton, of kubbs thrown in.",
      (s) => `${s.effF} of ${s.effI} · ${percent(s.efficiency)}`,
    ),
    metric(
      "Zero B @ T#",
      "The throw that felled the last base kubb.",
      (s, side) => {
        if (s.zeroBaseAt == null)
          return (
            "Not reached. " +
            countOf(a.rows.at(-1).base[other(side)], "base kubb") +
            " left."
          );
        const spot = extra[side].zero;
        return (
          "T" +
          s.zeroBaseAt +
          (spot ? ` · turn ${spot.turn}, baton ${spot.baton}` : "")
        );
      },
    ),
    metric(
      "Rethrows",
      "Kubbs thrown a second time, of kubbs thrown in.",
      (s) =>
        `${s.R} of ${s.I + s.Y}` +
        (s.P ? ", and " + countOf(s.P, "punishment kubb") : ""),
    ),
    metric("Batons to clear the field", "", (s) => {
      const count = s.btc.length + s.uncleared;
      if (!count) return "No field kubbs to clear";
      const avg =
        s.btcAvg == null ? "" : oneDecimal.format(s.btcAvg) + " on average, ";
      return (
        avg +
        s.btc.length +
        " of " +
        countOf(count, "turn") +
        " cleared" +
        (s.uncleared ? ". " + s.uncleared + " left kubbs standing" : "")
      );
    }),
    metric(
      "From 8 metres",
      "Batons at a base kubb or the king from the baseline. Worked out by Pitchside from the turns.",
      (_s, side) => {
        const { hits, batons } = extra[side];
        return batons
          ? `${hits} of ${batons} · ${percent(hits / batons)}`
          : "None thrown";
      },
    ),
  ];
}

// A Throwing Wood one-player roster has no baton prefixes. Only credit a side
// if the header names exactly one player and no player is already attributed.
function players(a) {
  const list = a.players.map(({ id, name, side, hits, batons, hitPct }) => ({
    id,
    name: name || id,
    side,
    hits,
    batons,
    hitPct,
  }));
  if (!/^Throwing Wood(?: |$)/.test(a.headers["Scored by"] || "")) return list;
  for (const side of sides) {
    if (list.some((p) => p.side === side)) continue;
    const roster = a.headers["Team " + side + " Players"] || "";
    const open = roster.indexOf("(");
    if (open < 1 || !roster.endsWith(")")) continue;
    const before = roster.slice(0, open),
      id = roster.slice(open + 1, -1),
      name = before.trimEnd();
    if (
      !name ||
      name === before ||
      !id ||
      /[,()]/.test(id) ||
      /[,)]/.test(before)
    )
      continue;
    const { hits, batons, hitPct } = a.stats[side];
    list.push({ id, name, side, hits, batons, hitPct });
  }
  return list;
}

export function analyzeReport(text) {
  checkText(text);
  const a = analyze(text);
  if (/^\s*kid\b/i.test(a.headers.Rules || ""))
    throw new Error(
      "Pitchside reads standard-rules score sheets. This game uses Kid rules.",
    );
  let grammarWarning;
  try {
    parse(text);
  } catch (error) {
    const line = error.location?.start?.line;
    grammarWarning =
      "The notation grammar could not read " +
      (line ? "line " + line : "this file") +
      ".";
  }
  if (!a.rows.length || (grammarWarning && !Object.keys(a.headers).length))
    throw new Error("This file is not a Planet Kubb Notation game.");
  if (!a.winner)
    throw new Error(
      "This score sheet has no recorded result. Choose a finished game.",
    );
  const extra = {
    A: { batons: 0, hits: 0, zero: null },
    B: { batons: 0, hits: 0, zero: null },
  };
  const turns = a.rows.map((r) => turnReport(r, extra[r.team]));
  const warnings = [
    ...a.warnings,
    ...a.rows.flatMap((r) =>
      r.warnings.map((w) => "Turn " + r.turn + ": " + w),
    ),
  ];
  if (grammarWarning) warnings.push(grammarWarning);
  return {
    teams: a.teamName,
    winner: a.winner,
    result: a.teamName[a.winner] + " beat " + a.teamName[other(a.winner)],
    detail: resultDetail(a),
    turnCount: turns.length,
    metrics: metrics(a, extra),
    players: players(a),
    turns,
    warnings,
  };
}
