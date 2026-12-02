#!/usr/bin/env python3
"""Check known DAG geometry and reject tampered Rust results through the public replay entry point."""

import argparse
from copy import deepcopy
import json
from pathlib import Path
import subprocess
import sys
import tempfile

CHECKER = Path(__file__).resolve().with_name("check.py")


def node_id(position):
    layer, row = position
    return f"{layer}/{row}"


def dag(first, second):
    """Make the authored positions equal the specified integer coordinates."""
    points = [*first, *second]
    nodes = []
    for layer in range(max(x for x, _ in points) + 1):
        last_row = max((y for x, y in points if x == layer), default=0)
        nodes.extend(dict(id=node_id((layer, row)), layer=layer) for row in range(last_row + 1))
    edges = [dict(id=str(i), source=node_id(start), target=node_id(end), value=1)
             for i, (start, end) in enumerate([first, second])]
    return dict(version=1, kind="dag", priority="clearance", nodes=nodes, edges=edges, budget=1)


def replay(work, request, response, rejected_by=None):
    original = work / "request.json"
    result = work / "result.json"
    original.write_text(json.dumps(request))
    result.write_text(json.dumps(response))
    p = subprocess.run([sys.executable, str(CHECKER), str(original), str(result),
                        "--cache", str(work / "cache")], capture_output=True, text=True)
    if rejected_by is not None:
        if p.returncode == 0 or p.stdout or rejected_by not in p.stderr:
            raise AssertionError(f"expected rejection containing {rejected_by!r}: {p.stdout} {p.stderr}")
        return
    if p.returncode != 0:
        raise AssertionError(p.stderr)
    receipt = json.loads(p.stdout)
    geometry = {f"NetworkOptimality.{name}_iff" for name in ["dagCrossing", "nodeObstruction", "edgeObstruction"]}
    if not geometry.issubset(receipt["theorems"]):
        raise AssertionError("DAG receipt omits a rational geometry theorem")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("binary", type=Path)
    args = parser.parse_args()
    # The notable rows in the first example are 1/3 and 2/3 at the
    # boundaries of the common interval. Integer truncation loses this crossing.
    cases = [
        ("fractional crossing", ((0, 0), (3, 1)), ((1, 1), (2, 0)), 1, 0),
        ("outside shared interval", ((0, 0), (4, 4)), ((1, 3), (2, 3)), 0, 2),
        ("touch at overlap boundary", ((0, 0), (4, 4)), ((1, 2), (2, 2)), 0, 2),
        ("collinear", ((0, 0), (4, 4)), ((1, 1), (3, 3)), 0, 3),
        ("zero-width overlap", ((0, 0), (2, 3)), ((2, 1), (3, 0)), 0, 0),
        ("collinear links sharing a source", ((0, 0), (3, 3)), ((0, 0), (2, 2)), 0, 2),
        ("diverging links sharing a source", ((0, 0), (2, 2)), ((0, 0), (1, 0)), 0, 0),
        ("duplicate links", ((0, 0), (1, 1)), ((0, 0), (1, 1)), 0, 1),
    ]
    with tempfile.TemporaryDirectory(prefix="semiotic-network-regressions-") as temp:
        work = Path(temp)
        for title, first, second, crossings, obstructions in cases:
            request = dag(first, second)
            binary = subprocess.run([str(args.binary.resolve())], input=json.dumps(request),
                                    check=True, text=True, capture_output=True)
            result = json.loads(binary.stdout)
            score = result["authored"]["score"]
            if (score["crossings"], score["obstructions"]) != (crossings, obstructions):
                raise AssertionError(f"wrong authored counts for {title}: {score}")
            replay(work, request, result)
            print(f"Rust, Lean and nanoda agreed on {title}", flush=True)

        # These changes run through the JSON bridge and theorem elaboration as
        # though they were real results, including the frame the gallery draws.
        stale = deepcopy(result)
        stale["graph"]["edges"][0]["source"] = "other"
        replay(work, request, stale, "result graph contradicts the request")
        wrong = deepcopy(result)
        wrong["optimized"]["score"]["span"] += 1
        replay(work, request, wrong, "proved that the proposition")
        duplicate = deepcopy(result)
        duplicate["optimized"]["order"][0].append(duplicate["optimized"]["order"][0][0])
        replay(work, request, duplicate, "proved that the proposition")
        invalid = dict(request, overflowSide="top")
        replay(work, invalid, result, "unexpected overflow settings")
    print("Rejected stale frame, incorrect score, duplicate node and malformed request")


if __name__ == "__main__":
    main()
