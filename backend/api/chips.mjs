// Chips (Jamie, 2026-12-13): what a signed-in player earns by playing, a balance for
// looks such as emotes later. The numbers are src/chips/chips.json; the contract is
// API.md "Chips"; the rows are "The accounts table". Badges keep the facts this pays
// from (badges.mjs): a match pays in the same write that keeps its seat record, so a
// match kept once is paid once, and a badge level pays once, by its key on the chips row.
//
//   const c = createChips({ store, now, rules, log })
//     store   the accounts table (accounts-store.mjs)
//
//   await c.keep(id, ops, rec, t, sk)  the match's own writes (badges.mjs keep: the gate,
//            the record put where absent, its season) with its pay: false when the match
//            was kept already (nothing paid twice)
//   await c.reverse(id, sk, extra)    a kept match taken back (its check refused it,
//            API.md "Badges"): its row, its payment's ledger row and its pay off the
//            balance in one write with `extra(row)`'s ops; { reversed, amount }
//   await c.payBadges(id)              each badge level held and not yet paid, paid,
//            those reached before `start` too (badges.mjs settle runs it)
//   await c.noteZone(id, zone)         the player's time zone (an IANA name), kept when it
//            changed; the day already running keeps its end
//   await c.mine(id)                   GET account/chips's answer
//   await c.exportOf(id)               account/export's `chips`
//
// Spending (emotes.mjs, API.md "Emotes") writes the chips row with chipsWrite, in the
// same transaction as what it buys, and a ledger row with a negative amount, `kind`
// "emote", which `recent` and the export show beside the payments.
//
// Nothing here logs an account id, a pitch code or a name.

import { openGate, closed } from "./social-writes.mjs";
import RULES from "../../src/chips/chips.json" with { type: "json" };

export const CHIPS_RULES = RULES;
// the player's day until a device has said its zone (the badges' event days' zone)
export const DEFAULT_ZONE = "America/Chicago";
const OPPONENTS = ["beginner", "club", "pro", "person"];
const LEVELS = ["beginner", "club", "pro"];
export const LEDGER = "chips#";
const RECENT = 20;
// a day of chips is at most this long (a day that daylight saving lengthens)
const DAY_MS = 25 * 3600 * 1000;

// An IANA time zone name the runtime knows, or null.
export function zoneOf(text) {
  if (typeof text !== "string" || text.length > 64) return null;
  if (!/^[A-Za-z][A-Za-z0-9_+\-/]*$/.test(text)) return null;
  try {
    return new Intl.DateTimeFormat("en-US", {
      timeZone: text,
    }).resolvedOptions().timeZone;
  } catch {
    return null;
  }
}

