// From one place (PROTOCOL.md section 3): the object names the place each socket comes
// from (a keyed hash of its address, an IPv6 /64). On an open pitch the members one place
// may have are capped; on any pitch a new member from a place the host took a member off
// from (not the host's own) is refused. Before this one address could hold every place on
// an open pitch, and a member the host took off came straight back under a new member
// id. An invite-only pitch played by a house on one Wi-Fi is never capped.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Harness, id } from "./harness.mjs";
import { LIMITS } from "../../backend/pitch-server/core.mjs";
import { placeHash, placeOf } from "../../backend/pitch-server/src/http.mjs";

const HOME = "a1b2c3d4e5f60718";
const AWAY = "0f1e2d3c4b5a6978";

const OPEN = { t: "open", open: { seats: 12, state: "waiting" } };

test("an invite-only pitch: fifteen members from one place all join", () => {
  // a house on one Wi-Fi: the Apple TV hosting, six a side on their phones, one watching
  const h = new Harness();
  h.from("tv", HOME).join("tv", "apple-tv");
  for (let i = 0; i < 12; i++)
    assert.equal(h.from(`p${i}`, HOME).join(`p${i}`, `p-${i}`).t, "joined");
  assert.equal(
    h.from("o", HOME).join("o", "grandma", { role: "observer" }).t,
    "joined",
  );
  assert.equal(h.from("late", HOME).join("late", "late-guest").t, "joined");
  assert.equal(h.state.members.size, 15);
});

test("an open pitch: one place holds at most membersPerPlace members; a member already on comes back", () => {
  const h = new Harness();
  h.from("host", AWAY).join("host", "hana");
  h.send("host", OPEN);
  for (let i = 0; i < LIMITS.membersPerPlace; i++)
    assert.equal(h.from(`p${i}`, HOME).join(`p${i}`, `p-${i}`).t, "joined");
  const e = h.from("more", HOME).join("more", "one-more");
  assert.deepEqual([e.t, e.code], ["error", "full"]);
  assert.equal(
    h.from("watch", HOME).join("watch", "watcher", { role: "observer" }).code,
    "full",
    "watchers count too",
  );
  // another place joins as ever, and a member from home comes back
  assert.equal(h.from("x", "1111222233334444").join("x", "xavi").t, "joined");
  h.close("p0");
  assert.equal(h.from("p0b", HOME).join("p0b", "p-0").t, "joined");
  // one who leaves frees its place
  h.send("p1", { t: "leave" });
  assert.equal(h.from("more2", HOME).join("more2", "one-more").t, "joined");
  // nothing of it is in any frame, push or line
  const seen = JSON.stringify([
    ...h.take("host"),
    h.pushes,
    h.listings,
    h.notes,
  ]);
  assert.ok(!seen.includes(HOME));
});

test("a kick from another place binds the member's place: a new member id from there is refused for the pitch's life", () => {
  const h = new Harness();
  h.from("host", AWAY).join("host", "hana");
  h.from("g", HOME).join("g", "griefer");
  h.send("host", { t: "kick", member: id("griefer") });
  const again = h.from("g2", HOME).join("g2", "griefer-new-id");
  assert.deepEqual([again.code, again.why], ["replaced", "kicked"]);
  // kept through a sleep
  h.wake({ dt: 60_000 });
  assert.deepEqual(h.store.pitch.kickedPlaces, [HOME]);
  assert.equal(h.from("g3", HOME).join("g3", "third-id").code, "replaced");
  // another place is not touched
  assert.equal(h.from("o", "9999888877776666").join("o", "other").t, "joined");
});

