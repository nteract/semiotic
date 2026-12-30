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
node tooling/check-native-consumers.mts "$out" "$venv"
# Execute the actual author instructions in an empty folder, then compare
# their SVGs and readings with the independent in-process Rust application.
example=examples/frameworks/shipments
cp "$example/routes.json" "$venv/"
awk '/^```python$/{inside=1;next} /^```$/{inside=0} inside' "$example/README.md" > "$venv/review.py"
# Check what the wheel installed even if a developer has local engine overrides.
unset SEMIOTIC_STATIC_BINARY SEMIOTIC_NETWORK_BINARY SEMIOTIC_SCATTER_BINARY
(cd "$venv" && bin/python -I review.py)
"$venv/bin/python" -I - "$venv/references.json" <<'PY'
import json
import sys
import xml.etree.ElementTree as ET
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
scatter = render({"version": 3, "plot": {"width": 180, "height": 100}, "idType": "string", "capacity": 10,
                  "commands": [{"op": "replace", "expectedRevision": 0, "rows": [{"id": "a", "x": 1, "y": 2}]}]})
assert scatter.evidence["component"] == "Scatterplot"
payload = json.loads(compile_snapshot(fixture("snapshot-compile.json")))
assert len(payload["payload"]["variants"]) == 2

for rejected in json.loads(Path(sys.argv[1]).with_name("rejections.json").read_text()):
    try:
        render(rejected["input"])
    except ValueError as error:
        assert rejected["reason"] in str(error), error
    else:
        raise AssertionError(rejected["component"])
cases = json.loads(Path(sys.argv[1]).read_text())
for case in cases:
    name = case["name"]
    chart = render(case["input"])
    frame = case["frame"]
    assert chart.svg == frame["svg"], name
    if name.startswith(("routes ", "branches ")):
        assert Path(sys.argv[1]).with_name(name.replace(" ", "-") + ".svg").read_text() == chart.svg, name
        cells = {r["id"]: r["cells"][1] for r in chart.semantic_scene["table"]["rows"]}
        depot, grove, lake = (18, 22, 13) if name.endswith("before") else (10, 14, 21)
        if name.startswith("routes "):
            assert (cells["link:DG"], cells["node:Grove"], cells["node:Lake"]) == (depot, grove, lake)
        else:
            assert cells['["bar",["Grove","Depot"]]'] == depot and sum(cells.values()) == 35
    assert ET.fromstring(chart.svg).tag == "{http://www.w3.org/2000/svg}svg", name
    assert chart.evidence == frame["evidence"], name
    assert chart.semantic_scene == frame["semanticScene"], name
    assert chart._repr_mimebundle_() == {
        "image/svg+xml": frame["svg"],
        "text/plain": frame["evidence"]["ariaLabel"],
        "application/vnd.semiotic.scene+json": frame["semanticScene"],
    }, name
    assert chart._repr_mimebundle_(include=["text/plain"], exclude=["text/plain"]) == {}, name
    case["input"].clear()  # A later edit in a notebook cannot change a saved picture.
    assert chart.page(1, 1) == case["page"], name
    if name == "scatter across pages":
        table = chart.semantic_scene["table"]
        assert table["nextOffset"] == 100 and table["totalRows"] == 101
        last = chart.page(table["nextOffset"])["table"]
        assert last["nextOffset"] is None and len(last["rows"]) == 1
        assert last["rows"][0]["id"] == "point-100" and last["rows"][0]["cells"] == [100, 200]
for args in [(-1, 1), (True, 1), (0, 0), (0, 513), (0, 1.5)]:
    try:
        view.page(*args)
    except ValueError:
        continue
    raise AssertionError(args)
print("Installed wheel matched all", len(cases), "Rust renders, notebook display bundles and pages.")
PY
