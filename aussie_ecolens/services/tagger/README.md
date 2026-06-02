# Tagger service (GCP Cloud Run)

Wildlife tagging using the FIT5225 **AussieEcoLense** pipeline:

1. **MegaDetector** (`mdv5a.pt`) — animal bounding boxes  
2. **Crop & resize** — MEWC-style snips (`config.yaml`)  
3. **SpeciesNet** (`model.pt`) — species classification per crop  
4. **Aggregate** — tag counts per species (e.g. `Vombatus_ursinus: 2`)

Videos: **~1 frame per second** sampling (bounded), with vote aggregation (returns top-2 tags).

## Setup models

```bash
chmod +x setup-models.sh
./setup-models.sh
```

## Local run

Uses **`services/.venv`** (install once from `services/`):

```bash
cd services
source .venv/bin/activate
pip install -r requirements.txt
./run-tagger.sh
```

Or from `tagger/`: `./setup-models.sh` then `../run-tagger.sh`.

Test:

```bash
curl -X POST http://localhost:8080/predict \
  -F "file=@../../../Resource/test_images/Alectura_lathami_1.JPG"
```

## Wire to main API

`services/.env` or Lambda:

```env
TAGGER_URL=http://localhost:8080
```

Production: Cloud Run URL (no trailing slash).

Redeploy SAM after setting `TaggerUrl=...`.

## Cloud Run deploy (Ansible + GCS models)

Use the Ansible playbook (GCS-mounted models, slim image):

```bash
cd infra/gcp/ansible
ansible-galaxy collection install -r requirements.yml
cp inventory/group_vars/all.yml.example inventory/group_vars/all.yml
# edit gcp_project_id, gcs_models_bucket

cd ../../../services/tagger && ./setup-models.sh
cd ../../infra/gcp/ansible
ansible-playbook playbooks/deploy-tagger.yml
```

See `infra/gcp/README.md` for full steps and AWS `TaggerUrl` wiring.

## API

| Method | Path | Response |
|--------|------|----------|
| GET | `/health` | `{ "status": "ok" }` |
| POST | `/predict` | `{ "tags": { "Vombatus_ursinus": 1, ... } }` |

Matches `shared/tagger.py` in the main API.

## Environment

| Variable | Default |
|----------|---------|
| `MODEL_DIR` | `./models` |
| `MEGADETECTOR_MODEL_PATH` | `$MODEL_DIR/mdv5a.pt` |
| `SPECIES_MODEL_PATH` | `$MODEL_DIR/model.pt` |
| `LOWER_CONF` | `0.05` |
| `SNIP_SIZE` | `600` |

### Video-specific

| Variable | Default | Purpose |
|----------|---------|---------|
| `MAX_VIDEO_FRAMES` | `10` | Upper bound on sampled frames |
| `MAX_VIDEO_SECONDS` | `8` | Wall-clock limit for decoding/sampling work |