// The wall clock in `zone` at `ms`, read as if it were UTC (ms): its difference from
// `ms` is the zone's offset there.
function wall(ms, zone) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(ms));
  const p = Object.fromEntries(parts.map((x) => [x.type, Number(x.value)]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
}

// The next midnight in `zone` after `ms` (ms), or the day's first instant where the
// clocks skip midnight. Daylight saving moves the offset, so it is read again there.
export function nextMidnight(ms, zone = DEFAULT_ZONE) {
  const z = zoneOf(zone) ?? DEFAULT_ZONE;
  const at = Math.floor(ms / 1000) * 1000;
  const local = wall(at, z);
  const d = new Date(local);
  const midnight = Date.UTC(
    d.getUTCFullYear(),
    d.getUTCMonth(),
    d.getUTCDate() + 1,
  );
  // midnight at today's offset, and at the offset found there; the earliest whose wall
  // clock has reached midnight. Where clocks jump forward at midnight (Cairo) midnight
  // does not exist, and the day starts at the jump: the first of the two.
  const first = midnight - (local - at);
  const second = midnight - (wall(first, z) - first);
  const reached = [first, second]
    .filter((c) => wall(c, z) >= midnight)
    .sort((x, y) => x - y);
  const guess = reached[0] ?? second;
  return guess > ms ? guess : guess + 24 * 3600 * 1000;
}

// What the api keeps beside a seat's record for its chips, from the match's facts
// (badges.facts `match`): who it played (a person when the other team has one, else the
// strongest bot there) and, for a win by the king, the winner's baseline kubbs still
// standing (five less those the other side knocked down); and, for a win because the
// other side resigned, `earlyResign` when it resigned before the match's fourth turn
// (`resign.minTurns`; Jamie, 2026-12-18). The facts say how many turns the match ran
// (`turns`, the turn it ended in), not how many each side threw: a match that ended in
// its fourth turn or later had two turns from the side that resigned, or very nearly.
export function chipsFields(match, rec, rules = RULES) {
  if (!match || typeof match !== "object" || !rec) return {};
  const other = rec.side === "A" ? "B" : "A";
  const people = Number(match.people?.[other] ?? 0);
  const opponent =
    people > 0 ? "person" : OPPONENTS.includes(rec.vsBot) ? rec.vsBot : null;
  let standing = null;
  if (rec.result === "won" && match.how === "king") {
    const knocked = Number(match.score?.[other]?.base);
    if (Number.isFinite(knocked))
      standing = Math.max(0, Math.min(5, 5 - knocked));
  }
  const turns = Number(match.turns ?? rec.turns);
  const early =
    rec.result === "won" &&
    match.how === "resigned" &&
    !(Number.isFinite(turns) && turns >= (rules.resign?.minTurns ?? 0));
  return { opponent, standing, ...(early ? { earlyResign: true } : {}) };
}

// One match's chips for a seat record (pure): `streak` the wins in a row before it.
// -> { amount, parts: { played, won, standing, streak, beta? }, streak } (the streak
// after it). A seat played from a TestFlight build (`rec.beta`, API.md "Chips") adds
// `betaPercent` of the rest, rounded up, as `parts.beta`. The run's part is at most the
// win's own (`streak.cap` the ceiling over all), and a win the other side gave up
// early (`rec.earlyResign`) pays only for playing and leaves the run where it was
// (Jamie, 2026-12-18).
export function matchChips(rec, streak = 0, rules = RULES) {
  const opp = OPPONENTS.includes(rec?.opponent) ? rec.opponent : "beginner";
  const won = rec?.result === "won";
  const parts = { played: 0, won: 0, standing: 0, streak: 0 };
  // a side that resigned earns nothing, and breaks its run
  if (rec?.resigned === true && !won) return { amount: 0, parts, streak: 0 };
  parts.played = rules.played;
  let next = 0;
  if (won && rec.earlyResign === true)
    return {
      amount: applyBeta(rec, parts, parts.played, rules),
      parts,
      streak,
    };
  if (won) {
    next = streak + 1;
    parts.won = rules.win[opp] ?? 0;
    if (Number.isInteger(rec.standing))
      parts.standing = (rules.standing[opp] ?? 0) * rec.standing;
    parts.streak = Math.min(
      rules.streak.cap,
      rules.streak.step * (next - 1),
      rules.streak.capAtWin === true ? parts.won : Infinity,
    );
  }
  const amount = parts.played + parts.won + parts.standing + parts.streak;
  return { amount: applyBeta(rec, parts, amount, rules), parts, streak: next };
}

// The beta bonus added to `amount` (and kept as `parts.beta`): the whole payment.
function applyBeta(rec, parts, amount, rules) {
  if (rec?.beta !== true || amount <= 0) return amount;
  // integer arithmetic, so 20% of 35 is 7 and never 7.000000000000001 rounded to 8
  parts.beta = Math.ceil((amount * (rules.betaPercent ?? 0)) / 100);
  return amount + parts.beta;
}

// The levels a badge row holds: every level up to its `level` (a level once reached
// stays held), and any level its `earned` names.
export function levelsHeld(row) {
  const held = new Set();
  if (row?.level === "one") held.add("one");
  const top = LEVELS.indexOf(row?.level);
  for (let i = 0; i <= top; i++) held.add(LEVELS[i]);
  for (const level of [...LEVELS, "one"])
    if (row?.earned?.[level] != null) held.add(level);
  return [...LEVELS, "one"].filter((l) => held.has(l));
}
export const pad13 = (ms) =>
  String(Math.max(0, Math.floor(ms))).padStart(13, "0");

// The chips row written over what was read: made where there was none, else only while
// it is the version read (two writes at once: one goes, the other reads again).
export const chipsWrite = (id, had, next) => ({
  put: { ...next, pk: `acct#${id}`, sk: "chips", rev: (had?.rev ?? 0) + 1 },
  ...(had ? { equals: { rev: had.rev ?? 0 } } : { absent: true }),
});

export function createChips({
  store,
  now = Date.now,
  rules = RULES,
  log = () => {},
}) {
  const start = Date.parse(rules.start);
  const pk = (id) => `acct#${id}`;

  const rowOp = chipsWrite;

  // the day a payment at `at` falls in: the row's, while it runs, else a new one ending
  // at the next midnight in the player's zone
  function dayOf(had, at) {
    if (Number.isFinite(had?.ends) && at < had.ends)
      return { n: had.n ?? 0, ends: had.ends };
    return { n: 0, ends: nextMidnight(at, had?.tz ?? DEFAULT_ZONE) };
  }

  const eligible = (rec, t) =>
    !!rec &&
    rec.bot !== true &&
    rec.kid !== true &&
    (rec.result === "won" || rec.result === "lost") &&
    Number.isFinite(t) &&
    t >= start;

  async function keep(id, ops, rec, t, sk) {
    if (!eligible(rec, t)) return store.atomic(ops);
    const record = ops.find((op) => op.put?.sk === sk)?.put;
    for (let attempt = 0; attempt < 6; attempt++) {
      const had = await store.get(pk(id), "chips");
      const at = now();
      const day = dayOf(had, at);
      const got = matchChips(rec, had?.streak ?? 0, rules);
      const paid = day.n < rules.perDay ? got.amount : 0;
      const next = {
        balance: (had?.balance ?? 0) + paid,
        streak: got.streak,
        n: day.n + (paid > 0 ? 1 : 0),
        ends: day.ends,
        badges: had?.badges ?? [],
        ...(had?.tz ? { tz: had.tz } : {}),
      };
      const ledgerSk = `${LEDGER}${pad13(at)}#m#${sk.slice("match#".length)}`;
      const ledger = paid
        ? [
            {
              put: {
                pk: pk(id),
                sk: ledgerSk,
                at,
                kind: "match",
                amount: paid,
                parts: got.parts,
                opponent: rec.opponent ?? null,
                won: rec.result === "won",
                standing: Number.isInteger(rec.standing) ? rec.standing : null,
              },
              absent: true,
            },
          ]
        : [];
      // Keep the actual payment (including zero) on this match. Recompute it
      // on each contested write and never infer it from neighboring ledger rows.
      // The ledger row's key rides on the match's row, so a match taken back takes its
      // payment back with it (reverse).
      const writes = ops.map((op) =>
        record && op.put === record
          ? {
              ...op,
              put: { ...record, paid, ...(paid ? { ledger: ledgerSk } : {}) },
            }
          : op,
      );
      if (await store.atomic([...writes, rowOp(id, had, next), ...ledger])) {
        log({ event: "chips", chips: paid ? "match" : "match-unpaid" });
        return true;
      }
      // kept already (a verdict asked again, the same match sent twice), or the
      // account going: nothing more to pay
      if (record && (await store.get(record.pk, record.sk))) return false;
      if (await closed(store, id)) return false;
    }
    throw new Error("chips changed during a match's keep");
  }

  // A kept match taken back, with what it paid (API.md "Badges", "Paid at once, checked
  // after"): only a check that refused the match does this. In one write: the match's
  // row deleted (only the version read), its ledger row deleted, its pay taken off the
  // balance (which may go below none: chips spent from a refused match are owed), the
  // day's count given back while that day runs, and the run of wins ended. `extra(row)`:
  // more ops in the same write (badges.mjs: the season's counts taken back).
  async function reverse(id, sk, extra = () => []) {
    for (let attempt = 0; attempt < 6; attempt++) {
      if (await closed(store, id)) return { reversed: false, amount: 0 };
      const row = await store.get(pk(id), sk);
      if (!row) return { reversed: false, amount: 0 };
      const paid =
        Number.isSafeInteger(row.paid) && row.paid > 0 ? row.paid : 0;
      // the account's generation moves, as a keep moves it (a recount meanwhile reads again)
      const ops = [
        { ...openGate(id), add: { generation: 1 } },
        { pk: pk(id), sk, remove: true, equals: { at: row.at } },
        ...extra(row),
      ];
      if (paid) {
        const had = await store.get(pk(id), "chips");
        const at = now();
        // the day the match was paid in still running: it gives its place back
        const sameDay =
          Number.isFinite(had?.ends) &&
          at < had.ends &&
          Number.isFinite(row.at) &&
          had.ends - row.at <= DAY_MS;
        ops.push(
          rowOp(id, had, {
            balance: (had?.balance ?? 0) - paid,
            streak: 0,
            n: Math.max(0, (had?.n ?? 0) - (sameDay ? 1 : 0)),
            ends: had?.ends ?? null,
            badges: had?.badges ?? [],
            ...(had?.tz ? { tz: had.tz } : {}),
          }),
        );
        if (typeof row.ledger === "string")
          ops.push({ pk: pk(id), sk: row.ledger, remove: true });
      }
      if (await store.atomic(ops)) {
        log({ event: "chips", chips: "reversed", amount: paid });
        return { reversed: true, amount: paid };
      }
    }
    throw new Error("chips changed during a match's reversal");
  }

  // Each badge level the account holds and has not been paid for, paid in one write with
  // the chips row's list of paid levels (`badges`, "<badge>.<level>"). Levels reached
  // before `start` pay too (Jamie, 2026-12-13: "give existing players chips for the
  // badges they have earned"), the first time the account's badges settle after it.
  async function payBadges(id) {
    if (await closed(store, id)) return 0;
    for (let attempt = 0; attempt < 6; attempt++) {
      const had = await store.get(pk(id), "chips");
      const paid = new Set(had?.badges ?? []);
      const due = [];
      for (const row of await store.query(pk(id), "badge#")) {
        for (const level of levelsHeld(row)) {
          const key = `${row.id}.${level}`;
          if (paid.has(key)) continue;
          due.push({
            key,
            badge: row.id,
            level,
            amount: rules.badge[level] ?? 0,
          });
        }
      }
      if (!due.length) return 0;
      const batch = due.slice(0, 24);
      const at = now();
      const total = batch.reduce((s, d) => s + d.amount, 0);
      const next = {
        balance: (had?.balance ?? 0) + total,
        streak: had?.streak ?? 0,
        n: had?.n ?? 0,
        ...(Number.isFinite(had?.ends) ? { ends: had.ends } : {}),
        badges: [...paid, ...batch.map((d) => d.key)],
        ...(had?.tz ? { tz: had.tz } : {}),
      };
      const ok = await store.atomic([
        openGate(id),
        rowOp(id, had, next),
        ...batch.map((d, i) => ({
          put: {
            pk: pk(id),
            sk: `${LEDGER}${pad13(at)}#b#${d.key}`,
            at: at + i,
            kind: "badge",
            amount: d.amount,
            badge: d.badge,
            level: d.level,
          },
          absent: true,
        })),
      ]);
      if (ok) {
        log({ event: "chips", chips: "badges", levels: batch.length });
        if (batch.length === due.length) return total;
        continue;
      }
      if (await closed(store, id)) return 0;
    }
    throw new Error("chips changed while paying badges");
  }

  // The player's zone, written when it differs from the row's. The row is read on every
  // call: another instance may have written another zone since, so nothing here
  // remembers what was stored.
  async function noteZone(id, text) {
    const zone = zoneOf(text);
    if (!zone) return false;
    for (let attempt = 0; attempt < 4; attempt++) {
      const had = await store.get(pk(id), "chips");
      if (had?.tz === zone) return false;
      const next = had
        ? { ...had, tz: zone }
        : { balance: 0, streak: 0, n: 0, badges: [], tz: zone };
      delete next.pk;
      delete next.sk;
      delete next.rev;
      if (await store.atomic([openGate(id), rowOp(id, had, next)])) return true;
      if (await closed(store, id)) return false;
    }
    return false;
  }

  function today(had, at = now()) {
    const running = Number.isFinite(had?.ends) && at < had.ends;
    return {
      paid: running ? (had.n ?? 0) : 0,
      of: rules.perDay,
      until: running ? had.ends : null,
    };
  }

  const shown = (row) => ({
    at: row.at,
    kind: row.kind,
    amount: row.amount,
    ...(row.kind === "match"
      ? {
          parts: row.parts,
          opponent: row.opponent ?? null,
          won: !!row.won,
          standing: row.standing ?? null,
        }
      : row.kind === "emote"
        ? { emote: row.emote }
        : row.kind === "gift"
          ? { gift: row.gift, emote: row.emote ?? null }
          : { badge: row.badge, level: row.level }),
  });

  // GET account/chips: the balance, today's matches paid, the run of wins, the newest
  // payments, and whether this player sees chips before the switch (`preview`)
  async function preview(id) {
    const tag = (await store.get(pk(id), "tag"))?.tag ?? null;
    const bare = typeof tag === "string" ? tag.replace(/^#/, "") : null;
    return !!bare && (rules.preview ?? []).includes(bare);
  }

  async function receipt(id, amount) {
    if (!Number.isSafeInteger(amount)) return null;
    const had = await store.get(pk(id), "chips");
    return { amount, balance: had?.balance ?? 0, preview: await preview(id) };
  }

  async function mine(id) {
    const had = await store.get(pk(id), "chips");
    const recent = await store.page(pk(id), LEDGER, { limit: RECENT });
    return {
      balance: had?.balance ?? 0,
      today: today(had),
      streak: had?.streak ?? 0,
      zone: had?.tz ?? DEFAULT_ZONE,
      recent: recent.map(shown),
      preview: await preview(id),
    };
  }

  async function exportOf(id) {
    const had = await store.get(pk(id), "chips");
    const rows = await store.query(pk(id), LEDGER);
    return {
      balance: had?.balance ?? 0,
      zone: had?.tz ?? null,
      payments: rows.map(shown),
    };
  }

  return { keep, reverse, payBadges, noteZone, mine, receipt, exportOf, start };
}
