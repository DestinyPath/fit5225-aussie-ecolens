from __future__ import annotations

from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
from typing import Any
from uuid import uuid4


TagCounts = dict[str, int]


@dataclass
class Observation:
    id: str
    file_name: str
    file_type: str
    original_url: str
    tags: TagCounts
    checksum: str
    status: str = "ready"
    thumbnail_url: str | None = None
    confidence: float | None = None
    created_at: str = field(
        default_factory=lambda: datetime.now(timezone.utc).isoformat()
    )

    def to_api(self) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "id": self.id,
            "fileName": self.file_name,
            "fileType": self.file_type,
            "originalUrl": self.original_url,
            "tags": self.tags,
            "status": self.status,
            "createdAt": self.created_at,
        }
        if self.thumbnail_url:
            payload["thumbnailUrl"] = self.thumbnail_url
        if self.confidence is not None:
            payload["confidence"] = self.confidence
        return payload

    @classmethod
    def from_api(cls, data: dict[str, Any]) -> Observation:
        return cls(
            id=str(data.get("id") or uuid4().hex),
            file_name=str(data.get("fileName") or ""),
            file_type=str(data.get("fileType") or "image"),
            original_url=str(data["originalUrl"]),
            thumbnail_url=data.get("thumbnailUrl"),
            tags={str(k): int(v) for k, v in (data.get("tags") or {}).items()},
            checksum=str(data.get("checksum") or ""),
            status=str(data.get("status") or "ready"),
            confidence=data.get("confidence"),
            created_at=str(data.get("createdAt") or datetime.now(timezone.utc).isoformat()),
        )

    def to_document(self) -> dict[str, Any]:
        return asdict(self)

    @classmethod
    def from_document(cls, data: dict[str, Any]) -> Observation:
        return cls(
            id=data["id"],
            file_name=data["file_name"],
            file_type=data["file_type"],
            original_url=data["original_url"],
            thumbnail_url=data.get("thumbnail_url"),
            tags={str(k): int(v) for k, v in data.get("tags", {}).items()},
            checksum=data.get("checksum", ""),
            status=data.get("status", "ready"),
            confidence=data.get("confidence"),
            created_at=data.get("created_at", datetime.now(timezone.utc).isoformat()),
        )


@dataclass
class NotificationSubscription:
    email: str
    tags: list[str]
    id: str = field(default_factory=lambda: uuid4().hex)
    created_at: str = field(
        default_factory=lambda: datetime.now(timezone.utc).isoformat()
    )
