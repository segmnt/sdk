import { describe, expect, it } from "vitest";
import { assertWebhookSecret, parseSignatureHeader, verifyWebhook, WebhookSecretMissingError } from "./webhook.ts";

// A test fixture, not a real secret. Low entropy so secret scanners ignore it.
const SECRET = "test-signing-value";
const encoder = new TextEncoder();

async function sign(secret: string, t: number, body: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(`${t}.${body}`));
  const hex = [...new Uint8Array(signature)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `t=${t},v1=${hex}`;
}

const now = () => Math.floor(Date.now() / 1000);

describe("verifyWebhook", () => {
  it("accepts a valid signature", async () => {
    const body = JSON.stringify({ id: "evt_1", type: "video.ready" });
    const header = await sign(SECRET, now(), body);
    await expect(verifyWebhook(body, header, SECRET)).resolves.toBe(true);
  });

  it("accepts a Uint8Array raw body", async () => {
    const body = JSON.stringify({ id: "evt_2" });
    const header = await sign(SECRET, now(), body);
    await expect(verifyWebhook(encoder.encode(body), header, SECRET)).resolves.toBe(true);
  });

  it("rejects a wrong signature", async () => {
    const body = JSON.stringify({ id: "evt_3" });
    const header = await sign("test-wrong-value", now(), body);
    await expect(verifyWebhook(body, header, SECRET)).resolves.toBe(false);
  });

  it("rejects a tampered body", async () => {
    const header = await sign(SECRET, now(), JSON.stringify({ id: "evt_4", type: "video.failed" }));
    await expect(verifyWebhook(JSON.stringify({ id: "evt_4", type: "video.ready" }), header, SECRET)).resolves.toBe(false);
  });

  it("rejects a timestamp older than the tolerance", async () => {
    const body = JSON.stringify({ id: "evt_5" });
    const header = await sign(SECRET, now() - 3600, body);
    await expect(verifyWebhook(body, header, SECRET, 300)).resolves.toBe(false);
    await expect(verifyWebhook(body, header, SECRET, 7200)).resolves.toBe(true);
  });

  it("rejects a missing or malformed header", async () => {
    const body = "{}";
    await expect(verifyWebhook(body, undefined, SECRET)).resolves.toBe(false);
    await expect(verifyWebhook(body, "", SECRET)).resolves.toBe(false);
    await expect(verifyWebhook(body, "garbage", SECRET)).resolves.toBe(false);
    await expect(verifyWebhook(body, "t=abc,v1=00", SECRET)).resolves.toBe(false);
    await expect(verifyWebhook(body, `t=${now()}`, SECRET)).resolves.toBe(false);
  });
});

describe("assertWebhookSecret", () => {
  it("passes a real secret", () => {
    expect(() => assertWebhookSecret(SECRET)).not.toThrow();
  });

  it("throws a named error when the secret is missing or blank", () => {
    for (const secret of [undefined, null, "", "   "]) {
      expect(() => assertWebhookSecret(secret)).toThrow(WebhookSecretMissingError);
    }
  });

  it("says what to do in the message", () => {
    expect(() => assertWebhookSecret(undefined)).toThrow(/SEGMNT_WEBHOOK_SECRET/);
  });
});

describe("verifyWebhook with a missing secret", () => {
  // A missing secret is a setup mistake, not a bad signature. It must not look
  // like a refused signature, or the cause stays hidden.
  it("throws instead of refusing the signature", async () => {
    const body = JSON.stringify({ id: "evt_6" });
    const header = await sign(SECRET, now(), body);
    await expect(verifyWebhook(body, header, undefined)).rejects.toThrow(WebhookSecretMissingError);
    await expect(verifyWebhook(body, header, "")).rejects.toThrow(WebhookSecretMissingError);
  });

  it("throws even when the header is missing", async () => {
    await expect(verifyWebhook("{}", undefined, undefined)).rejects.toThrow(WebhookSecretMissingError);
  });
});

describe("parseSignatureHeader", () => {
  it("parses t and v1", () => {
    expect(parseSignatureHeader("t=1791648000,v1=abcd")).toEqual({ timestamp: 1791648000, signatures: ["abcd"] });
  });

  it("keeps several v1 values and ignores unknown keys", () => {
    expect(parseSignatureHeader("t=1,v1=aa,v1=BB,x=9")).toEqual({ timestamp: 1, signatures: ["aa", "bb"] });
  });

  it("returns null when a piece is missing", () => {
    expect(parseSignatureHeader("v1=aa")).toBeNull();
    expect(parseSignatureHeader("t=1")).toBeNull();
    expect(parseSignatureHeader("")).toBeNull();
  });
});
