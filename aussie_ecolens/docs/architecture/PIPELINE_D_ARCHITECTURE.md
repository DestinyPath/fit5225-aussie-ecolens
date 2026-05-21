# Upload pipeline — current vs D 方案（多 Lambda + S3 事件链）

本文说明 **dev 分支当前实现** 与作业推荐的 **D 方案**（S3 触发多条 Lambda 工作流）的差异，并给出基于现有代码结构的改造蓝图，便于团队报告与后续实现。

相关代码位置：

| 组件 | 路径 |
|------|------|
| 上传 API（当前同步编排） | `services/api/app.py` → `POST /uploads` |
| S3 / 缩略图 / checksum | `services/shared/storage.py`, `shared/thumbnails.py` |
| 打标客户端 | `services/shared/tagger.py` → GCP Cloud Run |
| 元数据 | `services/shared/dynamodb_repository.py` |
| SNS | `services/shared/notifications.py` |
| SAM 部署 | `infra/aws/template.yaml`, `deploy-api.sh` |
| 总架构 | `infra/README.md` |

---

## 1. 当前架构（已实现）

### 1.1 流程

用户经 CloudFront 打开前端 → Cognito 登录 → `POST /uploads`（文件在 HTTP body）→ **单个 `ApiFunction` Lambda** 在一次请求内顺序完成：

1. SHA-256 去重（DynamoDB `ChecksumIndex`）
2. 调用 GCP Cloud Run 打标（图像；视频在生产常跳过或 mock）
3. 上传 S3：`originals/{checksum}.ext`，图像另写 `thumbnails/{checksum}.jpg`
4. 写入 DynamoDB + 可选 SNS `publish`

```mermaid
sequenceDiagram
    participant UI as 前端
    participant APIGW as API Gateway
    participant API as ApiFunction Lambda
    participant CR as Cloud Run Tagger
    participant S3 as S3
    participant DDB as DynamoDB
    participant SNS as SNS

    UI->>APIGW: POST /uploads (multipart)
    APIGW->>API: 同步调用 ≤30s
    API->>API: checksum 去重
    API->>CR: POST /predict（可选）
    API->>S3: put originals + thumbnails
    API->>DDB: save observation
    API->>SNS: publish（新观测）
    API-->>UI: 完整结果（含 tags）
```

### 1.2 优点

- 实现简单，一条请求即可在 UI 看到最终 tags
- 查询 / 管理 / 订阅 API 均已就绪
- 多云清晰：AWS 入口 + 存储 + 元数据，GCP 推理

### 1.3 局限（为何考虑 D 方案）

| 问题 | 原因 |
|------|------|
| API Gateway **~30s** 超时 | 打标 + 上传同在一次 HTTP 请求内 |
| 视频易 503 / mock 标签 | 无法在 API Lambda 内长时间跑 Cloud Run 视频推理 |
| 作业表述「upload triggers workflow(s)」 | 当前是 **API 内同步编排**，不是 **S3 Event → Lambda 链** |
| 单函数承担过多职责 | 不利于按步骤扩缩容、重试、独立超时 |

### 1.4 当前 SAM 资源（`template.yaml`）

- `ApiFunction` — HTTP API + 全部 REST
- `ObservationsTable` / `SubscriptionsTable` — DynamoDB
- `NotificationsTopic` — SNS
- 媒体桶 **不在栈内创建**（参数 `MediaBucketName` 指向已有桶）

---

## 2. D 方案目标架构（推荐改造）

将上传后处理拆成 **3 个 Lambda**，用 **S3 对象事件** 串联（满足「多步 serverless workflow」）：

