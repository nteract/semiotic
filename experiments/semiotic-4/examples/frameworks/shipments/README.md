# A delivery correction in two views

In the review kit run `node preview.mjs vue` or `node preview.mjs angular`. Use a route and a stack segment to explain the change. Try the same task with the tables. Identify the supplier, the affected branches and the change in total volume. Can these aggregates identify an individual shipment?

The two apps derive both views from [routes.json](routes.json) using [shipments.mts](shipments.mts). The route IDs identify supplier–branch pairs. The entries are already grouped. No per-book or shipment ID is available. In the source checkout, `semiotic-xtask check framework-chart-feeds` builds both apps from the packed adapters.

## Python author exercise

Use the matching platform wheel from the same revision’s native delivery run. Check its digest against the supplied SHA256SUMS. In a clean virtual environment install it with `python -m pip install --no-index path/to/the-wheel.whl` using its actual filename. Run the following from the directory containing routes.json, in a notebook or a script. A local file is the only input. No browser, npm or Rust compiler is required.

```python
import json
from pathlib import Path
from semiotic_native import render

routes = json.loads(Path("routes.json").read_text())
suppliers = list(dict.fromkeys(row["source"] for row in routes))
branches = list(dict.fromkeys(row["target"] for row in routes))
plot = {"width": 288, "height": 184}

def views(stage):
    edges = [dict(id=r["id"], source=r["source"], target=r["target"], value=r[stage]) for r in routes]
    flow = render({"kind": "sankey", "plot": plot,
                   "nodes": [{"id": name} for name in suppliers + branches], "edges": edges})
    rows = [{"id": branch, "values": [
        sum(e["value"] for e in edges if e["target"] == branch and e["source"] == supplier)
        for supplier in suppliers]} for branch in branches]
    bars = render({"version": 1, "chart": "stacked-bar", "plot": plot,
                   "data": {"series": suppliers, "rows": rows}})
    return flow, bars

for stage in ("before", "after"):
    flow, bars = views(stage)
    for name, chart in (("routes", flow), ("branches", bars)):
        Path(name + "-" + stage + ".svg").write_text(chart.svg)
        print(stage, name, [row["cells"] for row in chart.semantic_scene["table"]["rows"]])
```

Inspect the four SVG files or display `flow` and `bars` in separate notebook cells. Check the printed values against the images. Split one route into two rows with distinct IDs and the same combined counts. Predict which view and which table will change, then repeat. Keep this separate from any timed reader session.
