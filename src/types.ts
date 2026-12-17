// Wire types for the segmnt API.
//
// These are written by hand so the public surface stays ergonomic. Keep names
// equal to the schema names in the API reference.

export type VideoStatus = "uploading" | "processing" | "ready" | "failed" | "held";

/** Whether playback needs a signed, video-specific token. */
export type VideoAccessMode = "protected" | "public";

export type Quality = "360p" | "720p" | "1080p" | "1440p" | "2160p";

export type WebhookEventType = "video.ready" | "video.failed" | "video.held" | "video.removed";

export type ContentType = "video/mp4" | "video/quicktime" | "video/webm" | "video/x-matroska";

/** RFC 9457 problem document, returned as `application/problem+json`. */
export interface Problem {
  type: string;
  title: string;
  status: number;
  code: string;
  detail?: string;
}

export interface VideoFailure {
  code: string;
  message: string;
  /** `true` when another run with the same file could succeed. */
  retryable: boolean;
}

export interface Video {
  id: string;
  projectId: string;
  title: string;
  status: VideoStatus;
  accessMode: VideoAccessMode;
  durationSeconds: number | null;
  qualities: Quality[];
  sizeBytes: number;
  failure: VideoFailure | null;
  createdAt: string;
  updatedAt: string;
  readyAt: string | null;
}

export interface VideoList {
  data: Video[];
  nextCursor: string | null;
  /** Count of all matching rows, not just this page. */
  total: number;
}

export interface UploadInput {
  title: string;
  fileName: string;
  sizeBytes: number;
  contentType: ContentType;
}

export interface UploadPart {
  partNumber: number;
  url: string;
}

export interface Upload {
  id: string;
  video: Video;
  partSizeBytes: number;
  parts: UploadPart[];
  expiresAt: string;
}

export interface PartETag {
  partNumber: number;
  etag: string;
}

export interface CompleteUploadInput {
  parts: PartETag[];
}

export interface PlaybackTokenInput {
  domain: string;
  viewerIp?: string;
  expiresInSeconds?: number;
}

export interface PlaybackToken {
  token: string;
  expiresAt: string;
  playlistUrl?: string;
  embedUrl: string;
  thumbnailUrl: string;
}

export interface ProjectUsage {
  projectId: string;
  from: string;
  to: string;
  storedSeconds: number;
  watchedMinutes: number;
  planId?: string;
  planStatus?: "active" | "pilot" | "past_due" | "canceled";
  limits?: Record<string, number | boolean | null>;
  currentPeriod?: { start: string; end: string };
  accountUsage?: { storedSeconds: number; watchedMinutes: number };
  remaining?: { storedSeconds: number | null; watchedMinutes: number | null };
}

export interface WebhookEndpoint {
  id: string;
  url: string;
  events: WebhookEventType[];
  createdAt: string;
}

export interface WebhookEndpointWithSecret extends WebhookEndpoint {
  signingSecret: string;
}

export interface WebhookEventData {
  video: Video;
  /** Why the video was held or removed. On `video.held` / `video.removed`. */
  reason?: string;
}

export interface WebhookEvent {
  id: string;
  type: WebhookEventType;
  createdAt: string;
  projectId: string;
  data: WebhookEventData;
}

export interface WebhookEndpointList {
  data: WebhookEndpoint[];
}
