# Upload pipeline — current vs. Plan D (multi-Lambda + S3 event chain)

This document explains the difference between the **current dev-branch implementation** and the assignment-recommended **Plan D** (S3-triggered multi-Lambda workflow), and provides a migration blueprint based on the existing code structure for team reports and follow-up implementation.

Related code locations:

| Component | Path |
|-----------|------|
| Upload API (current synchronous orchestration) | `services/api/app.py` → `POST /uploads` |
| S3 / thumbnails / checksum | `services/shared/storage.py`, `shared/thumbnails.py` |
| Tagging client | `services/shared/tagger.py` → GCP Cloud Run |
| Metadata | `services/shared/dynamodb_repository.py` |
| SNS | `services/shared/notifications.py` |
| SAM deployment | `infra/aws/template.yaml`, `deploy-api.sh` |
| Overall architecture | `infra/README.md` |

---

## 1. Current architecture (implemented)

### 1.1 Flow

The user opens the frontend via CloudFront → Cognito login → `POST /uploads` (file in HTTP body) → a **single `ApiFunction` Lambda** sequentially completes everything in one request:

1. SHA-256 deduplication (DynamoDB `ChecksumIndex`)
2. Call GCP Cloud Run for tagging (images; video is often skipped or mocked in production)
3. Upload to S3: `originals/{checksum}.ext`, with images also written to `thumbnails/{checksum}.jpg`
4. Write to DynamoDB + optional SNS `publish`

```mermaid
sequenceDiagram
    participant UI as Frontend
    participant APIGW as API Gateway
    participant API as ApiFunction Lambda
    participant CR as Cloud Run Tagger
    participant S3 as S3
    participant DDB as DynamoDB
    participant SNS as SNS

    UI->>APIGW: POST /uploads (multipart)
    APIGW->>API: synchronous call ≤30s
    API->>API: checksum dedup
    API->>CR: POST /predict (optional)
    API->>S3: put originals + thumbnails
    API->>DDB: save observation
    API->>SNS: publish (new observation)
    API-->>UI: full result (incl. tags)
```

### 1.2 Advantages

- Simple implementation; UI sees final tags in a single request
- Query / management / subscription APIs are all ready
- Clear multi-cloud split: AWS entry + storage + metadata, GCP inference

### 1.3 Limitations (why consider Plan D)

| Issue | Cause |
|-------|-------|
| API Gateway **~30s** timeout | Tagging + upload happen in the same HTTP request |
| Video often 503 / mock tags | Cannot run long Cloud Run video inference inside the API Lambda |
| Assignment wording "upload triggers workflow(s)" | Current design is **synchronous orchestration inside the API**, not an **S3 Event → Lambda chain** |
| Single function carries too many responsibilities | Hard to scale, retry, and set timeouts per step independently |

### 1.4 Current SAM resources (`template.yaml`)

- `ApiFunction` — HTTP API + all REST endpoints
- `ObservationsTable` / `SubscriptionsTable` — DynamoDB
- `NotificationsTopic` — SNS
- Media bucket **not created in the stack** (parameter `MediaBucketName` points to an existing bucket)

---

## 2. Plan D target architecture (recommended migration)

Split post-upload processing into **3 Lambdas**, chained via **S3 object events** (satisfies "multi-step serverless workflow"):

```mermaid
flowchart TB
    subgraph client [Client]
        UI[React Dashboard]
    end

    subgraph aws_api [AWS API layer]
        APIGW[HTTP API]
        API[ApiFunction<br/>ingest + validate + write pending only]
    end

    subgraph s3 [S3 media bucket]
        IN[incoming/]
        OR[originals/]
        TH[thumbnails/]
    end

    subgraph workers [S3-triggered worker Lambdas]
        L1[ThumbnailFunction<br/>incoming → originals + thumbnails]
        L2[TaggerFunction<br/>originals → tag + DDB + SNS]
    end

    subgraph data [Data & notifications]
        DDB[(DynamoDB)]
        SNS[SNS Topic]
    end

    subgraph gcp [GCP]
        CR[Cloud Run Tagger]
    end

    UI -->|POST /uploads| APIGW --> API
    API -->|put raw bytes| IN
    API -->|save status=processing| DDB
    API -->|202 / with observationId| UI

    IN -->|ObjectCreated| L1
    L1 --> OR
    L1 --> TH
    L1 -->|delete| IN

    OR -->|ObjectCreated| L2
    L2 -->|HTTP predict| CR
    L2 -->|update tags, status=ready| DDB
    L2 --> SNS
```

### 2.1 Responsibilities per stage

| Stage | Lambda | Trigger | Input | Output |
|-------|--------|---------|-------|--------|
| **Ingest** | `ApiFunction` | `POST /uploads` | file + JWT | `incoming/{checksum}.ext`; DynamoDB record with `status: processing`; **fast return** (may include empty tags) |
| **Thumbnail** | `ThumbnailFunction` | S3 `incoming/*` | object bytes + metadata | `originals/*`; images also written to `thumbnails/*`; delete `incoming` |
| **Tagging** | `TaggerFunction` | S3 `originals/*` | `originals` object | call Cloud Run; update DynamoDB `tags` + `status: ready`; `sns.publish` |

Video: the Thumbnail stage only writes `originals/` (no thumbnail); the Tagger stage runs 1 fps video inference (**not limited by API Gateway 30s**; Lambda can be set to 120s+).

### 2.2 S3 prefix conventions

