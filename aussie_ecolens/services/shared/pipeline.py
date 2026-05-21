from __future__ import annotations

import logging
import mimetypes
from pathlib import Path
from typing import Any, Iterable
from urllib.parse import unquote_plus

from shared.models import Observation
from shared.notifications import publish_species_alert
from shared.repository import get_repository
from shared.storage import (
    build_object_urls,
    checksum_from_object_key,
    copy_incoming_to_original,
    detect_file_type,
    media_url_for_key,
    metadata_file_name,
    metadata_value,
    read_s3_object,
)
from shared.tagger import infer_tags

logger = logging.getLogger(__name__)


def iter_s3_records(event: dict[str, Any]) -> Iterable[tuple[str, str]]:
    for record in event.get("Records", []):
        s3 = record.get("s3") or {}
        bucket = (s3.get("bucket") or {}).get("name")
        key = (s3.get("object") or {}).get("key")
        if bucket and key:
            yield str(bucket), str(key)


def _find_observation(observation_id: str | None, checksum: str | None) -> Observation | None:
    repository = get_repository()
    if observation_id:
        observation = repository.get_by_id(observation_id)
        if observation:
            return observation
    if checksum:
        return repository.get_by_checksum(checksum)
    return None


def run_thumbnail_stage(bucket: str, key: str) -> dict[str, Any]:
    media = copy_incoming_to_original(bucket, key)
    observation = _find_observation(media.observation_id, media.checksum)
    if observation:
        observation.file_type = media.file_type
        observation.original_url = media.original_url
        observation.thumbnail_url = media.thumbnail_url
        if observation.status != "ready":
            observation.status = "processing"
        get_repository().save(observation)

    return {
        "bucket": bucket,
        "key": unquote_plus(key),
        "observationId": media.observation_id,
        "status": "copied",
    }


async def run_tagger_stage(bucket: str, key: str) -> dict[str, Any]:
    decoded_key = unquote_plus(key)
    stored = read_s3_object(bucket, decoded_key)
    file_name = metadata_file_name(stored.metadata, Path(decoded_key).name)
    content_type = (
        metadata_value(stored.metadata, "content-type")
        or stored.content_type
        or mimetypes.guess_type(file_name)[0]
    )
    checksum = metadata_value(stored.metadata, "checksum") or checksum_from_object_key(decoded_key)
    observation_id = metadata_value(stored.metadata, "observation-id")
    file_type = metadata_value(stored.metadata, "file-type") or detect_file_type(
        file_name, content_type
    )
    observation = _find_observation(observation_id, checksum)

    if not observation:
        logger.warning("No observation found for S3 object %s/%s", bucket, decoded_key)
        return {
            "bucket": bucket,
            "key": decoded_key,
            "observationId": observation_id,
            "status": "missing-observation",
        }

    if observation.status == "ready" and observation.tags:
        return {
            "bucket": bucket,
            "key": decoded_key,
            "observationId": observation.id,
            "status": "already-ready",
        }

    try:
        tags = await infer_tags(file_name, stored.body, content_type)
    except Exception:
        observation.status = "failed"
        get_repository().save(observation)
        logger.exception("Tagger stage failed for observation %s", observation.id)
        raise

    original_url = media_url_for_key(decoded_key)
    _, thumbnail_url, resolved_type = build_object_urls(checksum, file_name, content_type)
    observation.file_type = file_type or resolved_type
    observation.original_url = original_url
    observation.thumbnail_url = thumbnail_url if observation.file_type == "image" else None
    observation.tags = tags
    observation.status = "ready"
    saved = get_repository().save(observation)
    publish_species_alert("New observation uploaded", saved)

    return {
        "bucket": bucket,
        "key": decoded_key,
        "observationId": observation.id,
        "status": "ready",
        "tags": tags,
    }
