"""Read the SVG exported by the scatter CLI for the native conformance check."""
import json
import math
import sys
import xml.etree.ElementTree as ET

svg = ET.parse(sys.stdin).getroot()
ns = "{http://www.w3.org/2000/svg}"
assert svg.tag == ns + "svg", "expected an SVG document"
marks = []
for point in svg.iter(ns + "circle"):
    radius = float(point.attrib["r"])
    assert math.isfinite(radius) and radius > 0, "expected a visible circle"
    marks.append([int(point.attrib["data-record-id"]), float(point.attrib["cx"]), float(point.attrib["cy"])])

print(json.dumps({
    "role": svg.attrib["role"],
    "viewBox": [float(component) for component in svg.attrib["viewBox"].split()],
    "revision": int(svg.attrib["data-source-revision"]),
    "title": svg.findtext(ns + "title", ""),
    "description": svg.findtext(ns + "desc", ""),
    "marks": marks,
}, allow_nan=False))
