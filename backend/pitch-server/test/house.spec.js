// House pitches and Playing now in the Worker and its objects (PROTOCOL.md "House
// pitches", section 5 "open"): with HOUSE_PITCHES and PLAYING_NOW off, as on the
// deployed Workers until release day, a house code is a pitch like any other and
// GET /open is { now, games } as a 2.0 app reads it; on, a house pitch makes its own
// lobby and /open adds `house`, `join` and `watch` beside `games`, unchanged.
import { env } from "cloudflare:workers";
import { runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import worker from "../src/worker.mjs";
import { pitchOptions } from "../src/pitch-do.mjs";
import {
  HOUSE_CODES,
  houseCodes,
  houseCopy,
  houseLevel,
} from "../src/house.mjs";
import {
  actMsg,
  connect,
  join,
  member,
  newCode,
  raw,
  waitUntil,
} from "./helpers.js";

const stub = (code) => env.PITCH.get(env.PITCH.idFromName(code));
const setEnv = (code, vars) =>
  runInDurableObject(stub(code), (inst) => {
    inst.env = { ...inst.env, ...vars };
  });
const lobby = () => env.LOBBY.get(env.LOBBY.idFromName("open"));

// A house pitch of its own for one test: a new code standing in for the level's.
async function housePitch(level, vars = {}) {
  const code = newCode("h");
  await setEnv(code, {
    HOUSE_PITCHES: "on",
    HOUSE_CODES_LOCAL: `${level}=${code}`,
    ...vars,
  });
  return code;
}

// GET /open through the Worker with these switches.
async function openWith(vars) {
  const res = await worker.fetch(new Request("http://pitch.test/open"), {
    ...env,
    ...vars,
  });
  expect(res.status).toBe(200);
  return res.json();
}

describe("the switches", () => {
  it("are off unless exactly on, and only the three codes are house pitches", () => {
    for (const v of [undefined, "off", "true", "ON"]) {
      expect(houseLevel({ HOUSE_PITCHES: v }, HOUSE_CODES.club)).toBe(null);
      expect(pitchOptions({ PLAYING_NOW: v }, "abcdefgh").playingNow).toBe(
        false,
      );
    }
    const on = { HOUSE_PITCHES: "on" };
    expect(houseLevel(on, HOUSE_CODES.beginner)).toBe("beginner");
    expect(houseLevel(on, HOUSE_CODES.club)).toBe("club");
    expect(houseLevel(on, HOUSE_CODES.pro)).toBe("pro");
    expect(houseLevel(on, "abcdefghjkmn")).toBe(null);
    expect(pitchOptions(on, HOUSE_CODES.pro).house).toBe("pro");
    expect(pitchOptions({}, HOUSE_CODES.pro).house).toBe(null);
    expect(pitchOptions({ PLAYING_NOW: "on" }, "abcdefgh").playingNow).toBe(
      true,
    );
    // every fixed code is a code, of 12 characters (a client's own member id there)
    for (const c of Object.values(HOUSE_CODES)) expect(c).toHaveLength(12);
    // the local override takes codes of 12 or more only
    expect(houseCodes({ HOUSE_CODES_LOCAL: "club=abc" }).club).toBe(
      HOUSE_CODES.club,
    );
  });

  it("are off in wrangler.jsonc, as on the deployed Workers", () => {
    expect(env.HOUSE_PITCHES).toBe("off");
    expect(env.PLAYING_NOW).toBe("off");
  });
});

describe("with the switches off (2.0 apps, today's web)", () => {
  it("a house code is a pitch like any other: no lobby made", async () => {
    const a = await join(HOUSE_CODES.beginner, "anna");
    expect(a.joined.t).toBe("joined");
    expect(a.joined.doc).toBe(null);
    a.send({ t: "leave" });
    await a.next((f) => f.t === "bye");
    a.close();
  });

  it("GET /open is { now, games } with the fields it always had", async () => {
    const code = newCode();
    const a = await join(code, "anna");
    a.send({ t: "open", open: { seats: 12, state: "waiting" } });
    const body = await waitUntil(async () => {
      const b = await (await raw("/open")).json();
      return b.games.some((g) => g.pitch === code) && b;
    }, 8000);
    expect(Object.keys(body)).toEqual(["now", "games"]);
    for (const g of body.games)
      expect(Object.keys(g).sort()).toEqual([
        "age",
        "made",
        "pitch",
        "players",
        "seats",
        "state",
        "watchers",
      ]);
    a.close();
  }, 15_000);
});

describe("a house pitch (HOUSE_PITCHES on)", () => {
  it("makes its lobby for the first player, at its level, and refuses another level", async () => {
    const code = await housePitch("pro");
    const a = await join(code, "anna");
    expect(a.joined.v).toBe(1);
    expect(a.joined.doc).toMatchObject({
      open: true,
      settings: { computer: "pro" },
      house: { level: "pro", name: null },
    });
    a.send({
      t: "set",
      id: "w1",
      base: 1,
      doc: { ...a.joined.doc, settings: { computer: "club" } },
    });
    const no = await a.next((f) => f.re === "set");
    expect(no).toMatchObject({ t: "error", code: "house", id: "w1" });
    a.send({
      t: "set",
      id: "w2",
      base: 1,
      doc: { ...a.joined.doc, teams: { A: [member("anna")], B: [] } },
    });
    expect((await a.next((f) => f.re === "set")).t).toBe("ok");
    a.close();
  });

  it("hands the bots to the next person of the match when the host leaves", async () => {
    const code = await housePitch("club");
    const a = await join(code, "anna");
    const b = await join(code, "bert");
    const doc = {
      ...a.joined.doc,
      teams: { A: [member("anna"), member("bert")], B: [] },
      started: true,
      n: 1,
      match: {
        n: 1,
        players: { A: [{ id: member("anna") }, { id: member("bert") }], B: [] },
        cpu: "B",
      },
    };
    a.send({
      t: "start",
      id: "go1",
      base: 1,
      doc,
      n: 1,
      h: "h0",
      snap: "S",
      meta: {},
    });
    expect((await a.next((f) => f.re === "start")).t).toBe("ok");
    a.send({ t: "leave" });
    const left = await b.next((f) => f.t === "left");
    expect(left.host).toBe(member("bert"));
    // Bert's client throws for the computer side now
    b.send(actMsg(1));
    expect((await b.next((f) => f.re === "act")).t).toBe("ok");
    a.close();
    b.close();
  });
});

describe("nobody waits, nobody is taken off (Jamie, 2026-12-08)", () => {
  it("sends a revision 3 newcomer on from a match under way, and refuses every kick", async () => {
    const code = await housePitch("club");
    expect(
      pitchOptions(
        { HOUSE_PITCHES: "on", HOUSE_CODES_LOCAL: `club=${code}` },
        code,
      ).houseNext,
    ).toBe(houseCopy(code, 2));
    const a = await join(code, "anna");
    const b = await join(code, "bert");
    a.send({ t: "kick", member: member("bert") });
    expect(await a.next((f) => f.re === "kick")).toMatchObject({
      t: "error",
      code: "house",
    });
    const doc = {
      ...a.joined.doc,
      teams: { A: [member("anna"), member("bert")], B: [] },
      started: true,
      n: 1,
      match: {
        n: 1,
        players: { A: [{ id: member("anna") }, { id: member("bert") }], B: [] },
        cpu: "B",
      },
    };
    a.send({
      t: "start",
      id: "go1",
      base: 1,
      doc,
      n: 1,
      h: "h0",
      snap: "S",
      meta: {},
    });
    expect((await a.next((f) => f.re === "start")).t).toBe("ok");
    const c = await connect(code);
    c.send({ t: "join", member: member("carl"), rev: 3 });
    expect(await c.next((f) => f.t === "house")).toEqual({
      t: "house",
      go: houseCopy(code, 2),
      why: "playing",
    });
    // the copy it names is the same house, at the same level
    await setEnv(houseCopy(code, 2), {
      HOUSE_PITCHES: "on",
      HOUSE_CODES_LOCAL: `club=${code}`,
    });
    const d = await join(houseCopy(code, 2), "carl", { rev: 3 });
    expect(d.joined.doc).toMatchObject({ house: { level: "club" } });
    // and anyone may still watch the match under way
    const w = await join(code, "wim", { role: "observer" });
    expect(w.joined.t).toBe("joined");
    for (const x of [a, b, c, d, w]) x.close();
  });
});

describe("GET /open with Playing now", () => {
  it("adds house, join and watch beside games, unchanged", async () => {
    const house = await housePitch("club", { PLAYING_NOW: "on" });
    const h = await join(house, "hana");
    const waiting = newCode();
    await setEnv(waiting, { PLAYING_NOW: "on" });
    const w = await join(waiting, "wim");
    w.send({ t: "open", open: { seats: 12, state: "waiting" } });
    const under = newCode();
    await setEnv(under, { PLAYING_NOW: "on" });
    const u = await join(under, "ulla");
    const u2 = await join(under, "uwe");
    u.send({
      t: "open",
      open: { seats: 2, state: "playing", score: { A: 2, B: 1 } },
    });
    const vars = {
      HOUSE_PITCHES: "on",
      PLAYING_NOW: "on",
      HOUSE_CODES_LOCAL: `club=${house}`,
    };
    const body = await waitUntil(async () => {
      const b = await openWith(vars);
      return b.house?.find((r) => r.pitch === house)?.players === 1 &&
        b.join?.some((r) => r.pitch === waiting) &&
        b.watch?.some((r) => r.pitch === under)
        ? b
        : null;
    }, 8000);
    expect(Object.keys(body)).toEqual([
      "now",
      "games",
      "house",
      "join",
      "watch",
    ]);
    expect(body.house.map((r) => r.level)).toEqual(["beginner", "club", "pro"]);
    expect(body.house.find((r) => r.pitch === house)).toEqual({
      pitch: house,
      level: "club",
      name: null,
      players: 1,
      watchers: 0,
      state: "waiting",
      scene: "day",
    });
    expect(body.join.find((r) => r.pitch === waiting)).toMatchObject({
      players: 1,
      seats: 12,
      free: 11,
      level: null,
      country: null,
    });
    expect(body.watch.find((r) => r.pitch === under)).toMatchObject({
      players: 2,
      seats: 2,
      free: 0,
      score: { A: 2, B: 1 },
      country: null,
    });
    // `games` is today's list: the waiting game, not the full one under way or the house
    expect(body.games.some((g) => g.pitch === waiting)).toBe(true);
    expect(body.games.some((g) => g.pitch === under)).toBe(false);
    expect(body.games.some((g) => g.pitch === house)).toBe(false);
    // nothing in it names anyone
    expect(JSON.stringify(body)).not.toContain("member");
    // the same rows answer /open with the switches off as they always did
    const off = await openWith({ HOUSE_PITCHES: "off", PLAYING_NOW: "off" });
    expect(Object.keys(off)).toEqual(["now", "games"]);
    for (const c of [h, w, u, u2]) c.close();
  }, 15_000);

  it("LobbyDO keeps the house rows apart and lists a quiet house as nobody on", async () => {
    const t = Date.now() + 5_000_000;
    const quiet = newCode("q");
    const r = await lobby().open(t, {
      houses: [{ level: "beginner", pitches: [quiet] }],
      playingNow: false,
    });
    expect(r.house).toEqual([
      {
        pitch: quiet,
        level: "beginner",
        name: null,
        players: 0,
        watchers: 0,
        state: "waiting",
        scene: "day",
      },
    ]);
    expect("join" in r).toBe(false);
    // junk in the new fields is refused whole
    const entry = {
      made: t,
      players: 1,
      watchers: 0,
      seats: 12,
      state: "waiting",
    };
    for (const bad of [
      { listed: "no" },
      { house: "kid" },
      { level: "kid" },
      { score: { A: -1, B: 0 } },
      { scene: "moon" },
    ])
      expect(
        await lobby().report(
          { pitch: newCode(), entry: { ...entry, ...bad }, at: t },
          t,
        ),
      ).toBe(false);
  });
});
