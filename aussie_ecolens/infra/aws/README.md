# AWS infrastructure

Single SAM stack: **Lambda + HTTP API + DynamoDB**. Cognito, media S3, and frontend hosting are referenced by parameter (created outside this template).

## Files

| File | Purpose |
|------|---------|
| `template.yaml` | CloudFormation / SAM resources |
| `samconfig.toml.example` | Copy to `samconfig.toml` on first deploy |
| `deploy-api.sh` | Rsync `services/api` + `services/shared` → `.lambda-src/`, `sam build`, `sam deploy` |
| `deploy-frontend.sh` | `npm run build` in `web/`, sync to frontend S3, invalidate CloudFront |

## SAM stack (`template.yaml`)

| Resource | Notes |
|----------|--------|
| `HttpApi` | API Gateway HTTP API, stage `prod` |
| `ApiFunction` | Python 3.13, handler `api.handler.handler` |
| `ObservationsTable` | DynamoDB, GSI on `checksum` |

Environment wired in Lambda: Cognito IDs, S3 prefixes, `DYNAMODB_TABLE`, optional `TAGGER_URL`, `FRONTEND_ORIGIN`.

## External (not in SAM)

| Resource | Used for |
|----------|----------|
| Cognito user pool + app client | JWT auth (`CognitoUserPoolId`, `CognitoAppClientId`) |
| S3 `media-aussie-ecolens-*` | Uploads / thumbnails |
| S3 + CloudFront frontend bucket | SPA hosting — see [FRONTEND_DEPLOY.md](FRONTEND_DEPLOY.md) |
| SNS | Planned for email alerts (`SNS_TOPIC_ARN`) |

## Docs

- [BACKEND_DEPLOY.md](BACKEND_DEPLOY.md) — prerequisites, API deploy, parameters
- [FRONTEND_DEPLOY.md](FRONTEND_DEPLOY.md) — CloudFront URLs, Cognito callback URLs
