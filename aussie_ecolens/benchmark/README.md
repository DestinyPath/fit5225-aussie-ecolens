# Benchmark

This folder is a self-contained benchmark module for the deployed Aussie EcoLens site. It stays separate from the app code so we can share, compare, or delete it without touching the product itself.

## What lives here

- `e2e.mjs`: browser-driven benchmark runner
- `api_local.py`: optional local API benchmark helper
- `.env.benchmark.example`: template for local credentials and file paths
- `results/`: raw JSON runs and shared CSV output

## Shared outputs

- `results/benchmark-summary.csv`: handoff file for classmates
- `results/*.json`: raw run-level evidence

## Metric meanings

- `upload_response_avg_ms`: average time from upload start to the first HTTP response
- `upload_response_p95_ms`: 95th percentile of upload first-response time
- `upload_settled_avg_ms`: average time from upload start until the item reaches the settled `ready` state
- `upload_settled_p95_ms`: 95th percentile of settled time
- `success_rate`: successful uploads divided by total uploads
- `dedup_runs`: duplicate-upload observations
- `dedup_avg_ms`: average time for duplicate uploads
- `accuracy_samples`: number of items that were `ready` and could be scored against filename truth
- `top1_accuracy`: truth species matched the top predicted tag
- `species_hit_rate`: truth species appeared anywhere in the returned tags
- `exact_tag_match_rate`: returned tags matched the truth label exactly
- `recognitionFailureCount`: number of scored items that were not an exact tag match
- `recognitionFailureRate`: `recognitionFailureCount / accuracy_samples`

## Current results

The two runs below are the latest full reruns and the best current comparison points for the report and for sharing with classmates.

| Run | Mode | Files | First-response avg | First-response p95 | Settled avg | Settled p95 | Success | Top1 | Species hit | Exact tag match | Recognition failures |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `e2e-2026-05-31T02-15-55-613Z.json` | `first-response` | 26 | 1444.42 ms | 2509 ms | N/A | N/A | 100% | 100% | 100% | 92.31% | 2 |
| `e2e-2026-05-31T02-16-44-989Z.json` | `settle` | 26 | 1059.15 ms | 1668 ms | 1062.31 ms | 1670 ms | 100% | 100% | 100% | 92.31% | 2 |

Notes:

- `first-response` is the fastest way to compare user-visible response time.
- `settle` is the better fit for rubric-facing evidence because it waits for the pipeline to finish.
- `results/benchmark-summary.csv` contains just the handoff rows above, so it is safe to send to classmates as-is.
- Detailed failure logs are stored in each JSON run under `recognitionFailures`.
- In the latest reruns, the two recognition failures were exact-tag mismatches caused by extra tags, while top-1 species remained correct.

## Run

```powershell
cd aussie_ecolens/benchmark
copy .env.benchmark.example .env.benchmark
npm.cmd install --no-audit --no-fund
npm.cmd run benchmark:e2e
```

You can also run it from the repository root:

```powershell
npm.cmd --prefix "aussie_ecolens/benchmark" run benchmark:e2e
```

## Deletion boundary

Everything benchmark-specific is isolated to this folder. If we want to remove the benchmark module later, deleting `aussie_ecolens/benchmark/` is enough.
