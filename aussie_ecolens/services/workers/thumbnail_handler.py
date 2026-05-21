from __future__ import annotations

import logging
from typing import Any

from shared.pipeline import iter_s3_records, run_thumbnail_stage

logger = logging.getLogger(__name__)


def handler(event: dict[str, Any], _context: Any) -> dict[str, Any]:
    results = []
    for bucket, key in iter_s3_records(event):
        logger.info("Running thumbnail stage for s3://%s/%s", bucket, key)
        results.append(run_thumbnail_stage(bucket, key))
    return {"processed": len(results), "results": results}
