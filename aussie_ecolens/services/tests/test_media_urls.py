from shared.media_urls import checksum_from_media_url, normalize_file_url


def test_checksum_from_original_url():
    url = (
        "https://media-bucket.s3.amazonaws.com/originals/"
        "00f627c8ebe6168ba49755da945be65be9c5581d75a6f8979ecadb5755014e0e.mp4"
    )
    assert (
        checksum_from_media_url(url)
        == "00f627c8ebe6168ba49755da945be65be9c5581d75a6f8979ecadb5755014e0e"
    )


def test_normalize_strips_whitespace():
    assert normalize_file_url("  https://example.com/a.jpg  ") == "https://example.com/a.jpg"
