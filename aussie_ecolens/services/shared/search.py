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
