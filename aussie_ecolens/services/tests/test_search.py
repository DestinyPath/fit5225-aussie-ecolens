from shared.models import Observation
from shared.search import filter_by_species, filter_by_tag_counts


def _observation(tags: dict[str, int]) -> Observation:
    return Observation(
        id="1",
        file_name="sample.jpg",
        file_type="image",
        original_url="https://example.com/sample.jpg",
        thumbnail_url="https://example.com/sample-thumb.jpg",
        tags=tags,
        checksum="abc",
    )


def test_filter_by_tag_counts_requires_all_tags():
    data = [
        _observation({"koala": 3, "magpie": 1}),
        _observation({"koala": 1, "magpie": 1}),
    ]
    matches = filter_by_tag_counts(data, {"koala": 2, "magpie": 1})
    assert len(matches) == 1
    assert matches[0].tags["koala"] == 3


def test_filter_by_species_requires_each_species():
    data = [
        _observation({"koala": 1}),
        _observation({"wombat": 2}),
        _observation({"koala": 1, "wombat": 1}),
    ]
    matches = filter_by_species(data, ["koala", "wombat"])
    assert len(matches) == 1
    assert matches[0].tags["wombat"] == 1