| Prefix | Purpose | Written by | Read by |
|--------|---------|------------|---------|
| `incoming/` | Upload staging; triggers thumbnail Lambda | ApiFunction | ThumbnailFunction |
| `originals/` | Canonical originals (image/video); triggers tagging Lambda | ThumbnailFunction | TaggerFunction, frontend |
| `thumbnails/` | Image thumbnails (images only) | ThumbnailFunction | Frontend, lookup API |

Recommended object metadata (S3 user metadata, lowercase keys):

- `observation-id` — DynamoDB primary key
- `file-name` — original filename
- `content-type` — MIME type

### 2.3 DynamoDB observation record extensions

Add fields to the existing `Observation` (during migration):

| Field | Description |
|-------|-------------|
| `status` | `processing` \| `ready` \| `failed` |
| `checksum` | already present; used for deduplication |
| `tags` | may be `{}` while `processing`; populated after Tagger completes |

Frontend: after upload, if `status === "processing"`, poll `GET /observations/{id}` or refresh the list until `ready`.

### 2.4 Mapping to existing modules

No need to split into multiple independent repo directories as suggested in README; add worker entry points within the **same `services/` package**:

```text
services/
├── api/
│   ├── app.py              # slim /uploads: staging + pending only
│   └── handler.py          # Mangum (unchanged)
├── workers/
│   ├── thumbnail_handler.py   # S3 event → shared.pipeline.run_thumbnail_stage
│   └── tagger_handler.py      # S3 event → shared.pipeline.run_tagger_stage
└── shared/
    ├── pipeline.py         # shared logic for both stages (new)
    ├── storage.py          # + incoming/original key helpers
    └── tagger.py           # TaggerFunction may set TAGGER_VIDEO_SYNC_IN_LAMBDA=true
```

`deploy-api.sh` continues to rsync `api/` + `shared/` + `workers/` → `.lambda-src/`.

---

## 3. Current vs. Plan D comparison

| Dimension | Current (dev) | Plan D |
|-----------|---------------|--------|
| Lambda count | 1 (ApiFunction) | 3 (Api + Thumbnail + Tagger) |
| Trigger model | HTTP synchronous | HTTP + S3 `ObjectCreated` × 2 |
| Response timing | after tagging + DB write complete | after writing to `incoming` + pending record |
| Real video tagging | often mocked / skipped | TaggerFunction async; real inference possible |
| Assignment "workflow" | logically present, but sequential inside one function | explicit multi-function + event-driven |
| Frontend changes | none | processing state + polling |
| Deployment complexity | low | medium (bucket notifications required; see below) |

---

## 4. AWS deployment notes (Plan D)

### 4.1 New additions to `template.yaml`

- `ThumbnailFunction` / `TaggerFunction`: same `CodeUri: .lambda-src/`, different `Handler`
- Environment variables shared with `ApiFunction`: S3, DynamoDB, SNS, `TAGGER_URL`
- **TaggerFunction** recommendations: `TAGGER_VIDEO_SYNC_IN_LAMBDA=true`, `Timeout: 300` (as needed)
- IAM: both workers need `s3:GetObject` / `PutObject` / `DeleteObject` on the media bucket

### 4.2 S3 events on an existing media bucket

When the media bucket is referenced by parameter and **not created inside the SAM stack**, CloudFormation cannot bind external buckets directly via `Events: S3`. Options:

1. **Recommended**: run `configure-s3-pipeline.sh` at the end of `deploy-api.sh`
   - `aws lambda add-permission` (allow S3 to invoke both workers)
   - `aws s3api put-bucket-notification-configuration` (`incoming/` → Thumbnail, `originals/` → Tagger)
2. Or configure bucket notifications manually in the console (easy to conflict with scripts; team should standardize on one approach)

Note: a bucket has only one notification configuration; merge rules carefully to preserve existing ones.

### 4.3 Local development

| Mode | Behavior |
|------|----------|
| `PIPELINE_ASYNC=false` or no S3 | `POST /uploads` runs both stages inline (same as current behavior) |
| `PIPELINE_ASYNC=true` + S3 configured | matches production; triggered via `incoming/` |

See `.env.example` for a `services/.env` sample; production env vars are injected by SAM and do not read `.env`.

---

## 5. Migration task list (implementation order)

1. **Model** — `Observation.status`; `to_api()` returns `status`
2. **Storage** — `upload_to_incoming()`, `copy_incoming_to_original()`, etc. (`shared/storage.py`)
3. **Pipeline** — `shared/pipeline.py`: `run_thumbnail_stage` / `run_tagger_stage`
4. **Workers** — `workers/thumbnail_handler.py`, `workers/tagger_handler.py`
5. **API** — slim `POST /uploads`; add `GET /observations/{id}`
6. **SAM** — two workers + output ARNs
7. **Scripts** — `infra/aws/configure-s3-pipeline.sh` and invoke from `deploy-api.sh`
8. **Frontend** — post-upload polling; `ResultGrid` shows "processing"
9. **Docs** — update `infra/README.md` mermaid; align team report architecture diagram with Plan D

---

## 6. Summary for presentation / report

> We use AWS as the unified entry point (Cognito, API Gateway, Lambda, S3, DynamoDB, SNS), with GCP Cloud Run handling species recognition.
> **The current version** synchronously completes deduplication, tagging, and persistence inside the Upload API Lambda;
> **Plan D** splits processing into S3-triggered thumbnail and tagging Lambdas so upload requests return quickly, enabling async video inference and better alignment with FIT5225 event-driven workflow requirements.

---

## 7. Related documentation

- [infra/README.md](../../infra/README.md) — multi-cloud overview
- [infra/aws/BACKEND_DEPLOY.md](../../infra/aws/BACKEND_DEPLOY.md) — API deployment, SNS, video mock notes
- [Assignment2/README.md](../../../README.md) — assignment feature checklist
