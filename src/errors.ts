import type { Problem } from "./types.ts";

/** Options that describe a failed SDK call. */
export interface SegmntErrorOptions {
  status: number;
  code: string;
  title?: string;
  detail?: string;
  problem?: Problem | null;
  retryAfterSeconds?: number | null;
  requestId?: string | null;
  cause?: unknown;
}

/**
 * Every failed call throws a `SegmntError`.
 *
 * - API errors (`application/problem+json`) keep the stable `code`, the HTTP
 *   `status` and the parsed `problem` document.
 * - `status: 0` and `code: "network_error"` mean the request never got an answer.
 */
export class SegmntError extends Error {
  readonly status: number;
  readonly code: string;
  readonly title: string;
  readonly detail: string | undefined;
  readonly problem: Problem | null;
  readonly retryAfterSeconds: number | null;
  readonly requestId: string | null;
  override readonly cause: unknown;

  constructor(options: SegmntErrorOptions) {
    super(options.detail ?? options.title ?? options.code);
    this.name = "SegmntError";
    this.status = options.status;
    this.code = options.code;
    this.title = options.title ?? options.code;
    this.detail = options.detail;
    this.problem = options.problem ?? null;
    this.retryAfterSeconds = options.retryAfterSeconds ?? null;
    this.requestId = options.requestId ?? null;
    this.cause = options.cause;
  }

  static is(value: unknown): value is SegmntError {
    return value instanceof SegmntError;
  }
}

function parseRetryAfter(value: string | null): number | null {
  if (!value) return null;
  const seconds = Number(value);
  return Number.isFinite(seconds) && seconds >= 0 ? seconds : null;
}

function looksLikeProblem(value: unknown): value is Problem {
  if (typeof value !== "object" || value === null) return false;
  const p = value as Record<string, unknown>;
  return typeof p.code === "string" && typeof p.status === "number" && typeof p.title === "string";
}

/** Turn a non-2xx `Response` into a `SegmntError`, reading the problem body if present. */
export async function errorFromResponse(response: Response): Promise<SegmntError> {
  const text = await response.text().catch(() => "");
  let body: unknown;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = undefined;
    }
  }
  const problem = looksLikeProblem(body) ? body : null;
  return new SegmntError({
    status: response.status,
    code: problem?.code ?? `http_${response.status}`,
    title: problem?.title ?? response.statusText,
    detail: problem?.detail,
    problem,
    retryAfterSeconds: parseRetryAfter(response.headers.get("retry-after")),
    requestId: response.headers.get("x-request-id"),
  });
}
