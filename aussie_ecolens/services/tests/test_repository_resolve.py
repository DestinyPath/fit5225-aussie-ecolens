from uuid import uuid4

from shared.models import Observation
from shared.repository import MemoryRepository


def test_resolve_by_checksum_in_url():
    checksum = "a" * 64
    repo = MemoryRepository()
    repo._observations.clear()
    repo._checksum_index.clear()
    repo._original_index.clear()
    repo._thumbnail_index.clear()

    observation = Observation(
        id=uuid4().hex,
        file_name="clip.mp4",
        file_type="video",
        original_url=f"https://bucket.s3.amazonaws.com/originals/{checksum}.mp4",
        tags={"koala": 2},
        checksum=checksum,
    )
    repo.save(observation)

    resolved = repo.resolve_by_file_url(
        f"https://bucket.s3.amazonaws.com/originals/{checksum}.mp4"
    )
    assert resolved is not None
    assert resolved.id == observation.id

    updated = repo.update_tags([f"  {observation.original_url}  "], ["wombat"], operation=1)
    assert updated == 1
    saved = repo.get_by_checksum(checksum)
    assert saved is not None
    assert saved.tags.get("wombat") == 1
