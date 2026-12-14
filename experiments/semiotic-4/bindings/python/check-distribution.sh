#!/usr/bin/env bash
# Exercise exactly what a notebook user installs, including all three packaged engines.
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
tree = render({"kind": "tree", "nodes": [{"id": "root"}, {"id": "leaf", "parent": "root"}]})
leaf = next(row for row in tree.semantic_scene["table"]["rows"] if row["id"] == "leaf")
assert leaf["details"]["relationships"]["ancestors"] == ["root"]
assert 'data-source-id="leaf"' in tree.svg
scatter = render({"version": 2, "plot": {"width": 180, "height": 100}, "idType": "string", "capacity": 10,
                  "commands": [{"op": "replace", "expectedRevision": 0, "rows": [{"id": "a", "x": 1, "y": 2}]}]})
assert scatter.evidence["component"] == "Scatterplot"
payload = json.loads(compile_snapshot(fixture("snapshot-compile.json")))
assert len(payload["payload"]["variants"]) == 2
PY
