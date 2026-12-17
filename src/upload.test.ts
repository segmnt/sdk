import { describe, expect, it } from "vitest";
import { uploadParts } from "./upload.ts";
import { SegmntError } from "./errors.ts";
import type { FetchLike } from "./client.ts";

const PART_SIZE = 100;
const upload = {
  partSizeBytes: PART_SIZE,
  parts: [
    { partNumber: 1, url: "https://upload.example/p/1" },
    { partNumber: 2, url: "https://upload.example/p/2" },
    { partNumber: 3, url: "https://upload.example/p/3" },
  ],
};

function partNumber(url: string): number {
  return Number(new URL(url).pathname.split("/").pop());
}

function blob(bytes: number): Blob {
  return new Blob([new Uint8Array(bytes)], { type: "video/mp4" });
}

describe("uploadParts", () => {
  it("uploads every part and returns the ETags without an API key", async () => {
    const attempts = new Map<string, number>();
    const sizes: number[] = [];
    const authHeaders: Array<string | undefined> = [];
    const fetchMock: FetchLike = async (url, init) => {
      attempts.set(url, (attempts.get(url) ?? 0) + 1);
      sizes.push((init?.body as Blob).size);
      authHeaders.push((init?.headers as Record<string, string> | undefined)?.["authorization"]);
      return new Response(null, { status: 200, headers: { ETag: `"etag-${partNumber(url)}"` } });
    };

    const progress: number[] = [];
    const result = await uploadParts({
      file: blob(250),
      upload,
      fetch: fetchMock,
      concurrency: 2,
      onProgress: (p) => progress.push(p.loaded),
    });

    expect(result).toEqual([
      { partNumber: 1, etag: '"etag-1"' },
      { partNumber: 2, etag: '"etag-2"' },
      { partNumber: 3, etag: '"etag-3"' },
    ]);
    expect([...attempts.values()]).toEqual([1, 1, 1]);
    expect(sizes.sort((a, b) => a - b)).toEqual([50, 100, 100]);
    expect(progress.at(-1)).toBe(250);
    expect(authHeaders.every((h) => h === undefined)).toBe(true);
  });

  it("retries one failed part and succeeds", async () => {
    const attempts = new Map<string, number>();
    let calls = 0;
    const fetchMock: FetchLike = async (url) => {
      calls++;
      const n = partNumber(url);
      const attempt = (attempts.get(url) ?? 0) + 1;
      attempts.set(url, attempt);
      if (n === 2 && attempt === 1) return new Response("slow down", { status: 503, headers: { "retry-after": "0" } });
      return new Response(null, { status: 200, headers: { ETag: `"e${n}"` } });
    };

    const result = await uploadParts({ file: blob(250), upload, fetch: fetchMock, retries: 3, retryDelayMs: 1 });

    expect(calls).toBe(4); // 3 parts + 1 retry of part 2
    expect(result.map((p) => p.etag)).toEqual(['"e1"', '"e2"', '"e3"']);
  });

  it("fails after the retries are used up", async () => {
    const attempts = new Map<string, number>();
    const fetchMock: FetchLike = async (url) => {
      attempts.set(url, (attempts.get(url) ?? 0) + 1);
      const n = partNumber(url);
      if (n === 1) return new Response("no", { status: 500 });
      return new Response(null, { status: 200, headers: { ETag: `"e${n}"` } });
    };

    const error = await uploadParts({ file: blob(250), upload, fetch: fetchMock, retries: 1, retryDelayMs: 1 }).catch(
      (e: unknown) => e,
    );
    expect(attempts.get("https://upload.example/p/1")).toBe(2); // first try + one retry
    expect(SegmntError.is(error)).toBe(true);
    expect((error as SegmntError).code).toBe("part_upload_failed");
    expect((error as SegmntError).status).toBe(500);
  });

  it("stops on abort", async () => {
    const controller = new AbortController();
    controller.abort();
    let calls = 0;
    const fetchMock: FetchLike = async () => {
      calls++;
      return new Response(null, { status: 200, headers: { ETag: '"e"' } });
    };
    const error = await uploadParts({ file: blob(250), upload, fetch: fetchMock, signal: controller.signal }).catch(
      (e: unknown) => e,
    );
    expect(calls).toBe(0);
    expect((error as DOMException).name).toBe("AbortError");
  });

  it("rejects a file that does not match the parts", async () => {
    const fetchMock: FetchLike = async () => new Response(null, { status: 200 });
    await expect(uploadParts({ file: blob(500), upload, fetch: fetchMock })).rejects.toThrow(/larger/);
    await expect(uploadParts({ file: blob(50), upload, fetch: fetchMock })).rejects.toThrow(/smaller/);
  });
});
