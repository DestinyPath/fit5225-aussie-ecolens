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
        "status": observation.status,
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
        status=item.get("status", "ready"),
        confidence=float(item["confidence"]) if "confidence" in item else None,
        created_at=item.get("created_at", ""),
    )


def _subscription_to_item(subscription: NotificationSubscription) -> dict[str, Any]:
    return {
        "id": subscription.id,
        "email": subscription.email,
        "tags": subscription.tags,
        "created_at": subscription.created_at,
    }


def _subscription_from_item(item: dict[str, Any]) -> NotificationSubscription:
    return NotificationSubscription(
        id=item["id"],
        email=item["email"],
        tags=list(item.get("tags", [])),
        created_at=item.get("created_at", ""),
    )


class DynamoDBRepository(ObservationRepository):
    def __init__(self) -> None:
        settings = get_settings()
        table_name = settings.dynamodb_table
        if not table_name:
            raise RuntimeError("DYNAMODB_TABLE is not configured.")
        self._table = boto3.resource("dynamodb").Table(table_name)
        subscriptions_table = settings.dynamodb_subscriptions_table
        self._subscriptions_table = (
            boto3.resource("dynamodb").Table(subscriptions_table)
            if subscriptions_table
            else None
        )

    def list_all(self) -> list[Observation]:
        items: list[Observation] = []
        response = self._table.scan()
        items.extend(_from_item(entry) for entry in response.get("Items", []))
        while "LastEvaluatedKey" in response:
            response = self._table.scan(ExclusiveStartKey=response["LastEvaluatedKey"])
            items.extend(_from_item(entry) for entry in response.get("Items", []))
        return items

    def get_by_id(self, observation_id: str) -> Observation | None:
        if not observation_id:
            return None
        response = self._table.get_item(Key={"id": observation_id})
        item = response.get("Item")
        return _from_item(item) if item else None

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

    def _scan_for_attribute(self, attribute: str, value: str) -> Observation | None:
        if not value:
            return None
        filter_expr = Attr(attribute).eq(value)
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
        return self._scan_for_attribute("original_url", original_url.strip())

    def get_by_thumbnail_url(self, thumbnail_url: str) -> Observation | None:
        return self._scan_for_attribute("thumbnail_url", thumbnail_url.strip())

    def save(self, observation: Observation) -> Observation:
        self._table.put_item(Item=_to_item(observation))
        return observation

    def delete_by_urls(self, urls: Iterable[str]) -> int:
        deleted = 0
        for url in urls:
            observation = self.resolve_by_file_url(url)
            if not observation:
                continue
            self._table.delete_item(Key={"id": observation.id})
            deleted += 1
        return deleted

    def add_subscription(self, subscription: NotificationSubscription) -> NotificationSubscription:
        from shared.notifications import register_email_subscription

        if self._subscriptions_table is None:
            raise RuntimeError("DYNAMODB_SUBSCRIPTIONS_TABLE is not configured.")
        self._subscriptions_table.put_item(Item=_subscription_to_item(subscription))
        register_email_subscription(subscription.email, subscription.tags)
        return subscription

    def list_subscriptions(self) -> list[NotificationSubscription]:
        if self._subscriptions_table is None:
            return []
        items: list[NotificationSubscription] = []
        response = self._subscriptions_table.scan()
        items.extend(_subscription_from_item(entry) for entry in response.get("Items", []))
        while "LastEvaluatedKey" in response:
            response = self._subscriptions_table.scan(
                ExclusiveStartKey=response["LastEvaluatedKey"]
            )
            items.extend(_subscription_from_item(entry) for entry in response.get("Items", []))
        return items
