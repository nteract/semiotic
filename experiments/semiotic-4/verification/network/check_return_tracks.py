#!/usr/bin/env python3
"""Certify the track count of an actual Rust circular return plan, on each chosen side."""
import argparse
import json
import math
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

sys.dont_write_bytecode = True
from check import AXIOMS, HERE, VERSION, fields, integer, list_of, normalize, read_json, require, run, sha

MODEL = HERE / "ReturnTracks.lean"


def inferred_columns(node_ids, edges):
    # Reconstruct the feedback ordering using exact integer flow. Then compact
    # by longest forward paths in that order. Self-loops always return.
    active = set(node_ids)
    left, right = [], []
    while active:
        net = {i: [0, 0] for i in active}
        for e in edges:
            a, b = e["source"], e["target"]
            if a != b and a in active and b in active:
                net[a][1] += e["value"]
                net[b][0] += e["value"]
        def priority(i):
            incoming, outgoing = net[i]
            if not outgoing:
                return 0, 0, i
            if not incoming:
                return 1, 0, i
            return 2, incoming - outgoing, i
        chosen = min(active, key=priority)
        (left if net[chosen][1] else right).append(chosen)
        active.remove(chosen)
    sequence = left + right[::-1]
    ranks = {i: rank for rank, i in enumerate(sequence)}
    columns = dict.fromkeys(sequence, 0)
    for source in sequence:
        for e in edges:
            target = e["target"]
            if e["source"] == source and ranks[source] < ranks[target]:
                columns[target] = max(columns[target], columns[source] + 1)
    return columns


def circular_frame(graph):
    # Reuse version 1 ID, flow, timestamp and budget admission with neutral
    # columns. Author mode admits a long forward flow and inferred columns.
    nodes = list_of(graph["nodes"], 128)
    flat = dict(graph, nodes=[dict(n, layer=0) for n in nodes])
    _, _, _, _, frame = normalize(flat)
    if all("layer" not in node for node in nodes):
        columns = inferred_columns([n["id"] for n in nodes], frame["edges"])
    else:
        require(all("layer" in n for n in nodes), "mixed authored and inferred columns")
        columns = {n["id"]: integer(n["layer"], len(nodes) - 1) for n in nodes}
        require(set(columns.values()) == set(range(max(columns.values()) + 1)), "noncontiguous columns")
    for node in frame["nodes"]:
        node["layer"] = columns[node["id"]]
    for e in frame["edges"]:
        e["route"] = "return" if columns[e["source"]] >= columns[e["target"]] else "forward"
    return frame


def close_length(actual, expected):
    return type(actual) in (int, float) and math.isfinite(actual) and math.isclose(actual, expected, rel_tol=1e-12)


def projection(request, result):
    """Bind the formal interval family and track assignments to original link identities."""
    fields(request, {"graph", "order", "routing"})
    graph = request["graph"]
    require(graph["kind"] == "circular", "expected circular graph")
    frame = circular_frame(graph)
    columns = {node["id"]: node["layer"] for node in frame["nodes"]}
    n = max(columns.values()) + 1
    order = list_of(request["order"], 128)
    require(len(order) == n, "wrong number of columns")
    for c, group in enumerate(order):
        require(sorted(list_of(group, 128)) == sorted(k for k, v in columns.items() if v == c),
                "order must permute exactly the nodes in each fixed layer")

    options = request.get("routing", {})
    fields(options, {"side", "sides", "minValue", "maxFullLinks", "gap", "nodeFlowHeight"})
    side = options.get("side", "both")
    require(side in ("top", "bottom", "both"), "invalid side policy")
    pins = options.get("sides", {})
    require(isinstance(pins, dict), "expected per-return sides")
    min_value = integer(options.get("minValue", 0), 1_000_000)
    limit = integer(options.get("maxFullLinks", 256), 256)
    gap = integer(options.get("gap", graph.get("overflowGap", 12)), 64)
    height = integer(options.get("nodeFlowHeight", 32), 128)
    require(gap > 0 and height > 0, "expected positive gap and node flow height")
    max_load = max(1, *(max(v["incoming"], v["outgoing"]) for v in frame["nodes"]))
    unit = height / max_load
    require(integer(result["version"]) == 1 and integer(result["gap"]) == gap and close_length(result["unit"], unit),
            "wrong sizing or protocol")
    original = {e["id"]: e for e in frame["edges"] if e["route"] == "return"}
    require(all(i in original and s in ("top", "bottom") and side in ("both", s) for i, s in pins.items()),
            "invalid or conflicting side override")
    full = {e["id"] for e in sorted(original.values(), key=lambda e: (-e["value"], e["id"]))[:limit]
            if e["value"] >= min_value}
    marks = list_of(result["returns"], 256)
    require([r["id"] for r in marks] == list(original), "return links must preserve identities and order")
    require(integer(result["counts"]["full"]) == len(full) and
            integer(result["counts"]["faded"]) == len(original) - len(full), "wrong return counts")
    for r in marks:
        e = original[r["id"]]
        require(all(r[k] == e[k] for k in ("source", "target")) and integer(r["value"]) == e["value"], "changed flow")
        require(integer(r["startColumn"]) == columns[e["target"]] and integer(r["endColumn"]) == columns[e["source"]],
                "changed return span")
        require(r["side"] in ("top", "bottom") and side in ("both", r["side"])
                and pins.get(e["id"], r["side"]) == r["side"], "side policy violated")
        require(close_length(r["width"], e["value"] * unit), "wrong ribbon width")
        if e["id"] in full:
            require(r["mode"] == "full" and "fadeReason" not in r, "incorrect full return")
        else:
            reason = "belowMinimumValue" if e["value"] < min_value else "fullLinkLimit"
            require(r["mode"] == "fade" and r.get("fadeReason") == reason and r["track"] is None
                    and r["offset"] is None, "incorrect faded return")
    return n, marks


