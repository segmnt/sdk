#!/usr/bin/env bash
# Upload one video with curl, wait until it is ready, and create a signed
# playback token.
#
# Usage:
#   export SEGMNT_API_KEY="sk_..."              # server-side API key, never in a browser
#   export PROJECT_ID="prj_..."
#   export SEGMNT_DOMAIN="courses.example.com"  # a verified domain, host only
#   ./samples/curl/quickstart.sh ./lesson-01.mp4 ["Lesson 1"]
#
# Requires curl and jq. Set CONTENT_TYPE for a file that is not video/mp4
# (video/quicktime, video/webm or video/x-matroska).
set -euo pipefail

: "${SEGMNT_BASE_URL:=https://api.segmnt.cloud}"
: "${SEGMNT_API_KEY:?set SEGMNT_API_KEY (sk_...)}"
: "${PROJECT_ID:?set PROJECT_ID (prj_...)}"
: "${SEGMNT_DOMAIN:?set SEGMNT_DOMAIN (a verified domain, for example courses.example.com)}"

FILE="${1:?usage: quickstart.sh <video file> [title]}"
TITLE="${2:-Lesson 1}"
FILE_NAME="$(basename "$FILE")"
SIZE_BYTES="$(wc -c < "$FILE" | tr -d ' ')"
CONTENT_TYPE="${CONTENT_TYPE:-video/mp4}"

if [ "$SIZE_BYTES" -eq 0 ]; then
  echo "File is empty: $FILE" >&2
  exit 1
fi

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

# 1. Create the upload. The answer holds the upload id, the video id and one
#    upload-only URL per part.
CREATE="$(curl -sS --fail-with-body -X POST "$SEGMNT_BASE_URL/v1/projects/$PROJECT_ID/uploads" \
  -H "Authorization: Bearer $SEGMNT_API_KEY" \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: quickstart-$(date +%s)-$RANDOM" \
  -d "$(jq -n \
    --arg title "$TITLE" \
    --arg fileName "$FILE_NAME" \
    --argjson sizeBytes "$SIZE_BYTES" \
    --arg contentType "$CONTENT_TYPE" \
    '{title: $title, fileName: $fileName, sizeBytes: $sizeBytes, contentType: $contentType}')")"

UPLOAD_ID="$(jq -r '.id' <<<"$CREATE")"
VIDEO_ID="$(jq -r '.video.id' <<<"$CREATE")"
PART_SIZE="$(jq -r '.partSizeBytes' <<<"$CREATE")"
PART_COUNT="$(jq -r '.parts | length' <<<"$CREATE")"
echo "upload $UPLOAD_ID: video $VIDEO_ID, $PART_COUNT part(s) of $PART_SIZE bytes"

# 2. Cut the file at partSizeBytes and PUT each part to its upload-only URL.
#    Do not send the API key to the part URLs. Keep the ETag of each answer.
split -b "$PART_SIZE" -d -a 4 -- "$FILE" "$TMP/part."

PARTS_JSON="[]"
INDEX=0
for PART_FILE in "$TMP"/part.*; do
  INDEX=$((INDEX + 1))
  PART_URL="$(jq -r --argjson n "$INDEX" '.parts[] | select(.partNumber == $n) | .url' <<<"$CREATE")"
  if [ -z "$PART_URL" ] || [ "$PART_URL" = "null" ]; then
    echo "No upload URL for part $INDEX." >&2
    exit 1
  fi

  curl -sS --fail-with-body -X PUT "$PART_URL" --upload-file "$PART_FILE" -D "$TMP/headers" -o /dev/null
  ETAG="$(grep -i '^etag:' "$TMP/headers" | head -n 1 | cut -d' ' -f2- | tr -d '"\r\n')"
  if [ -z "$ETAG" ]; then
    echo "Part $INDEX finished without an ETag header." >&2
    exit 1
  fi

  PARTS_JSON="$(jq -c --argjson n "$INDEX" --arg etag "$ETAG" '. + [{partNumber: $n, etag: $etag}]' <<<"$PARTS_JSON")"
  echo "uploaded part $INDEX/$PART_COUNT"
done

if [ "$INDEX" -ne "$PART_COUNT" ]; then
  echo "Part count mismatch: the upload has $PART_COUNT parts, the file was split into $INDEX." >&2
  exit 1
fi

# 3. Complete the upload with every part number and ETag.
COMPLETE="$(curl -sS --fail-with-body -X POST \
  "$SEGMNT_BASE_URL/v1/projects/$PROJECT_ID/uploads/$UPLOAD_ID/complete" \
  -H "Authorization: Bearer $SEGMNT_API_KEY" \
  -H "Content-Type: application/json" \
  -d "$(jq -nc --argjson parts "$PARTS_JSON" '{parts: $parts}')")"
echo "complete: video $VIDEO_ID is $(jq -r '.status' <<<"$COMPLETE")"

# 4. Wait until the video is ready (or stop on failed / held).
while :; do
  STATUS="$(curl -sS --fail-with-body "$SEGMNT_BASE_URL/v1/projects/$PROJECT_ID/videos/$VIDEO_ID" \
    -H "Authorization: Bearer $SEGMNT_API_KEY" | jq -r '.status')"
  echo "status: $STATUS"
  case "$STATUS" in
    ready) break ;;
    failed|held)
      echo "Video stopped with status $STATUS." >&2
      exit 1
      ;;
    uploading|processing) sleep 10 ;;
    *)
      echo "Unexpected video status: $STATUS" >&2
      exit 1
      ;;
  esac
done

# 5. Create a signed playback token for this video and one verified domain.
PLAYBACK="$(curl -sS --fail-with-body -X POST \
  "$SEGMNT_BASE_URL/v1/projects/$PROJECT_ID/videos/$VIDEO_ID/playback-tokens" \
  -H "Authorization: Bearer $SEGMNT_API_KEY" \
  -H "Content-Type: application/json" \
  -d "$(jq -nc --arg domain "$SEGMNT_DOMAIN" '{domain: $domain}')")"

jq '{expiresAt, embedUrl, thumbnailUrl}' <<<"$PLAYBACK"
