#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT/tagger"

if [[ ! -f models/mdv5a.pt || ! -f models/model.pt ]]; then
  echo "Run: cd $ROOT/tagger && ./setup-models.sh"
  exit 1
fi

if [[ ! -d "$ROOT/.venv" ]]; then
  echo "Create venv first: cd $ROOT && python3.12 -m venv .venv && source .venv/bin/activate && pip install -r requirements-dev.txt"
  exit 1
fi

# shellcheck disable=SC1091
source "$ROOT/.venv/bin/activate"

export TAGGER_FORCE_CPU="${TAGGER_FORCE_CPU:-1}"
# Must be set HERE (before uvicorn), not on the curl command.
export SKIP_MEGADETECTOR="${SKIP_MEGADETECTOR:-0}"

if ! python -c "import megadetector" 2>/dev/null && ! python -c "from detection import run_detector_batch" 2>/dev/null; then
  if [[ "$SKIP_MEGADETECTOR" != "1" ]]; then
    echo "Installing tagger ML deps (megadetector, torch, ...) — one time, may take several minutes ..."
    pip install -q -r "$ROOT/requirements-dev.txt"
  fi
fi

echo "Tagger: http://localhost:8080"
echo "  TAGGER_FORCE_CPU=$TAGGER_FORCE_CPU  SKIP_MEGADETECTOR=$SKIP_MEGADETECTOR"
if [[ "$SKIP_MEGADETECTOR" == "1" ]]; then
  echo "  Quick mode: species model only (no MegaDetector)."
else
  echo "  First /predict may take 1-3 min (~8GB RAM)."
fi
exec uvicorn app:app --host 0.0.0.0 --port 8080