test("a kick in the host's own place binds the member id only: other guests from there still join", () => {
  const h = new Harness();
  h.from("tv", HOME).join("tv", "apple-tv");
  h.from("a", HOME).join("a", "aunt");
  h.from("k", HOME).join("k", "cousin");
  h.send("tv", { t: "kick", member: id("cousin") });
  assert.deepEqual(
    h.state.kickedPlaces,
    [],
    "the host's own place is not bound",
  );
  // the cousin's id stays refused
  assert.equal(h.from("k2", HOME).join("k2", "cousin").code, "replaced");
  // a guest from the same house who arrives later joins, and so does one already on
  assert.equal(h.from("u", HOME).join("u", "uncle").t, "joined");
  h.close("a");
  assert.equal(h.from("a2", HOME).join("a2", "aunt").t, "joined");
  // on an open pitch too
  h.send("tv", OPEN);
  h.from("g", AWAY).join("g", "stranger");
  h.from("g2", HOME).join("g2", "nephew");
  h.send("tv", { t: "kick", member: id("nephew") });
  assert.equal(h.from("n", HOME).join("n", "niece").t, "joined");
});

// The host it passed from (`hostHome`) comes with the host-inheritance change; this
// runs once both are in the core.
test(
  "a kick by the host that took over binds no place of the house it took over from",
  { skip: !("hostHome" in new Harness().state) && "needs hostHome" },
  () => {
    const h = new Harness();
    h.from("tv", HOME).join("tv", "apple-tv");
    h.from("p", AWAY).join("p", "phone");
    h.from("g", HOME).join("g", "guest");
    h.close("tv");
    h.tick(LIMITS.hostGraceMs);
    assert.equal(h.state.host, id("phone"));
    h.send("p", { t: "kick", member: id("guest") });
    assert.deepEqual(h.state.kickedPlaces, []);
    assert.equal(h.from("l", HOME).join("l", "late-guest").t, "joined");
  },
);

test("with no place known (local, the tests) nothing is counted or bound", () => {
  const h = new Harness();
  h.join("host", "hana");
  h.send("host", OPEN);
  for (let i = 0; i < LIMITS.membersPerPlace + 2; i++)
    assert.equal(h.join(`p${i}`, `p-${i}`).t, "joined");
  h.send("host", { t: "kick", member: id("p-0") });
  assert.equal(h.join("p0b", "p-0-new").t, "joined");
  assert.deepEqual(h.state.kickedPlaces, []);
});

test("the place: an IPv4 address, an IPv6 /64, never the address itself", async () => {
  assert.equal(placeOf("203.0.113.7"), "203.0.113.7");
  assert.equal(placeOf("::ffff:203.0.113.7"), "203.0.113.7");
  assert.equal(
    placeOf("2001:db8:85a3:12::8a2e:370:7334"),
    "2001:db8:85a3:12::/64",
  );
  assert.equal(
    placeOf("2001:0db8:85a3:0012:aaaa:bbbb:cccc:dddd"),
    "2001:db8:85a3:12::/64",
  );
  assert.equal(placeOf("2001:db8::1"), "2001:db8:0:0::/64");
  for (const bad of [
    null,
    "",
    "nonsense",
    "1:2:3",
    "1::2::3",
    "g::1",
    "127.0.0.1",
    "::ffff:127.0.0.1",
    "::1",
  ])
    assert.equal(placeOf(bad), null, String(bad));
  const req = (ip) =>
    new Request("https://x/ws", {
      headers: ip ? { "CF-Connecting-IP": ip } : {},
    });
  const K = "the-worker-secret";
  const a = await placeHash(req("2001:db8:85a3:12::1"), K, "pitchone2345");
  const b = await placeHash(req("2001:db8:85a3:12:ffff::2"), K, "pitchone2345");
  const c = await placeHash(req("2001:db8:85a3:12::1"), K, "pitchtwo2345");
  const d = await placeHash(req("2001:db8:85a3:12::1"), "x", "pitchone2345");
  assert.match(a, /^[0-9a-f]{16}$/);
  assert.equal(a, b, "one /64 is one place");
  assert.notEqual(a, c, "another pitch names it otherwise");
  assert.notEqual(a, d, "nobody without the secret names it");
  assert.equal(await placeHash(req(null), K, "pitchone2345"), null);
  assert.equal(await placeHash(req("203.0.113.7"), "", "pitchone2345"), null);
});
