from __future__ import annotations

from uuid import uuid4

from fastapi import Depends, FastAPI, File, HTTPException, Query, Response, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.requests import Request

from api.schemas import (
    ApiMessageModel,
    BulkTagUpdateModel,
    DeleteFilesModel,
    LookupResponseModel,
    NotificationSubscribeModel,
    PopularTagModel,
    PopularTagsResponseModel,
    SpeciesSearchModel,
    TagCountsModel,
)
from shared.auth import auth_dependency, require_auth
from shared.config import get_settings
from shared.models import NotificationSubscription, Observation
from shared.repository import get_repository
from shared.search import filter_by_species, filter_by_tag_counts, top_tags
from shared.storage import (
    build_object_urls,
    delete_objects_for_urls,
    detect_file_type,
    sha256_checksum,
    upload_bytes,
    upload_to_incoming,
)
from shared.notifications import publish_species_alert, publish_tags_updated
from shared.tagger import TaggerError, infer_tags, mock_tags_for_upload

app = FastAPI(title="Aussie EcoLens API", version="0.1.0")

def _cors_origins() -> list[str]:
    origins = ["http://localhost:5173"]
    frontend = get_settings().frontend_origin
    if frontend and frontend not in origins:
        origins.append(frontend)
    return origins


app.add_middleware(
    CORSMiddleware,
    allow_origins=_cors_origins(),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(HTTPException)
async def http_exception_handler(_: Request, exc: HTTPException):
    detail = exc.detail
    if isinstance(detail, dict) and "message" in detail:
        message = detail["message"]
    elif isinstance(detail, str):
        message = detail
    else:
        message = "Request failed."
    return JSONResponse(status_code=exc.status_code, content={"message": message})


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(_: Request, exc: RequestValidationError):
    errors = exc.errors()
    message = errors[0]["msg"] if errors else "Invalid request."
    return JSONResponse(status_code=400, content={"message": message})


@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/uploads")
async def upload_files(
    response: Response,
    files: list[UploadFile] = File(...),
    _claims: dict = auth_dependency,
):
    if not files:
        raise HTTPException(status_code=400, detail={"message": "Please upload at least one file."})

    repository = get_repository()
    settings = get_settings()
    use_async_pipeline = bool(
        settings.pipeline_async and settings.s3_bucket and settings.s3_public_base_url
    )
    results: list[dict] = []

    for upload in files:
        content = await upload.read()
        if not content:
            raise HTTPException(status_code=400, detail={"message": f"File {upload.filename} is empty."})

        checksum = sha256_checksum(content)
        existing = repository.get_by_checksum(checksum)
        if existing and existing.status != "failed":
            results.append(existing.to_api())
            continue

        file_name = upload.filename or "upload.bin"
        content_type = upload.content_type
        file_type = detect_file_type(file_name, content_type)
        observation_id = existing.id if existing else uuid4().hex

        if use_async_pipeline:
            original_url, thumbnail_url, file_type = build_object_urls(
                checksum, file_name, content_type
            )
            observation = Observation(
                id=observation_id,
                file_name=file_name,
                file_type=file_type,
                original_url=original_url,
                thumbnail_url=thumbnail_url,
                tags={},
                checksum=checksum,
                status="processing",
            )
            saved = repository.save(observation)
            try:
                upload_to_incoming(file_name, content, content_type, checksum, observation_id)
            except Exception as exc:
                saved.status = "failed"
                repository.save(saved)
                raise HTTPException(
                    status_code=500,
                    detail={"message": f"Failed to stage upload for processing: {exc}"},
                ) from exc

            response.status_code = 202
            results.append(saved.to_api())
            continue

        original_url: str | None = None
        thumbnail_url: str | None = None
        try:
            if file_type == "video":
                original_url, thumbnail_url, file_type = await upload_bytes(
                    file_name,
                    content,
                    content_type,
                    checksum,
                )
                try:
                    tags = await infer_tags(file_name, content, content_type)
                except TaggerError:
                    tags = mock_tags_for_upload(file_name, content_type)
            else:
                try:
                    tags = await infer_tags(file_name, content, content_type)
                except TaggerError as exc:
                    raise HTTPException(status_code=503, detail={"message": str(exc)}) from exc
                original_url, thumbnail_url, file_type = await upload_bytes(
                    file_name,
                    content,
                    content_type,
                    checksum,
                )
            observation = Observation(
                id=observation_id,
                file_name=file_name,
                file_type=file_type,
                original_url=original_url,
                thumbnail_url=thumbnail_url,
                tags=tags,
                checksum=checksum,
                status="ready",
            )
            saved = repository.save(observation)
            publish_species_alert("New observation uploaded", saved)
        except Exception:
            if original_url:
                delete_urls = [original_url]
                if thumbnail_url:
                    delete_urls.append(thumbnail_url)
                delete_objects_for_urls(delete_urls)
            raise

        results.append(saved.to_api())

    return results


@app.get("/observations/{observation_id}")
async def get_observation(observation_id: str, _claims: dict = auth_dependency):
    observation = get_repository().get_by_id(observation_id)
    if not observation:
        raise HTTPException(status_code=404, detail={"message": "Observation not found."})
    return observation.to_api()


@app.get("/tags/popular")
async def popular_tags(
    limit: int = Query(default=15, ge=1, le=20),
    _claims: dict = auth_dependency,
):
    repository = get_repository()
    ranked = top_tags(repository.list_all(), limit=limit)
    return PopularTagsResponseModel(
        tags=[PopularTagModel(tag=tag, count=count) for tag, count in ranked]
    )


@app.post("/search/tags")
async def search_by_tags(payload: TagCountsModel, _claims: dict = auth_dependency):
    repository = get_repository()
    matches = filter_by_tag_counts(repository.list_all(), payload.tags)
    return [item.to_api() for item in matches]


@app.post("/search/species")
async def search_by_species(payload: SpeciesSearchModel, _claims: dict = auth_dependency):
    repository = get_repository()
    matches = filter_by_species(repository.list_all(), payload.species)
    return [item.to_api() for item in matches]


@app.get("/lookup/full-image")
async def lookup_full_image(
    thumbnailUrl: str = Query(min_length=1),
    _claims: dict = auth_dependency,
):
    repository = get_repository()
    observation = repository.get_by_thumbnail_url(thumbnailUrl)
    if not observation:
        raise HTTPException(status_code=404, detail={"message": "Thumbnail URL not found."})
    return LookupResponseModel(originalUrl=observation.original_url)


@app.post("/search/file")
async def search_by_uploaded_file(
    file: UploadFile = File(...),
    _claims: dict = auth_dependency,
):
    content = await file.read()
    if not content:
        raise HTTPException(status_code=400, detail={"message": "Query file is empty."})

    tags = await infer_tags(file.filename or "query.bin", content, file.content_type)
    repository = get_repository()
    matches = filter_by_tag_counts(repository.list_all(), tags)
    return [item.to_api() for item in matches]


@app.post("/tags/bulk")
async def bulk_update_tags(payload: BulkTagUpdateModel, _claims: dict = auth_dependency):
    repository = get_repository()
    updated = repository.update_tags(payload.urls, payload.tags, payload.operation)
    if updated == 0:
        raise HTTPException(status_code=404, detail={"message": "No matching files were found."})
    for url in payload.urls:
        observation = repository.resolve_by_file_url(url)
        if observation:
            publish_tags_updated(observation, payload.tags)
    return ApiMessageModel(message=f"Updated tags on {updated} file(s).")


@app.post("/files/delete")
async def delete_files(payload: DeleteFilesModel, _claims: dict = auth_dependency):
    repository = get_repository()
    observations = [repository.get_by_original_url(url) for url in payload.urls]
    thumbnail_urls = [
        observation.thumbnail_url
        for observation in observations
        if observation and observation.thumbnail_url
    ]
    delete_urls = list(payload.urls) + [url for url in thumbnail_urls if url]

    try:
        delete_objects_for_urls(delete_urls)
    except Exception as exc:
        raise HTTPException(
            status_code=500,
            detail={"message": f"Failed to delete storage objects: {exc}"},
        ) from exc

    deleted = repository.delete_by_urls(payload.urls)
    if deleted == 0:
        raise HTTPException(status_code=404, detail={"message": "No matching files were found."})
    return ApiMessageModel(message=f"Deleted {deleted} file(s).")


@app.post("/notifications/subscribe")
async def subscribe_notifications(
    payload: NotificationSubscribeModel,
    _claims: dict = auth_dependency,
):
    repository = get_repository()
    subscription = NotificationSubscription(email=payload.email, tags=payload.tags)
    repository.add_subscription(subscription)

    settings = get_settings()
    if settings.sns_topic_arn:
        message = (
            "Subscription saved. Check your inbox for an AWS SNS confirmation email "
            f"and confirm to receive alerts for: {', '.join(payload.tags)}."
        )
    else:
        message = "Subscription saved (SNS_TOPIC_ARN not configured — alerts disabled)."

    return ApiMessageModel(message=message)
