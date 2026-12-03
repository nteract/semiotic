#!/usr/bin/env bash
# Exercise exactly what a notebook user installs, including the two packaged engines.
set -euo pipefail
out="${1:?supply the native distribution directory}"
wheel=$(awk '$2 ~ /^semiotic_native-[[:alnum:].+_-]+\.whl$/ {print $2}' "$out/SHA256SUMS")
[[ -n "$wheel" && -f "$out/$wheel" ]]
venv="$(mktemp -d)"
trap 'rm -rf "$venv"' EXIT
python3 -m venv "$venv"
"$venv/bin/pip" --disable-pip-version-check --no-cache-dir install --no-index "$out/$wheel"
"$venv/bin/python" - <<'PY'
import json
from pathlib import Path
from semiotic_native import compile_snapshot, render

def fixture(name):
    return json.loads((Path("examples") / name).read_text())

view = render(fixture("bar.json"))
assert view.evidence["markCount"] == 3
assert view.semantic_scene["evidence"]["markCount"] == 3
assert view._repr_mimebundle_()["image/svg+xml"] == view.svg
assert 'data-source-id="mon"' in view.svg
payload = json.loads(compile_snapshot(fixture("snapshot-compile.json")))
assert len(payload["payload"]["variants"]) == 2
PY
