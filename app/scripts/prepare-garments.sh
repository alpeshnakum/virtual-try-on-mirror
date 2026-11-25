#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../tools/garment-prep"
PATH="$HOME/.local/bin:$PATH"

[ -x .venv/bin/python ] || uv venv --python 3.12 .venv
uv pip install --quiet --python .venv/bin/python -r requirements.txt
exec .venv/bin/python -u prepare.py "$@"
