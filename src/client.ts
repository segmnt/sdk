import { errorFromResponse, SegmntError } from "./errors.ts";
import type {
  CompleteUploadInput,
  PartETag,
  PlaybackToken,
  PlaybackTokenInput,
  Problem,
  ProjectUsage,
  Upload,
  UploadInput,
  Video,
  VideoList,
  VideoStatus,
  WebhookEndpointList,
  WebhookEndpointWithSecret,
  WebhookEventType,
} from "./types.ts";

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface ClientOptions {
  /** Project API key (`sk_...`). Server-side only: never send it to a browser. */
  apiKey: string;
  /** Defaults to `https://api.segmnt.cloud`. */
  baseUrl?: string;
  /** Inject a `fetch` for tests or for older runtimes. Defaults to the global. */
  fetch?: FetchLike;
  /** Extra headers added to every request. */
  headers?: Record<string, string>;
}

export interface RequestOptions {
  method: "GET" | "POST" | "PATCH" | "DELETE";
  path: string;
  query?: QueryParams;
  body?: unknown;
  idempotencyKey?: string;
  signal?: AbortSignal;
}

/** A query value. `undefined` and `null` keys are left out of the URL. */
export type QueryParams = Record<string, string | number | boolean | undefined | null>;

export const DEFAULT_BASE_URL = "https://api.segmnt.cloud";

export interface ListVideosOptions {
  status?: VideoStatus;
  limit?: number;
  cursor?: string;
}

export interface GetUsageOptions {
  from?: string;
  to?: string;
}

export interface CreateWebhookEndpointInput {
  url: string;
  events: WebhookEventType[];
}

function encodeSegment(value: string): string {
  return encodeURIComponent(value);
}

function buildUrl(baseUrl: string, path: string, query?: QueryParams): string {
  const url = new URL(baseUrl + path);
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null) url.searchParams.set(key, String(value));
    }
  }
  return url.toString();
}

