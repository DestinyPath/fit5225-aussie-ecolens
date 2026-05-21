from __future__ import annotations

from abc import ABC, abstractmethod
from datetime import datetime, timezone
from typing import Iterable
from uuid import uuid4

from shared.config import get_settings
from shared.media_urls import checksum_from_media_url, normalize_file_url
from shared.models import NotificationSubscription, Observation, TagCounts


class ObservationRepository(ABC):
    @abstractmethod
    def list_all(self) -> list[Observation]: ...

    @abstractmethod
    def get_by_id(self, observation_id: str) -> Observation | None: ...

    @abstractmethod
    def get_by_checksum(self, checksum: str) -> Observation | None: ...

    @abstractmethod
    def get_by_original_url(self, original_url: str) -> Observation | None: ...

    @abstractmethod
    def get_by_thumbnail_url(self, thumbnail_url: str) -> Observation | None: ...

    @abstractmethod
    def save(self, observation: Observation) -> Observation: ...

    def resolve_by_file_url(self, url: str) -> Observation | None:
        normalized = normalize_file_url(url)
        if not normalized:
            return None
        observation = self.get_by_original_url(normalized)
        if observation:
            return observation
        observation = self.get_by_thumbnail_url(normalized)
        if observation:
            return observation
        checksum = checksum_from_media_url(normalized)
        if checksum:
            return self.get_by_checksum(checksum)
        return None

    def update_tags(self, urls: Iterable[str], tags: list[str], operation: int) -> int:
        updated = 0
        for url in urls:
            observation = self.resolve_by_file_url(url)
            if not observation:
                continue
            next_tags: TagCounts = dict(observation.tags)
            for tag in tags:
                if operation == 1:
                    next_tags[tag] = next_tags.get(tag, 0) + 1
                else:
                    next_tags.pop(tag, None)
            observation.tags = {k: v for k, v in next_tags.items() if v > 0}
            self.save(observation)
            updated += 1
        return updated

    @abstractmethod
    def delete_by_urls(self, urls: Iterable[str]) -> int: ...

    @abstractmethod
    def add_subscription(self, subscription: NotificationSubscription) -> NotificationSubscription: ...


class MemoryRepository(ObservationRepository):
    def __init__(self) -> None:
        self._observations: dict[str, Observation] = {}
        self._checksum_index: dict[str, str] = {}
        self._original_index: dict[str, str] = {}
        self._thumbnail_index: dict[str, str] = {}
        self._subscriptions: list[NotificationSubscription] = []
        self._seed_demo_data()

    def _seed_demo_data(self) -> None:
        samples = [
            Observation(
                id=uuid4().hex,
                file_name="koala_trail.jpg",
                file_type="image",
                original_url="https://example-bucket.s3.amazonaws.com/originals/koala_trail.jpg",
                thumbnail_url="https://example-bucket.s3.amazonaws.com/thumbnails/koala_trail.jpg",
                tags={"koala": 2, "magpie": 1},
                checksum="demo-koala",
            ),
            Observation(
                id=uuid4().hex,
                file_name="wombat_night.mp4",
                file_type="video",
                original_url="https://example-bucket.s3.amazonaws.com/originals/wombat_night.mp4",
                tags={"wombat": 3},
                checksum="demo-wombat",
            ),
        ]
        for item in samples:
            self.save(item)

    def list_all(self) -> list[Observation]:
        return list(self._observations.values())

    def get_by_id(self, observation_id: str) -> Observation | None:
        return self._observations.get(observation_id)

    def get_by_checksum(self, checksum: str) -> Observation | None:
        observation_id = self._checksum_index.get(checksum)
        return self._observations.get(observation_id) if observation_id else None

    def get_by_original_url(self, original_url: str) -> Observation | None:
        observation_id = self._original_index.get(original_url)
        return self._observations.get(observation_id) if observation_id else None

    def get_by_thumbnail_url(self, thumbnail_url: str) -> Observation | None:
        observation_id = self._thumbnail_index.get(thumbnail_url)
        return self._observations.get(observation_id) if observation_id else None

    def save(self, observation: Observation) -> Observation:
        previous = self._observations.get(observation.id)
        if previous:
            self._checksum_index.pop(previous.checksum, None)
            self._original_index.pop(previous.original_url, None)
            if previous.thumbnail_url:
                self._thumbnail_index.pop(previous.thumbnail_url, None)
        self._observations[observation.id] = observation
        if observation.checksum:
            self._checksum_index[observation.checksum] = observation.id
        self._original_index[observation.original_url] = observation.id
        if observation.thumbnail_url:
            self._thumbnail_index[observation.thumbnail_url] = observation.id
        return observation

    def delete_by_urls(self, urls: Iterable[str]) -> int:
        deleted = 0
        for url in urls:
            observation = self.resolve_by_file_url(url)
            if not observation:
                continue
            self._observations.pop(observation.id, None)
            self._checksum_index.pop(observation.checksum, None)
            self._original_index.pop(observation.original_url, None)
            if observation.thumbnail_url:
                self._thumbnail_index.pop(observation.thumbnail_url, None)
            deleted += 1
        return deleted

    def add_subscription(self, subscription: NotificationSubscription) -> NotificationSubscription:
        from shared.notifications import register_email_subscription

        self._subscriptions.append(subscription)
        register_email_subscription(subscription.email, subscription.tags)
        return subscription