```mermaid
flowchart TB
    subgraph client [客户端]
        UI[React Dashboard]
    end

    subgraph aws_api [AWS API 层]
        APIGW[HTTP API]
        API[ApiFunction<br/>仅接入 + 校验 + 写 pending]
    end

    subgraph s3 [S3 媒体桶]
        IN[incoming/]
        OR[originals/]
        TH[thumbnails/]
    end

    subgraph workers [S3 触发的 Worker Lambda]
        L1[ThumbnailFunction<br/>incoming → originals + thumbnails]
        L2[TaggerFunction<br/>originals → 打标 + DDB + SNS]
    end

    subgraph data [数据与通知]
        DDB[(DynamoDB)]
        SNS[SNS Topic]
    end

    subgraph gcp [GCP]
        CR[Cloud Run Tagger]
    end

    UI -->|POST /uploads| APIGW --> API
    API -->|put 原始字节| IN
    API -->|save status=processing| DDB
    API -->|202 / 含 observationId| UI

    IN -->|ObjectCreated| L1
    L1 --> OR
    L1 --> TH
    L1 -->|delete| IN

    OR -->|ObjectCreated| L2
    L2 -->|HTTP predict| CR
    L2 -->|update tags, status=ready| DDB
    L2 --> SNS
```

### 2.1 各阶段职责

| 阶段 | Lambda | 触发 | 输入 | 输出 |
|------|--------|------|------|------|
| **接入** | `ApiFunction` | `POST /uploads` | 文件 + JWT | `incoming/{checksum}.ext`；DynamoDB 记录 `status: processing`；**快速返回**（可带空 tags） |
| **缩略图** | `ThumbnailFunction` | S3 `incoming/*` | 对象字节 + 元数据 | `originals/*`；图像另写 `thumbnails/*`；删除 `incoming` |
| **打标** | `TaggerFunction` | S3 `originals/*` | `originals` 对象 | 调 Cloud Run；更新 DynamoDB `tags` + `status: ready`；`sns.publish` |

视频：Thumbnail 阶段只写 `originals/`（无 thumbnail）；Tagger 阶段跑 1 fps 视频推理（**不受 API Gateway 30s 限制**，Lambda 可设 120s+）。

### 2.2 S3 前缀约定

| 前缀 | 用途 | 谁写入 | 谁读取 |
|------|------|--------|--------|
| `incoming/` | 上传暂存，触发缩略图 Lambda | ApiFunction | ThumbnailFunction |
| `originals/` | 正式原图/视频，触发打标 Lambda | ThumbnailFunction | TaggerFunction、前端 |
| `thumbnails/` | 图像缩略图（仅 image） | ThumbnailFunction | 前端、lookup API |

对象元数据建议（S3 User metadata，键名小写）：

- `observation-id` — DynamoDB 主键
- `file-name` — 原始文件名
- `content-type` — MIME

### 2.3 DynamoDB 观测记录扩展

在现有 `Observation` 上增加字段（改造时）：

| 字段 | 说明 |
|------|------|
| `status` | `processing` \| `ready` \| `failed` |
| `checksum` | 已有，去重 |
| `tags` | `processing` 时可为 `{}`，Tagger 完成后写入 |

前端：上传后若 `status === "processing"`，轮询 `GET /observations/{id}` 或刷新列表，直到 `ready`。

### 2.4 与现有模块的映射

不必拆成 README 里建议的多个独立仓库目录；在 **同一 `services/` 包** 内增加 worker 入口即可：

```text
services/
├── api/
│   ├── app.py              # 精简 /uploads：只 staging + pending
│   └── handler.py          # Mangum（不变）
├── workers/
│   ├── thumbnail_handler.py   # S3 event → shared.pipeline.run_thumbnail_stage
│   └── tagger_handler.py      # S3 event → shared.pipeline.run_tagger_stage
└── shared/
    ├── pipeline.py         # 两阶段共用逻辑（新建）
    ├── storage.py          # + incoming/original key 工具函数
    └── tagger.py           # TaggerFunction 上可开 TAGGER_VIDEO_SYNC_IN_LAMBDA=true
```

`deploy-api.sh` 继续 rsync `api/` + `shared/` + `workers/` → `.lambda-src/`。

---

## 3. 当前 vs D 对照

