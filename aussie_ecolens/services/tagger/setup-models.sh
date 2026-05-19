#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
SRC="$(cd "$ROOT/../../../Resource/AussieEcoLense" && pwd)"
DEST="$ROOT/models"

mkdir -p "$DEST"

for file in mdv5a.pt model.pt; do
  if [[ ! -f "$SRC/$file" ]]; then
    echo "Missing $SRC/$file — extract AussieEcoLense.zip first."
    exit 1
  fi
  cp "$SRC/$file" "$DEST/$file"
  echo "Copied $file"
done

echo "Models ready in $DEST"
