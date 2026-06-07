from typing import Literal

from pydantic import BaseModel, Field, field_validator


class TagCountsModel(BaseModel):
    tags: dict[str, int] = Field(default_factory=dict)

    @field_validator("tags")
    @classmethod
    def validate_counts(cls, value: dict[str, int]) -> dict[str, int]:
        if not value:
            raise ValueError("At least one tag is required.")
        cleaned: dict[str, int] = {}
        for species, count in value.items():
            if not species.strip():
                raise ValueError("Tag names cannot be empty.")
            if count < 1:
                raise ValueError("Tag counts must be positive.")
            cleaned[species.strip()] = int(count)
        return cleaned


class SpeciesSearchModel(BaseModel):
    species: list[str]

    @field_validator("species")
    @classmethod
    def validate_species(cls, value: list[str]) -> list[str]:
        cleaned = [item.strip() for item in value if item.strip()]
        if not cleaned:
            raise ValueError("At least one species is required.")
        return cleaned


class BulkTagUpdateModel(BaseModel):
    urls: list[str]
    tags: list[str]
    operation: Literal[0, 1]

    @field_validator("urls", "tags")
    @classmethod
    def validate_non_empty(cls, value: list[str]) -> list[str]:
        cleaned = [item.strip() for item in value if item.strip()]
        if not cleaned:
            raise ValueError("URLs and tags cannot be empty.")
        return cleaned


class DeleteFilesModel(BaseModel):
    urls: list[str]

    @field_validator("urls")
    @classmethod
    def validate_urls(cls, value: list[str]) -> list[str]:
        cleaned = [item.strip() for item in value if item.strip()]
        if not cleaned:
            raise ValueError("At least one URL is required.")
        return cleaned


class NotificationSubscribeModel(BaseModel):
    email: str
    tags: list[str]

    @field_validator("tags")
    @classmethod
    def validate_tags(cls, value: list[str]) -> list[str]:
        cleaned = [item.strip() for item in value if item.strip()]
        if not cleaned:
            raise ValueError("At least one tag is required.")
        return cleaned


class ApiMessageModel(BaseModel):
    message: str


class LookupResponseModel(BaseModel):
    originalUrl: str


class PopularTagModel(BaseModel):
    tag: str
    count: int


class PopularTagsResponseModel(BaseModel):
    tags: list[PopularTagModel]
