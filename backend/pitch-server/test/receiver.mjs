// A stand-in for the AWS receiver (build step 3), run by miniflare in Node as the
// Worker's outbound service: every fetch the Worker or the tests make lands here.
//
//   POST https://receiver.test/push      a push: checked like the real one must
//   POST https://receiver.test/control   { fail: n, failPitch, failStatus, retryAfter } answers that
//                                        pitch's next n pushes failStatus (503 when not given),
//                                        with that retry-after (seconds) when given;
//                                        { delayMs, delayPitch } holds that pitch's answers
//                                        (kept per pitch: the test files run side by side,
//                                        and one file's control must not undo another's);
//                                        { recordPitch, record, recordDelayMs } is the record
//                                        the api answers for that pitch's `record` read
//                                        (PROTOCOL.md 4d; null, no record, when not given)
//   GET  https://receiver.test/received?pitch=  what it took for one pitch
//   POST https://receiver.test/reset
import { createHmac, timingSafeEqual } from "node:crypto";

export const RECEIVER_SECRET = "made-up-test-secret-not-used-anywhere";
// The Worker's CARD_KEY in the tests (vitest.config.mjs), made up like the secret above.
export const CARD_TEST_KEY = "made-up-card-key-not-used-anywhere";

const fresh = () => ({
  fails: new Map(), // pitch -> { left, status }
  delays: new Map(), // pitch -> ms
  records: new Map(), // pitch -> { record, delayMs }
  reads: [], // the `record` reads, { pitch, k }: not pushes, so not in attempts
  taken: new Map(),
  attempts: [],
  bad: 0,
});
const state = fresh();

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

export async function receiver(request) {
  const url = new URL(request.url);
  if (url.hostname !== "receiver.test")
    return new Response("no network in tests", { status: 599 });
  if (url.pathname === "/control") {
    const c = await request.json();
    if (c.failPitch)
      state.fails.set(c.failPitch, {
        left: c.fail ?? 0,
        status: c.failStatus ?? 503,
        retryAfter: c.retryAfter ?? null,
      });
    if (c.delayPitch) state.delays.set(c.delayPitch, c.delayMs ?? 0);
    if (c.recordPitch)
      state.records.set(c.recordPitch, {
        record: c.record ?? null,
        status: c.recordStatus ?? 200,
        delayMs: c.recordDelayMs ?? 0,
      });
    return json({ ok: true });
  }
  if (url.pathname === "/reset") {
    Object.assign(state, fresh());
    return json({ ok: true });
  }
  if (url.pathname === "/received") {
    // one pitch's pushes: the test files run side by side and share this receiver
    const pitch = url.searchParams.get("pitch");
    return json({
      taken: [...state.taken.values()].filter((m) => m.pitch === pitch),
      attempts: state.attempts.filter((a) => a.pitch === pitch),
      reads: state.reads.filter((a) => a.pitch === pitch),
      bad: state.bad,
    });
  }
  if (url.pathname !== "/push") return json({ error: "not found" }, 404);

  const raw = await request.text();
  const sig = request.headers.get("x-pitch-signature") ?? "";
  const want = `sha256=${createHmac("sha256", RECEIVER_SECRET).update(raw).digest("hex")}`;
  const ok =
    sig.length === want.length &&
    timingSafeEqual(Buffer.from(sig), Buffer.from(want));
  if (!ok) {
    state.bad++;
    return json({ error: "bad signature" }, 401);
  }
  const msg = JSON.parse(raw);
  const key = request.headers.get("idempotency-key");
  // the api's answer to a record read (backend/api/push-receiver.mjs): kept nowhere
  if (msg.topic === "record") {
    state.reads.push({ pitch: msg.pitch, k: msg.k });
    const r = state.records.get(msg.pitch);
    if (r?.delayMs) await new Promise((res) => setTimeout(res, r.delayMs));
    return json({ ok: true, pitch: r?.record ?? null }, r?.status ?? 200);
  }
  state.attempts.push({ key, pitch: msg.pitch, k: msg.k, topic: msg.topic });
  if (key !== `${msg.pitch}:${msg.made}:${msg.k}`)
    return json({ error: "bad key" }, 400);
  const delay = state.delays.get(msg.pitch) ?? 0;
  if (delay > 0) await new Promise((r) => setTimeout(r, delay));
  const f = state.fails.get(msg.pitch);
  if (f && f.left > 0) {
    f.left--;
    const res = json({ error: "try later" }, f.status);
    if (f.retryAfter) res.headers.set("retry-after", String(f.retryAfter));
    return res;
  }
  if (!state.taken.has(key)) state.taken.set(key, msg);
  return json({ ok: true });
}
