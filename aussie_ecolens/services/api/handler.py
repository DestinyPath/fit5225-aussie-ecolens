import os

from mangum import Mangum

from api.app import app

# HTTP API stage is "prod" → paths arrive as /prod/uploads unless stripped.
_base_path = os.getenv("API_GATEWAY_BASE_PATH", "/prod")
handler = Mangum(
    app,
    lifespan="off",
    api_gateway_base_path=_base_path if _base_path else None,
)
