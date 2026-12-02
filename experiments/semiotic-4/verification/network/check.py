#!/usr/bin/env python3
"""Replay a Rust layout certificate against its original graph, using Lean and nanoda."""

import argparse
from collections import Counter, deque
import fcntl
import hashlib
import json
import math
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

HERE = Path(__file__).resolve().parent
MODEL = HERE / "NetworkOptimality.lean"
AXIOMS = HERE.parent / "proofs" / "AxiomPolicy.lean"
VERSION = "4.36.0"
U32 = 2**32 - 1


def require(value, message):
    if not value:
        raise ValueError(message)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def read_json(path, max_bytes=None):
    def keys(pairs):
        obj = {}
        for key, value in pairs:
            require(key not in obj, f"duplicate key {key}")
            obj[key] = value
        return obj

    if max_bytes is not None:
        require(path.stat().st_size <= max_bytes, "request exceeds 512 KiB")
    data = path.read_bytes()
    return json.loads(data.decode("utf-8"), object_pairs_hook=keys), sha(data)


def integer(value, maximum=U32):
    require(type(value) is int and 0 <= value <= maximum, "expected bounded natural number")
    return value


def name(value):
    require(isinstance(value, str) and value.strip() and len(value.encode()) <= 128, "invalid name")
    require(all(ord(c) >= 32 and not 127 <= ord(c) <= 159 for c in value), "control in name")
    return value


def list_of(value, maximum):
    require(isinstance(value, list) and len(value) <= maximum, "invalid collection")
    return value


def fields(obj, allowed):
    require(isinstance(obj, dict) and set(obj).issubset(allowed), "unexpected object or field")


def lean_list(items):
    return "[" + ", ".join(map(str, items)) + "]"


def infer_layers(count, edges):
    """Longest-path ranks. Parallel edges count separately in both indegree and removal."""
    following = [[] for _ in range(count)]
    degree = [0] * count
    for source, target, *_ in edges:
        following[source].append(target)
        degree[target] += 1
    ready = deque(i for i, n in enumerate(degree) if n == 0)
    layers = [0] * count
    visited = 0
    while ready:
        source = ready.popleft()
        visited += 1
        for target in following[source]:
            layers[target] = max(layers[target], layers[source] + 1)
            degree[target] -= 1
            if degree[target] == 0:
                ready.append(target)
    require(visited == count, "cyclic DAG input")
    return layers


def normalize(request):
    fields(request, {"version", "priority", "budget", "kind", "nodes", "edges", "overflowSide", "overflowGap"})
    require(integer(request["version"]) == 1, "unknown request version")
    kind = request["kind"]
    priority = request.get("priority", "crossings")
    side = request.get("overflowSide", "top")
    require(kind in ("process", "circular", "dag"), "unknown graph kind")
    require(priority in ("groups", "crossings", "clearance"), "unknown objective")
    require(priority != "clearance" or kind == "dag", "clearance priority requires a DAG")
    require(side in ("top", "bottom"), "unknown overflow side")
    require(integer(request.get("budget", 20_000), 100_000) > 0, "empty budget")
    if kind != "circular":
        require("overflowSide" not in request and "overflowGap" not in request, "unexpected overflow settings")
    gap = integer(request.get("overflowGap", 12), 64)
    require(gap > 0, "empty overflow gap")
    nodes = list_of(request["nodes"], 128)
    require(nodes, "empty graph")
    for node in nodes:
        fields(node, {"id", "label", "group", "layer"})
        if "label" in node:
            name(node["label"])
    ids = {name(node["id"]): i for i, node in enumerate(nodes)}
    require(len(ids) == len(nodes), "duplicate node ID")
    groups = {}
    node_groups = []
    for node in nodes:
        if "group" in node:
            group = name(node["group"])
            node_groups.append(f"some {groups.setdefault(group, len(groups))}")
        else:
            node_groups.append("none")
    edges, edge_ids = [], set()
    for e in list_of(request["edges"], 256):
        fields(e, {"id", "source", "target", "value", "startTime", "endTime"})
        edge_id = name(e["id"])
        require(edge_id not in edge_ids, "duplicate edge ID")
        edge_ids.add(edge_id)
        source, target = ids[e["source"]], ids[e["target"]]
        value = integer(e["value"], 1_000_000)
        require(value > 0, "expected positive edge value")
        start, end = 0, 0
        if kind == "process":
            start, end = integer(e["startTime"]), integer(e["endTime"])
            require(start < end and source != target, "invalid process edge")
        else:
            require("startTime" not in e and "endTime" not in e, "unexpected edge timestamps")
        edges.append((source, target, value, start, end))
    absent = all("layer" not in n for n in nodes)
    if kind == "process":
        require(absent, "unexpected process layer")
        layers = [0] * len(nodes)
    elif kind == "dag" and absent:
        layers = infer_layers(len(nodes), edges)
    else:
        layers = [integer(n["layer"], len(nodes) - 1) for n in nodes]
    require(set(layers) == set(range(max(layers) + 1)), "noncontiguous layers")
    if kind != "process":
        for source, target, *_ in edges:
            if kind == "circular" and layers[target] <= layers[source]:
                continue
            if kind == "dag":
                require(layers[source] < layers[target], "expected strictly forward DAG edge")
            else:
                require(layers[target] == layers[source] + 1, "expected adjacent forward layers")
    lean_nodes = lean_list(f"⟨{layer}, {group}⟩" for layer, group in zip(layers, node_groups))
    lean_edges = lean_list("⟨" + ", ".join(map(str, edge)) + "⟩" for edge in edges)
    graph = f"⟨.{kind}, .{priority}, .{side}, {lean_nodes}, {lean_edges}⟩"
    count = math.prod(math.factorial(n) for n in Counter(layers).values())
    # The review draws the normalized Rust frame. Bind its displayed nodes, ranks,
    # links and routing to the same original request used by the Lean objective.
    frame_nodes = []
    for node, layer in zip(nodes, layers):
        frame_node = dict(id=node["id"], label=node.get("label", node["id"]), layer=layer, incoming=0, outgoing=0)
        if "group" in node:
            frame_node["group"] = node["group"]
        frame_nodes.append(frame_node)
    frame_edges = []
    for original, (source, target, value, _, _) in zip(request["edges"], edges):
        frame_nodes[source]["outgoing"] += value
        frame_nodes[target]["incoming"] += value
        route = "transfer" if kind == "process" else "forward" if layers[source] < layers[target] else "return"
        frame_edges.append(dict(original, route=route))
    frame = dict(nodes=frame_nodes, edges=frame_edges)
    if kind == "circular":
        frame.update(overflowSide=side, overflowGap=gap)
    return ids, graph, count, priority, frame


