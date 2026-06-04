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
| RepositoryBackend | `dynamodb` (or `firestore` after GCP metadata setup) |
| TaggerUrl | empty (mock tags until Cloud Run is ready) |

## Cloud Run tagger auth

Cloud Run is configured to **require auth** (no public `allUsers` invoke). AWS Lambda calls it using a short-lived Google **ID token** minted via Workload Identity Federation (configured in `infra/aws/template.yaml`).

## Video upload vs local

| Environment | Video tagging |
|-------------|----------------|
| **Local** (`TAGGER_URL` empty in `services/.env`) | Placeholder tags — fast, no Cloud Run |
| **Lambda (default)** | Same: **skips** Cloud Run for video (`TAGGER_VIDEO_SYNC_IN_LAMBDA=false`) so uploads finish under API Gateway **~30s** |
| **Lambda + real video ML** | Set `TAGGER_VIDEO_SYNC_IN_LAMBDA=true` in `template.yaml` and redeploy; requires warm Cloud Run + `skip_megadetector: "1"` |

## Tagger 503 (images)

1. Cloud Run may be cold or busy — wait 30s and retry once.
2. Redeploy tagger with `cloud_run_min_instances: 1` and `skip_megadetector: "1"`.
3. Redeploy API: `./infra/aws/deploy-api.sh`
4. Temporary bypass: set `TaggerUrl=` empty in `samconfig.toml` (mock tags for images too).

## Species email alerts (SNS)

SAM creates:

- **SNS topic** `aussie-ecolens-species-alerts` → Lambda env `SNS_TOPIC_ARN`
- **DynamoDB** `SubscriptionsTable` for email + watched tags

After `./infra/aws/deploy-api.sh`, note the output **NotificationsTopicArn**.

### User flow

1. In the app: **Alerts** → email + species tags (e.g. `koala, wombat`) → **Create alert**
2. User receives **AWS SNS confirmation email** → must click **Confirm subscription**
3. When a new upload or tag update includes a matching species, SNS sends email (filter policy on `species`)

### Test

1. Subscribe with your real email and confirm SNS mail
2. Upload or tag an observation that includes `koala` (or your chosen tag)
3. Confirmed subscribers watching that species should receive an email

## Later: GCP

1. Deploy Cloud Run tagger → set `TaggerUrl` parameter, redeploy SAM.  
2. Firestore → `RepositoryBackend=firestore` + GCP credentials in Lambda (Secrets Manager).

## Delete stack

```bash
cd infra/aws && sam delete --stack-name aussie-ecolens-api
```
