from io import BytesIO

from PIL import Image

from shared.thumbnails import generate_thumbnail_bytes


def _jpeg_bytes(width: int, height: int) -> bytes:
    image = Image.new("RGB", (width, height), color=(120, 80, 40))
    buffer = BytesIO()
    image.save(buffer, format="JPEG")
    return buffer.getvalue()


def test_thumbnail_smaller_than_original():
    original = _jpeg_bytes(1600, 900)
    thumb = generate_thumbnail_bytes(original)
    assert len(thumb) < len(original)
    with Image.open(BytesIO(thumb)) as image:
        assert image.format == "JPEG"
        assert max(image.size) <= 400


def test_thumbnail_preserves_small_images():
    original = _jpeg_bytes(200, 150)
    thumb = generate_thumbnail_bytes(original)
    with Image.open(BytesIO(thumb)) as image:
        assert image.size == (200, 150)
