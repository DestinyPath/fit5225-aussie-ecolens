#!/usr/bin/env bash
# Bind AWS Lambda roles to the GCP invoker service account for WIF + impersonation.
# Run once after creating the workload identity pool (aws-pool / aws-provider).
set -euo pipefail

PROJECT_ID="${GCP_PROJECT_ID:-my-project-yuan-489904}"
PROJECT_NUMBER="${GCP_PROJECT_NUMBER:-735286731147}"
POOL_ID="${WIF_POOL_ID:-aws-pool}"
AWS_ACCOUNT="${AWS_ACCOUNT_ID:-237422644215}"
SA_EMAIL="${GCP_INVOKER_SA_EMAIL:-aws-lambda-invoker@${PROJECT_ID}.iam.gserviceaccount.com}"

API_ROLE="${AWS_API_ROLE:-aussie-ecolens-api-ApiFunctionRole-gItoBn0j4mvw}"
TAGGER_ROLE="${AWS_TAGGER_ROLE:-aussie-ecolens-api-TaggerFunctionRole-Grt8UVKodpGO}"

echo "Updating WIF provider attribute mapping (short google.subject) ..."
gcloud iam workload-identity-pools providers update-aws "${WIF_PROVIDER_ID:-aws-provider}" \
  --workload-identity-pool="$POOL_ID" \
  --location=global \
  --project="$PROJECT_ID" \
  --attribute-mapping="google.subject=assertion.account,attribute.aws_role=assertion.arn.contains('assumed-role') ? assertion.arn.extract('{account_arn}') : assertion.arn"

# Federated principal used at impersonation time (google.subject = AWS account id).
SUBJECT_PRINCIPAL="principal://iam.googleapis.com/projects/${PROJECT_NUMBER}/locations/global/workloadIdentityPools/${POOL_ID}/subject/${AWS_ACCOUNT}"

echo "Granting workloadIdentityUser + serviceAccountTokenCreator on ${SA_EMAIL} ..."
for ROLE in roles/iam.workloadIdentityUser roles/iam.serviceAccountTokenCreator; do
  gcloud iam service-accounts add-iam-policy-binding "$SA_EMAIL" \
    --project="$PROJECT_ID" \
    --role="$ROLE" \
    --member="$SUBJECT_PRINCIPAL" \
    --quiet
done

for AWS_ROLE in "$API_ROLE" "$TAGGER_ROLE"; do
  MEMBER="principalSet://iam.googleapis.com/projects/${PROJECT_NUMBER}/locations/global/workloadIdentityPools/${POOL_ID}/attribute.aws_role/arn:aws:iam::${AWS_ACCOUNT}:role/${AWS_ROLE}"
  echo "Binding attribute.aws_role ${AWS_ROLE} ..."
  for ROLE in roles/iam.workloadIdentityUser roles/iam.serviceAccountTokenCreator; do
    gcloud iam service-accounts add-iam-policy-binding "$SA_EMAIL" \
      --project="$PROJECT_ID" \
      --role="$ROLE" \
      --member="$MEMBER" \
      --quiet
  done
done

echo "Allow impersonated SA to mint its own Cloud Run ID token ..."
gcloud iam service-accounts add-iam-policy-binding "$SA_EMAIL" \
  --project="$PROJECT_ID" \
  --role=roles/iam.serviceAccountTokenCreator \
  --member="serviceAccount:${SA_EMAIL}" \
  --quiet

echo "Done. Verify: gcloud iam service-accounts get-iam-policy ${SA_EMAIL} --project=${PROJECT_ID}"
