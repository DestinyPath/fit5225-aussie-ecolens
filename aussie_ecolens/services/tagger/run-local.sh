#!/usr/bin/env bash
# Delegates to services/.venv via ../run-tagger.sh
exec "$(cd "$(dirname "$0")/.." && pwd)/run-tagger.sh"
