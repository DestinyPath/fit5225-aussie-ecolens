# Team IAM policies (AWS account `237422644215`)

Use **IAM groups**, not shared root keys. Runtime identities (Lambda roles, GCP WIF) stay separate.

## 1. Group `EcoLens-Team` (Andrea, Jiawen, Xiaoyao)

Attach **one** customer managed policy created from:

- [`EcoLens-Team-Developer.json`](./EcoLens-Team-Developer.json)

### Console (matches your screenshot)

1. **IAM** → **User groups** → **EcoLens-Team** → tab **Permissions**
2. **Add permissions** → **Create inline policy** (or **Create policy** in Policies, then attach)
3. **JSON** tab → paste contents of `EcoLens-Team-Developer.json`
4. Name: `EcoLens-Team-Developer` → **Create**
5. Back on the group → **Add permissions** → **Attach policies** → select `EcoLens-Team-Developer`

### What this gives the team

| Area | Members | Actions |
|------|---------|---------|
| Cognito pool `ap-southeast-2_b2sdoex0b` | Andrea | Manage users/clients (not delete pool) |
| Frontend S3 + CloudFront | Andrea | `deploy-frontend.sh` (includes `ListDistributions` for Console) |
| Media S3 bucket | Jiawen / Xiaoyao | Read/write test objects |
| DynamoDB `aussie-ecolens-api-*` | Xiaoyao (+ Eric) | CRUD for dev/debug |
| SNS alerts topic | Xiaoyao | Subscribe / publish tests |
| Lambda `aussie-ecolens-api-*` | Xiaoyao | Invoke, update code/config (no new functions) |
| HTTP API `prod` | All | `execute-api:Invoke` |
| CloudWatch logs | All | Read Lambda logs |
| CloudFormation stack | All | **Read-only** describe |

**Not included (Eric only):** `iam:PassRole`, `cloudformation:CreateStack`, delete stack, change WIF/GCP.

### CLI (optional)

```bash
cd infra/aws/iam
aws iam create-policy \
  --policy-name EcoLens-Team-Developer \
  --policy-document file://EcoLens-Team-Developer.json

aws iam attach-group-policy \
  --group-name EcoLens-Team \
  --policy-arn arn:aws:iam::237422644215:policy/EcoLens-Team-Developer
```

---

## 2. Eric (you) — do **not** rely on the team group alone

Keep your admin user **outside** `EcoLens-Team`, or attach an extra policy:

- [`EcoLens-Eric-Deploy.json`](./EcoLens-Eric-Deploy.json) — SAM `deploy-api.sh`, S3 pipeline, PassRole

Plus you still need (Console or existing admin):

- Full **IAM** for WIF is on **GCP**, not this file
- **Cognito** / **DynamoDB** table create — first deploy already done via SAM; updates use deploy policy above

```bash
aws iam create-policy \
  --policy-name EcoLens-Eric-Deploy \
  --policy-document file://EcoLens-Eric-Deploy.json

aws iam attach-user-policy \
  --user-name YOUR_IAM_USER \
  --policy-arn arn:aws:iam::237422644215:policy/EcoLens-Eric-Deploy
```

---

## 3. GCP (separate from this folder)

In project `my-project-yuan-489904`, add each teammate’s **@student.monash.edu** under **IAM**:

| Member | Roles |
|--------|--------|
| Jiawen (`jlii0514@student.monash.edu`) | `roles/run.developer`, `roles/artifactregistry.writer`, `roles/cloudbuild.builds.editor`, `roles/serviceusage.serviceUsageConsumer`, `roles/logging.viewer`; bucket `gs://aussie-ecolens-models-2026` → `roles/storage.objectAdmin` |
| Andrea (`fyan0039@student.monash.edu`) | `roles/viewer` |
| Xiaoyao (`xlii0173@student.monash.edu`) | `roles/viewer`, `roles/run.viewer`, `roles/logging.viewer` |
| Eric | `Owner` or `Editor` + WIF / SA admin (see `infra/gcp/setup-aws-wif-iam.sh`) |

Do **not** add teammates to `aws-lambda-invoker` service account IAM.

---

## 4. After attaching

Each user:

```bash
aws configure --profile ecolens
# Access key from IAM user → Security credentials
# Region: ap-southeast-2
aws sts get-caller-identity --profile ecolens
```

Verify group:

```bash
aws iam list-groups-for-user --user-name andrea-ecolens   # example
```
