// Upload one video with the SDK, wait until it is ready, and create a signed
// playback token. Runs on Node 24: it imports the TypeScript source directly.
//
// Usage:
//   export SEGMNT_API_KEY="sk_..."              # server-side API key, never in a browser
//   export PROJECT_ID="prj_..."
//   export SEGMNT_DOMAIN="courses.example.com"  # a verified domain, host only
//   node samples/node/quickstart.mjs ./lesson-01.mp4 ["Lesson 1"]
//
// Set CONTENT_TYPE for a file that is not video/mp4 (video/quicktime,
// video/webm or video/x-matroska).
import { readFile, stat } from "node:fs/promises";
import { basename } from "node:path";
import { createClient, SegmntError, uploadParts } from "../../src/index.ts";

const baseUrl = process.env.SEGMNT_BASE_URL ?? "https://api.segmnt.cloud";
const apiKey = process.env.SEGMNT_API_KEY;
const projectId = process.env.PROJECT_ID;
const domain = process.env.SEGMNT_DOMAIN;
const contentType = process.env.CONTENT_TYPE ?? "video/mp4";
const file = process.argv[2];

if (!apiKey || !projectId || !domain || !file) {
  console.error(
    "Set SEGMNT_API_KEY, PROJECT_ID and SEGMNT_DOMAIN, then run: node samples/node/quickstart.mjs <file>",
  );
  process.exit(2);
}

try {
  const client = createClient({ apiKey, baseUrl });
  const sizeBytes = (await stat(file)).size;
  const fileBytes = await readFile(file);

  const upload = await client.uploads.create(
    projectId,
    {
      title: process.argv[3] ?? "Lesson 1",
      fileName: basename(file),
      sizeBytes,
      contentType,
    },
    { idempotencyKey: `quickstart-${Date.now()}` },
  );
  console.log(`upload ${upload.id}: video ${upload.video.id}, ${upload.parts.length} part(s)`);

  const parts = await uploadParts({
    file: new Blob([fileBytes], { type: contentType }),
    upload,
    concurrency: 3,
    onProgress: ({ loaded, total }) => {
      process.stdout.write(`\r${Math.round((loaded / total) * 100)}%`);
    },
  });
  process.stdout.write("\n");

  let video = await client.uploads.complete(projectId, upload.id, parts);
  console.log(`complete: video ${video.id} is ${video.status}`);

  while (video.status === "processing" || video.status === "uploading") {
    await new Promise((resolve) => setTimeout(resolve, 10_000));
    video = await client.videos.get(projectId, video.id);
    console.log(`status: ${video.status}`);
  }

  if (video.status !== "ready") {
    console.error(`video stopped with status ${video.status}`);
    process.exit(1);
  }

  const playback = await client.playbackTokens.create(projectId, video.id, { domain });
  console.log(`playback token expires at ${playback.expiresAt}`);
  console.log(`embedUrl: ${playback.embedUrl}`);
} catch (error) {
  if (SegmntError.is(error)) {
    console.error(`segmnt error: ${error.status} ${error.code} ${error.detail ?? error.title}`);
  } else {
    console.error(error);
  }
  process.exit(1);
}
