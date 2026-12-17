/**
 * `@segmnt/sdk` — a small client for the segmnt API.
 *
 * Three parts, each usable on its own:
 * - `createClient` — typed server client (your backend, with the API key).
 * - `uploadParts` — browser upload helper (upload-only part URLs, no key).
 * - `verifyWebhook` — check the `Segmnt-Signature` header on your server.
 */

export { createClient, DEFAULT_BASE_URL } from "./client.ts";
export type {
  ClientOptions,
  CreateWebhookEndpointInput,
  FetchLike,
  GetUsageOptions,
  ListVideosOptions,
  QueryParams,
  RequestOptions,
  SegmntClient,
} from "./client.ts";

export { SegmntError, errorFromResponse } from "./errors.ts";
export type { SegmntErrorOptions } from "./errors.ts";

export { uploadParts } from "./upload.ts";
export type { UploadPartSource, UploadPartsOptions, UploadProgress } from "./upload.ts";

export {
  verifyWebhook,
  parseSignatureHeader,
  assertWebhookSecret,
  WebhookSecretMissingError,
  DEFAULT_WEBHOOK_TOLERANCE_SECONDS,
} from "./webhook.ts";
export type { ParsedSignature } from "./webhook.ts";

export type {
  CompleteUploadInput,
  ContentType,
  PartETag,
  PlaybackToken,
  PlaybackTokenInput,
  Problem,
  ProjectUsage,
  Quality,
  Upload,
  UploadInput,
  UploadPart,
  Video,
  VideoFailure,
  VideoList,
  VideoStatus,
  WebhookEndpoint,
  WebhookEndpointList,
  WebhookEndpointWithSecret,
  WebhookEvent,
  WebhookEventData,
  WebhookEventType,
} from "./types.ts";
