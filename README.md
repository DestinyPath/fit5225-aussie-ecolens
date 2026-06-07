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
- **Popular tags (enhancement)** — `GET /tags/popular?limit=1..20`
  - Aggregate species tag counts across **ready** observations for the Search-panel word cloud
  - Response: `{ "tags": [{ "tag": "Vombatus_ursinus", "count": 12 }, ...] }` sorted by count (desc), then name
  - See `aussie_ecolens/services/README.md` for ranking rules and auth

#### 2.6 Tag-based notifications

- Email notifications when new files with specific tags are added/updated (AWS SNS or equivalent on secondary cloud)

### 3) User Interface (20%)

UI must support core flows: upload, submit queries, view results, add/remove tags, delete, sign in/out.

**Popular species word cloud (Search panel):** On the Search tab, the UI loads `GET /tags/popular?limit=15` and renders species as clickable chips (font size reflects frequency; underscores shown as spaces). Clicking a chip fills the species search field and runs `POST /search/species`. Implemented in `web/src/components/TagWordCloud.tsx` — details in `aussie_ecolens/web/README.md`.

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

## Team division of work (4 members, 100%)

> Add **student IDs** in the team report contribution table. Percentages must sum to **100%**.


| Member      | Share   | One-line role                                                                             |
| ----------- | ------- | ----------------------------------------------------------------------------------------- |
| **Eric**    | **40%** | Platform lead: auth integration, data/notifications, cross-cloud pipeline, review & debug |
| **Andrea**  | **20%** | Cognito setup + **UI/UX design** + **team report**                                        |
| **Jiawen**  | **20%** | GCS models, Cloud Run tagger, video ~1 FPS, storage key layout                            |
| **Xiaoyao** | **20%** | REST API + Lambda workers + **benchmark**                                                 |


**Implementation repo:** `aussie_ecolens/` (AWS primary + GCP Cloud Run tagger). Paths below are relative to that folder unless noted.

---

### Eric — Platform lead, integration & review (40%)

**Owns end-to-end correctness** for the assignment spec (§2 + §3). Signs off merged PRs; runs demo path before submission.

#### Authentication & authorisation (spec §1 — shared with Andrea)

- **Frontend auth integration** (from UI handoff): Cognito sign-up/sign-in/sign-out, route guards, `Authorization: Bearer` on all API calls (`web/src/auth/`, `web/src/api/client.ts`)
- **API auth enforcement**: JWT validation on protected routes (`services/shared/auth.py`, `ApiFunction`)
- Andrea provisions pool/client IDs; Eric wires IDs into SAM + `web/.env.production` and verifies unauthenticated access is blocked

#### Async media pipeline (spec §2.1–2.4)

- S3 layout + event wiring: `incoming/` → `ThumbnailFunction` → `originals/` + `thumbnails/` → `TaggerFunction` → Cloud Run (`infra/aws/configure-s3-pipeline.sh`, `services/shared/pipeline.py`)
- **Checksum dedup** + **failed retry** behaviour (`services/api/app.py`, DynamoDB `checksum` GSI)
- **Cross-cloud tagging invoke**: WIF, `aws-lambda-invoker` SA, GCP ID token, `TAGGER_REQUIRE_AUTH` (`services/shared/tagger.py`, `infra/gcp/setup-aws-wif-iam.sh`, `infra/aws/template.yaml`)
- Debug video **real vs mock** tags (`TAGGER_VIDEO_*` env, Cloud Run warm-up); ensure demo shows Cloud Run inference where required

#### Database & notifications (spec §2.5 data layer + §2.6)

- **DynamoDB**: `ObservationsTable` schema (`id`, `checksum`, `status`, `tags`, URLs, `file_type`), repository layer, GSI for checksum lookups (`services/shared/dynamodb_repository.py`, SAM table resources)
- **Subscriptions table** + tag-based **SNS** email alerts on new/updated observations (`services/shared/notifications.py`, `SubscriptionsTable`, topic ARN in template)
- Verify query handlers read/write consistent observation shape (coordinates with Xiaoyao’s endpoint code)
- **Popular species word cloud**: `GET /tags/popular` (`services/shared/search.py`, `services/api/app.py`) + `TagWordCloud` on Dashboard Search tab (`web/src/components/TagWordCloud.tsx`)

#### Operations, review & debug

- Deploy/harden: `./infra/aws/deploy-api.sh`, `./infra/aws/deploy-frontend.sh`, GCP tagger when needed
- **Code review** for all areas (web UI, tagger inference, API/workers, benchmark, infra)
- Architecture accuracy: `infra/README.md`, `docs/architecture/`, API contract checklist (below)
- Demo rehearsal checklist; individual report technical sections peer-review

**Primary paths:** `services/shared/`, `services/api/app.py` (auth + upload contract), `web/src/auth/`, `infra/aws/`, `infra/gcp/setup-aws-wif-iam.sh`, `docs/`

---

### Andrea — Cognito provisioning, UI design & team report (20%)

#### Cognito (configuration only — runtime auth wiring is Eric)

- User pool / app client aligned with stack parameters (`CognitoUserPoolId`, `CognitoAppClientId` in `infra/aws/template.yaml`)
- Hosted UI or custom pages **visual design**; attribute mapping (e.g. `email`, `name`) documented for markers
- Hand off client IDs and test accounts to Eric for SAM + frontend env

#### User interface (spec §3 — design & implementation)

