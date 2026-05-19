# FIT5225 Assignment 2 — Aussie EcoLens (2026 S1)

Multi-cloud serverless wildlife observation platform: upload images/videos, auto-tag species using a provided ML model, generate thumbnails, store metadata for search, and provide a protected UI + REST APIs.

## Key constraints (from spec)

- **Due**: Monday Week 14, **8 June 23:55**
- **Group size**: up to **4**
- **Multi-cloud**: use **at least two** major cloud providers (e.g. AWS + GCP/Azure/Oracle)
- **Authn/Authz must use AWS Cognito** (tokens must be used to protect all pages/endpoints)
- **Serverless + REST + Storage + Database** required
- **Model handling**: allow swapping to a newer model **without changing function source code**
- **UI**: must support all core functionalities; no/partial UI caps UI marks at **D (70% of UI section)**
- **Demo + reports**: demo is mandatory (No demo = No marks); team report (≤1000 words) + individual report (≤500 words)

## What you need to build

### 1) Authentication & authorisation (10%)

- Sign-up + login (Cognito Hosted UI or custom pages calling Cognito APIs)
- After login, users can:
  - upload files
  - query/search
  - view results
  - modify tags
  - delete files
  - sign out
- All pages/endpoints except sign-up must be blocked when unauthenticated.

### 2) Core functionalities (50%)

#### 2.1 File upload + triggers

- Upload to cloud object storage (direct SDK or via REST API)
- Upload triggers serverless workflow(s)

#### 2.2 Deduplication

- Prevent duplicate uploads via **file checksum** (e.g. SHA-256)

#### 2.3 Thumbnails (images only)

- On image upload: generate a **thumbnail** (resize + compress; OpenCV allowed)

#### 2.4 Auto-tagging (images + videos)

- Run the provided model to detect species
- Store **file type**, **detected tags (with counts)**, and **URLs** (file + thumbnail if image) in a database
- Video handling: extract **1 frame per second** and use the image model (do not extract all frames)

#### 2.5 Queries (REST APIs)

Implement APIs for:

- **Search by tags with minimum counts** (logical **AND** across tags)
  - Example: `{"koala": 3}` or `{"wombat": 2, "magpie": 1}`
  - Response: thumbnails for images, full URLs for videos (UI can show thumbnails and fetch full image on click)
- **Search by species without count** (e.g. `{"dingo"}` → at least one match)
- **Lookup full image by thumbnail URL**
- **Search by tags of an uploaded query file**
  - Upload a file for query, detect its tags, return files containing that set of tags
  - The query file must **not** be stored permanently or inserted into DB
- **Manual bulk add/remove tags**
  - POST JSON includes: list of URLs, tags, and `operation` = `1` add / `0` remove
- **Delete files**
  - Provide list of URLs → delete originals + thumbnails and delete DB entries

#### 2.6 Tag-based notifications

- Email notifications when new files with specific tags are added/updated (AWS SNS or equivalent on secondary cloud)

### 3) User Interface (20%)

UI must support core flows: upload, submit queries, view results, add/remove tags, delete, sign in/out.

### 4) Demo & Reports (20%)

- **Demo performance (15%)**
- **Team report (≤1000 words)** includes:
  - architecture diagram using official icons for each cloud provider
  - a table of each member: name+ID, % contribution, elements contributed (≤100 words each)
  - simple user guide for testing
  - link to source repo (private; shared with teaching team)
- **Individual report (≤500 words)**:
  - your role/contribution (~150 words)
  - reflection on teamwork (~150 words)

## Suggested repo structure (GitHub-friendly)

Create these folders at `Assignment2/` (this README lives here):

- `docs/`
  - `architecture/` (diagram source + exported image)
  - `reports/` (team + individual report drafts)
  - `demo/` (demo script + checklist)
- `infra/`
  - `aws/` (Cognito, IAM, S3, Lambdas, API Gateway, SNS, etc.)
  - `secondary-cloud/` (equivalent services and deployment configs)
- `services/`
  - `ingestion/` (upload + checksum + events)
  - `thumbnailer/` (image thumbnail function)
  - `tagger/` (model inference for image/video frames)
  - `query-api/` (REST API handlers)
  - `admin-api/` (tag edit + delete endpoints)
- `web/` (UI app)
- `data/`
  - `test-images/` (small sample set; do not commit large datasets)
- `.github/`
  - `workflows/` (optional CI: lint + tests)

> Keep cloud credentials out of git. Use `.env.example` templates only.

## Four-person division of work (recommended)

> Replace names/IDs below with your team’s details.

### Member A — Auth + frontend integration (Cognito)

- Cognito user pool/client, Hosted UI or custom auth pages
- Frontend auth flow: sign-up/sign-in/sign-out, token management
- Protect all UI routes; attach JWT to API calls
- Document IAM/Cognito decisions + limitations in AWS Academy

### Member B — Storage ingestion + dedup + thumbnails

- Upload mechanism (direct-to-bucket or via API)
- Checksum-based deduplication strategy and DB schema support
- Image thumbnail serverless function + storage path conventions
- Permissions for triggers/execution roles

### Member C — Tagger pipeline (model handling + video frames)

- “Model as artifact/config” so model can be updated without code changes
- Tagging function: image inference, tag counts, DB writes
- Video pipeline: extract **1 FPS** frames, aggregate tags/counts
- Store URLs for original + thumbnail (images) and save file type

### Member D — Query/Admin APIs + notifications + database

- DB selection & schema (high availability) + indexing for tag queries
- Query endpoints:
  - AND queries w/ minimum counts
  - species-only
  - thumbnail URL → full image URL
  - “query-by-uploaded-file” (no persistence)
- Bulk tag add/remove + delete endpoints
- Tag-based notification mechanism (SNS or equivalent)

## Milestones (practical timeline)

- **Week 10–11**: architecture decision + DB schema + auth flow + skeleton endpoints
- **Week 12**: ingestion + thumbnail + tagging pipeline working end-to-end on images
- **Week 13**: video handling + all query endpoints + notifications + UI coverage
- **Week 14**: hardening, demo rehearsal, report writing, final testing

## API contract checklist (what to document)

- Auth method: where the JWT goes (e.g. `Authorization: Bearer <token>`)
- Endpoint list + example request/response JSON
- Error formats + status codes
- Storage URL format (original vs thumbnail)

## Git workflow (to show individual contribution)

- Use feature branches per task: `feature/auth-ui`, `feature/tagger-video`, etc.
- PRs (even if small) with clear descriptions
- Commit messages: imperative and scoped (e.g. `query-api: add tag-count AND search`)

## AI usage statement (repo-level)

If you use GenAI tools, keep a short note in `docs/` describing:

- what you used
- where you used it (e.g. “drafted README/report outline”, “helped debug IAM policy”)
- what you verified/changed manually

## Provided resources

- Assignment PDF: `Resource/FIT5225 2026 S1 A2.pdf`
- Starter package: `Resource/AussieEcoLense.zip`
- Test images: `Resource/test_images.zip`





我们用 AWS 作为主入口和认证平台（API Gateway、Cognito、Lambda、S3、DynamoDB、SNS），GCP 负责 AI tagging（Cloud Run）。所有用户请求经 API Gateway 与 Cognito 验证后进入 Lambda；文件上传到 S3，打标由 GCP Cloud Run 完成，元数据（标签、URL、checksum 等）写入 DynamoDB，物种邮件提醒经 SNS；前端通过 AWS API 查询结果。