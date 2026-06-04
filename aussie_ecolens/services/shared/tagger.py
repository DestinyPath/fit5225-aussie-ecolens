from __future__ import annotations

import asyncio
import hashlib
import logging
import mimetypes
import os
import json
from pathlib import Path
from typing import Any

import httpx

from shared.config import get_settings
from shared.models import TagCounts


logger = logging.getLogger(__name__)

MOCK_SPECIES = ("koala", "wombat", "kangaroo", "dingo", "magpie", "echidna")
_VIDEO_EXTENSIONS = {".mp4", ".mov", ".webm", ".avi", ".mkv", ".m4v"}


class TaggerError(RuntimeError):
    pass


def _running_in_lambda() -> bool:
    return bool(os.getenv("AWS_LAMBDA_FUNCTION_NAME"))


def _mock_tags(file_name: str, content_type: str) -> TagCounts:
    seed = hashlib.sha256(f"{file_name}:{content_type}".encode("utf-8")).hexdigest()
    primary = MOCK_SPECIES[int(seed[:2], 16) % len(MOCK_SPECIES)]
    secondary = MOCK_SPECIES[int(seed[2:4], 16) % len(MOCK_SPECIES)]
    counts = {primary: 1 + int(seed[4:6], 16) % 3}
    if secondary != primary:
        counts[secondary] = 1 + int(seed[6:8], 16) % 2
    return counts


def mock_tags_for_upload(file_name: str, content_type: str | None = None) -> TagCounts:
    resolved = content_type or mimetypes.guess_type(file_name)[0] or "application/octet-stream"
    return _mock_tags(file_name, resolved)


def is_video_upload(file_name: str, content_type: str) -> bool:
    if content_type.startswith("video/"):
        return True
    suffix = Path(file_name).suffix.lower()
    if suffix in _VIDEO_EXTENSIONS:
        return True
    guessed, _ = mimetypes.guess_type(file_name)
    return bool(guessed and guessed.startswith("video/"))


def _video_should_skip_cloud_sync(settings: Any) -> bool:
    """Lambda + API Gateway (~30s) cannot reliably run Cloud Run video inference."""
    if settings.tagger_video_skip_cloud_sync:
        return True
    if _running_in_lambda() and not settings.tagger_video_sync_in_lambda:
        return True
    return False


def _gcp_wif_config() -> dict[str, Any] | None:
    raw = os.getenv("GCP_WIF_CONFIG_JSON", "").strip()
    if not raw:
        return None
    try:
        parsed = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise TaggerError(f"GCP_WIF_CONFIG_JSON is not valid JSON: {exc}") from exc
    if not isinstance(parsed, dict):
        raise TaggerError("GCP_WIF_CONFIG_JSON must be a JSON object.")
    return parsed


def _gcp_id_token_for_cloud_run(audience: str) -> str:
    """Mint a Google-signed ID token for Cloud Run (requires Workload Identity Federation)."""
    config = _gcp_wif_config()
    sa_email = os.getenv("GCP_INVOKER_SA_EMAIL", "").strip()
    if not config or not sa_email:
        raise TaggerError("GCP auth is not configured (missing GCP_WIF_CONFIG_JSON or GCP_INVOKER_SA_EMAIL).")

    try:
        from google.auth import impersonated_credentials
        from google.auth.transport.requests import Request
    except Exception as exc:  # pragma: no cover
        raise TaggerError("Missing google-auth dependency for Cloud Run auth.") from exc

    subject_token_type = str(config.get("subject_token_type") or "")
    if subject_token_type == "urn:ietf:params:aws:token-type:aws4_request":
        from google.auth import aws as google_aws

        source = google_aws.Credentials.from_info(
            config,
            scopes=["https://www.googleapis.com/auth/cloud-platform"],
        )
    else:
        from google.auth import identity_pool

        source = identity_pool.Credentials.from_info(
            config,
            scopes=["https://www.googleapis.com/auth/cloud-platform"],
        )

    target = impersonated_credentials.Credentials(
        source_credentials=source,
        target_principal=sa_email,
        target_scopes=["https://www.googleapis.com/auth/cloud-platform"],
        lifetime=300,
    )
    request = Request()
    target.refresh(request)
    access_token = target.token
    if not access_token:
        raise TaggerError("Failed to acquire impersonated GCP access token.")

    resp = httpx.post(
        f"https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/{sa_email}:generateIdToken",
        headers={"Authorization": f"Bearer {access_token}"},
        json={"audience": audience.rstrip("/"), "includeEmail": True},
        timeout=10.0,
    )
    try:
        resp.raise_for_status()
    except httpx.HTTPError as exc:
        raise TaggerError(f"Failed to mint GCP ID token: {exc}") from exc
    data = resp.json()
    token = data.get("token")
    if not token:
        raise TaggerError("GCP ID token response missing token.")
    return str(token)


