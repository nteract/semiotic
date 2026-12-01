#!/usr/bin/env python3
"""Check the process chart's crossing and unrelated-band scores in time units and SVG coordinates."""
import argparse
from fractions import Fraction
import json
import re
import os
from pathlib import Path
import shutil
import sys
import tempfile

sys.dont_write_bytecode = True
from check import AXIOMS, HERE, VERSION, fields, integer, normalize, read_json, require, run, sha

MODEL = HERE / "ProcessClearance.lean"


def decimal(value):
    text = str(value)
    require(type(value) in (str, int, float) and len(text) <= 64 and
            re.fullmatch(r"[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?", text),
            "expected an SVG decimal coordinate")
    exponent = re.search(r"[eE]([+-]?[0-9]+)", text)
    require(exponent is None or abs(int(exponent[1])) <= 325, "SVG coordinate outside binary64 range")
    return Fraction(text)


def coordinate(value):
    if isinstance(value, int):
        return str(value)
    return f"({value.numerator}/{value.denominator} : ℚ)" if value.denominator != 1 else str(value.numerator)


def record(fields):
    return "⟨" + ", ".join(coordinate(x) for x in fields) + "⟩"


def lean_list(values):
    return "[" + ", ".join(values) + "]"


def quadrilateral(path):
    words = path.split()
    require(len(words) == 13 and [words[i] for i in (0, 3, 6, 9, 12)] == ["M", "L", "L", "L", "Z"],
            "expected a straight four-vertex ribbon")
    p = [(decimal(words[i]), decimal(words[i + 1])) for i in (1, 4, 7, 10)]
    require(p[0][0] == p[3][0] and p[1][0] == p[2][0] and p[0][0] < p[1][0] and
            p[0][1] < p[3][1] and p[1][1] < p[2][1], "invalid ribbon geometry or vertex order")
    return p


def near(actual, expected):
    # The separate pixel-space bounding boxes are retained for chart labels.
    return abs(actual - expected) <= Fraction(1, 10**10)


