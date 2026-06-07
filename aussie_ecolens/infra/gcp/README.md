# GCP — Tagger on Cloud Run (Ansible)

Secondary cloud: ML inference only. Metadata and API stay on AWS.

Deploy the ML tagger with **models on GCS** (volume mount) and a **slim Docker image** (no `.pt` files baked in).

Parent overview: [../README.md](../README.md).

## Prerequisites

1. [Google Cloud SDK](https://cloud.google.com/sdk) (`gcloud`)
2. [Ansible](https://docs.ansible.com/) 2.14+

Image build runs on **Cloud Build** (no local Docker Desktop required).

```bash
gcloud auth login
gcloud auth application-default login
pip install ansible
pip install -r requirements.txt
```

## One-time setup

```bash
cd Assignment2/aussie_ecolens/infra/gcp/ansible

ansible-galaxy collection install -r requirements.yml
pip install -r requirements.txt

cp inventory/group_vars/all.yml.example inventory/group_vars/all.yml
# Edit: gcp_project_id, gcs_models_bucket (globally unique name)

# Model weights (if not already present)
cd ../../../services/tagger && ./setup-models.sh
```

## Deploy

```bash
cd Assignment2/aussie_ecolens/infra/gcp/ansible
ansible-playbook playbooks/deploy-tagger.yml
```

### Partial runs (tags)

| Goal | Command |
|------|---------|
| **Build + push image only** (skip GCS upload) | `ansible-playbook playbooks/deploy-tagger.yml --tags image` |
| Upload models to GCS only | `ansible-playbook playbooks/deploy-tagger.yml --tags gcs` |
| Deploy Cloud Run only (image/models already ready) | `ansible-playbook playbooks/deploy-tagger.yml --tags cloudrun` |
| Skip GCS; build then deploy immediately | `ansible-playbook playbooks/deploy-tagger.yml --tags image,cloudrun` |

**Build/push only** does not require local `models/*.pt`; **Cloud Run deploy** still needs `mdv5a.pt` and `model.pt` in GCS (or run `--tags gcs` separately afterward).

### Manual build/push (no Ansible)

```bash
# Read project / region / repo names from all.yml
export PROJECT=your-gcp-project-id
export REGION=australia-southeast1
export IMAGE=${REGION}-docker.pkg.dev/${PROJECT}/aussie-ecolens/tagger:latest

gcloud builds submit ../../../services/tagger --tag "$IMAGE" --project "$PROJECT"
```

The playbook will:

1. Enable GCP APIs (`run`, `artifactregistry`, `storage`, …)
2. Create GCS bucket and upload `mdv5a.pt` + `model.pt`
3. Create Artifact Registry repo and push the tagger image
4. Deploy Cloud Run with **GCS volume** mounted at `/models`
5. Print the service URL for AWS `TaggerUrl`

## Wire to AWS API

After deploy, add to `infra/aws/samconfig.toml` `parameter_overrides`:

```text
TaggerUrl=https://YOUR-CLOUD-RUN-URL
```

## Secure invoke (recommended)

By default we run Cloud Run **without public access** (no `allUsers` invoker). AWS Lambda calls Cloud Run using a short-lived **Google ID token** minted via **Workload Identity Federation** (no static GCP keys in AWS).

Configuration lives in:

- `infra/aws/template.yaml`: `TAGGER_REQUIRE_AUTH`, `GCP_INVOKER_SA_EMAIL`, `GCP_WIF_CONFIG_JSON`
- `infra/gcp/ansible/inventory/group_vars/all.yml`: `cloud_run_allow_unauthenticated: false`, `aws_invoker_sa_email`

Increase Lambda timeout if needed (cold start), then:

```bash
./infra/aws/deploy-api.sh
```

## Layout

```text
infra/gcp/ansible/
├── ansible.cfg
├── requirements.yml          # google.cloud, community.docker
├── inventory/
│   ├── hosts.yml
│   └── group_vars/
│       ├── all.yml.example
│       └── all.yml           # you create (gitignored)
├── playbooks/
│   └── deploy-tagger.yml
└── roles/
    ├── gcp_prereqs/          # enable APIs
    ├── gcs_models/           # bucket + upload weights
    ├── artifact_registry/    # Docker repo
    ├── docker_image/         # build & push (no models in image)
    └── cloud_run_tagger/     # SA, IAM, Cloud Run + GCS mount
```

## Variables (inventory/group_vars/all.yml)

| Variable | Purpose |
|----------|---------|
| `gcp_project_id` | GCP project |
| `gcp_region` | e.g. `australia-southeast1` |
| `gcs_models_bucket` | Unique bucket name for `.pt` files |
| `local_models_dir` | Path to `mdv5a.pt` / `model.pt` on your machine |
| `cloud_run_service_name` | Cloud Run service name |
| `skip_megadetector` | `0` for production (full pipeline) |

## Update models only

Re-run the playbook; `gcp_storage_object` uploads changed files. Redeploy Cloud Run if you only change env vars.

## Tagger 503 / slow responses

Cloud Run returns **503** when the single instance is busy (`concurrency: 1`) or still loading models after idle.

| Symptom | Fix |
|---------|-----|
| `503 Service Unavailable` on `/predict` | Wait 30s and retry; set `cloud_run_min_instances: 1` in `all.yml` and redeploy |
| Upload fails after 30s | API Gateway limits Lambda to ~30s; use `skip_megadetector: "1"` or keep tagger warm with min instances |
| First image very slow (~40s) | Normal with full MegaDetector on CPU; warm requests are faster |

Redeploy tagger after changing `all.yml`:

```bash
cd infra/gcp/ansible
ansible-playbook playbooks/deploy-tagger.yml --tags cloudrun
```

## Troubleshooting

| Issue | Fix |
|-------|-----|
| `google.subject exceeds the 127 bytes limit` (OAuth `invalid_request` from STS) | AWS assumed-role ARNs are too long for default `google.subject=assertion.arn`. Update the pool provider mapping (bindings stay on `attribute.aws_role`): `gcloud iam workload-identity-pools providers update-aws aws-provider --workload-identity-pool=aws-pool --location=global --project=PROJECT_ID --attribute-mapping="google.subject=assertion.account,attribute.aws_role=assertion.arn.contains('assumed-role') ? assertion.arn.extract('{account_arn}') : assertion.arn"` |
| `iam.serviceAccounts.getAccessToken` denied / `Unable to acquire impersonated credentials` | With `google.subject=assertion.account`, impersonation uses **`principal://.../subject/AWS_ACCOUNT_ID`** (not only `attribute.aws_role`). Run `./infra/gcp/setup-aws-wif-iam.sh` or grant **`roles/iam.workloadIdentityUser`** and **`roles/iam.serviceAccountTokenCreator`** to that principal on `aws-lambda-invoker@PROJECT.iam.gserviceaccount.com`. |
| `generateIdToken` 403 after impersonation succeeds | Also grant **`roles/iam.serviceAccountTokenCreator`** to `serviceAccount:aws-lambda-invoker@PROJECT.iam.gserviceaccount.com` on the same SA (allows minting ID tokens after impersonation). |
| `couldn't resolve module ... gcp_artifactregistry_*` | Run `ansible-galaxy collection install -r requirements.yml` (Artifact Registry uses `gcloud`, not that module) |
| `couldn't resolve module google.cloud.*` | Same: install collections; use a venv with `pip install ansible` |
| `Please install the google-cloud-storage` | `pip install -r requirements.txt` in `infra/gcp/ansible` (model upload now uses `gcloud storage cp`) |
| `all.yml is missing` | Copy from `all.yml.example` |
| Model files not found | Run `services/tagger/setup-models.sh` |
| Docker push denied | Image build uses Cloud Build; ensure `cloudbuild.googleapis.com` is enabled |
| `Error connecting` / Docker API | Fixed: playbook uses `gcloud builds submit`, not local Docker |
| Cloud Build pip/cmake error | Fixed: pin `megadetector==5.0.4`, drop `onnx2torch`, CPU-only torch in Dockerfile |
| Cloud Build uploads 400MB+ source | Add `.gcloudignore` to exclude `models/*.pt` |