def nat_list(values):
    return "[" + ", ".join(str(v) for v in values) + "]"


def side_theorem(side, n, marks, result):
    drawn = [r for r in marks if r["side"] == side and r["mode"] == "full"]
    indexed = {r["id"]: i for i, r in enumerate(drawn)}
    tracks = list_of(result["tracks"][side], 256)
    count = len(tracks)
    slots = [integer(r["track"], 255) for r in drawn]
    require(set(slots) == set(range(count)), "missing or unused track")
    extent = 0.0
    for i, track in enumerate(tracks):
        require(integer(track["index"]) == i, "incorrect track index")
        members = [r for r in drawn if r["track"] == i]
        width = max(r["width"] for r in members)
        center = extent + result["gap"] + width / 2
        require(close_length(track["width"], width)
                and close_length(track["offset"], center)
                and all(close_length(r["offset"], center) for r in members),
                "track width or spacing disagrees with returned paths")
        extent = center + width / 2
    witness = result["witnesses"][side]
    witness_ids = list_of(witness["ids"], 256)
    require(len(witness_ids) == count, "witness size must equal track count")
    if count:
        column = integer(witness["column"], n - 1)
    else:
        require(witness["column"] is None, "empty side must have no witness column")
        column = 0
    indices = [indexed[i] for i in witness_ids]
    spans = "[" + ", ".join(f"⟨{r['startColumn']}, {r['endColumn']}⟩" for r in drawn) + "]"
    indices_lean = "[" + ", ".join(f"⟨{i}, by decide⟩" for i in indices) + "]"
    source = f"""
def {side}Spans : List Span := {spans}
def {side}Slots (i : Fin {side}Spans.length) : Nat := ({nat_list(slots)} : List Nat).get i
def {side}Witness (i : Fin {count}) : Fin {side}Spans.length :=
  ({indices_lean} : List (Fin {side}Spans.length)).get i
theorem {side}Minimum : Minimum {side}Spans {count} {side}Slots := by
  apply minimum_of_clique _ _ _ {column} {side}Witness
  · unfold Legal Overlap
    decide
  · unfold Clique Contains
    decide
"""
    return source, dict(tracks=count, column=witness["column"], ids=witness_ids)


def check(request, result, request_hash, result_hash, work):
    n, marks = projection(request, result)
    source = """import ReturnTracks
import AxiomPolicy
open ReturnTracks
namespace ReturnCertificate
set_option maxRecDepth 100000
set_option maxHeartbeats 50000000
"""
    facts = {}
    for side in ("top", "bottom"):
        proof, facts[side] = side_theorem(side, n, marks, result)
        source += proof
    roots = ["ReturnCertificate.topMinimum", "ReturnCertificate.bottomMinimum"]
    source += "end ReturnCertificate\nrun_cmd auditGuarantees [" + ",".join("``" + r for r in roots) + "]\n"
    (work / "ReturnCertificate.lean").write_text(source)
    env = os.environ.copy()
    env["LEAN_PATH"] = os.pathsep.join([str(work), env.get("LEAN_PATH", "")])
    require(run(["lean", "--version"], work, env).startswith("Lean (version " + VERSION + ","), "unexpected Lean version")
    for path in [AXIOMS, MODEL]:
        shutil.copyfile(path, work / path.name)
        run(["lean", "-DwarningAsError=true", "-o", path.stem + ".olean", path.name], work, env)
    run(["lean", "-DwarningAsError=true", "-o", "ReturnCertificate.olean", "ReturnCertificate.lean"], work, env)
    run(["sh", str(HERE.parent / "recheck-export.sh"), "ReturnCertificate", *roots], work, env)
    return dict(format="semiotic-return-tracks/1", status="lean-verified", scope="minimum-tracks-per-assigned-side",
                sides=facts, requestSha256=request_hash, resultSha256=result_hash, theorems=roots,
                modelSha256=sha(MODEL.read_bytes()), bridgeSha256=sha(Path(__file__).read_bytes()),
                certificateSha256=sha(source.encode()), leanVersion=VERSION)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("request", type=Path)
    parser.add_argument("result", nargs="?", type=Path)
    parser.add_argument("--binary", type=Path, help="run the Rust returns subcommand to produce the result")
    parser.add_argument("--work", type=Path, help="save the Lean replay, result and receipt in a new directory")
    args = parser.parse_args()
    require(bool(args.result) != bool(args.binary), "supply either a result file or --binary")
    request, request_hash = read_json(args.request, 512 * 1024)
    with tempfile.TemporaryDirectory(prefix="semiotic-return-tracks-") as temp:
        work = args.work.resolve() if args.work else Path(temp)
        if args.work:
            work.mkdir(parents=True)
        result_file = args.result
        if args.binary:
            replay = subprocess.run([str(args.binary.resolve()), "returns"], input=args.request.read_bytes(), capture_output=True)
            require(replay.returncode == 0, replay.stderr.decode(errors="replace"))
            result_file = work / "result.json"
            result_file.write_bytes(replay.stdout)
        result, result_hash = read_json(result_file, 2 * 1024 * 1024)
        receipt = check(request, result, request_hash, result_hash, work)
        wire = json.dumps(receipt, sort_keys=True)
        if args.work:
            (work / "receipt.json").write_text(wire + "\n")
        print(wire)


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, KeyError, IndexError, TypeError, OverflowError) as exc:
        sys.exit(f"Return track certificate rejected: {exc}")
