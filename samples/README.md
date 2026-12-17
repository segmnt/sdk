# Samples

Both quickstarts run the same flow end to end:

1. Create an upload.
2. Upload the file parts to the upload-only part URLs.
3. Complete the upload.
4. Wait for the video to be `ready`.
5. Create a signed playback token for one video and one verified domain.

## What you need

| Variable | Value |
| --- | --- |
| `SEGMNT_API_KEY` | Your project API key (`sk_...`). Keep it on your server. |
| `PROJECT_ID` | Your project ID (`prj_...`). |
| `SEGMNT_DOMAIN` | A domain you verified for the project, for example `courses.example.com`. Host only: no `https://`, no path. |
| `SEGMNT_BASE_URL` | Optional. Defaults to `https://api.segmnt.cloud`. |

## curl

Requires `curl` and `jq`.

```sh
export SEGMNT_API_KEY="sk_..."
export PROJECT_ID="prj_..."
export SEGMNT_DOMAIN="courses.example.com"
./samples/curl/quickstart.sh ./lesson-01.mp4
```

## Node

Requires Node 24. The sample imports the client from `src/` directly, so there is no build step and nothing to install.

```sh
export SEGMNT_API_KEY="sk_..."
export PROJECT_ID="prj_..."
export SEGMNT_DOMAIN="courses.example.com"
node samples/node/quickstart.mjs ./lesson-01.mp4
```

## Webhook receiver (Node)

A dependency-free example that checks the `Segmnt-Signature` header before trusting an event:

```sh
export SEGMNT_WEBHOOK_SECRET="whsec_..."
node samples/node/webhook.mjs
```

Point a webhook endpoint at a public HTTPS URL on your server. The sample handles `POST /hooks/segmnt`.

Never put the API key in a browser page. A playback token is safe to send to a page; an API key is not.

Docs: [Quickstart](https://docs.segmnt.cloud/quickstart) · [Direct upload](https://docs.segmnt.cloud/direct-upload) · [Playback tokens](https://docs.segmnt.cloud/playback-tokens) · [Webhooks](https://docs.segmnt.cloud/webhooks)
