"""Enumerate every ordered rooted tree with at most eight nodes, once each."""
import json
import math
import subprocess


def trees(depths=(0,)):
    # Each preorder depth string identifies one plane rooted tree. A new
    # nonroot node can descend one level or return to any earlier positive depth.
    yield depths
    if len(depths) < 8:
        for depth in range(1, depths[-1] + 2):
            yield from trees((*depths, depth))


def nodes_for(depths):
    nodes = []
    path = []
    for i, depth in enumerate(depths):
        node = {"id": str(i)}
        if depth:
            node["parent"] = path[depth - 1]
        nodes.append(node)
        path[depth:] = [node["id"]]
    return nodes


def census(binary):
    """Measure all scenes through the public native author entry point."""
    reports = {}
    for kind in ("tree", "cluster"):
        horizontal = {"improved": 0, "tied": 0, "midpointMillipixels": 0, "optimizedMillipixels": 0}
        straight = {"shorter": 0, "longer": 0, "tied": 0, "midpointPixels": 0.0, "optimizedPixels": 0.0}
        for depths in trees():
            request = {"kind": kind, "nodes": nodes_for(depths), "goals": {}}
            def draw(policy):
                wire = json.dumps({**request, "branchPlacement": policy}).encode()
                result = json.loads(subprocess.check_output([str(binary), "author"], input=wire))
                return result["candidates"][0]["scene"]
            scene = draw("shortest-horizontal")
            centered = draw("centered")
            receipt = scene["branchPlacement"]
            x = {n["id"]: n["x"] for n in scene["nodes"]}
            y = {n["id"]: n["y"] for n in scene["nodes"]}
            old_x = {n["id"]: n["x"] for n in centered["nodes"]}
            assert y == {n["id"]: n["y"] for n in centered["nodes"]}
            branches = [(e["source"], e["target"]) for e in scene["edges"]]
            assert branches == [(e["source"], e["target"]) for e in centered["edges"]]
            before, after = centered["branchPlacement"]["horizontalTravel"], receipt["horizontalTravel"]
            # Recount both costs from the actual branch pairs and coordinates.
            def horizontal_travel(xs):
                return sum(abs(round(xs[a] * 1000) - round(xs[b] * 1000)) for a, b in branches)
            assert before == horizontal_travel(old_x)
            assert after == horizontal_travel(x) == receipt["lowerBound"] <= before
            horizontal["improved" if after < before else "tied"] += 1
            horizontal["midpointMillipixels"] += before
            horizontal["optimizedMillipixels"] += after

            def ink(xs):
                return sum(math.hypot(xs[a] - xs[b], y[a] - y[b]) for a, b in branches)
            baseline, actual = ink(old_x), ink(x)
            # Equal layouts can differ at floating-point evaluation precision.
            if abs(baseline - actual) < 1e-9:
                straight["tied"] += 1
            elif actual < baseline:
                straight["shorter"] += 1
            else:
                straight["longer"] += 1
            straight["midpointPixels"] += baseline
            straight["optimizedPixels"] += actual
        assert horizontal["improved"] + horizontal["tied"] == 626
        for key in ("midpointPixels", "optimizedPixels"):
            straight[key] = round(straight[key], 3)
        reports[kind] = {"horizontalTravel": horizontal, "straightLineLength": straight}
    return {"shapesPerChart": 626, "maximumNodes": 8, **reports}
