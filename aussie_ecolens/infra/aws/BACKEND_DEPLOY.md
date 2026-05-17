# Backend deploy (SAM → Lambda + HTTP API)

## Prerequisites

- AWS CLI configured (`aws sts get-caller-identity`)
- [AWS SAM CLI](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/install-sam-cli.html)
- **Python 3.13** on PATH (`brew install python@3.13`) — SAM builds with the same runtime as Lambda (`python3.13`). Alternatively use `sam build --use-container` if Docker is installed.
- S3 media bucket exists: `media-aussie-ecolens-237422644215-ap-southeast-2`

### Media bucket (one-time)

The bucket must already exist in `ap-southeast-2`. Lambda role gets read/write via SAM (`S3CrudPolicy`).

If uploaded images should display in the browser, either:

- Add a bucket policy / CloudFront for public reads on `originals/*` and `thumbnails/*`, or  
- Switch to presigned URLs later (not implemented yet).

Block public access can stay **on**; objects are accessed via HTTPS URLs you store in metadata (ensure policy allows `GetObject` for CloudFront or public read as needed).

## Deploy API

```bash
cd Assignment2/aussie_ecolens
chmod +x infra/aws/deploy-api.sh
./infra/aws/deploy-api.sh
```

First run creates `infra/aws/samconfig.toml` from the example. Confirm the changeset when prompted.

## Wire frontend

Copy the **ApiUrl** output (e.g. `https://xxxx.execute-api.ap-southeast-2.amazonaws.com/prod`) into:

`web/.env.production`:

```env
VITE_API_BASE_URL=https://xxxx.execute-api.ap-southeast-2.amazonaws.com/prod
```

Redeploy frontend:

```bash
./infra/aws/deploy-frontend.sh
```

## Local `services/.env` (already set)

```env
S3_BUCKET_NAME=media-aussie-ecolens-237422644215-ap-southeast-2
S3_PUBLIC_BASE_URL=https://media-aussie-ecolens-237422644215-ap-southeast-2.s3.ap-southeast-2.amazonaws.com
```

Use `AUTH_DISABLED=true` only for local `python local_server.py`.

## Stack parameters

| Parameter | Default |
|-----------|---------|
| CognitoUserPoolId | `ap-southeast-2_b2sdoex0b` |
| CognitoAppClientId | `679c0i5eio6g65t6cib5eof5e9` |
| MediaBucketName | `media-aussie-ecolens-237422644215-ap-southeast-2` |
| FrontendOrigin | `https://d2oxs37g6f6g0h.cloudfront.net` |
| RepositoryBackend | `memory` (switch to `firestore` after GCP setup) |
| TaggerUrl | empty (mock tags until Cloud Run is ready) |

## Later: GCP + SNS

1. Deploy Cloud Run tagger → set `TaggerUrl` parameter, redeploy SAM.  
2. Firestore → `RepositoryBackend=firestore` + GCP credentials in Lambda (Secrets Manager).  
3. SNS topic → set `SNS_TOPIC_ARN` in Lambda env (extend template when ready).

## Delete stack

```bash
cd infra/aws && sam delete --stack-name aussie-ecolens-api
```
