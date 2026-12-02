// From one place (PROTOCOL.md section 3): the object names the place each socket comes
// from (a keyed hash of its address, an IPv6 /64), and the pitch caps the members one
// place may have and refuses a new member from a place the host took a member off from.
// Before this one address could hold every place on an open pitch, and a member the
// host took off came straight back under a new member id.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Harness, id } from "./harness.mjs";
import { LIMITS } from "../../backend/pitch-server/core.mjs";
import { placeHash, placeOf } from "../../backend/pitch-server/src/http.mjs";

const HOME = "a1b2c3d4e5f60718";
const AWAY = "0f1e2d3c4b5a6978";

test("one place holds at most membersPerPlace members; a member already on comes back", () => {
  const h = new Harness();
  h.from("host", AWAY).join("host", "hana");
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

test("a kick binds the member's place: a new member id from there is refused for the pitch's life", () => {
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

test("with no place known (local, the tests) nothing is counted or bound", () => {
  const h = new Harness();
  h.join("host", "hana");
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
