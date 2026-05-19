from __future__ import annotations

from decimal import Decimal
from typing import Any, Iterable

import boto3
from boto3.dynamodb.conditions import Attr, Key
from botocore.exceptions import ClientError

from shared.config import get_settings
from shared.models import NotificationSubscription, Observation, TagCounts
from shared.repository import ObservationRepository


def _tags_to_dynamo(tags: TagCounts) -> dict[str, Decimal]:
    return {key: Decimal(value) for key, value in tags.items()}


def _tags_from_dynamo(tags: dict[str, Any]) -> TagCounts:
    return {key: int(value) for key, value in tags.items()}


def _to_item(observation: Observation) -> dict[str, Any]:
    item: dict[str, Any] = {
        "id": observation.id,
        "file_name": observation.file_name,
        "file_type": observation.file_type,
        "original_url": observation.original_url,
        "checksum": observation.checksum,
        "tags": _tags_to_dynamo(observation.tags),
        "created_at": observation.created_at,
    }
    if observation.thumbnail_url:
        item["thumbnail_url"] = observation.thumbnail_url
    if observation.confidence is not None:
        item["confidence"] = Decimal(str(observation.confidence))
    return item


def _from_item(item: dict[str, Any]) -> Observation:
    return Observation(
        id=item["id"],
        file_name=item.get("file_name", ""),
        file_type=item.get("file_type", "image"),
        original_url=item["original_url"],
        thumbnail_url=item.get("thumbnail_url"),
        tags=_tags_from_dynamo(item.get("tags", {})),
        checksum=item.get("checksum", ""),
        confidence=float(item["confidence"]) if "confidence" in item else None,
        created_at=item.get("created_at", ""),
    )


class DynamoDBRepository(ObservationRepository):
    def __init__(self) -> None:
        settings = get_settings()
        table_name = settings.dynamodb_table
        if not table_name:
            raise RuntimeError("DYNAMODB_TABLE is not configured.")
        self._table = boto3.resource("dynamodb").Table(table_name)
        self._subscriptions: list[NotificationSubscription] = []

    def list_all(self) -> list[Observation]:
        items: list[Observation] = []
        response = self._table.scan()
        items.extend(_from_item(entry) for entry in response.get("Items", []))
        while "LastEvaluatedKey" in response:
            response = self._table.scan(ExclusiveStartKey=response["LastEvaluatedKey"])
            items.extend(_from_item(entry) for entry in response.get("Items", []))
        return items

    def get_by_checksum(self, checksum: str) -> Observation | None:
        if not checksum:
            return None
        try:
            response = self._table.query(
                IndexName="ChecksumIndex",
                KeyConditionExpression=Key("checksum").eq(checksum),
                Limit=1,
            )
            items = response.get("Items", [])
            return _from_item(items[0]) if items else None
        except ClientError as exc:
            code = exc.response.get("Error", {}).get("Code", "")
            if code not in {"ValidationException", "ResourceNotFoundException"}:
                raise
        return self._find_by_checksum_scan(checksum)

    def _find_by_checksum_scan(self, checksum: str) -> Observation | None:
        # Scan Limit applies before filtering — must paginate until a match or end.
        filter_expr = Attr("checksum").eq(checksum)
        response = self._table.scan(FilterExpression=filter_expr)
        while True:
            items = response.get("Items", [])
            if items:
                return _from_item(items[0])
            if "LastEvaluatedKey" not in response:
                return None
            response = self._table.scan(
                FilterExpression=filter_expr,
                ExclusiveStartKey=response["LastEvaluatedKey"],
            )

    def get_by_original_url(self, original_url: str) -> Observation | None:
        response = self._table.scan(FilterExpression=Attr("original_url").eq(original_url), Limit=1)
        items = response.get("Items", [])
        return _from_item(items[0]) if items else None

    def get_by_thumbnail_url(self, thumbnail_url: str) -> Observation | None:
        response = self._table.scan(
            FilterExpression=Attr("thumbnail_url").eq(thumbnail_url), Limit=1
        )
        items = response.get("Items", [])
        return _from_item(items[0]) if items else None

    def save(self, observation: Observation) -> Observation:
        self._table.put_item(Item=_to_item(observation))
        return observation

    def delete_by_urls(self, urls: Iterable[str]) -> int:
        deleted = 0
        for url in urls:
            observation = self.get_by_original_url(url)
            if not observation:
                continue
            self._table.delete_item(Key={"id": observation.id})
            deleted += 1
        return deleted

    def update_tags(self, urls: Iterable[str], tags: list[str], operation: int) -> int:
        updated = 0
        for url in urls:
            observation = self.get_by_original_url(url)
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

    def add_subscription(self, subscription: NotificationSubscription) -> None:
        self._subscriptions.append(subscription)
