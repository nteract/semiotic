#!/usr/bin/env python3
"""Certify a native circular-optimal result over every permitted return-side assignment."""
import argparse
import json
import os
from pathlib import Path
import shutil
import sys
import tempfile

sys.dont_write_bytecode = True
from check import AXIOMS, HERE, VERSION, fields, integer, list_of, read_json, require, run, sha
from check_return_tracks import circular_frame, projection, side_theorem

MODEL = HERE / "CircularAssignment.lean"
PACK = HERE / "ReturnTracks.lean"


def literal(items):
    return "[" + ", ".join(map(str, items)) + "]"


def side(value):
    require(value in ("top", "bottom"), "unknown side")
    return "true" if value == "top" else "false"


def prepare(request, result):
    fields(request, {"kind", "nodes", "edges", "routing", "extraTracks", "includeScene"})
    require(request["kind"] == result["kind"] == "circular-optimal" and result["version"] == 1, "wrong profile")
    require(type(request.get("includeScene", False)) is bool, "expected includeScene boolean")
    options = request.get("routing", {})
    graph = dict(version=1, kind="circular", nodes=request["nodes"], edges=request["edges"])
    frame = circular_frame(graph)
    cols = max(n["layer"] for n in frame["nodes"]) + 1
    order = [[n["id"] for n in frame["nodes"] if n["layer"] == j] for j in range(cols)]
    require(order == result["order"], "changed authored order or inferred column")
    req = dict(graph=graph, order=order, routing=options)
    _, marks = projection(req, result["routing"])
    pins = options.get("sides", {})
    rank = {node: i for col in order for i, node in enumerate(col)}
    rows = max(map(len, order))
    records = []
    sides = []
    depth = [0] * cols
    for r in marks:
        a, b = r["startColumn"], r["endColumn"] + 1
        if r["mode"] == "full":
            for j in range(a, b):
                depth[j] += 1
        else:
            a = b = 0
        top = rank[r["source"]] + rank[r["target"]]
        bottom = 2*(rows-1)-top
        pin = pins.get(r["id"], options.get("side", "both"))
        data = (a, b, str(pin != "bottom").lower(), str(pin != "top").lower(),
                r["value"]*(top+2), r["value"]*(bottom+2))
        records.append("⟨" + ", ".join(map(str, data)) + "⟩")
        sides.append(side(r["side"]))
    n = len(marks)
    minimum = integer(result["minimumPeak"], 256)
    cap = integer(result["trackCap"], 256)
    require(cap == min(max(depth), minimum + integer(request.get("extraTracks", 0), 256)), "incorrect track allowance")
    actual = max(len(result["routing"]["tracks"][s]) for s in ("top", "bottom"))
    require(integer(result["peakTracks"], 256) == integer(result["metrics"]["peakTracks"], 256) == actual <= cap,
            "incorrect packed peak")
    value = integer(result["metrics"]["access"], 2**53-1)
    require(integer(result["upperBound"], 2**53-1) == integer(result["lowerBound"], 2**53-1) == value and
            integer(result["gap"]) == 0 and result["optimal"] is True, "incorrect score interval")
    evidence = result["evidence"]
    minimal = [side(s) for s in list_of(evidence["minimumSides"], 256)]
    require(len(minimal) == n, "minimum witness missing a return")
    src = f"""import CircularAssignment
import ReturnTracks
import AxiomPolicy
open CircularAssignment ReturnTracks
namespace CircularCertificate
set_option maxHeartbeats 0
set_option maxRecDepth 100000
def links : Links {n} := ({literal(records)} : List Link).get
def winner : Sides {n} := ({literal(sides)} : List Bool).get
def narrow : Sides {n} := ({literal(minimal)} : List Bool).get
"""
    for goal in ("peak", "access"):
        for key in ("top", "bottom"):
            raw = list_of(evidence[goal+"Prices"][key], cols)
            require(len(raw) == cols, "incorrect dual price count")
            amounts = [integer(v, 2**53-1) for v in raw]
            src += f"def {goal}{key} : Prices {cols} := ({literal(amounts)} : List Nat).get\n"
    src += f"""
theorem minimumTrackCount : Fits {cols} links narrow {minimum} ∧
    ∀ s m, Fits {cols} links s m → {minimum} ≤ m := by
  apply minimumPeak links narrow {minimum} peaktop peakbottom
  · unfold Fits
    decide +kernel
  · decide +kernel

theorem minimumAccessCost : Fits {cols} links winner {cap} ∧
    access links winner true = {value} ∧ ∀ s, Fits {cols} links s {cap} → {value} ≤ access links s true := by
  have ok := minimumAccess links winner {cap} accesstop accessbottom
    (by unfold Fits; decide +kernel) (by decide +kernel)
  have exactCost : access links winner true = {value} := by decide +kernel
  exact ⟨ok.1, exactCost, fun s fit => exactCost ▸ ok.2 s fit⟩
"""
    for label in ("top", "bottom"):
        decl, _ = side_theorem(label, cols, marks, result["routing"])
        src += decl
    roots = ["CircularAssignment.weakDual", "CircularAssignment.splitMinimum", "CircularCertificate.minimumTrackCount",
             "CircularCertificate.minimumAccessCost", "CircularCertificate.topMinimum", "CircularCertificate.bottomMinimum"]
    src += "end CircularCertificate\nrun_cmd auditGuarantees [" + ", ".join("``"+k for k in roots) + "]\n"
    return src, roots, dict(columns=cols, returns=n, minimumPeak=minimum, trackCap=cap, access=value)


