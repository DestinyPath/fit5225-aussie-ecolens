from __future__ import annotations

import hashlib
import mimetypes
from typing import Any

import httpx

from shared.config import get_settings
from shared.models import TagCounts


MOCK_SPECIES = ("koala", "wombat", "kangaroo", "dingo", "magpie", "echidna")


def _mock_tags(file_name: str, content_type: str) -> TagCounts:
    seed = hashlib.sha256(f"{file_name}:{content_type}".encode("utf-8")).hexdigest()
    primary = MOCK_SPECIES[int(seed[:2], 16) % len(MOCK_SPECIES)]
    secondary = MOCK_SPECIES[int(seed[2:4], 16) % len(MOCK_SPECIES)]
    counts = {primary: 1 + int(seed[4:6], 16) % 3}
    if secondary != primary:
        counts[secondary] = 1 + int(seed[6:8], 16) % 2
    return counts


async def infer_tags(file_name: str, content: bytes, content_type: str | None = None) -> TagCounts:
    resolved_type = content_type or mimetypes.guess_type(file_name)[0] or "application/octet-stream"
    settings = get_settings()

    if not settings.tagger_url:
        return _mock_tags(file_name, resolved_type)

    async with httpx.AsyncClient(timeout=settings.tagger_timeout_seconds) as client:
        response = await client.post(
            f"{settings.tagger_url}/predict",
            files={"file": (file_name, content, resolved_type)},
        )
        response.raise_for_status()
        payload: dict[str, Any] = response.json()

    tags = payload.get("tags") or payload.get("predictions") or payload
    if not isinstance(tags, dict):
        raise ValueError("Tagger response must include a tags object.")

    return {str(species): int(count) for species, count in tags.items() if int(count) > 0}