class FirestoreRepository(ObservationRepository):
    def __init__(self) -> None:
        from google.cloud import firestore

        settings = get_settings()
        self._client = firestore.Client(project=settings.gcp_project_id or None)
        self._collection = self._client.collection(settings.firestore_collection)
        self._subscriptions = self._collection.document("_meta").collection("subscriptions")

    def list_all(self) -> list[Observation]:
        return [
            Observation.from_document(doc.to_dict())
            for doc in self._collection.stream()
            if not doc.id.startswith("_")
        ]

    def get_by_id(self, observation_id: str) -> Observation | None:
        doc = self._collection.document(observation_id).get()
        if not doc.exists:
            return None
        return Observation.from_document(doc.to_dict())

    def get_by_checksum(self, checksum: str) -> Observation | None:
        docs = self._collection.where("checksum", "==", checksum).limit(1).stream()
        for doc in docs:
            return Observation.from_document(doc.to_dict())
        return None

    def get_by_original_url(self, original_url: str) -> Observation | None:
        docs = self._collection.where("original_url", "==", original_url).limit(1).stream()
        for doc in docs:
            return Observation.from_document(doc.to_dict())
        return None

    def get_by_thumbnail_url(self, thumbnail_url: str) -> Observation | None:
        docs = self._collection.where("thumbnail_url", "==", thumbnail_url).limit(1).stream()
        for doc in docs:
            return Observation.from_document(doc.to_dict())
        return None

    def save(self, observation: Observation) -> Observation:
        self._collection.document(observation.id).set(observation.to_document())
        return observation

    def delete_by_urls(self, urls: Iterable[str]) -> int:
        deleted = 0
        for url in urls:
            observation = self.resolve_by_file_url(url)
            if not observation:
                continue
            self._collection.document(observation.id).delete()
            deleted += 1
        return deleted

    def add_subscription(self, subscription: NotificationSubscription) -> NotificationSubscription:
        from shared.notifications import register_email_subscription

        doc_id = f"{subscription.email}:{','.join(sorted(subscription.tags))}"
        self._subscriptions.document(doc_id).set(
            {
                "email": subscription.email,
                "tags": subscription.tags,
                "created_at": subscription.created_at,
            }
        )
        register_email_subscription(subscription.email, subscription.tags)
        return subscription


_repository: ObservationRepository | None = None


def get_repository() -> ObservationRepository:
    global _repository
    if _repository is not None:
        return _repository

    settings = get_settings()
    if settings.repository_backend == "firestore":
        _repository = FirestoreRepository()
    elif settings.repository_backend == "dynamodb":
        from shared.dynamodb_repository import DynamoDBRepository

        _repository = DynamoDBRepository()
    else:
        _repository = MemoryRepository()
    return _repository