def compile_models(work):
    env = os.environ.copy()
    env["LEAN_PATH"] = os.pathsep.join([str(work), env.get("LEAN_PATH", "")])
    require(run(["lean", "--version"], work, env).startswith("Lean (version " + VERSION + ","), "unexpected Lean version")
    for file in (PACK, MODEL, AXIOMS):
        shutil.copyfile(file, work / file.name)
        run(["lean", "-DwarningAsError=true", "-o", file.stem + ".olean", file.name], work, env)
    return env


def replay(work, env, request, result, request_hash, result_hash):
    src, roots, facts = prepare(request, result)
    (work/"CircularCertificate.lean").write_text(src)
    run(["lean", "-DwarningAsError=true", "-o", "CircularCertificate.olean", "CircularCertificate.lean"], work, env)
    run(["sh", str(HERE.parent/"recheck-export.sh"), "CircularCertificate", *roots], work, env)
    return dict(format="semiotic-joint-circular-routing/1", status="lean-verified",
                scope="all-permitted-sides-fixed-rows-and-visibility", **facts,
                requestSha256=request_hash, resultSha256=result_hash, modelSha256=sha(MODEL.read_bytes()),
                packModelSha256=sha(PACK.read_bytes()), bridgeSha256=sha(Path(__file__).read_bytes()),
                projectionSha256=sha((HERE/"check_return_tracks.py").read_bytes()),
                certificateSha256=sha(src.encode()), theorems=roots, leanVersion=VERSION)


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("request", type=Path)
    cli.add_argument("result", type=Path)
    cli.add_argument("--work", type=Path, help="keep declarations and receipt in a new directory")
    args = cli.parse_args()
    request, rq = read_json(args.request, 512*1024)
    result, rs = read_json(args.result, 16*1024*1024)
    with tempfile.TemporaryDirectory(prefix="circular-dual-") as tmp:
        work = args.work.resolve() if args.work else Path(tmp)
        if args.work:
            work.mkdir(parents=True)
        receipt = replay(work, compile_models(work), request, result, rq, rs)
        if args.work:
            (work/"receipt.json").write_text(json.dumps(receipt, indent=2)+"\n")
        print(json.dumps(receipt, sort_keys=True))


if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError, KeyError, TypeError, IndexError, OverflowError) as e:
        sys.exit(f"Circular certificate rejected: {e}")
