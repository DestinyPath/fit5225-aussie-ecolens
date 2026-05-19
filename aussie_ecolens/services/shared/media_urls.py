from __future__ import annotations

from pathlib import Path
from urllib.parse import unquote, urlparse


def normalize_file_url(url: str) -> str:
    return url.strip()


def checksum_from_media_url(url: str) -> str | None:
    """Extract checksum from S3 keys like originals/{checksum}.mp4 or thumbnails/{checksum}.jpg."""
    path = unquote(urlparse(normalize_file_url(url)).path)
    stem = Path(path).stem
    if len(stem) == 64 and all(ch in "0123456789abcdef" for ch in stem.lower()):
        return stem.lower()
    return None