- **UI/UX design**: information architecture, upload/results/search/admin flows, status states (`processing` / `ready` / `failed`), responsive layout
- Implement React pages/components under `web/` (Dashboard, upload, results grid, search, subscriptions UI) using design system in `web/src/styles.css`
- **Search word cloud UI**: `TagWordCloud.tsx` — chip layout, rank-based sizing, click-to-search wiring in `DashboardPage.tsx`
- User-facing copy (e.g. video trim hint, error messages) — Eric reviews API/error alignment

#### Reports & demo materials

- **Team report (lead author, ≤1000 words)**: official AWS+GCP architecture diagram, contribution table, simple user guide, private repo link
- Demo script draft in `docs/demo/` (Eric validates technical steps)

**Primary paths:** `web/src/pages/`, `web/src/components/`, `docs/reports/`, `docs/demo/`

---

### Jiawen — Models, video pipeline & object storage layout (20%)

#### Model as external artifact (spec §2.4, no code change to swap weights)

- GCS bucket + upload `mdv5a.pt` / `model.pt` (`services/tagger/setup-models.sh`, `infra/gcp/ansible/roles/gcs_models/`)
- Cloud Run deploy with GCS volume mount at `/models` (`infra/gcp/ansible/roles/cloud_run_tagger/`)

#### Inference (GCP — spec §2.4 video)

- Image path: MegaDetector + species classifier (`services/tagger/inference.py`)
- **Video ~1 FPS**: `step ≈ fps`, cap `MAX_VIDEO_FRAMES` / `MAX_VIDEO_SECONDS`, per-frame classify, **top-2 vote** aggregation
- Cloud Run service `/predict`, health, CPU/memory, cold-start notes (`services/tagger/app.py`, `infra/gcp/README.md`)

#### Storage conventions (coordinate with Eric & Xiaoyao)

- Document checksum-based keys: `incoming/{checksum}.*`, `originals/{checksum}.*`, `thumbnails/{checksum}.jpg`
- **Primary paths:** `services/tagger/`, `infra/gcp/ansible/`, `infra/gcp/README.md`

---

### Xiaoyao — REST API, serverless workers & benchmark (20%)

#### REST API handlers (spec §2.5 — implementation; schema/SNS owned by Eric)

- `POST /files/upload` — multipart, async `202` + `processing` when pipeline enabled
- Search: tag counts **AND**, species-only, thumbnail → full image URL, query-by-uploaded-file (**no DB persist** for query file)
- Admin: bulk add/remove tags, delete by URLs (S3 + DB)
- Request/response models, error shapes (`services/api/app.py`, `services/api/handler.py`)

#### AWS serverless workers (spec §2.1–2.3)

- **ThumbnailFunction**: S3 `incoming/` → copy to `originals/`, generate image thumbnail (`services/workers/thumbnail_handler.py`, `services/shared/storage.py`)
- **TaggerFunction**: read `originals/`, call `infer_tags` → update observation `ready` / `failed` (`services/workers/tagger_handler.py`, `services/shared/pipeline.py`)
- SAM Lambda resources, IAM policies, timeouts (`infra/aws/template.yaml` — Eric reviews cross-cloud env vars)

#### Benchmark & test evidence

- Load/latency or browser e2e scenarios under `benchmark/` (results CSV, short summary for team report)
- Unit tests for owned modules where applicable (`services/tests/`)

**Primary paths:** `services/api/`, `services/workers/`, `benchmark/`, `infra/aws/template.yaml` (Lambda sections)

---

### Spec → owner matrix (quick reference)


| Assignment element                            | Build                                      | Review / integrate |
| --------------------------------------------- | ------------------------------------------ | ------------------ |
| Cognito pool/client setup                     | Andrea                                     | Eric               |
| Frontend JWT + protected routes               | **Eric**                                   | Andrea (UX)        |
| UI pages & visual design                      | Andrea                                     | Eric               |
| Upload + S3 async pipeline                    | Xiaoyao (workers) + Eric (events/dedup)    | Eric               |
| Thumbnails (images)                           | Xiaoyao                                    | Eric               |
| Image/video auto-tag (ML)                     | Jiawen (Cloud Run) + Xiaoyao (Lambda call) | Eric               |
| DynamoDB observations + checksum index        | **Eric**                                   | Xiaoyao            |
| All query/admin/delete APIs                   | Xiaoyao                                    | Eric               |
| Popular tags word cloud (`GET /tags/popular`) | **Eric**                                   | Andrea (UI)        |
| SNS tag notifications + subscriptions         | **Eric**                                   | Xiaoyao            |
| AWS↔GCP WIF + Cloud Run auth                  | **Eric**                                   | Jiawen             |
| Benchmark / performance evidence              | Xiaoyao                                    | Eric               |
| Team report + architecture diagram            | Andrea                                     | Eric               |
| Individual reports                            | Each member                                | —                  |


## Milestones (practical timeline)

- **Week 10–11**: architecture decision + DB schema + auth flow + skeleton endpoints
- **Week 12**: ingestion + thumbnail + tagging pipeline working end-to-end on images
- **Week 13**: video handling + all query endpoints + notifications + UI coverage
- **Week 14**: hardening, demo rehearsal, report writing, final testing

## API contract checklist (what to document)

- Auth method: where the JWT goes (e.g. `Authorization: Bearer <token>`)
- Endpoint list + example request/response JSON
  - Core search/admin endpoints: see `aussie_ecolens/services/README.md`
  - `**GET /tags/popular?limit=15`** — popular species for word cloud; JWT required; returns `{ "tags": [{ "tag", "count" }] }`
- Error formats + status codes
- Storage URL format (original vs thumbnail)
- Frontend API usage (including `getPopularTags`): `aussie_ecolens/web/README.md`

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

