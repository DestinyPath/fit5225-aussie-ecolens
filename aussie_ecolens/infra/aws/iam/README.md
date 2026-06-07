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
| Cognito pool `ap-southeast-2_b2sdoex0b` | Andrea | List pools (console home) + manage users/clients (not delete pool) |
| Frontend S3 + CloudFront | Andrea | `deploy-frontend.sh` (includes `ListAllMyBuckets` for S3 console) |
| Media S3 bucket | Jiawen / Xiaoyao | Read/write test objects + console browse |
| DynamoDB `aussie-ecolens-api-*` | Xiaoyao (+ Eric) | CRUD for dev/debug + `ListTables` for console |
| SNS alerts topic | Xiaoyao | Subscribe / publish tests |
| Lambda `aussie-ecolens-api-*` | Xiaoyao | Invoke, update code/config + `ListFunctions` for console |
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

### Cognito console still shows “Failed to fetch user pools”

The Cognito **home page** calls `cognito-idp:ListUserPools` (Resource `*`). The **pool Overview** page also needs read-only actions such as `ListUserPoolReplicas`, `GetUserPoolMfaConfig`, `ListTagsForResource`, and `DescribeUserPoolDomain`. The team policy includes these in `CognitoConsoleList` + `CognitoUserPool`.

1. Confirm **region** is **Asia Pacific (Sydney)** (`ap-southeast-2`) — not `us-east-1`.
2. Eric re-publishes the policy JSON (IAM → Policies → `EcoLens-Team-Developer` → Edit → paste from `EcoLens-Team-Developer.json`).
3. Confirm `andrea-ecolens` is in group **EcoLens-Team** with that policy attached.
4. Andrea signs out/in or waits ~1 minute, then refresh Cognito.

**Direct link** (works once pool-level permissions are attached; bypasses list if list still fails):

`https://ap-southeast-2.console.aws.amazon.com/cognito/v2/idp/user-pools/ap-southeast-2_b2sdoex0b/users`

**CLI check** (Andrea, profile `ecolens`, region `ap-southeast-2`):

```bash
aws cognito-idp list-user-pools --max-results 10 --region ap-southeast-2
aws cognito-idp describe-user-pool --user-pool-id ap-southeast-2_b2sdoex0b --region ap-southeast-2
```

### S3 console: “not authorized to list buckets”

The S3 **home page** calls `s3:ListAllMyBuckets` (Resource `*`). Object read/write on project buckets is scoped separately in `FrontendDeploy` and `MediaBucket`. The team policy includes `S3ConsoleList`.

1. Confirm **region** is **Asia Pacific (Sydney)** (`ap-southeast-2`).
2. Eric re-publishes the policy JSON if needed (IAM → Policies → `EcoLens-Team-Developer`).
3. Re-login or wait ~1 minute, then refresh S3.

**CLI check** (profile `ecolens`, region `ap-southeast-2`):

```bash
aws s3 ls --profile ecolens
aws s3 ls s3://media-aussie-ecolens-237422644215-ap-southeast-2/ --profile ecolens
```

### DynamoDB console: access denied on `ListTables`

The DynamoDB **dashboard** calls `dynamodb:ListTables` (Resource `*`). Table CRUD is scoped to `aussie-ecolens-api-*` in the `DynamoDB` statement. The team policy includes `DynamoDBConsoleList`.

1. Confirm **region** is **Asia Pacific (Sydney)** (`ap-southeast-2`).
2. Re-login after policy update, then refresh DynamoDB.

**CLI check**:

```bash
aws dynamodb list-tables --region ap-southeast-2 --profile ecolens
```

### Lambda console: access denied on `ListFunctions`

The Lambda **Functions** page calls `lambda:ListFunctions` (Resource `*`). Function invoke/update is scoped to `aussie-ecolens-api-*` in `LambdaWorkers`. The team policy includes `LambdaConsoleList`.

1. Confirm **region** is **Asia Pacific (Sydney)** (`ap-southeast-2`).
2. Re-login after policy update, then refresh Lambda.

**CLI check**:

```bash
aws lambda list-functions --region ap-southeast-2 --profile ecolens \
  --query 'Functions[?starts_with(FunctionName, `aussie-ecolens-api-`)].FunctionName'
```
