# Model weights (do not commit)

Copy from the course starter pack:

```bash
cp ../../../Resource/AussieEcoLense/mdv5a.pt .
cp ../../../Resource/AussieEcoLense/model.pt .
```

Required files:

| File | Purpose |
|------|---------|
| `mdv5a.pt` | MegaDetector v5 |
| `model.pt` | Fine-tuned SpeciesNet classifier |

Swap models by replacing these files and redeploying Cloud Run (set `MODEL_DIR` / mount GCS). No API code changes required.
