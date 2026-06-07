# Services

REST API for Aussie EcoLens. Matches the frontend contract in `web/src/api/client.ts`.

## Layout

```text
services/
├── api/              # FastAPI routes + Lambda handler (Mangum)
├── tagger/           # MegaDetector + SpeciesNet (Cloud Run / local)
├── shared/           # Auth, repository, search, storage, tagger HTTP client
├── tests/
├── local_server.py   # Local development
├── requirements.txt      # Lambda (SAM) — slim, no ML
└── requirements-dev.txt  # Local API + tagger
```

## Endpoints

| Method | Path | Purpose |
|--------|------|---------|
| POST | `/uploads` | Upload images/videos (checksum dedup) |
| POST | `/search/tags` | AND search with minimum tag counts |
| POST | `/search/species` | Species present at least once |
| GET | `/lookup/full-image?thumbnailUrl=` | Thumbnail URL → original URL |
| POST | `/search/file` | Query by upload (not stored) |
| POST | `/tags/bulk` | Bulk add/remove tags |
| POST | `/files/delete` | Delete files + metadata |
| POST | `/notifications/subscribe` | Email alert subscription |
| GET | `/tags/popular` | Top species tags for the dashboard word cloud |

## Popular tags (word cloud API)

`GET /tags/popular` aggregates tag counts across all **ready** observations and returns the most frequent species for the frontend word cloud.

**Query parameters**

| Parameter | Default | Range | Purpose |
|-----------|---------|-------|---------|
| `limit` | `15` | 1–20 | Maximum number of tags to return |

**Response**

```json
{
  "tags": [
    { "tag": "Vombatus_ursinus", "count": 12 },
    { "tag": "Phascolarctos_cinereus", "count": 8 }
  ]
}
```

**Ranking rules** (implemented in `shared/search.py`):

- Only observations with `status` empty or `ready` are included; `processing` and `failed` records are skipped.
- Counts are summed per species across all included observations.
- Results are sorted by total count (descending), then species name (case-insensitive ascending).
- The list is truncated to `limit` (capped at 20).

Requires the same Cognito JWT as other protected routes.

**Source files**

```text
api/app.py              # GET /tags/popular route
api/schemas.py          # PopularTagModel, PopularTagsResponseModel
shared/search.py        # aggregate_tag_totals(), top_tags()
tests/test_search.py    # ranking and status-filter tests
```

## Local development (one venv for API + tagger)

```bash
cd services
python3.12 -m venv .venv          # course demo uses 3.12
source .venv/bin/activate
pip install -r requirements-dev.txt   # includes tagger deps via -r tagger/requirements.txt
cp .env.example .env

cd tagger && ./setup-models.sh && cd ..   # once: copy mdv5a.pt + model.pt
```

**Terminal 1 — tagger (port 8080):**

```bash
./run-tagger.sh
```

**Terminal 2 — main API (port 8000):**

```bash
# in services/.env:
# TAGGER_URL=http://localhost:8080
# AUTH_DISABLED=true
./run-api.sh
```

Frontend:

```env
VITE_API_BASE_URL=http://localhost:8000
```

## Repository backends

| `REPOSITORY_BACKEND` | Use case |
|----------------------|----------|
| `memory` (default) | Local dev; includes 2 demo records |
| `firestore` | Production metadata on GCP |

## Tagger (real model)

Uses the same `services/.venv` as the main API. See `tagger/README.md`.

```env
TAGGER_URL=http://localhost:8080
```

Response example:

```json
{ "tags": { "Alectura_lathami": 1, "Vombatus_ursinus": 2 } }
```

If `TAGGER_URL` is unset, the main API uses mock tags.

Video uploads are handled asynchronously via S3 (`incoming/` → `originals/` → tagger worker). The Cloud Run tagger samples up to `MAX_VIDEO_FRAMES` at ~1 fps with a `MAX_VIDEO_SECONDS` runtime guard, and returns the top-2 voted species tags.

## AWS Lambda deployment

Deploy `api.handler.handler` behind API Gateway HTTP API. Enable binary media types for multipart uploads. Attach a Cognito JWT authorizer or set `AUTH_DISABLED=false` and pass tokens from the UI.

## Storage keys (S3)

Objects use **checksum-based keys** (SHA-256), e.g. `originals/{checksum}.jpg`, `thumbnails/{checksum}.jpg`. Duplicate content reuses the same key and is skipped via DynamoDB `checksum` lookup before upload.

## Thumbnails (images)

On upload, originals go to `originals/`; thumbnails are resized (max edge 400px) and saved as JPEG under `thumbnails/`. Configure via `THUMBNAIL_MAX_EDGE` and `THUMBNAIL_JPEG_QUALITY`.

## Next steps (after API)

1. Point `TAGGER_URL` at Cloud Run
2. Switch `REPOSITORY_BACKEND=firestore`
3. Connect SNS via `SNS_TOPIC_ARN`
