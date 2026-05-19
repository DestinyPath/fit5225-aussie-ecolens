import os
from functools import lru_cache
from pathlib import Path

from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parents[1] / ".env")


def _bool(name: str, default: bool = False) -> bool:
    value = os.getenv(name)
    if value is None:
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


class Settings:
    def __init__(self) -> None:
        self.auth_disabled = _bool("AUTH_DISABLED", False)
        self.cognito_region = os.getenv("COGNITO_REGION", "ap-southeast-2")
        self.cognito_user_pool_id = os.getenv("COGNITO_USER_POOL_ID", "")
        self.cognito_app_client_id = os.getenv("COGNITO_APP_CLIENT_ID", "")

        self.s3_bucket = os.getenv("S3_BUCKET_NAME", "")
        self.s3_original_prefix = os.getenv("S3_ORIGINAL_PREFIX", "originals/")
        self.s3_thumbnail_prefix = os.getenv("S3_THUMBNAIL_PREFIX", "thumbnails/")
        self.s3_public_base_url = os.getenv("S3_PUBLIC_BASE_URL", "").rstrip("/")

        self.gcp_project_id = os.getenv("GCP_PROJECT_ID", "")
        self.firestore_collection = os.getenv("FIRESTORE_COLLECTION", "observations")

        self.tagger_url = os.getenv("TAGGER_URL", "").rstrip("/")
        self.tagger_timeout_seconds = int(os.getenv("TAGGER_TIMEOUT_SECONDS", "120"))

        self.sns_topic_arn = os.getenv("SNS_TOPIC_ARN", "")
        self.repository_backend = os.getenv("REPOSITORY_BACKEND", "memory").lower()
        self.dynamodb_table = os.getenv("DYNAMODB_TABLE", "")
        self.api_gateway_base_path = os.getenv("API_GATEWAY_BASE_PATH", "")
        self.frontend_origin = os.getenv("FRONTEND_ORIGIN", "").rstrip("/")

    @property
    def cognito_issuer(self) -> str:
        return (
            f"https://cognito-idp.{self.cognito_region}.amazonaws.com/"
            f"{self.cognito_user_pool_id}"
        )


@lru_cache
def get_settings() -> Settings:
    return Settings()
