#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT"

if [[ ! -d .venv ]]; then
  echo "Create venv: python3.12 -m venv .venv && source .venv/bin/activate && pip install -r requirements-dev.txt"
  exit 1
fi

# shellcheck disable=SC1091
source .venv/bin/activate

echo "API: http://localhost:8000"
exec python local_server.py
