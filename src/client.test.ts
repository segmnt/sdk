import { describe, expect, it } from "vitest";
import { createClient, DEFAULT_BASE_URL } from "./client.ts";
import { SegmntError } from "./errors.ts";
import type { Upload, Video } from "./types.ts";

const video: Video = {
  id: "vid_1",
  projectId: "prj_1",
  title: "Lesson 1",
  status: "processing",
  accessMode: "protected",
  durationSeconds: null,
  qualities: [],
  sizeBytes: 100,
  failure: null,
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
  readyAt: null,
};

const upload: Upload = {
  id: "upl_1",
  video,
  partSizeBytes: 100,
  parts: [{ partNumber: 1, url: "https://upload.example/part/1" }],
  expiresAt: "2026-01-02T00:00:00Z",
};

interface Call {
  url: string;
  init: RequestInit;
  headers: Record<string, string>;
}

function capturingFetch(response: Response | (() => Response)) {
  const calls: Call[] = [];
  const fetchMock = async (url: string, init?: RequestInit): Promise<Response> => {
    calls.push({ url, init: init ?? {}, headers: (init?.headers ?? {}) as Record<string, string> });
    return typeof response === "function" ? response() : response.clone();
  };
  return { calls, fetchMock };
}

function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
}

function problem(status: number, body: Record<string, unknown>, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/problem+json", ...headers } });
}

describe("createClient request building", () => {
  it("sends the API key, JSON body and Idempotency-Key on createUpload", async () => {
    const { calls, fetchMock } = capturingFetch(json(201, upload));
    const client = createClient({ apiKey: "sk_test_KEY", fetch: fetchMock });

    const result = await client.uploads.create(
      "prj_1",
      { title: "Lesson 1", fileName: "l1.mp4", sizeBytes: 100, contentType: "video/mp4" },
      { idempotencyKey: "idem-1" },
    );

    expect(result).toEqual(upload);
    expect(calls).toHaveLength(1);
    const call = calls[0]!;
    expect(call.url).toBe(`${DEFAULT_BASE_URL}/v1/projects/prj_1/uploads`);
    expect(call.init.method).toBe("POST");
    expect(call.headers["authorization"]).toBe("Bearer sk_test_KEY");
    expect(call.headers["content-type"]).toBe("application/json");
    expect(call.headers["idempotency-key"]).toBe("idem-1");
    expect(JSON.parse(String(call.init.body))).toEqual({
      title: "Lesson 1",
      fileName: "l1.mp4",
      sizeBytes: 100,
      contentType: "video/mp4",
    });
  });

  it("adds only the query values that are set", async () => {
    const { calls, fetchMock } = capturingFetch(json(200, { data: [], nextCursor: null }));
    const client = createClient({ apiKey: "k", baseUrl: "https://api.example.com/", fetch: fetchMock });

    await client.videos.list("prj_1", { status: "ready", limit: 5 });
    expect(calls[0]!.url).toBe("https://api.example.com/v1/projects/prj_1/videos?status=ready&limit=5");

    await client.videos.list("prj_1");
    expect(calls[1]!.url).toBe("https://api.example.com/v1/projects/prj_1/videos");
    expect(calls[1]!.headers["authorization"]).toBe("Bearer k");
  });

  it("builds the path for every route", async () => {
    const { calls, fetchMock } = capturingFetch(() => new Response(null, { status: 204 }));
    const client = createClient({ apiKey: "k", fetch: fetchMock });

    await client.uploads.complete("prj_1", "upl_1", [{ partNumber: 1, etag: '"e1"' }]);
    await client.uploads.abort("prj_1", "upl_1");
    await client.videos.get("prj_1", "vid_1");
    await client.videos.update("prj_1", "vid_1", { title: "New" });
    await client.videos.delete("prj_1", "vid_1");
    await client.playbackTokens.create("prj_1", "vid_1", { domain: "courses.example.com" });
    await client.usage.get("prj_1", { from: "2026-01-01", to: "2026-01-31" });
    await client.webhookEndpoints.list("prj_1");
    await client.webhookEndpoints.create("prj_1", { url: "https://hooks.example/h", events: ["video.ready"] });
    await client.webhookEndpoints.delete("prj_1", "whe_1");

    expect(calls.map((c) => `${c.init.method} ${new URL(c.url).pathname}${new URL(c.url).search}`)).toEqual([
      "POST /v1/projects/prj_1/uploads/upl_1/complete",
      "DELETE /v1/projects/prj_1/uploads/upl_1",
      "GET /v1/projects/prj_1/videos/vid_1",
      "PATCH /v1/projects/prj_1/videos/vid_1",
      "DELETE /v1/projects/prj_1/videos/vid_1",
      "POST /v1/projects/prj_1/videos/vid_1/playback-tokens",
      "GET /v1/projects/prj_1/usage?from=2026-01-01&to=2026-01-31",
      "GET /v1/projects/prj_1/webhook-endpoints",
      "POST /v1/projects/prj_1/webhook-endpoints",
      "DELETE /v1/projects/prj_1/webhook-endpoints/whe_1",
    ]);
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ parts: [{ partNumber: 1, etag: '"e1"' }] });
    expect(JSON.parse(String(calls[5]!.init.body))).toEqual({ domain: "courses.example.com" });
  });

  it("returns undefined for a 204 response", async () => {
    const { fetchMock } = capturingFetch(new Response(null, { status: 204 }));
    const client = createClient({ apiKey: "k", fetch: fetchMock });
    await expect(client.videos.delete("prj_1", "vid_1")).resolves.toBeUndefined();
  });
});