async function readBody(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/** A typed client for one segmnt project API key. */
export interface SegmntClient {
  readonly baseUrl: string;
  request<T>(options: RequestOptions): Promise<T>;
  uploads: {
    create(projectId: string, input: UploadInput, options?: { idempotencyKey?: string; signal?: AbortSignal }): Promise<Upload>;
    complete(projectId: string, uploadId: string, parts: PartETag[], options?: { signal?: AbortSignal }): Promise<Video>;
    abort(projectId: string, uploadId: string, options?: { signal?: AbortSignal }): Promise<void>;
  };
  videos: {
    list(projectId: string, options?: ListVideosOptions & { signal?: AbortSignal }): Promise<VideoList>;
    get(projectId: string, videoId: string, options?: { signal?: AbortSignal }): Promise<Video>;
    update(projectId: string, videoId: string, input: { title: string }, options?: { signal?: AbortSignal }): Promise<Video>;
    delete(projectId: string, videoId: string, options?: { signal?: AbortSignal }): Promise<void>;
  };
  playbackTokens: {
    create(projectId: string, videoId: string, input: PlaybackTokenInput, options?: { signal?: AbortSignal }): Promise<PlaybackToken>;
  };
  usage: {
    get(projectId: string, options?: GetUsageOptions & { signal?: AbortSignal }): Promise<ProjectUsage>;
  };
  webhookEndpoints: {
    list(projectId: string, options?: { signal?: AbortSignal }): Promise<WebhookEndpointList>;
    create(projectId: string, input: CreateWebhookEndpointInput, options?: { signal?: AbortSignal }): Promise<WebhookEndpointWithSecret>;
    delete(projectId: string, endpointId: string, options?: { signal?: AbortSignal }): Promise<void>;
  };
}

export function createClient(options: ClientOptions): SegmntClient {
  if (!options.apiKey) throw new Error("createClient: apiKey is required");
  const baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
  const doFetch: FetchLike = options.fetch ?? ((input, init) => fetch(input, init));

  async function request<T>(requestOptions: RequestOptions): Promise<T> {
    const url = buildUrl(baseUrl, requestOptions.path, requestOptions.query);
    const headers: Record<string, string> = { accept: "application/json", ...options.headers };
    headers.authorization = `Bearer ${options.apiKey}`;
    if (requestOptions.idempotencyKey) headers["idempotency-key"] = requestOptions.idempotencyKey;

    let body: string | undefined;
    if (requestOptions.body !== undefined) {
      headers["content-type"] = "application/json";
      body = JSON.stringify(requestOptions.body);
    }

    let response: Response;
    try {
      response = await doFetch(url, { method: requestOptions.method, headers, body, signal: requestOptions.signal });
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === "AbortError") throw cause;
      throw new SegmntError({
        status: 0,
        code: "network_error",
        title: "Could not reach the segmnt API.",
        cause,
      });
    }

    if (!response.ok) throw await errorFromResponse(response);
    const parsed = await readBody(response);
    return parsed as T;
  }

  const project = (projectId: string) => `/v1/projects/${encodeSegment(projectId)}`;
  const signal = (o?: { signal?: AbortSignal }) => o?.signal;

  return {
    baseUrl,
    request,
    uploads: {
      create: (projectId, input, o) =>
        request<Upload>({
          method: "POST",
          path: `${project(projectId)}/uploads`,
          body: input,
          idempotencyKey: o?.idempotencyKey,
          signal: signal(o),
        }),
      complete: (projectId, uploadId, parts, o) =>
        request<Video>({
          method: "POST",
          path: `${project(projectId)}/uploads/${encodeSegment(uploadId)}/complete`,
          body: { parts } satisfies CompleteUploadInput,
          signal: signal(o),
        }),
      abort: (projectId, uploadId, o) =>
        request<void>({
          method: "DELETE",
          path: `${project(projectId)}/uploads/${encodeSegment(uploadId)}`,
          signal: signal(o),
        }),
    },
    videos: {
      list: (projectId, o) =>
        request<VideoList>({
          method: "GET",
          path: `${project(projectId)}/videos`,
          query: { status: o?.status, limit: o?.limit, cursor: o?.cursor },
          signal: signal(o),
        }),
      get: (projectId, videoId, o) =>
        request<Video>({ method: "GET", path: `${project(projectId)}/videos/${encodeSegment(videoId)}`, signal: signal(o) }),
      update: (projectId, videoId, input, o) =>
        request<Video>({
          method: "PATCH",
          path: `${project(projectId)}/videos/${encodeSegment(videoId)}`,
          body: input,
          signal: signal(o),
        }),
      delete: (projectId, videoId, o) =>
        request<void>({ method: "DELETE", path: `${project(projectId)}/videos/${encodeSegment(videoId)}`, signal: signal(o) }),
    },
    playbackTokens: {
      create: (projectId, videoId, input, o) =>
        request<PlaybackToken>({
          method: "POST",
          path: `${project(projectId)}/videos/${encodeSegment(videoId)}/playback-tokens`,
          body: input,
          signal: signal(o),
        }),
    },
    usage: {
      get: (projectId, o) =>
        request<ProjectUsage>({
          method: "GET",
          path: `${project(projectId)}/usage`,
          query: { from: o?.from, to: o?.to },
          signal: signal(o),
        }),
    },
    webhookEndpoints: {
      list: (projectId, o) =>
        request<WebhookEndpointList>({ method: "GET", path: `${project(projectId)}/webhook-endpoints`, signal: signal(o) }),
      create: (projectId, input, o) =>
        request<WebhookEndpointWithSecret>({
          method: "POST",
          path: `${project(projectId)}/webhook-endpoints`,
          body: input,
          signal: signal(o),
        }),
      delete: (projectId, endpointId, o) =>
        request<void>({
          method: "DELETE",
          path: `${project(projectId)}/webhook-endpoints/${encodeSegment(endpointId)}`,
          signal: signal(o),
        }),
    },
  };
}

/** Re-exported for callers that only import the client module. */
export type { Problem };
