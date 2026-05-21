from __future__ import annotations

from dataclasses import dataclass
import hashlib
import mimetypes
from pathlib import Path
from urllib.parse import quote, unquote, unquote_plus

from shared.config import get_settings
from shared.thumbnails import generate_thumbnail_bytes

_IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".gif", ".webp", ".bmp", ".heic"}
_VIDEO_EXTENSIONS = {".mp4", ".mov", ".webm", ".avi", ".mkv", ".m4v"}


@dataclass(frozen=True)
class StoredObject:
    key: str
    body: bytes
    content_type: str | None
    metadata: dict[str, str]


@dataclass(frozen=True)
class PipelineObject:
    observation_id: str | None
    file_name: str
    content_type: str | None
    checksum: str
    file_type: str
    original_url: str
    thumbnail_url: str | None


def sha256_checksum(content: bytes) -> str:
    return hashlib.sha256(content).hexdigest()


def detect_file_type(file_name: str, content_type: str | None) -> str:
    resolved = content_type or mimetypes.guess_type(file_name)[0] or ""
    if resolved.startswith("video/"):
        return "video"
    suffix = Path(file_name).suffix.lower()
    if suffix in _VIDEO_EXTENSIONS:
        return "video"
    return "image"


def object_extension(file_name: str, content_type: str | None, file_type: str) -> str:
    suffix = Path(file_name).suffix.lower()
    if file_type == "video":
        if suffix in _VIDEO_EXTENSIONS:
            return suffix
        guessed = mimetypes.guess_extension(content_type or "") or ""
        return guessed if guessed in _VIDEO_EXTENSIONS else ".mp4"
    if suffix in _IMAGE_EXTENSIONS:
        return ".jpg" if suffix == ".jpeg" else suffix
    guessed = mimetypes.guess_extension(content_type or "") or ""
    if guessed in {".jpeg", ".jpe"}:
        return ".jpg"
    return guessed if guessed in _IMAGE_EXTENSIONS else ".jpg"


def _clean_prefix(prefix: str) -> str:
    return prefix.strip("/")


def _build_key(prefix: str, object_id: str) -> str:
    cleaned = _clean_prefix(prefix)
    return f"{cleaned}/{object_id}" if cleaned else object_id


def build_object_keys(
    checksum: str,
    file_name: str,
    content_type: str | None,
) -> tuple[str, str, str | None, str]:
    """Return (incoming_key, original_key, thumbnail_key, file_type)."""
    settings = get_settings()
    file_type = detect_file_type(file_name, content_type)
    ext = object_extension(file_name, content_type, file_type)
    object_id = f"{checksum}{ext}"

    incoming_key = _build_key(settings.s3_incoming_prefix, object_id)
    original_key = _build_key(settings.s3_original_prefix, object_id)
    thumbnail_key = (
        _build_key(settings.s3_thumbnail_prefix, f"{checksum}.jpg")
        if file_type == "image"
        else None
    )
    return incoming_key, original_key, thumbnail_key, file_type


def media_url_for_key(key: str) -> str:
    base = get_settings().s3_public_base_url or "https://example-bucket.s3.amazonaws.com"
    return f"{base}/{key.lstrip('/')}"


def build_object_urls(
    checksum: str,
    file_name: str,
    content_type: str | None,
) -> tuple[str, str | None, str]:
    """Return (original_url, thumbnail_url, file_type). Keys are checksum-based."""
    _, original_key, thumbnail_key, file_type = build_object_keys(
        checksum, file_name, content_type
    )
    original_url = media_url_for_key(original_key)
    thumbnail_url = media_url_for_key(thumbnail_key) if thumbnail_key else None
    return original_url, thumbnail_url, file_type


def key_from_media_url(url: str) -> str | None:
    settings = get_settings()
    if not settings.s3_public_base_url:
        return None
    if not url.startswith(f"{settings.s3_public_base_url}/"):
        return None
    return url.split(f"{settings.s3_public_base_url}/", 1)[-1]


def checksum_from_object_key(key: str) -> str:
    return Path(key).stem


def delete_objects_for_urls(urls: list[str]) -> None:
    settings = get_settings()
    if not settings.s3_bucket:
        return

    import boto3

    client = boto3.client("s3")
    for url in urls:
        key = key_from_media_url(url)
        if key:
            client.delete_object(Bucket=settings.s3_bucket, Key=key)


def _encode_metadata(value: str | None) -> str:
    return quote(value or "", safe="")


def _decode_metadata(value: str | None) -> str:
    return unquote(value or "")


def upload_metadata(
    *,
    observation_id: str | None,
    file_name: str,
    content_type: str | None,
    checksum: str,
    file_type: str,
) -> dict[str, str]:
    metadata = {
        "file-name": _encode_metadata(file_name),
        "content-type": content_type or "application/octet-stream",
        "checksum": checksum,
        "file-type": file_type,
    }
    if observation_id:
        metadata["observation-id"] = observation_id
    return metadata


