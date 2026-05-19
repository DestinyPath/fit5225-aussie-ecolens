from __future__ import annotations

import hashlib
import mimetypes
from pathlib import Path

from shared.config import get_settings
from shared.thumbnails import generate_thumbnail_bytes

_IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".gif", ".webp", ".bmp", ".heic"}
_VIDEO_EXTENSIONS = {".mp4", ".mov", ".webm", ".avi", ".mkv", ".m4v"}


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


def build_object_urls(
    checksum: str,
    file_name: str,
    content_type: str | None,
) -> tuple[str, str | None, str]:
    """Return (original_url, thumbnail_url, file_type). Keys are checksum-based."""
    settings = get_settings()
    file_type = detect_file_type(file_name, content_type)
    ext = object_extension(file_name, content_type, file_type)
    object_id = f"{checksum}{ext}"

    base = settings.s3_public_base_url or "https://example-bucket.s3.amazonaws.com"
    original_prefix = settings.s3_original_prefix.strip("/")
    original_url = f"{base}/{original_prefix}/{object_id}"

    if file_type != "image":
        return original_url, None, file_type

    thumbnail_prefix = settings.s3_thumbnail_prefix.strip("/")
    thumbnail_url = f"{base}/{thumbnail_prefix}/{checksum}.jpg"
    return original_url, thumbnail_url, file_type


def delete_objects_for_urls(urls: list[str]) -> None:
    settings = get_settings()
    if not settings.s3_bucket:
        return

    import boto3

    client = boto3.client("s3")
    for url in urls:
        key = url.split(f"{settings.s3_public_base_url}/", 1)[-1] if settings.s3_public_base_url else None
        if key:
            client.delete_object(Bucket=settings.s3_bucket, Key=key)


async def upload_bytes(
    file_name: str,
    content: bytes,
    content_type: str | None,
    checksum: str,
) -> tuple[str, str | None, str]:
    original_url, thumbnail_url, file_type = build_object_urls(checksum, file_name, content_type)

    settings = get_settings()
    if settings.s3_bucket and settings.s3_public_base_url:
        import boto3

        client = boto3.client("s3")
        original_key = original_url.split(f"{settings.s3_public_base_url}/", 1)[-1]
        client.put_object(
            Bucket=settings.s3_bucket,
            Key=original_key,
            Body=content,
            ContentType=content_type or "application/octet-stream",
        )
        if thumbnail_url:
            thumbnail_key = thumbnail_url.split(f"{settings.s3_public_base_url}/", 1)[-1]
            thumbnail_body = generate_thumbnail_bytes(content)
            client.put_object(
                Bucket=settings.s3_bucket,
                Key=thumbnail_key,
                Body=thumbnail_body,
                ContentType="image/jpeg",
            )

    return original_url, thumbnail_url, file_type
