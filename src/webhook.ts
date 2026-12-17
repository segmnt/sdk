/**
 * Webhook signature check.
 *
 * Every segmnt delivery carries `Segmnt-Signature: t=<unix seconds>,v1=<hex>`.
 * `v1` is the hex signature of `<t>.<raw body>` made with the endpoint's
 * signing secret. Runs on your server; `rawBody` must be the exact bytes you
 * received (do not parse and re-stringify the JSON).
 */

const encoder = new TextEncoder();

/** Default tolerance from the API contract: refuse a timestamp older than 5 minutes. */
export const DEFAULT_WEBHOOK_TOLERANCE_SECONDS = 300;

export interface ParsedSignature {
  timestamp: number;
  signatures: string[];
}

/** Parse `t=...,v1=...` (several `v1` values are allowed). Returns null when malformed. */
export function parseSignatureHeader(header: string): ParsedSignature | null {
  let timestamp: number | null = null;
  const signatures: string[] = [];
  for (const piece of header.split(",")) {
    const eq = piece.indexOf("=");
    if (eq < 0) continue;
    const key = piece.slice(0, eq).trim();
    const value = piece.slice(eq + 1).trim();
    if (key === "t") {
      const n = Number(value);
      if (Number.isFinite(n) && Number.isInteger(n) && n >= 0) timestamp = n;
    } else if (key === "v1" && value) {
      signatures.push(value.toLowerCase());
    }
  }
  if (timestamp === null || signatures.length === 0) return null;
  return { timestamp, signatures };
}

function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function hmacSha256Hex(secret: string, data: Uint8Array): Promise<string> {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, data as unknown as BufferSource);
  return [...new Uint8Array(signature)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * The webhook signing secret is missing.
 *
 * This is a setup mistake, not a bad request: without the secret nothing can be
 * checked, so every delivery would be refused as "invalid signature" and the
 * cause would stay hidden. The check fails loudly instead, and says what to do.
 */
export class WebhookSecretMissingError extends Error {
  constructor(
    message = "The webhook signing secret is not set. Copy the whsec_... secret from the dashboard (or from the create / rotate-secret response) into your SEGMNT_WEBHOOK_SECRET variable and restart your server.",
  ) {
    super(message);
    this.name = "WebhookSecretMissingError";
  }

  static is(value: unknown): value is WebhookSecretMissingError {
    return value instanceof WebhookSecretMissingError;
  }
}

/**
 * Check that the signing secret is there, and fail loudly when it is not.
 *
 * Call this once, when your server starts, so a missing secret stops the server
 * instead of refusing every webhook later.
 *
 * @param secret The endpoint's `signingSecret`.
 * @throws {WebhookSecretMissingError} When the secret is missing or blank.
 */
export function assertWebhookSecret(secret: string | undefined | null): asserts secret is string {
  if (typeof secret !== "string" || secret.trim() === "") throw new WebhookSecretMissingError();
}

/**
 * Check one `Segmnt-Signature` header.
 *
 * @param rawBody Exact request body bytes (or the raw body string).
 * @param signatureHeader Value of the `Segmnt-Signature` header.
 * @param secret The endpoint's `signingSecret`.
 * @param toleranceSeconds Max age of `t`. A `t` older than this is refused.
 * @returns `true` only when the signature is valid and fresh.
 * @throws {WebhookSecretMissingError} When the secret is missing or blank.
 */
export async function verifyWebhook(
  rawBody: string | Uint8Array,
  signatureHeader: string | null | undefined,
  secret: string | undefined | null,
  toleranceSeconds: number = DEFAULT_WEBHOOK_TOLERANCE_SECONDS,
): Promise<boolean> {
  // A missing secret is a setup mistake: say so, do not call it a bad signature.
  assertWebhookSecret(secret);
  if (!signatureHeader) return false;
  const parsed = parseSignatureHeader(signatureHeader);
  if (!parsed) return false;

  const ageSeconds = Math.floor(Date.now() / 1000) - parsed.timestamp;
  if (ageSeconds > toleranceSeconds) return false;
  if (ageSeconds < -toleranceSeconds) return false;

  const body = typeof rawBody === "string" ? encoder.encode(rawBody) : rawBody;
  const prefix = encoder.encode(`${parsed.timestamp}.`);
  const signed = new Uint8Array(prefix.length + body.length);
  signed.set(prefix, 0);
  signed.set(body, prefix.length);

  const expected = await hmacSha256Hex(secret, signed);
  return parsed.signatures.some((candidate) => timingSafeEqualHex(expected, candidate));
}
