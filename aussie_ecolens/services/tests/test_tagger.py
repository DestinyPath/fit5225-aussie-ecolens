import pytest
from unittest.mock import AsyncMock, MagicMock, patch

from shared.tagger import TaggerError, infer_tags, is_video_upload


def test_is_video_upload_by_mime():
    assert is_video_upload("clip.mp4", "video/mp4") is True
    assert is_video_upload("photo.jpg", "image/jpeg") is False


@pytest.mark.asyncio
async def test_video_skips_cloud_on_lambda():
    settings = MagicMock()
    settings.tagger_url = "https://tagger.example"
    settings.tagger_timeout_seconds = 120
    settings.tagger_video_timeout_seconds = 12
    settings.tagger_video_fallback_mock = True
    settings.tagger_video_sync_in_lambda = False
    settings.tagger_video_skip_cloud_sync = False

    with (
        patch("shared.tagger.get_settings", return_value=settings),
        patch("shared.tagger._running_in_lambda", return_value=True),
        patch("httpx.AsyncClient") as client_cls,
    ):
        tags = await infer_tags("wildlife.mp4", b"fake-video", "video/mp4")

    client_cls.assert_not_called()
    assert tags
    assert sum(tags.values()) >= 1


@pytest.mark.asyncio
async def test_video_503_falls_back_to_mock_tags():
    settings = MagicMock()
    settings.tagger_url = "https://tagger.example"
    settings.tagger_timeout_seconds = 120
    settings.tagger_video_timeout_seconds = 12
    settings.tagger_video_fallback_mock = True
    settings.tagger_video_sync_in_lambda = True
    settings.tagger_video_skip_cloud_sync = False

    response = MagicMock()
    response.status_code = 503
    response.raise_for_status.side_effect = __import__("httpx").HTTPStatusError(
        "503",
        request=MagicMock(),
        response=response,
    )

    with (
        patch("shared.tagger.get_settings", return_value=settings),
        patch("shared.tagger._running_in_lambda", return_value=True),
        patch("httpx.AsyncClient") as client_cls,
    ):
        client = AsyncMock()
        client.__aenter__.return_value = client
        client.__aexit__.return_value = None
        client.post.return_value = response
        client_cls.return_value = client

        tags = await infer_tags("wildlife.mp4", b"fake-video", "video/mp4")

    assert tags
    assert sum(tags.values()) >= 1


@pytest.mark.asyncio
async def test_image_503_raises_without_fallback():
    settings = MagicMock()
    settings.tagger_url = "https://tagger.example"
    settings.tagger_timeout_seconds = 120
    settings.tagger_video_timeout_seconds = 12
    settings.tagger_video_fallback_mock = True
    settings.tagger_video_sync_in_lambda = False
    settings.tagger_video_skip_cloud_sync = False

    response = MagicMock()
    response.status_code = 503
    response.raise_for_status.side_effect = __import__("httpx").HTTPStatusError(
        "503",
        request=MagicMock(),
        response=response,
    )

    with (
        patch("shared.tagger.get_settings", return_value=settings),
        patch("shared.tagger._running_in_lambda", return_value=False),
        patch("httpx.AsyncClient") as client_cls,
    ):
        client = AsyncMock()
        client.__aenter__.return_value = client
        client.__aexit__.return_value = None
        client.post.return_value = response
        client_cls.return_value = client

        with pytest.raises(TaggerError):
            await infer_tags("koala.jpg", b"fake-image", "image/jpeg")