def prepare(request, result):
    require(request.get("kind") == "process" and result.get("kind") == "process", "expected process layout")
    fields(request, {"kind", "nodes", "edges", "goals", "budget"})
    graph = dict(version=1, kind="process", nodes=request["nodes"], edges=request["edges"],
                 budget=request.get("budget", 512))
    ids, _, _, _, frame = normalize(graph)
    edges = frame["edges"]
    transfers = [record([ids[e["source"]], ids[e["target"]], e["startTime"], e["endTime"], e["value"]]) for e in edges]
    smallest = min((e["startTime"] for e in edges), default=0)
    largest = max((e["endTime"] for e in edges), default=1)
    size = max((e["value"] for e in edges), default=1)
    def x(t):
        return 76 + Fraction(508 * (t - smallest), largest - smallest)
    def transform(mark):
        matrix = re.fullmatch(r"matrix\(([^()]+)\)", mark["transform"])
        require(matrix is not None, "missing shared process transform")
        entries = list(map(decimal, matrix[1].replace(",", " ").split()))
        require(len(entries) == 6, "expected a two-dimensional SVG affine transform")
        a, b, c, d, tx, ty = entries
        require(b == c == 0 and tx == 76 and ty == 45 and a > 0 and d > 0 and
                float(a) == 508 / (largest-smallest) and float(d) == 1 / size,
                "process matrix contradicts the chart domain, scale or origin")
        return a, d, tx, ty
    intervals = {}
    for v in ids:
        attached = [e for e in edges if e["source"] == v or e["target"] == v]
        intervals[v] = (min((e["startTime"] for e in attached), default=smallest),
                        max((e["endTime"] for e in attached), default=largest))
    source = """import ProcessClearance
import AxiomPolicy
open ProcessClearance
namespace ProcessCertificate
set_option maxRecDepth 100000
set_option maxHeartbeats 50000000
"""
    source += "def transfers : List Transfer := " + lean_list(transfers) + "\n"
    candidates = result["candidates"]
    require(candidates and len(candidates) <= 16, "expected displayed candidates")
    roots = ["ProcessClearance.sign_change_meets", "ProcessClearance.ribbon_meets_band_iff"]
    selected = integer(result["ranking"]["selected"], len(candidates) - 1)
    summaries = []
    for index, c in enumerate(candidates):
        require(len(c["order"]) == 1 and sorted(c["order"][0]) == sorted(ids), "invalid process row order")
        ranks = {n: j for j, n in enumerate(c["order"][0])}
        rows = [ranks[n] for n in ids]
        y = {n: Fraction(45 + 56 * rank) for n, rank in ranks.items()}
        scene = c["scene"]
        require([v["id"] for v in scene["nodes"]] == list(ids), "lost or reordered activity bands")
        require([r["id"] for r in scene["edges"]] == [e["id"] for e in edges], "lost or reordered transfers")
        rects, ribbons = [], []
        shared_matrix = transform(scene["nodes"][0])
        sx, sy, tx, ty = shared_matrix
        # Apply the emitted common SVG map in exact decimal rationals before
        # asking Lean to count intersections. Rounding individual vertices
        # here would recreate false strict inversions at shared time cuts.
        def painted_x(coordinate):
            return tx + sx * coordinate
        def painted_y(coordinate):
            return ty + sy * coordinate
        for node in scene["nodes"]:
            n = node["id"]
            require(node["shape"] == "rect", "expected an activity band")
            left, top, width, height = (decimal(node[k]) for k in ("left", "top", "width", "height"))
            a, b = intervals[n]
            require(near(left, x(a)) and near(left + width, x(b)) and near(top, y[n]-7) and
                    near(top+height, y[n]+7), "activity band contradicts authored time range or row")
            require(transform(node) == shared_matrix, "activity and transfer matrices must agree")
            raw = node["localRect"]
            l, high, w, h = (decimal(raw[k]) for k in ("x","y","width","height"))
            require((l, high, w, h) == (a - smallest, (56*ranks[n]-7)*size, b-a, 14*size),
                    "local activity rectangle contradicts its time or row")
            rects.append(record([ids[n], painted_x(l), painted_x(l+w), painted_y(high), painted_y(high+h)]))
        for r, e in zip(scene["edges"], edges):
            require(r["shape"] == "ribbon" and all(r[k] == e[k] for k in ("source", "target")) and
                    all(integer(r[k]) == e[k] for k in ("value", "startTime", "endTime")),
                    "displayed transfer contradicts source data")
            p, q, s, t = quadrilateral(r["path"])
            a, b = e["source"], e["target"]
            half = 7 * e["value"]
            src = 56 * ranks[a] * size
            dst = 56 * ranks[b] * size
            require(transform(r) == shared_matrix, "activity and transfer matrices must agree")
            require((p[0],q[0],p[1],t[1],q[1],s[1]) == (
                e["startTime"]-smallest,e["endTime"]-smallest,src-half,src+half,dst-half,dst+half),
                "ribbon endpoints or width contradict source, row, or time")
            ribbons.append(record([ids[a], ids[b], painted_x(p[0]), painted_x(q[0]),
                                   painted_y(p[1]), painted_y(t[1]), painted_y(q[1]), painted_y(s[1])]))
        metrics = c["metrics"]
        pool_index = integer(c["poolIndex"], len(result["comparison"]["metrics"]) - 1)
        require(metrics == result["comparison"]["metrics"][pool_index], "displayed scores differ from compared scores")
        cross = integer(metrics["avoidCrossings"])
        room = integer(metrics["leaveRoom"])
        root = f"shape{index}"
        source += f"""
def bands{index} : List Band := {lean_list(rects)}
def ribbons{index} : List Ribbon := {lean_list(ribbons)}
theorem {root} : timeScore {lean_list(map(str,rows))} transfers = ({cross}, {room}) ∧
    score ribbons{index} bands{index} = ({cross}, {room}) := by decide +kernel
"""
        roots.append("ProcessCertificate." + root)
        summaries.append(dict(poolIndex=pool_index, avoidCrossings=cross, leaveRoom=room))
    source += "end ProcessCertificate\nrun_cmd auditGuarantees [" + ",".join("``" + r for r in roots) + "]\n"
    return source, roots, selected, summaries


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("request", type=Path)
    cli.add_argument("result", type=Path)
    cli.add_argument("--work", type=Path, help="retain replay in a new directory")
    args = cli.parse_args()
    request, req_hash = read_json(args.request, 512*1024)
    result, result_hash = read_json(args.result, 32*1024*1024)
    source, roots, selected, scores = prepare(request, result)
    with tempfile.TemporaryDirectory(prefix="semiotic-process-clearance-") as temp:
        work = args.work.resolve() if args.work else Path(temp)
        if args.work:
            work.mkdir(parents=True)
        env = os.environ.copy()
        env["LEAN_PATH"] = os.pathsep.join([str(work), env.get("LEAN_PATH", "")])
        require(run(["lean", "--version"], work, env).startswith("Lean (version " + VERSION + ","), "unexpected Lean version")
        for path in (MODEL, AXIOMS):
            shutil.copyfile(path, work / path.name)
            run(["lean", "-DwarningAsError=true", "-o", path.stem + ".olean", path.name], work, env)
        (work / "ProcessCertificate.lean").write_text(source)
        run(["lean", "-DwarningAsError=true", "-o", "ProcessCertificate.olean", "ProcessCertificate.lean"], work, env)
        run(["sh", str(HERE.parent / "recheck-export.sh"), "ProcessCertificate", *roots], work, env)
        receipt = dict(format="semiotic-process-clearance/1", status="lean-verified", scope="time-and-drawn-process-scores",
                       selected=selected, candidates=scores, requestSha256=req_hash, resultSha256=result_hash,
                       modelSha256=sha(MODEL.read_bytes()), bridgeSha256=sha(Path(__file__).read_bytes()),
                       certificateSha256=sha(source.encode()), theorems=roots, leanVersion=VERSION)
        wire = json.dumps(receipt, sort_keys=True)
        if args.work:
            (work / "receipt.json").write_text(wire + "\n")
        print(wire)


if __name__ == "__main__":
    try:
        main()
    except (ValueError, TypeError, KeyError, OSError, IndexError, AttributeError, ZeroDivisionError, OverflowError) as error:
        sys.exit(f"Process clearance certificate rejected: {error}")
