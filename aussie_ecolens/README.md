# Aussie EcoLens

FIT5225 Assignment 2 project repository for a multi-cloud serverless wildlife observation platform.

## Project Structure

```text
aussie_ecolens/
├── web/          # Frontend UI
├── services/     # Backend Lambda / Cloud Functions
├── infra/        # AWS / GCP deployment configuration
├── docs/         # Reports, architecture diagrams, and demo materials
└── data/         # Test images and small sample request data
```

## Main Responsibilities

- `web/`: user interface for authentication, upload, search, tag editing, deletion, and viewing results.
- `services/`: serverless backend functions for ingestion, thumbnails, tagging, query APIs, and admin APIs.
- `infra/`: cloud resource definitions for AWS and the secondary cloud provider.
- `docs/`: architecture diagram, reports, API documentation, demo script, and AI usage notes.
- `data/`: small testing assets only. Do not commit large datasets or private files.

Keep cloud credentials, API keys, generated build output, and large model/data files out of git.