| 维度 | 当前（dev） | D 方案 |
|------|-------------|--------|
| Lambda 数量 | 1（ApiFunction） | 3（Api + Thumbnail + Tagger） |
| 触发方式 | HTTP 同步 | HTTP + S3 `ObjectCreated` × 2 |
| 返回时机 | 打标+存库完成后 | 写入 `incoming` + pending 后即可返回 |
| 视频真实打标 | 常 mock / 跳过 | TaggerFunction 异步，可开真推理 |
| 作业「workflow」 | 逻辑上有，形态为单函数内顺序 | 显式多函数 + 事件驱动 |
| 前端改动 | 无 | 处理中状态 + 轮询 |
| 部署复杂度 | 低 | 中（需配置桶通知，见下） |

---

## 4. AWS 部署要点（D 方案）

### 4.1 `template.yaml` 新增

- `ThumbnailFunction` / `TaggerFunction`：同 `CodeUri: .lambda-src/`，不同 `Handler`
- 环境变量与 `ApiFunction` 共享 S3、DynamoDB、SNS、`TAGGER_URL`
- **TaggerFunction** 建议：`TAGGER_VIDEO_SYNC_IN_LAMBDA=true`，`Timeout: 300`（按需）
- IAM：两 Worker 对媒体桶 `s3:GetObject` / `PutObject` / `DeleteObject`

### 4.2 已有媒体桶的 S3 事件

媒体桶由参数引用、**不在 SAM 栈内创建** 时，CloudFormation 无法直接用 `Events: S3` 绑定外部桶。可选：

1. **推荐**：`deploy-api.sh` 末尾执行 `configure-s3-pipeline.sh`  
   - `aws lambda add-permission`（允许 S3 调用两 Worker）  
   - `aws s3api put-bucket-notification-configuration`（`incoming/` → Thumbnail，`originals/` → Tagger）  
2. 或在控制台手动配置桶通知（易与脚本冲突，需团队统一）

注意：一个桶只有一份 notification 配置，合并时需保留已有规则。

### 4.3 本地开发

| 模式 | 行为 |
|------|------|
| `PIPELINE_ASYNC=false` 或无 S3 | `POST /uploads` 内联跑两阶段（等同当前行为） |
| `PIPELINE_ASYNC=true` + 配好 S3 | 与生产一致，经 `incoming/` 触发 |

`services/.env` 示例见 `.env.example`；生产环境变量由 SAM 注入，不读 `.env`。

---

## 5. 改造任务清单（实施顺序）

1. **模型** — `Observation.status`；`to_api()` 返回 `status`
2. **存储** — `upload_to_incoming()`、`copy_incoming_to_original()` 等（`shared/storage.py`）
3. **流水线** — `shared/pipeline.py`：`run_thumbnail_stage` / `run_tagger_stage`
4. **Workers** — `workers/thumbnail_handler.py`、`workers/tagger_handler.py`
5. **API** — 精简 `POST /uploads`；新增 `GET /observations/{id}`
6. **SAM** — 两 Worker + 输出 ARN
7. **脚本** — `infra/aws/configure-s3-pipeline.sh` 并在 `deploy-api.sh` 调用
8. **前端** — 上传后轮询、`ResultGrid` 显示「处理中」
9. **文档** — 更新 `infra/README.md` mermaid；团队报告架构图与 D 方案对齐

---

## 6. 答辩 / 报告可照读的摘要

> 我们采用 AWS 作为统一入口（Cognito、API Gateway、Lambda、S3、DynamoDB、SNS），GCP Cloud Run 负责物种识别。  
> **当前版本**在 Upload API Lambda 内同步完成去重、打标与入库；  
> **目标 D 方案**将处理拆为 S3 触发的缩略图 Lambda 与打标 Lambda，使上传请求快速返回，并支持异步视频推理与更符合 FIT5225 对 event-driven workflow 的要求。

---

## 7. 相关文档

- [infra/README.md](../../infra/README.md) — 多云总览  
- [infra/aws/BACKEND_DEPLOY.md](../../infra/aws/BACKEND_DEPLOY.md) — API 部署、SNS、视频 mock 说明  
- [Assignment2/README.md](../../../README.md) — 作业功能清单  
