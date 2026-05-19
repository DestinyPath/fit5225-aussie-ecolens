from shared.storage import build_object_urls, detect_file_type, sha256_checksum


def test_checksum_based_urls():
    content = b"same-bytes"
    checksum = sha256_checksum(content)
    original, thumb, file_type = build_object_urls(checksum, "koala.jpg", "image/jpeg")
    assert file_type == "image"
    assert f"/originals/{checksum}.jpg" in original
    assert thumb and f"/thumbnails/{checksum}.jpg" in thumb

    original2, thumb2, video_type = build_object_urls(checksum, "clip.mov", "video/quicktime")
    assert video_type == "video"
    assert f"/originals/{checksum}.mov" in original2
    assert thumb2 is None


def test_detect_video_by_extension():
    assert detect_file_type("recording.MP4", None) == "video"
