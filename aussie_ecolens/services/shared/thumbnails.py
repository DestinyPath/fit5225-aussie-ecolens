from __future__ import annotations

from io import BytesIO

from PIL import Image

from shared.config import get_settings


def generate_thumbnail_bytes(content: bytes) -> bytes:
    """Resize (longest edge capped) and compress to JPEG."""
    settings = get_settings()
    max_edge = settings.thumbnail_max_edge
    quality = settings.thumbnail_jpeg_quality

    with Image.open(BytesIO(content)) as image:
        image = image.convert("RGB")
        image.thumbnail((max_edge, max_edge), Image.Resampling.LANCZOS)
        buffer = BytesIO()
        image.save(buffer, format="JPEG", quality=quality, optimize=True)
        return buffer.getvalue()