async def infer_tags(file_name: str, content: bytes, content_type: str | None = None) -> TagCounts:
    resolved_type = content_type or mimetypes.guess_type(file_name)[0] or "application/octet-stream"
    settings = get_settings()
    is_video = is_video_upload(file_name, resolved_type)

    if not settings.tagger_url:
        return _mock_tags(file_name, resolved_type)

    if is_video and _video_should_skip_cloud_sync(settings):
        logger.info(
            "Skipping Cloud Run video tagging (Lambda/time limit); using placeholder tags for %s",
            file_name,
        )
        return _mock_tags(file_name, resolved_type)

    # Images: normal timeout/retries. Videos: one short attempt so API Gateway stays under ~30s.
    timeout_seconds = (
        settings.tagger_video_timeout_seconds if is_video else settings.tagger_timeout_seconds
    )
    max_attempts = 1 if is_video else 3
    retry_sleep = 0 if is_video else 8

    payload: dict[str, Any] | None = None
    last_error: Exception | None = None
    timeout = httpx.Timeout(timeout_seconds, connect=10.0)
    async with httpx.AsyncClient(timeout=timeout) as client:
        for attempt in range(max_attempts):
            try:
                headers: dict[str, str] = {}
                if os.getenv("TAGGER_REQUIRE_AUTH", "").lower() in {"1", "true", "yes"}:
                    headers["Authorization"] = f"Bearer {_gcp_id_token_for_cloud_run(settings.tagger_url)}"
                response = await client.post(
                    f"{settings.tagger_url}/predict",
                    files={"file": (file_name, content, resolved_type)},
                    headers=headers or None,
                )
                response.raise_for_status()
                payload = response.json()
                break
            except httpx.HTTPStatusError as exc:
                last_error = exc
                status = exc.response.status_code
                if (
                    is_video
                    and settings.tagger_video_fallback_mock
                    and (status >= 500 or status == 429)
                ):
                    logger.warning("Video tagger HTTP %s; using placeholder tags", status)
                    return _mock_tags(file_name, resolved_type)
                retryable = status in {503, 502, 504}
                if retryable and attempt < max_attempts - 1:
                    await asyncio.sleep(retry_sleep * (attempt + 1))
                    continue
                if is_video and settings.tagger_video_fallback_mock:
                    logger.warning("Video tagger HTTP %s; using placeholder tags", status)
                    return _mock_tags(file_name, resolved_type)
                if status == 503:
                    raise TaggerError(
                        "Tagger is busy or cold-starting (503). Wait 30s and try again."
                    ) from exc
                raise TaggerError(f"Tagger request failed: {exc}") from exc
            except httpx.TimeoutException as exc:
                last_error = exc
                if is_video and settings.tagger_video_fallback_mock:
                    logger.warning(
                        "Video tagger timed out after %ds; using placeholder tags", timeout_seconds
                    )
                    return _mock_tags(file_name, resolved_type)
                if attempt < max_attempts - 1:
                    await asyncio.sleep(retry_sleep * (attempt + 1))
                    continue
                raise TaggerError(
                    f"Tagger timed out after {timeout_seconds}s. Try a shorter video clip."
                ) from exc
            except httpx.HTTPError as exc:
                if is_video and settings.tagger_video_fallback_mock:
                    logger.warning("Video tagger request failed; using placeholder tags: %s", exc)
                    return _mock_tags(file_name, resolved_type)
                raise TaggerError(f"Tagger request failed: {exc}") from exc

    if payload is None:
        if is_video and settings.tagger_video_fallback_mock:
            logger.warning("Video tagger failed; using placeholder tags: %s", last_error)
            return _mock_tags(file_name, resolved_type)
        raise TaggerError(f"Tagger request failed: {last_error}")

    tags = payload.get("tags") or payload.get("predictions") or payload
    if not isinstance(tags, dict):
        if is_video and settings.tagger_video_fallback_mock:
            return _mock_tags(file_name, resolved_type)
        raise TaggerError("Tagger response must include a tags object.")

    parsed = {str(species): int(count) for species, count in tags.items() if int(count) > 0}
    if is_video and not parsed and settings.tagger_video_fallback_mock:
        return _mock_tags(file_name, resolved_type)
    return parsed
