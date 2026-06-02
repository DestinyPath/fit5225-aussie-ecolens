from __future__ import annotations

import argparse
import io
import statistics
import time
from dataclasses import dataclass
from typing import Iterable

import httpx
from PIL import Image, ImageDraw


DEFAULT_BASE_URL = "http://127.0.0.1:8000"


@dataclass(frozen=True)
class Summary:
    name: str
    count: int
    avg_ms: float
    p95_ms: float
    min_ms: float
    max_ms: float


def percentile(values: list[float], pct: float) -> float:
    if not values:
        return 0.0
    ordered = sorted(values)
    index = max(0, min(len(ordered) - 1, int(round((pct / 100.0) * (len(ordered) - 1)))))
    return ordered[index]


def summarize(name: str, samples: list[float]) -> Summary:
    return Summary(
        name=name,
        count=len(samples),
        avg_ms=statistics.mean(samples),
        p95_ms=percentile(samples, 95),
        min_ms=min(samples),
        max_ms=max(samples),
    )


def format_summary(summary: Summary) -> str:
    return (
        f"{summary.name}: n={summary.count}, "
        f"avg={summary.avg_ms:.1f}ms, p95={summary.p95_ms:.1f}ms, "
        f"min={summary.min_ms:.1f}ms, max={summary.max_ms:.1f}ms"
    )


def make_test_image_bytes(width: int = 1024, height: int = 768, label: str = "benchmark") -> bytes:
    seed = sum(ord(ch) for ch in label)
    base = 40 + (seed % 90)
    accent = 120 + (seed % 100)
    image = Image.new("RGB", (width, height), color=(base, 80, 40))
    draw = ImageDraw.Draw(image)
    draw.rectangle((60, 60, width - 60, height - 60), outline=(220, accent, 220), width=6)
    draw.text((90, 90), label, fill=(255, 255, 255))
    buffer = io.BytesIO()
    image.save(buffer, format="JPEG", quality=90)
    return buffer.getvalue()


def timed_request(client: httpx.Client, request: httpx.Request) -> float:
    start = time.perf_counter()
    response = client.send(request)
    response.raise_for_status()
    return (time.perf_counter() - start) * 1000.0


def benchmark_search(client: httpx.Client, access_token: str, iterations: int) -> Summary:
    samples: list[float] = []
    request = client.build_request(
        "POST",
        "/search/species",
        json={"species": ["koala"]},
        headers={"Authorization": f"Bearer {access_token}"},
    )
    for _ in range(iterations):
        samples.append(timed_request(client, request))
    return summarize("search/species", samples)


def benchmark_upload(client: httpx.Client, access_token: str, iterations: int) -> Summary:
    samples: list[float] = []
    for index in range(iterations):
        image_bytes = make_test_image_bytes(label=f"benchmark-{index}")
        files = {
            "files": (
                f"benchmark-{index}.jpg",
                image_bytes,
                "image/jpeg",
            )
        }
        start = time.perf_counter()
        response = client.post(
            "/uploads",
            headers={"Authorization": f"Bearer {access_token}"},
            files=files,
        )
        response.raise_for_status()
        samples.append((time.perf_counter() - start) * 1000.0)
    return summarize("uploads", samples)


def print_results(results: Iterable[Summary]) -> None:
    print("Local benchmark results")
    for result in results:
        print(format_summary(result))


def main() -> None:
    parser = argparse.ArgumentParser(description="Run a tiny local benchmark against the API.")
    parser.add_argument("--base-url", default=DEFAULT_BASE_URL)
    parser.add_argument("--iterations", type=int, default=10)
    parser.add_argument(
        "--token",
        default="local-dev-user",
        help="Bearer token to send. Default matches AUTH_DISABLED local mode.",
    )
    args = parser.parse_args()

    with httpx.Client(base_url=args.base_url, timeout=30.0) as client:
        health = client.get("/health")
        health.raise_for_status()

        results = [
            benchmark_search(client, args.token, args.iterations),
            benchmark_upload(client, args.token, args.iterations),
        ]
        print_results(results)


if __name__ == "__main__":
    main()
