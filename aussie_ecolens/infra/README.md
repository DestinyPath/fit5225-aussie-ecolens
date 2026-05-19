# Infrastructure

Multi-cloud deployment for Aussie EcoLens.

| Cloud | Role | Tooling |
|-------|------|---------|
| **AWS** (primary) | Auth, API, media storage, metadata DB, static frontend | SAM (`template.yaml`) + shell deploy scripts |
| **GCP** (secondary) | ML tagger on Cloud Run + GCS model weights | Ansible (`gcp/ansible/`) |

## Layout

```text
infra/
├── README.md                 # this file
├── aws/
│   ├── template.yaml         # SAM: Lambda, HTTP API, DynamoDB
│   ├── samconfig.toml.example
│   ├── deploy-api.sh         # stage services → build → deploy API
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
flowchart LR
  subgraph AWS
    CF[CloudFront + S3 static]
    APIGW[HTTP API]
    L[Lambda ApiFunction]
    COG[Cognito]
    S3[(S3 media bucket)]
    DDB[(DynamoDB)]
    CF --> COG
    CF --> APIGW
    APIGW --> L
    L --> S3
    L --> DDB
    L --> COG
  end
  subgraph GCP
    CR[Cloud Run tagger]
    GCS[(GCS model weights)]
    CR --> GCS
  end
  L -->|TAGGER_URL| CR
```

**Source of truth for application code:** `services/api/`, `services/shared/`, `services/tagger/`.  
AWS Lambda code is copied into `aws/.lambda-src/` at deploy time by `deploy-api.sh`.

Resources **not** defined in SAM today (pre-provisioned or manual): Cognito user pool, S3 media bucket, frontend S3 + CloudFront, SNS.

## Deploy order

1. **GCP tagger** (optional, for real species tags):  
   `infra/gcp/ansible` → see [gcp/README.md](gcp/README.md)
2. **AWS API**:  
   `./infra/aws/deploy-api.sh` → see [aws/BACKEND_DEPLOY.md](aws/BACKEND_DEPLOY.md)
3. **Frontend**: set `web/.env.production` with `ApiUrl`, then  
   `./infra/aws/deploy-frontend.sh` → see [aws/FRONTEND_DEPLOY.md](aws/FRONTEND_DEPLOY.md)

## Quick commands

```bash
# API (from repo root)
./infra/aws/deploy-api.sh

# Frontend (after VITE_API_BASE_URL is set)
./infra/aws/deploy-frontend.sh

# Tagger (from infra/gcp/ansible)
ansible-playbook playbooks/deploy-tagger.yml
```

Do not commit credentials, `samconfig.toml`, `all.yml`, or build artifacts.