def run(args, directory, env):
    result = subprocess.run(args, cwd=directory, env=env, text=True, stdout=subprocess.PIPE,
                            stderr=subprocess.STDOUT)
    if result.returncode:
        raise ValueError("proof replay failed:\n" + result.stdout[-4500:])
    return result.stdout


def prepare_model(cache, env):
    # CPU-intensive model compilation is shared only inside an explicit caller-owned cache.
    fingerprint = sha(MODEL.read_bytes() + AXIOMS.read_bytes() + VERSION.encode())
    library = cache / fingerprint
    library.mkdir(parents=True, exist_ok=True)
    with (library / "compile.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        for source in [MODEL, AXIOMS]:
            product = library / (source.stem + ".olean")
            ready = product.with_suffix(".ready")
            if not ready.exists():
                shutil.copyfile(source, library / source.name)
                run(["lean", "-DwarningAsError=true", "-o", product.name, source.name], library, env)
                ready.touch()
    return library


def lean_stage(stage, ids):
    order = stage["order"]
    require(isinstance(order, list) and all(isinstance(block, list) for block in order), "invalid order")
    lean_order = lean_list(lean_list(ids[v] for v in block) for block in order)
    score = stage["score"]
    require(set(score) == {"crossings", "grouping", "obstructions", "span"}, "invalid score tuple")
    components = [integer(score[k], 2**64 - 1) for k in ["crossings", "grouping", "obstructions", "span"]]
    lean_score = "⟨" + ", ".join(map(str, components)) + "⟩"
    return lean_order, lean_score


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("request", type=Path)
    parser.add_argument("result", type=Path)
    parser.add_argument("--work", type=Path, help="retain Lean declarations and receipt in a new directory")
    parser.add_argument("--cache", type=Path, help="reuse model compilation in a caller-owned directory")
    parser.add_argument("--mutations", action="store_true", help="also check three rejections on a nontrivial exact case")
    args = parser.parse_args()
    request, request_hash = read_json(args.request, max_bytes=512 * 1024)
    result, result_hash = read_json(args.result)
    ids, graph, count, priority, frame = normalize(request)
    require(integer(result["version"]) == 1 and result["kind"] == request["kind"] and
            result["priority"] == priority, "result metadata contradicts the request")
    require(json.dumps(result["graph"], sort_keys=True) == json.dumps(frame, sort_keys=True),
            "result graph contradicts the request")
    status = result["status"]
    require(status in ("exhaustive", "budget-limited"), "unknown search status")
    exact = status == "exhaustive"
    require(not exact or count <= 100_000, "exhaustive result exceeds Rust search limit")
    authored_order, authored_score = lean_stage(result["authored"], ids)
    local_order, local_score = lean_stage(result["local"], ids)
    best = result["optimized"]
    order, score = best["order"], best["score"]
    lean_order, lean_score = lean_stage(best, ids)
    require(result["blocks"] == result["authored"]["order"], "blocks contradict authored order")
    scope = "global-optimum" if exact else "baseline-dominance"
    stages = dict(authored="authored-score", local="one-swap-optimum" if exact else "baseline-dominance",
                  optimized=scope)
    statement = "Optimal" if exact else "AtLeastAuthored"
    checker = "checkOptimal" if exact else "checkBaseline"
    local_statement = "LocalOptimal" if exact else "AtLeastAuthored"
    local_checker = "checkLocal" if exact else "checkBaseline"
    source = f"""import NetworkOptimality
import AxiomPolicy
open NetworkOptimality
namespace LayoutCertificate
set_option maxRecDepth 100000
set_option maxHeartbeats 5000000
def graph : Graph := {graph}
def candidate : Layout := {lean_order}
def reported : Score := {lean_score}
def authored : Layout := {authored_order}
def authoredScore : Score := {authored_score}
def firstPass : Layout := {local_order}
def firstPassScore : Score := {local_score}
theorem checkedAuthored : authored = blocks graph ∧ score graph authored = authoredScore := by decide
theorem checkedLocal : {local_statement} graph firstPass firstPassScore :=
  {local_checker}_sound _ _ _ (by decide)
theorem checked : {statement} graph candidate reported :=
  {checker}_sound _ _ _ (by decide)
theorem checkedProgress : noWorse graph.priority (score graph candidate) (score graph firstPass) = true :=
  by decide
"""
    roots = ["LayoutCertificate.checkedAuthored", "LayoutCertificate.checkedLocal",
             "LayoutCertificate.checked", "LayoutCertificate.checkedProgress"]
    if exact:
        source += """theorem checkedPrimaryMinimum (other : Layout) (legal : Feasible (blocks graph) other) :
    primary graph.priority reported ≤ primary graph.priority (score graph other) :=
  checked.primary_minimum other legal
"""
        roots.append("LayoutCertificate.checkedPrimaryMinimum")
    if request["kind"] == "dag":
        roots.extend(["NetworkOptimality.dagCrossing_iff", "NetworkOptimality.nodeObstruction_iff",
                      "NetworkOptimality.edgeObstruction_iff"])
    mutations = []
    if args.mutations:
        require(exact, "mutation controls require a nontrivial exhaustive result")
        invalid = [block[:] for block in order]
        block = next(part for part in invalid if part)
        if len(block) > 1:
            block[1] = block[0]
        else:
            block.append(block[0])
        invalid_order = lean_list(lean_list(ids[v] for v in block) for block in invalid)
        source += f"""
def duplicate : Layout := {invalid_order}
def worse : Layout := ((orders (blocks graph)).find? (fun o =>
  !(noWorse graph.priority (score graph o) reported))).getD candidate
theorem rejectDuplicate : checkOptimal graph duplicate (score graph duplicate) = false := by decide
theorem rejectWrongScore :
    checkOptimal graph candidate {{ reported with crossings := reported.crossings + 1 }} = false := by decide
theorem rejectSuboptimal :
    feasibleB (blocks graph) worse = true ∧
    noWorse graph.priority (score graph worse) reported = false ∧
    checkOptimal graph worse (score graph worse) = false := by decide
"""
        roots.extend("LayoutCertificate." + t for t in ["rejectDuplicate", "rejectWrongScore", "rejectSuboptimal"])
        mutations = ["invalid-order", "incorrect-score", "suboptimal-order"]
    source += "run_cmd auditGuarantees [" + ", ".join("``" + r for r in roots) + "]\nend LayoutCertificate\n"

    with tempfile.TemporaryDirectory(prefix="semiotic-network-certificate-") as temp:
        work = args.work.resolve() if args.work else Path(temp)
        if args.work:
            work.mkdir(parents=True)
        env = os.environ.copy()
        version = run(["lean", "--version"], work, env)
        require(version.startswith(f"Lean (version {VERSION},"), f"expected Lean {VERSION}")
        library = prepare_model(args.cache.resolve() if args.cache else work / "lib", env)
        env["LEAN_PATH"] = os.pathsep.join([str(work), str(library), env.get("LEAN_PATH", "")])
        (work / "LayoutCertificate.lean").write_text(source, encoding="utf-8")
        run(["lean", "-DwarningAsError=true", "-o", "LayoutCertificate.olean", "LayoutCertificate.lean"], work, env)
        run(["sh", str(HERE.parent / "recheck-export.sh"), "LayoutCertificate", *roots], work, env)
        receipt = dict(format="semiotic-network-lean/1", status="lean-verified",
                       scope=scope, kind=request["kind"], stages=stages, theorems=roots,
                       priority=priority, score=score, order=order, feasibleOrders=str(count),
                       requestSha256=request_hash, resultSha256=result_hash, modelSha256=sha(MODEL.read_bytes()),
                       bridgeSha256=sha(Path(__file__).read_bytes()), certificateSha256=sha(source.encode()),
                       leanVersion=VERSION, mutationChecks=mutations)
        wire = json.dumps(receipt, sort_keys=True)
        if args.work:
            (work / "receipt.json").write_text(wire + "\n", encoding="utf-8")
        print(wire)


if __name__ == "__main__":
    try:
        main()
    except (OSError, KeyError, ValueError, TypeError, StopIteration) as exc:
        sys.exit(f"Network layout certificate rejected: {exc}")
