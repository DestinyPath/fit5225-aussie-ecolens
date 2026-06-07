from shared.models import Observation
from shared.search import aggregate_tag_totals, filter_by_species, filter_by_tag_counts, top_tags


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


def test_top_tags_ranks_by_total_count_and_limits():
    data = [
        _observation({"Perameles_nasuta": 2}),
        _observation({"koala": 1, "Perameles_nasuta": 1}),
        _observation({"wombat": 5}),
        Observation(
            id="2",
            file_name="pending.jpg",
            file_type="image",
            original_url="https://example.com/pending.jpg",
            tags={"dingo": 9},
            checksum="pending",
            status="processing",
        ),
    ]
    assert aggregate_tag_totals(data) == {
        "Perameles_nasuta": 3,
        "koala": 1,
        "wombat": 5,
    }
    ranked = top_tags(data, limit=2)
    assert ranked == [("wombat", 5), ("Perameles_nasuta", 3)]