describe("createClient error mapping", () => {
  it("keeps the application/problem+json code, status and detail", async () => {
    const body = {
      type: "https://docs.segmnt.cloud/errors/plan_limit_reached",
      title: "File is larger than your plan allows.",
      status: 403,
      code: "plan_limit_reached",
      detail: "Free plan allows 2 h stored.",
    };
    const { fetchMock } = capturingFetch(problem(403, body));
    const client = createClient({ apiKey: "k", fetch: fetchMock });

    const error = await client.videos.get("prj_1", "vid_1").catch((e: unknown) => e);
    expect(SegmntError.is(error)).toBe(true);
    const segmnt = error as SegmntError;
    expect(segmnt.status).toBe(403);
    expect(segmnt.code).toBe("plan_limit_reached");
    expect(segmnt.detail).toBe("Free plan allows 2 h stored.");
    expect(segmnt.problem).toEqual(body);
    expect(segmnt.message).toBe("Free plan allows 2 h stored.");
  });

  it("reads Retry-After on 429", async () => {
    const { fetchMock } = capturingFetch(problem(429, { type: "t", title: "Slow down", status: 429, code: "rate_limited" }, { "retry-after": "12" }));
    const client = createClient({ apiKey: "k", fetch: fetchMock });
    const error = (await client.videos.list("prj_1").catch((e: unknown) => e)) as SegmntError;
    expect(error.code).toBe("rate_limited");
    expect(error.retryAfterSeconds).toBe(12);
  });

  it("falls back to http_<status> for a non-problem body", async () => {
    const { fetchMock } = capturingFetch(new Response("boom", { status: 500, statusText: "Server Error" }));
    const client = createClient({ apiKey: "k", fetch: fetchMock });
    const error = (await client.videos.get("prj_1", "vid_1").catch((e: unknown) => e)) as SegmntError;
    expect(error.code).toBe("http_500");
    expect(error.status).toBe(500);
    expect(error.problem).toBeNull();
  });

  it("maps a transport failure to network_error", async () => {
    const fetchMock = async (): Promise<Response> => {
      throw new TypeError("fetch failed");
    };
    const client = createClient({ apiKey: "k", fetch: fetchMock });
    const error = (await client.videos.get("prj_1", "vid_1").catch((e: unknown) => e)) as SegmntError;
    expect(error.code).toBe("network_error");
    expect(error.status).toBe(0);
  });

  it("lets an AbortError through unchanged", async () => {
    const fetchMock = async (): Promise<Response> => {
      throw new DOMException("Aborted", "AbortError");
    };
    const client = createClient({ apiKey: "k", fetch: fetchMock });
    const error = await client.videos.get("prj_1", "vid_1").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DOMException);
    expect((error as DOMException).name).toBe("AbortError");
  });
});
