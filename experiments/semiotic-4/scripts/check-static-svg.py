"""Check painted SVG from native/WASM parity against semantic plot geometry."""

import json
import re
import sys
import xml.etree.ElementTree as ET


def name(element):
    return element.tag.rsplit("}", 1)[-1]


def coordinate(element, key):
    return float(element.attrib[key])


def check(frame):
    scene = frame["scene"]
    svg = ET.fromstring(frame["svg"])
    assert svg.tag == "{http://www.w3.org/2000/svg}svg"
    assert svg.find("{*}title").text == scene["labels"]["title"]
    assert svg.find("{*}desc").text.startswith(
        f"{len(scene['navigation'])} of {len(scene['rows'])} records plotted."
    )
    assert [float(t) for t in svg.attrib["viewBox"].split()] == [
        0, 0, scene["viewport"]["width"], scene["viewport"]["height"]
    ]
    assert not any(name(e) in {"script", "foreignObject"} for e in svg.iter())
    layer = svg.find(".//{*}svg[@data-layer='marks']")
    assert layer.attrib["overflow"] == "hidden"
    assert [coordinate(layer, k) for k in ("width", "height")] == [
        scene["plot"]["width"], scene["plot"]["height"]
    ]
    marks = [p for p in layer if "data-source-id" in p.attrib]
    assert [m.attrib["data-source-id"] for m in marks] == scene["navigation"]
    assert all(m.attrib["tabindex"] == "0" for m in marks)
    if scene["chart"] == "line":
        points = [p for segment in scene["segments"] for p in segment]
        assert len(marks) == len(points)
        for mark, point in zip(marks, points):
            assert name(mark) == "circle"
            assert coordinate(mark, "cx") == point["x"]
            assert coordinate(mark, "cy") == point["y"]
        paths = layer.findall("{*}path")
        runs = [run for run in scene["segments"] if len(run) > 1]
        assert len(paths) == len(runs)
        for path, run in zip(paths, runs):
            d = path.attrib["d"]
            commands = re.findall(r"([ML])([^ML]+)", d)
            assert "".join(cmd + pair for cmd, pair in commands) == d
            assert [cmd for cmd, _ in commands] == ["M"] + ["L"] * (len(run) - 1)
            assert [list(map(float, xy.split())) for _, xy in commands] == [
                [p["x"], p["y"]] for p in run
            ]
    else:
        assert len(marks) == len(scene["bars"])
        for mark, bar in zip(marks, scene["bars"]):
            assert name(mark) == "rect"
            for key in ["x", "width"]:
                assert coordinate(mark, key) == bar[key]
            if bar["value"] == 0:
                assert mark.attrib["data-value"] == "0"
                height, y = coordinate(mark, "height"), coordinate(mark, "y")
                assert 0 < height <= 1 and y <= scene["baseline"] <= y + height
            else:
                assert coordinate(mark, "y") == bar["y"]
                assert coordinate(mark, "height") == bar["height"]
    for axis in ["x", "y"]:
        labels = [group.find("{*}text").text for group in svg.iter() if group.get("data-axis") == axis]
        assert labels == [t["label"] for t in scene["ticks"][axis]]


for emitted in json.load(sys.stdin):
    check(emitted)
