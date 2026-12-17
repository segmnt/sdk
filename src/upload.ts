import { SegmntError } from "./errors.ts";
import type { FetchLike } from "./client.ts";
import type { PartETag, Upload } from "./types.ts";

/**
 * Browser upload helper.
 *
 * Your backend calls `client.uploads.create(...)` with the API key and sends the
 * result to the browser. The browser then calls `uploadParts(...)` with that
 * result and the file. Only the upload-only part URLs are used here; the API
 * key is never present in this module or in any request it makes.
 */

/** The part of the `createUpload` response this helper needs. */
export interface UploadPartSource {
  partSizeBytes: number;
  parts: Array<{ partNumber: number; url: string }>;
}

export interface UploadProgress {
  /** Bytes uploaded so far (completed parts only). */
  loaded: number;
  /** Total file size in bytes. */
  total: number;
  /** Part that just finished. */
  partNumber: number;
}

export interface UploadPartsOptions {
  /** The file (or blob) to upload. */
  file: Blob;
  /** The response of `createUpload`, which holds the upload-only part URLs. */
  upload: Upload | UploadPartSource;
  /** Parallel part uploads. Defaults to 3. */
  concurrency?: number;
  /** Retries per part after the first attempt. Defaults to 3. */
  retries?: number;
  /** Base backoff in milliseconds; doubles per retry. Defaults to 500. */
  retryDelayMs?: number;
  /** Called after each part finishes. */
  onProgress?: (progress: UploadProgress) => void;
  /** Abort the upload (for example from an AbortController). */
  signal?: AbortSignal;
  /** Inject a `fetch` for tests. Defaults to the global. */
  fetch?: FetchLike;
}

export async function uploadParts(options: UploadPartsOptions): Promise<PartETag[]> {
  const { file, upload, signal } = options;
  const concurrency = Math.max(1, options.concurrency ?? 3);
  const retries = Math.max(0, options.retries ?? 3);
  const retryDelayMs = Math.max(0, options.retryDelayMs ?? 500);
  const doFetch: FetchLike = options.fetch ?? ((input, init) => fetch(input, init));
  const parts = [...upload.parts].sort((a, b) => a.partNumber - b.partNumber);
  const partSize = upload.partSizeBytes;

  if (parts.length === 0) throw new Error("uploadParts: upload has no parts");
  if (!Number.isFinite(partSize) || partSize <= 0) throw new Error("uploadParts: partSizeBytes must be positive");
  if (file.size === 0) throw new Error("uploadParts: file is empty");
  if (file.size > parts.length * partSize) throw new Error("uploadParts: file is larger than the upload parts allow");
  if (file.size <= (parts.length - 1) * partSize) throw new Error("uploadParts: file is smaller than the upload parts allow");

  const completed: PartETag[] = new Array(parts.length);
  let loaded = 0;
  let next = 0;

  async function putPart(index: number): Promise<void> {
    const part = parts[index];
    if (!part) throw new Error("uploadParts: bad part index");
    const start = index * partSize;
    const end = Math.min(start + partSize, file.size);
    const blob = file.slice(start, end);

    let lastError: unknown;
    for (let attempt = 0; attempt <= retries; attempt++) {
      signal?.throwIfAborted?.();
      try {
        const response = await doFetch(part.url, { method: "PUT", body: blob, signal });
        if (!response.ok) throw await responseError(response, part.partNumber);
        const etag = response.headers.get("etag");
        if (!etag) {
          throw new SegmntError({
            status: response.status,
            code: "missing_etag",
            title: `Part ${part.partNumber} finished without an ETag header.`,
          });
        }
        completed[index] = { partNumber: part.partNumber, etag };
        loaded += end - start;
        options.onProgress?.({ loaded, total: file.size, partNumber: part.partNumber });
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") throw error;
        lastError = error;
        if (attempt < retries) await sleep(retryDelayMs * 2 ** attempt, signal);
      }
    }
    throw new SegmntError({
      status: SegmntError.is(lastError) ? lastError.status : 0,
      code: "part_upload_failed",
      title: `Part ${part.partNumber} failed after ${retries + 1} attempts.`,
      cause: lastError,
    });
  }

  async function worker(): Promise<void> {
    for (;;) {
      signal?.throwIfAborted?.();
      const index = next++;
      if (index >= parts.length) return;
      await putPart(index);
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, parts.length) }, worker));
  return completed;
}

async function responseError(response: Response, partNumber: number): Promise<SegmntError> {
  const detail = await response.text().catch(() => "");
  const retryAfter = Number(response.headers.get("retry-after"));
  return new SegmntError({
    status: response.status,
    code: `http_${response.status}`,
    title: `Part ${partNumber} upload failed with status ${response.status}.`,
    detail: detail || undefined,
    retryAfterSeconds: Number.isFinite(retryAfter) && retryAfter >= 0 ? retryAfter : null,
  });
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException("Aborted", "AbortError"));
    };
    if (signal?.aborted) {
      clearTimeout(timer);
      reject(new DOMException("Aborted", "AbortError"));
      return;
    }
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}
