// The Worker's checks: health, the upgrade, the code, the Origin filter, /open's CORS,
// the dev endpoint's key.
import { describe, expect, it } from "vitest";
import { connect, join, newCode, raw, waitUntil } from "./helpers.js";
import { CARD_TEST_KEY, RECEIVER_SECRET } from "./receiver.mjs";

const up = { Upgrade: "websocket" };

describe("the Worker", () => {
  it("answers /health with its version", async () => {
    const res = await raw("/health");
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("ok test");
  });

  it("refuses what is not a pitch socket", async () => {
    expect((await raw(`/ws?pitch=${newCode()}`)).status).toBe(426);
    expect((await raw("/ws?pitch=BAD", { headers: up })).status).toBe(400);
    expect((await raw("/ws?pitch=abc", { headers: up })).status).toBe(400);
    expect((await raw("/ws", { headers: up })).status).toBe(400);
    expect((await raw("/nothing")).status).toBe(404);
  });

  it("filters browsers by Origin and lets the native app (no Origin) in", async () => {
    const code = newCode();
    const evil = await raw(`/ws?pitch=${code}`, {
      headers: { ...up, Origin: "https://example.com" },
    });
    expect(evil.status).toBe(403);
    const lookalike = await raw(`/ws?pitch=${code}`, {
      headers: { ...up, Origin: "https://throwingwood.com.example.com" },
    });
    expect(lookalike.status).toBe(403);
    const site = await join(
      code,
      "anna",
      {},
      { origin: "https://throwingwood.com" },
    );
    expect(site.joined.t).toBe("joined");
    const dev = await connect(code, { origin: "http://localhost:4322" });
    dev.close();
    const app = await join(code, "bert"); // no Origin header
    expect(app.joined.t).toBe("joined");
    site.close();
    app.close();
  });

  it("answers /open with CORS for the site origins only", async () => {
    const pre = await raw("/open", {
      method: "OPTIONS",
      headers: { Origin: "https://throwingwood.com" },
    });
    expect(pre.status).toBe(204);
    expect(pre.headers.get("access-control-allow-origin")).toBe(
      "https://throwingwood.com",
    );
    const res = await raw("/open", {
      headers: { Origin: "https://example.com" },
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
    const body = await res.json();
    expect(Array.isArray(body.games)).toBe(true);
    expect(typeof body.now).toBe("number");
    expect((await raw("/open", { method: "POST" })).status).toBe(405);
  });

  it("hides the dev endpoint without the key", async () => {
    const code = newCode();
    expect((await raw(`/dev/pitch?pitch=${code}`)).status).toBe(404);
    expect(
      (
        await raw(`/dev/pitch?pitch=${code}`, {
          headers: { authorization: "Bearer wrong" },
        })
      ).status,
    ).toBe(404);
    const ok = await raw(`/dev/pitch?pitch=${code}`, {
      headers: { authorization: "Bearer test-dev-key" },
    });
    expect(ok.status).toBe(200);
    expect((await ok.json()).pitch).toBe(code);
  });
});

describe("GET /live (server 33)", () => {
  const signed = async (at, secret = CARD_TEST_KEY) => {
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    const sig = await crypto.subtle.sign(
      "HMAC",
      key,
      new TextEncoder().encode(`throwing-wood live ${at}`),
    );
    const hex = [...new Uint8Array(sig)]
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
    return { "x-live-at": String(at), "x-live-signature": `sha256=${hex}` };
  };

  it("answers the api's signature with every pitch someone is on", async () => {
    const code = newCode();
    const a = await join(code, "anna");
    a.send({ t: "open", open: { seats: 4, state: "waiting" } });
    const find = async () => {
      const res = await raw("/live", { headers: await signed(Date.now()) });
      expect(res.status).toBe(200);
      const body = await res.json();
      return body.pitches.find((p) => p.pitch === code);
    };
    const row = await waitUntil(find);
    expect(row).toMatchObject({ players: 1, seats: 4, free: 3, open: null });
    a.close();
  });

  it("is not found without a good, fresh signature", async () => {
    expect((await raw("/live")).status).toBe(404);
    const old = Date.now() - 10 * 60 * 1000;
    expect((await raw("/live", { headers: await signed(old) })).status).toBe(
      404,
    );
    const wrong = await signed(Date.now(), "not-the-secret");
    // the push key no longer signs it (server 34)
    const push = await signed(Date.now(), RECEIVER_SECRET);
    expect((await raw("/live", { headers: push })).status).toBe(404);
    expect((await raw("/live", { headers: wrong })).status).toBe(404);
    expect(
      (
        await raw("/live", {
          method: "POST",
          headers: await signed(Date.now()),
        })
      ).status,
    ).toBe(404);
  });
});
