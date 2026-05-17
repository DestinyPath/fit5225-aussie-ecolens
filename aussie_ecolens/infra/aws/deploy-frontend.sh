#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/../.." && pwd)"
WEB_DIR="$ROOT_DIR/web"
BUCKET="frontend-aussie-ecolens-2026-237422644215-ap-southeast-2-an"
REGION="ap-southeast-2"
CLOUDFRONT_DOMAIN="${CLOUDFRONT_DOMAIN:-d2oxs37g6f6g0h.cloudfront.net}"
CLOUDFRONT_DISTRIBUTION_ID="${CLOUDFRONT_DISTRIBUTION_ID:-E1AMP1MT8Z9HP4}"

if [[ "${VITE_API_BASE_URL:-}" == *"REPLACE_WITH"* ]]; then
  echo "Warning: web/.env.production still has a placeholder API URL."
  echo "         Login will work; API calls will fail until you set VITE_API_BASE_URL."
fi

cd "$WEB_DIR"

if [[ ! -d node_modules ]]; then
  npm install
fi

npm run build

echo "Uploading to s3://${BUCKET} ..."
aws s3 sync dist/ "s3://${BUCKET}/" \
  --region "$REGION" \
  --delete \
  --cache-control "public, max-age=31536000, immutable" \
  --exclude "index.html"

aws s3 cp dist/index.html "s3://${BUCKET}/index.html" \
  --region "$REGION" \
  --cache-control "public, max-age=0, must-revalidate" \
  --content-type "text/html"

if [[ -n "$CLOUDFRONT_DISTRIBUTION_ID" ]]; then
  DIST_ID="$CLOUDFRONT_DISTRIBUTION_ID"
else
  DIST_ID="$(aws cloudfront list-distributions \
    --query "DistributionList.Items[?DomainName=='${CLOUDFRONT_DOMAIN}'].Id | [0]" \
    --output text)"
fi

if [[ -n "$DIST_ID" && "$DIST_ID" != "None" ]]; then
  echo "Invalidating CloudFront distribution ${DIST_ID} ..."
  aws cloudfront create-invalidation \
    --distribution-id "$DIST_ID" \
    --paths "/*" \
    --query "Invalidation.Id" \
    --output text
else
  echo "Could not resolve CloudFront distribution ID for ${CLOUDFRONT_DOMAIN}."
  echo "Create an invalidation manually in the AWS console if needed."
fi

echo "Done. Open https://${CLOUDFRONT_DOMAIN}"
