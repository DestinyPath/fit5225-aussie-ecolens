# Benchmark

This folder is a self-contained benchmark module for the deployed Aussie EcoLens site.

## What lives here

- `e2e.mjs`: browser-driven benchmark runner
- `api_local.py`: optional local API benchmark helper
- `.env.benchmark.example`: template for local credentials and file paths
- `results/`: JSON output from each run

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

Everything benchmark-specific is isolated to this folder. If you want to remove the benchmark module later, delete `aussie_ecolens/benchmark/` and nothing in the app code needs to change.
