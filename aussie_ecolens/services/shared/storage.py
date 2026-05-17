from __future__ import annotations

import hashlib
import mimetypes
from uuid import uuid4

from shared.config import get_settings


def sha256_checksum(content: bytes) -> str:
    return hashlib.sha256(content).hexdigest()


def detect_file_type(file_name: str, content_type: str | None) -> str:
    resolved = content_type or mimetypes.guess_type(file_name)[0] or ""
    if resolved.startswith("video/"):
        return "video"
    return "image"


def build_object_urls(file_name: str, file_type: str) -> tuple[str, str | None]:
    settings = get_settings()
    object_id = f"{uuid4().hex}_{file_name}"
    base = settings.s3_public_base_url or "https://example-bucket.s3.amazonaws.com"
    original_prefix = settings.s3_original_prefix.strip("/")
    original_url = f"{base}/{original_prefix}/{object_id}"

    if file_type != "image":
        return original_url, None

    thumbnail_prefix = settings.s3_thumbnail_prefix.strip("/")
    thumbnail_url = f"{base}/{thumbnail_prefix}/{object_id}"
    return original_url, thumbnail_url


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


async def upload_bytes(file_name: str, content: bytes, content_type: str | None) -> tuple[str, str | None]:
    file_type = detect_file_type(file_name, content_type)
    original_url, thumbnail_url = build_object_urls(file_name, file_type)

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
            client.put_object(
                Bucket=settings.s3_bucket,
                Key=thumbnail_key,
                Body=content,
                ContentType=content_type or "application/octet-stream",
            )

    return original_url, thumbnail_url
