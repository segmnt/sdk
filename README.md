# segmnt SDK for TypeScript

segmnt is video infrastructure. Upload through one API and we encode, store, secure and stream it on your own domain. Uploads are encoded automatically to HLS up to 4K depending on your plan.

Small TypeScript client for the segmnt API. It has no runtime dependencies and uses `fetch`. Three parts, each usable on its own:

- `createClient` — typed server client. Runs on your backend with your API key.
- `uploadParts` — browser upload helper. Sends the file in parts to upload-only URLs; the API key stays on your server.
- `verifyWebhook` — check the `Segmnt-Signature` header on your server.

The source is in this repository and is not published to npm. Copy `src/` into your project or import it from your local copy. The examples below import from `./src/index.ts`.

**Docs**

- [Quickstart](https://docs.segmnt.cloud/quickstart)
- [Direct upload](https://docs.segmnt.cloud/direct-upload)
- [Create playback tokens](https://docs.segmnt.cloud/playback-tokens)
- [Webhooks](https://docs.segmnt.cloud/webhooks)

**Samples:** see [`samples/`](./samples) for a curl quickstart and a Node quickstart.

## 1. Server client

Run this on your backend. The API key must never reach a browser.

```ts
import { createClient } from "./src/index.ts";

const segmnt = createClient({ apiKey: process.env.SEGMNT_API_KEY! });
const projectId = "prj_8fK2mQ";

const upload = await segmnt.uploads.create(projectId, {
  title: "Lesson 1 - Introduction",
  fileName: "lesson-01.mp4",
  sizeBytes: 2_147_483_648,
  contentType: "video/mp4",
});

const video = await segmnt.videos.get(projectId, upload.video.id);
const list = await segmnt.videos.list(projectId, { status: "ready", limit: 20 });
const usage = await segmnt.usage.get(projectId);

// A playback token for one video and one verified domain.
const playback = await segmnt.playbackTokens.create(projectId, upload.video.id, {
  domain: "courses.example.com",
});
```

The client calls `https://api.segmnt.cloud` by default. Pass `baseUrl` to change it.

Every failed call throws a `SegmntError` with the stable `code` from the `application/problem+json` body:

```ts
import { SegmntError } from "./src/index.ts";

try {
  await segmnt.uploads.create(projectId, input);
} catch (error) {
  if (SegmntError.is(error)) {
    console.error(error.status, error.code, error.detail); // 403 plan_limit_reached ...
  }
}
```

## 2. Browser upload helper

Your backend creates the upload and sends the response to the browser. The browser uploads the file in parts to the upload-only part URLs, so the API key is never in the browser.

```ts
// browser
import { uploadParts } from "./src/index.ts";

// `upload` is the JSON your backend got from segmnt.uploads.create(...).
const controller = new AbortController();

const parts = await uploadParts({
  file: fileFromInput,
  upload, // { partSizeBytes, parts: [{ partNumber, url }] }
  concurrency: 3,
  retries: 3,
  signal: controller.signal,
  onProgress: ({ loaded, total }) => setPercent(Math.round((loaded / total) * 100)),
});

// Send `parts` back to your backend, which calls uploads.complete(projectId, upload.id, parts).
```

A part that fails is retried (a few times, with backoff). `controller.abort()` stops the upload.

## 3. Webhook check

Check the `Segmnt-Signature` header before you trust an event. Use the raw body bytes, not a re-serialised JSON object.

```ts
import { assertWebhookSecret, verifyWebhook } from "./src/index.ts";

// Once, when the server starts. A missing secret stops the server here
// instead of refusing every webhook later.
assertWebhookSecret(process.env.SEGMNT_WEBHOOK_SECRET);

// Express example: keep the raw body.
app.post("/hooks/segmnt", express.raw({ type: "*/*" }), async (req, res) => {
  const ok = await verifyWebhook(
    req.body, // Buffer / Uint8Array
    req.header("Segmnt-Signature"),
    process.env.SEGMNT_WEBHOOK_SECRET,
    300, // refuse a timestamp older than 5 minutes
  );
  if (!ok) return res.status(400).end();
  res.status(200).end(); // answer within 10 seconds
});
```

The check signs `<t>.<raw body>` with your endpoint's signing secret and compares in constant time. A signature that does not match, or a timestamp older than the tolerance, is refused.

A missing secret is a setup mistake, not a bad signature. `verifyWebhook` and `assertWebhookSecret` throw `WebhookSecretMissingError` in that case, so the cause is never hidden behind "invalid signature".

The secret is the `whsec_...` value the dashboard shows when you add the endpoint, or the `signingSecret` returned when you create the endpoint. Keep it in an environment variable, never in your code.

## Tests and typecheck

```sh
npm install
npm test
npm run typecheck
```
