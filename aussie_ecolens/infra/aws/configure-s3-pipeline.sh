#!/usr/bin/env bash
set -euo pipefail

STACK_NAME="${STACK_NAME:-aussie-ecolens-api}"
REGION="${AWS_REGION:-ap-southeast-2}"

if ! command -v aws >/dev/null 2>&1; then
  echo "AWS CLI is required."
  exit 1
fi

outputs_json="$(aws cloudformation describe-stacks \
  --stack-name "$STACK_NAME" \
  --region "$REGION" \
  --query "Stacks[0].Outputs" \
  --output json)"

output_value() {
  python3 - "$1" "$outputs_json" <<'PY'
import json
import sys

key = sys.argv[1]
outputs = json.loads(sys.argv[2])
for item in outputs:
    if item.get("OutputKey") == key:
        print(item.get("OutputValue", ""))
        break
PY
}

MEDIA_BUCKET="$(output_value MediaBucketName)"
THUMBNAIL_ARN="$(output_value ThumbnailFunctionArn)"
TAGGER_ARN="$(output_value TaggerFunctionArn)"
ACCOUNT_ID="$(aws sts get-caller-identity --query Account --output text)"
BUCKET_ARN="arn:aws:s3:::${MEDIA_BUCKET}"

if [[ -z "$MEDIA_BUCKET" || -z "$THUMBNAIL_ARN" || -z "$TAGGER_ARN" ]]; then
  echo "Missing stack outputs for MediaBucketName, ThumbnailFunctionArn, or TaggerFunctionArn."
  exit 1
fi

add_permission() {
  local function_arn="$1"
  local statement_id="$2"
  local stderr_file
  stderr_file="$(mktemp)"

  if aws lambda add-permission \
    --function-name "$function_arn" \
    --statement-id "$statement_id" \
    --action lambda:InvokeFunction \
    --principal s3.amazonaws.com \
    --source-arn "$BUCKET_ARN" \
    --source-account "$ACCOUNT_ID" \
    --region "$REGION" \
    >/dev/null 2>"$stderr_file"; then
    rm -f "$stderr_file"
    return
  fi

  if grep -q "ResourceConflictException" "$stderr_file"; then
    rm -f "$stderr_file"
    return
  fi

  cat "$stderr_file" >&2
  rm -f "$stderr_file"
  return 1
}

add_permission "$THUMBNAIL_ARN" "AllowS3InvokeThumbnailPipeline"
add_permission "$TAGGER_ARN" "AllowS3InvokeTaggerPipeline"

current_config="$(mktemp)"
next_config="$(mktemp)"
trap 'rm -f "$current_config" "$next_config"' EXIT

aws s3api get-bucket-notification-configuration \
  --bucket "$MEDIA_BUCKET" \
  --region "$REGION" \
  >"$current_config"

python3 - "$current_config" "$next_config" "$THUMBNAIL_ARN" "$TAGGER_ARN" <<'PY'
import json
import sys

current_path, next_path, thumbnail_arn, tagger_arn = sys.argv[1:5]
with open(current_path, "r", encoding="utf-8") as handle:
    raw = handle.read().strip()
    config = json.loads(raw) if raw else {}

managed_ids = {
    "aussie-ecolens-incoming-thumbnail",
    "aussie-ecolens-originals-tagger",
}
lambda_configs = [
    item
    for item in config.get("LambdaFunctionConfigurations", [])
    if item.get("Id") not in managed_ids
]
lambda_configs.extend(
    [
        {
            "Id": "aussie-ecolens-incoming-thumbnail",
            "LambdaFunctionArn": thumbnail_arn,
            "Events": ["s3:ObjectCreated:*"],
            "Filter": {
                "Key": {
                    "FilterRules": [
                        {"Name": "prefix", "Value": "incoming/"},
                    ]
                }
            },
        },
        {
            "Id": "aussie-ecolens-originals-tagger",
            "LambdaFunctionArn": tagger_arn,
            "Events": ["s3:ObjectCreated:*"],
            "Filter": {
                "Key": {
                    "FilterRules": [
                        {"Name": "prefix", "Value": "originals/"},
                    ]
                }
            },
        },
    ]
)
config["LambdaFunctionConfigurations"] = lambda_configs

with open(next_path, "w", encoding="utf-8") as handle:
    json.dump(config, handle)
PY

aws s3api put-bucket-notification-configuration \
  --bucket "$MEDIA_BUCKET" \
  --notification-configuration "file://${next_config}" \
  --region "$REGION"

echo "S3 pipeline configured for bucket ${MEDIA_BUCKET}."
