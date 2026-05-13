# Services

Serverless backend functions for Aussie EcoLens.

Suggested modules:

- `ingestion/`: upload handling, checksum calculation, duplicate detection, and storage events.
- `thumbnailer/`: image thumbnail generation.
- `tagger/`: image tagging, video frame extraction, and model inference.
- `query-api/`: REST endpoints for tag search, species search, thumbnail lookup, and query-by-upload.
- `admin-api/`: bulk tag editing and file deletion.
- `shared/`: shared authentication, database, storage, model, and utility code.

Keep handlers small and put reusable logic in `shared/` when more than one function needs it.
