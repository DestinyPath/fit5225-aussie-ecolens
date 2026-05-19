from __future__ import annotations

import json
import logging
from typing import Iterable

from botocore.exceptions import ClientError

from shared.config import get_settings
from shared.models import Observation, TagCounts

logger = logging.getLogger(__name__)


def _sns_client():
    import boto3

    return boto3.client("sns")


def register_email_subscription(email: str, species_tags: Iterable[str]) -> str | None:
    """Subscribe email to the alerts topic with a filter on species tag names."""
    settings = get_settings()
    topic_arn = settings.sns_topic_arn
    if not topic_arn:
        return None

    tags = sorted({tag.strip() for tag in species_tags if tag.strip()})
    if not tags:
        return None

    filter_policy = json.dumps({"species": tags})
    try:
        response = _sns_client().subscribe(
            TopicArn=topic_arn,
            Protocol="email",
            Endpoint=email.strip(),
            Attributes={"FilterPolicy": filter_policy},
            ReturnSubscriptionArn=True,
        )
        return response.get("SubscriptionArn")
    except ClientError as exc:
        logger.warning("SNS subscribe failed for %s: %s", email, exc)
        return None


def publish_species_alert(
    event: str,
    observation: Observation,
    *,
    extra_species: Iterable[str] | None = None,
) -> None:
    """Publish to SNS; only subscribers whose filter matches observation species receive email."""
    settings = get_settings()
    topic_arn = settings.sns_topic_arn
    if not topic_arn:
        return

    species = sorted(
        {
            *observation.tags.keys(),
            *(extra_species or []),
        }
    )
    if not species:
        return

    tag_summary = ", ".join(f"{name} ({count})" for name, count in observation.tags.items())
    message = (
        f"{event}\n\n"
        f"File: {observation.file_name}\n"
        f"Type: {observation.file_type}\n"
        f"URL: {observation.original_url}\n"
        f"Tags: {tag_summary or ', '.join(species)}"
    )

    try:
        _sns_client().publish(
            TopicArn=topic_arn,
            Subject=f"Aussie EcoLens — {event}",
            Message=message,
            MessageAttributes={
                "species": {
                    "DataType": "String.Array",
                    "StringValue": json.dumps(species),
                }
            },
        )
    except ClientError as exc:
        logger.warning("SNS publish failed: %s", exc)


def publish_tags_updated(observation: Observation, changed_tags: list[str]) -> None:
    publish_species_alert(
        "Observation tags updated",
        observation,
        extra_species=changed_tags,
    )
