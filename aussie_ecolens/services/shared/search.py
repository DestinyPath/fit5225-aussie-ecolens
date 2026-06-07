from __future__ import annotations

from shared.models import Observation, TagCounts


def matches_tag_counts(observation: Observation, required: TagCounts) -> bool:
    for species, minimum in required.items():
        if observation.tags.get(species, 0) < int(minimum):
            return False
    return True


def matches_species(observation: Observation, species_list: list[str]) -> bool:
    return all(observation.tags.get(species, 0) >= 1 for species in species_list)


def filter_by_tag_counts(observations: list[Observation], required: TagCounts) -> list[Observation]:
    return [item for item in observations if matches_tag_counts(item, required)]


def filter_by_species(observations: list[Observation], species_list: list[str]) -> list[Observation]:
    return [item for item in observations if matches_species(item, species_list)]


def aggregate_tag_totals(observations: list[Observation]) -> dict[str, int]:
    totals: dict[str, int] = {}
    for observation in observations:
        if observation.status not in {"", "ready"}:
            continue
        for species, count in observation.tags.items():
            if count > 0:
                totals[species] = totals.get(species, 0) + int(count)
    return totals


def top_tags(observations: list[Observation], limit: int = 8) -> list[tuple[str, int]]:
    totals = aggregate_tag_totals(observations)
    ranked = sorted(totals.items(), key=lambda item: (-item[1], item[0].lower()))
    return ranked[: max(1, min(limit, 20))]
