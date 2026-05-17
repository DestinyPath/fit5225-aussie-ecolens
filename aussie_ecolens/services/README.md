# Services

REST API for Aussie EcoLens. Matches the frontend contract in `web/src/api/client.ts`.

## Layout

```text
services/
├── api/              # FastAPI routes + Lambda handler (Mangum)
├── shared/           # Auth, repository, search, storage, tagger client
├── tests/
├── local_server.py   # Local development
└── requirements.txt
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

## Local development

```bash
cd services
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
export $(grep -v '^#' .env | xargs)   # or set AUTH_DISABLED=true manually
python local_server.py
```

Point the frontend at the local API:

```env
VITE_API_BASE_URL=http://localhost:8000
```

With `AUTH_DISABLED=true`, the API accepts requests without a Cognito token (useful while wiring auth).

## Repository backends

| `REPOSITORY_BACKEND` | Use case |
|----------------------|----------|
| `memory` (default) | Local dev; includes 2 demo records |
| `firestore` | Production metadata on GCP |

## Tagger

Set `TAGGER_URL` to your GCP Cloud Run base URL. The API calls `POST {TAGGER_URL}/predict` with multipart file data and expects JSON like:

```json
{ "tags": { "koala": 2, "wombat": 1 } }
```

If unset, mock tags are generated so search/upload flows work offline.

## AWS Lambda deployment

Deploy `api.handler.handler` behind API Gateway HTTP API. Enable binary media types for multipart uploads. Attach a Cognito JWT authorizer or set `AUTH_DISABLED=false` and pass tokens from the UI.

## Next steps (after API)

1. Wire S3 upload + real thumbnail pipeline (`ingestion/`, `thumbnailer/`)
2. Point `TAGGER_URL` at Cloud Run
3. Switch `REPOSITORY_BACKEND=firestore`
4. Connect SNS via `SNS_TOPIC_ARN`