def _metadata_get(metadata: dict[str, str], key: str) -> str | None:
    return metadata.get(key) or metadata.get(key.lower())


def metadata_value(metadata: dict[str, str], key: str) -> str | None:
    return _metadata_get(metadata, key)


def metadata_file_name(metadata: dict[str, str], fallback: str) -> str:
    return _decode_metadata(_metadata_get(metadata, "file-name")) or fallback


def _s3_client():
    import boto3

    return boto3.client("s3")


def read_s3_object(bucket: str, key: str) -> StoredObject:
    response = _s3_client().get_object(Bucket=bucket, Key=key)
    body = response["Body"].read()
    return StoredObject(
        key=key,
        body=body,
        content_type=response.get("ContentType"),
        metadata={str(k).lower(): str(v) for k, v in response.get("Metadata", {}).items()},
    )


def delete_s3_object(bucket: str, key: str) -> None:
    _s3_client().delete_object(Bucket=bucket, Key=key)


def _put_object(
    *,
    bucket: str,
    key: str,
    body: bytes,
    content_type: str | None,
    metadata: dict[str, str] | None = None,
) -> None:
    request = {
        "Bucket": bucket,
        "Key": key,
        "Body": body,
        "ContentType": content_type or "application/octet-stream",
    }
    if metadata:
        request["Metadata"] = metadata
    _s3_client().put_object(**request)


def upload_to_incoming(
    file_name: str,
    content: bytes,
    content_type: str | None,
    checksum: str,
    observation_id: str,
) -> tuple[str, str | None, str]:
    settings = get_settings()
    original_url, thumbnail_url, file_type = build_object_urls(checksum, file_name, content_type)
    if not settings.s3_bucket:
        return original_url, thumbnail_url, file_type

    incoming_key, _, _, _ = build_object_keys(checksum, file_name, content_type)
    _put_object(
        bucket=settings.s3_bucket,
        key=incoming_key,
        body=content,
        content_type=content_type,
        metadata=upload_metadata(
            observation_id=observation_id,
            file_name=file_name,
            content_type=content_type,
            checksum=checksum,
            file_type=file_type,
        ),
    )
    return original_url, thumbnail_url, file_type


def upload_original_and_thumbnail(
    file_name: str,
    content: bytes,
    content_type: str | None,
    checksum: str,
    *,
    observation_id: str | None = None,
) -> tuple[str, str | None, str]:
    settings = get_settings()
    original_url, thumbnail_url, file_type = build_object_urls(checksum, file_name, content_type)

    if settings.s3_bucket and settings.s3_public_base_url:
        _, original_key, thumbnail_key, _ = build_object_keys(checksum, file_name, content_type)
        metadata = upload_metadata(
            observation_id=observation_id,
            file_name=file_name,
            content_type=content_type,
            checksum=checksum,
            file_type=file_type,
        )
        thumbnail_body = generate_thumbnail_bytes(content) if thumbnail_key else None
        _put_object(
            bucket=settings.s3_bucket,
            key=original_key,
            body=content,
            content_type=content_type,
            metadata=metadata,
        )
        if thumbnail_key and thumbnail_body:
            _put_object(
                bucket=settings.s3_bucket,
                key=thumbnail_key,
                body=thumbnail_body,
                content_type="image/jpeg",
                metadata=metadata,
            )

    return original_url, thumbnail_url, file_type


def copy_incoming_to_original(bucket: str, key: str) -> PipelineObject:
    stored = read_s3_object(bucket, unquote_plus(key))
    file_name = metadata_file_name(stored.metadata, Path(stored.key).name)
    content_type = (
        _metadata_get(stored.metadata, "content-type")
        or stored.content_type
        or mimetypes.guess_type(file_name)[0]
    )
    checksum = _metadata_get(stored.metadata, "checksum") or checksum_from_object_key(stored.key)
    observation_id = _metadata_get(stored.metadata, "observation-id")
    original_url, thumbnail_url, file_type = upload_original_and_thumbnail(
        file_name,
        stored.body,
        content_type,
        checksum,
        observation_id=observation_id,
    )
    delete_s3_object(bucket, stored.key)
    return PipelineObject(
        observation_id=observation_id,
        file_name=file_name,
        content_type=content_type,
        checksum=checksum,
        file_type=file_type,
        original_url=original_url,
        thumbnail_url=thumbnail_url,
    )


async def upload_bytes(
    file_name: str,
    content: bytes,
    content_type: str | None,
    checksum: str,
) -> tuple[str, str | None, str]:
    return upload_original_and_thumbnail(file_name, content, content_type, checksum)
