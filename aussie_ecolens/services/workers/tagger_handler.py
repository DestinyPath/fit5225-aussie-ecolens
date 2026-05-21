from __future__ import annotations

import asyncio
import logging
from typing import Any

from shared.pipeline import iter_s3_records, run_tagger_stage

logger = logging.getLogger(__name__)


def handler(event: dict[str, Any], _context: Any) -> dict[str, Any]:
    results = []
    for bucket, key in iter_s3_records(event):
        logger.info("Running tagger stage for s3://%s/%s", bucket, key)
        results.append(asyncio.run(run_tagger_stage(bucket, key)))
    return {"processed": len(results), "results": results}
