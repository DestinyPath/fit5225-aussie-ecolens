#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/../.." && pwd)"
AWS_DIR="$ROOT_DIR/infra/aws"

if ! command -v sam >/dev/null 2>&1; then
  echo "AWS SAM CLI is required: https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/install-sam-cli.html"
  exit 1
fi

cd "$AWS_DIR"

if [[ ! -f samconfig.toml ]]; then
  echo "Creating samconfig.toml from example ..."
  cp samconfig.toml.example samconfig.toml
fi

LAMBDA_SRC="$AWS_DIR/.lambda-src"
echo "Staging Lambda source (api + shared + workers) ..."
rm -rf "$LAMBDA_SRC"
mkdir -p "$LAMBDA_SRC"
rsync -a --delete "$ROOT_DIR/services/api/" "$LAMBDA_SRC/api/"
rsync -a --delete "$ROOT_DIR/services/shared/" "$LAMBDA_SRC/shared/"
rsync -a --delete "$ROOT_DIR/services/workers/" "$LAMBDA_SRC/workers/"
cp "$ROOT_DIR/services/requirements.txt" "$LAMBDA_SRC/requirements.txt"

echo "Building Lambda package ..."
rm -rf .aws-sam
if command -v python3.13 >/dev/null 2>&1; then
  sam build
elif command -v docker >/dev/null 2>&1; then
  echo "python3.13 not on PATH; building inside Docker ..."
  sam build --use-container
else
  echo "Install Python 3.13 (brew install python@3.13) or Docker for sam build --use-container"
  exit 1
fi

echo "Deploying stack ..."
sam deploy --no-confirm-changeset

echo "Configuring S3 event pipeline ..."
"$AWS_DIR/configure-s3-pipeline.sh"

API_URL="$(aws cloudformation describe-stacks \
  --stack-name aussie-ecolens-api \
  --region ap-southeast-2 \
  --query "Stacks[0].Outputs[?OutputKey=='ApiUrl'].OutputValue" \
  --output text 2>/dev/null || true)"

if [[ -n "$API_URL" && "$API_URL" != "None" ]]; then
  echo
  echo "API deployed: ${API_URL}"
  echo
  echo "Next: set in web/.env.production"
  echo "  VITE_API_BASE_URL=${API_URL}"
  echo "Then: ./infra/aws/deploy-frontend.sh"
else
  echo "Check CloudFormation outputs in the AWS console for ApiUrl."
fi
