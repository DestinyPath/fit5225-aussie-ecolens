# Infrastructure

Multi-cloud deployment for Aussie EcoLens.

| Cloud | Role | Tooling |
|-------|------|---------|
| **AWS** (primary) | Auth, API, media storage, metadata DB, SNS alerts, static frontend | SAM (`template.yaml`) + shell deploy scripts |
| **GCP** (secondary) | ML tagger on Cloud Run + GCS model weights | Ansible (`gcp/ansible/`) |

## Layout

```text
infra/
├── README.md                 # this file
├── aws/
│   ├── template.yaml         # SAM: 3× Lambda, HTTP API, DynamoDB, SNS
│   ├── samconfig.toml.example
│   ├── deploy-api.sh         # stage services → build → deploy → S3 events
│   ├── configure-s3-pipeline.sh  # wire incoming/ + originals/ → worker Lambdas
│   ├── deploy-frontend.sh    # build web → S3 + CloudFront invalidation
│   ├── BACKEND_DEPLOY.md
│   └── FRONTEND_DEPLOY.md
└── gcp/
    ├── README.md             # Cloud Run tagger deploy
    └── ansible/
        ├── playbooks/deploy-tagger.yml
        ├── inventory/
        └── roles/            # gcp_prereqs, gcs_models, artifact_registry, …
```

Generated locally (not committed): `aws/.aws-sam/`, `aws/.lambda-src/`, `aws/samconfig.toml`, `gcp/ansible/inventory/group_vars/all.yml`.

## Architecture

```mermaid
flowchart TB
  subgraph client [Client]
    UI[CloudFront + React UI]
  end

  subgraph aws_entry [AWS entry]
    COG[Cognito]
    APIGW[HTTP API]
    API[ApiFunction]
  end

  subgraph s3 [S3 media bucket]
    IN[incoming/]
    OR[originals/]
    TH[thumbnails/]
  end

  subgraph workers [S3-triggered Lambdas]
    L1[ThumbnailFunction]
    L2[TaggerFunction]
  end

  subgraph aws_data [AWS data]
    DDB[(DynamoDB observations)]
    SUBS[(DynamoDB subscriptions)]
    SNS[SNS species alerts]
  end

  subgraph gcp [GCP]
    CR[Cloud Run tagger]
    GCS[(GCS model weights)]
  end

  UI --> COG
  UI --> APIGW
  APIGW --> API
  API -->|PUT staging| IN
  API -->|status processing| DDB

  IN -->|ObjectCreated| L1
  L1 --> OR
  L1 --> TH

  OR -->|ObjectCreated| L2
  L2 -->|TAGGER_URL| CR
  CR --> GCS
  L2 --> DDB
  L2 --> SNS

  API --> SUBS
  API --> SNS
```

### Upload pipeline (Plan D)

| Step | Component | What happens |
|------|-----------|----------------|
| 1 | **ApiFunction** | `POST /uploads` → checksum dedup → write `incoming/{checksum}.ext` → DynamoDB `status: processing` → HTTP **202** |
| 2 | **ThumbnailFunction** | S3 event on `incoming/` → copy to `originals/` → image thumbnail to `thumbnails/` → delete `incoming/` |
| 3 | **TaggerFunction** | S3 event on `originals/` → Cloud Run `/predict` → update tags + `status: ready` → SNS publish |

S3 bucket notifications are applied by `configure-s3-pipeline.sh` after each `deploy-api.sh` (media bucket is pre-provisioned, not created by SAM).

More detail: [docs/architecture/PIPELINE_D_ARCHITECTURE.md](../docs/architecture/PIPELINE_D_ARCHITECTURE.md).

### SAM stack resources (`template.yaml`)

| Resource | Purpose |
|----------|---------|
| `ApiFunction` | REST API (upload, search, manage, subscribe) |
| `ThumbnailFunction` | `workers.thumbnail_handler` — `incoming/` events |
| `TaggerFunction` | `workers.tagger_handler` — `originals/` events (300s timeout, video ML enabled) |
| `ObservationsTable` | Observation metadata + `ChecksumIndex` GSI |
| `SubscriptionsTable` | Email alert subscriptions |
| `NotificationsTopic` | SNS species alerts |
| `HttpApi` | API Gateway HTTP API (`prod` stage) |

**Source of truth for application code:** `services/api/`, `services/workers/`, `services/shared/`, `services/tagger/`.  
`deploy-api.sh` copies `api/`, `workers/`, and `shared/` into `aws/.lambda-src/` before `sam build`.

**Pre-provisioned outside SAM:** Cognito user pool, media S3 bucket, frontend S3 + CloudFront.

## Deploy order

1. **GCP tagger** (for real species tags):  
   `infra/gcp/ansible` → see [gcp/README.md](gcp/README.md)
2. **AWS API** (includes S3 event wiring):  
   `./infra/aws/deploy-api.sh` → see [aws/BACKEND_DEPLOY.md](aws/BACKEND_DEPLOY.md)
3. **Frontend**: set `web/.env.production` with `ApiUrl`, then  
   `./infra/aws/deploy-frontend.sh` → see [aws/FRONTEND_DEPLOY.md](aws/FRONTEND_DEPLOY.md)

## Quick commands

```bash
# API + S3 pipeline (from repo root)
./infra/aws/deploy-api.sh

# Frontend (after VITE_API_BASE_URL is set)
./infra/aws/deploy-frontend.sh

# Tagger (from infra/gcp/ansible)
ansible-playbook playbooks/deploy-tagger.yml

# Verify S3 → Lambda bindings
aws s3api get-bucket-notification-configuration \
  --bucket media-aussie-ecolens-237422644215-ap-southeast-2 \
  --region ap-southeast-2
```

Do not commit credentials, `samconfig.toml`, `all.yml`, or build artifacts.
