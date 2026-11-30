"""Check the actual exported SVG against the semantic chart from the scene CLI."""
import json
import math
import re
import sys
import xml.etree.ElementTree as ET

data = json.load(sys.stdin)
scene = data["scene"]
chart = scene["presentation"]
svg = ET.fromstring(data["svg"])
ns = "{http://www.w3.org/2000/svg}"


def view_box(node):
    return [float(n) for n in node.attrib["viewBox"].split()]


def translation(node):
    match = re.fullmatch(r"translate\(([^ ]+) ([^ ]+)\)", node.attrib["transform"])
    assert match is not None
    return [float(n) for n in match.groups()]


assert svg.tag == ns + "svg" and svg.attrib["role"] == "img"
assert int(svg.attrib["data-source-revision"]) == scene["sourceRevision"]
assert svg.findtext(ns + "title") == chart["title"]
counts = chart["evidence"]
assert svg.findtext(ns + "desc") == (
    f"{counts['drawn']} of {counts['retained']} records plotted. {counts['omitted']} omitted."
)
viewport = chart["viewport"]
assert view_box(svg) == [0, 0, viewport["width"], viewport["height"]]
assert [float(svg.attrib[key]) for key in ("width", "height")] == view_box(svg)[2:]
plot = chart["plotRect"]
group = svg.find(ns + "g")
assert translation(group) == [plot["x"], plot["y"]]
assert [child.attrib["data-layer"] for child in group] == chart["layers"]
axes, marks, labels, legend = list(group)
for field in ("x", "y"):
    ticks = chart["axes"][field]["ticks"]
    nodes = axes.findall(f"{ns}g[@data-axis='{field}']")
    assert len(nodes) == len(ticks)
    for node, tick in zip(nodes, ticks):
        assert node.find(ns + "path") is not None
        assert node.findtext(ns + "text") == tick["label"]
        expected = [tick["pixel"], plot["height"]] if field == "x" else [0, tick["pixel"]]
        assert translation(node) == expected
        assert all(math.isfinite(n) for n in expected)

assert chart["markClip"] == "plotRect"
assert marks.tag == ns + "svg" and marks.attrib["overflow"] == "hidden"
assert [float(marks.attrib[key]) for key in ("width", "height")] == [plot["width"], plot["height"]]
assert view_box(marks) == [0, 0, plot["width"], plot["height"]]
assert marks.attrib["fill"] == chart["legend"]["fill"]
points = marks.findall(ns + "circle")
assert len(points) == counts["drawn"] == len(scene["marks"])
names = dict(scene["sourceMap"])
for point, (handle, x, y) in zip(points, scene["marks"]):
    assert int(point.attrib["data-record-id"]) == handle
    assert point.attrib["data-source-id"] == str(names[handle])
    assert float(point.attrib["cx"]) == x and float(point.attrib["cy"]) == y
    assert float(point.attrib["r"]) == chart["legend"]["radius"] > 0
    assert (point.get("data-selected") == "true") == (handle == chart["selected"])
    if handle == chart["selected"]:
        assert point.get("stroke") and float(point.get("stroke-width")) > 0
assert [text.text for text in labels.findall(ns + "text")] == [
    chart["title"], chart["axes"]["y"]["label"], chart["axes"]["x"]["label"]
]
assert legend.findtext(ns + "text") == chart["legend"]["label"]
symbol = legend.find(ns + "circle")
assert symbol.attrib["fill"] == marks.attrib["fill"]
assert float(symbol.attrib["r"]) == chart["legend"]["radius"]
