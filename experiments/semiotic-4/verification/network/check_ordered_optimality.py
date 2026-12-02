#!/usr/bin/env python3
"""Replay an ordered chart's reported drawing, lower bound and original inputs in Lean and nanoda."""
import argparse
from collections import Counter
from itertools import combinations
import json
import math
import os
from pathlib import Path
import shutil
import sys
import tempfile

sys.dont_write_bytecode = True
from check import AXIOMS, HERE, VERSION, fields, integer, lean_list, list_of, name, read_json, require, run, sha

MODELS = [HERE / "ProcessArrangement.lean", HERE / "OrderedLayouts.lean"]


def problem(req):
    fields(req, {"kind", "nodes", "edges", "costs", "searchBudget", "includeScene"})
    kind = req["kind"]
    require(kind in ("arc-optimal", "chord-optimal", "radial-optimal", "matrix-optimal"), "unknown kind")
    integer(req.get("searchBudget", 20000), 100000)
    require(type(req.get("includeScene", False)) is bool, "invalid includeScene")
    prices = ("shortenLinks", "keepGroupsTogether", "keepOrder") if kind == "matrix-optimal" else ("avoidCrossings", "keepOrder")
    given = req.get("costs", {prices[0]: 1})
    fields(given, set(prices))
    costs = {k: int(given[k]) if type(given[k]) is bool else integer(given[k], 1000) for k in given}
    costs = {k: costs.get(k, 0) for k in prices}
    nodes = list_of(req["nodes"], 64)
    require(nodes, "empty chart")
    ids, group, edges = {}, [], []
    for i, v in enumerate(nodes):
        fields(v, {"id", "label", "group", "value"})
        key = name(v["id"])
        require(key not in ids, "duplicate node")
        ids[key] = i
        if "label" in v:
            name(v["label"])
        if "value" in v:
            require(integer(v["value"], 1000000) > 0, "invalid node value")
        group.append(name(v["group"]) if "group" in v else None)
    known = set()
    for e in list_of(req.get("edges", []), 256):
        fields(e, {"id", "source", "target", "value"})
        label = name(e["id"])
        require(label not in known, "duplicate edge")
        known.add(label)
        v = integer(e.get("value", 1), 1000000)
        require(v > 0, "invalid value")
        edges.append((ids[e["source"]], ids[e["target"]], v))
    return kind, costs, ids, group, edges


def records(rows):
    return lean_list("⟨" + ",".join(map(str, row)) + "⟩" for row in rows)


def circle_data(kind, edges):
    # Form each complementary pair by graph records. The native solver aggregates
    # endpoint multiplicities first. A chord bundles every unordered pair once.
    links = [tuple(sorted((a, b))) for a, b, _ in edges if a != b]
    if kind == "chord-optimal":
        links = sorted(set(links))
    quads = {}
    for (a, b), (c, d) in combinations(links, 2):
        q = tuple(sorted((a, b, c, d)))
        if len(set(q)) == 4:
            partner = b if q[0] == a else d
            quads.setdefault(q, [0, 0, 0])[q.index(partner) - 1] += 1
    return links, [(*q, *w) for q, w in sorted(quads.items())]


def score(kind, group, edges, order):
    rank = {v: i for i, v in enumerate(order)}
    rev = sum(a > b for a, b in combinations(order, 2))
    if kind == "matrix-optimal":
        travel = sum(w * abs(rank[a] - rank[b]) for a, b, w in edges)
        gaps = sum(abs(rank[a] - rank[b]) - 1 for a, b in combinations(order, 2)
                   if group[a] is not None and group[a] == group[b])
        return dict(shortenLinks=travel, keepGroupsTogether=gaps, keepOrder=rev)
    ls, _ = circle_data(kind, edges)
    count = 0
    for (a, b), (c, d) in combinations(ls, 2):
        if len({a, b, c, d}) != 4:
            continue
        lo, hi = sorted((rank[a], rank[b]))
        count += (lo < rank[c] < hi) != (lo < rank[d] < hi)
    return dict(avoidCrossings=count, keepOrder=rev)


def matrix_potential(n, pairs, movement):
    table = [0]
    for mask in range(1, 1 << n):
        cut = sum(w for a, b, w in pairs if ((mask >> a) ^ (mask >> b)) & 1)
        table.append(cut + min(table[mask ^ (1 << v)] + movement * bin(mask >> (v+1)).count("1")
                               for v in range(n) if mask & (1 << v)))
    return table


def declaration(req, result):
    kind, costs, ids, groups, edges = problem(req)
    n = len(ids)
    require(result["kind"] == kind and result["version"] == 1 and result["costs"] == costs, "incorrect request metadata")
    order = [ids[v] for v in result["order"]]
    require(sorted(order) == list(range(n)), "invalid order")
    for k, vs in [("metrics", order), ("authoredMetrics", list(range(n)))]:
        stats = score(kind, groups, edges, vs)
        require({f: integer(v, 2**53-1) for f, v in result[k].items()} == stats, "wrong " + k)
    lo = integer(result["lowerBound"], 2**53-1)
    hi = integer(result["upperBound"], 2**53-1)
    require(lo <= hi and result["optimal"] is (lo == hi) and integer(result["gap"], 2**53-1) == hi-lo, "invalid interval")
    pre = f"""import OrderedLayouts
import AxiomPolicy
open OrderedLayouts ProcessArrangement
namespace Receipt
set_option maxHeartbeats 0
set_option maxRecDepth 100000
def winner : List Nat := {lean_list(reversed(order))}
"""
    if kind == "matrix-optimal":
        require(n <= 9, "matrix instance replay supports up to nine vertices")
        flows = [(a, b, w*costs["shortenLinks"]) for a, b, w in edges if a != b]
        clique = [(a, b, costs["keepGroupsTogether"]) for a,b in combinations(range(n), 2)
                  if groups[a] is not None and groups[a] == groups[b]]
        k = costs["keepOrder"]
        table = matrix_potential(n, flows + clique, k)
        width = max(1, max(table).bit_length())
        packed = sum(x << (width*i) for i, x in enumerate(table))
        source = pre + f"""
def flows : List Pair := {records(flows)}
def groups : List Pair := {records(clique)}
def D (m : Nat) := ({hex(packed)} >>> ({width}*m)) % {2**width}
theorem score : matrixCost flows groups {k} winner = {hi} := by decide +kernel
theorem global : ∀ vs, vs.Perm (List.range {n}) → {lo} ≤ matrixCost flows groups {k} vs := by
  have steps : ∀ m : Fin {1 << n}, ∀ v : Fin {n}, MatrixStep {n} (flows ++ groups) {k} D m v := by decide +kernel
  have optimal := matrixOptimal {n} flows groups {k} D winner (by decide +kernel)
    (by unfold groupEndpoints; decide +kernel) (by decide +kernel) (fun m hm v hv => steps ⟨m,hm⟩ ⟨v,hv⟩) (by decide +kernel)
  intro vs hv
  have lo : {lo} ≤ {hi} := by decide +kernel
  rw [← score] at lo
  exact lo.trans (optimal vs hv)
"""
        scope = "all-matrix-orders-subset-witness"
        roots = ["OrderedLayouts.matrixOptimal", "OrderedLayouts.cliqueFloor"]
        counts = dict(checkedSubsets=1 << n)
    else:
        _, qs = circle_data(kind, edges)
        cross, move = costs["avoidCrossings"], costs["keepOrder"]
        floor = sum(min(q[4:]) for q in qs)*cross
        source = pre + f"""
def terms : List Quartet := {records(qs)}
def cost := circleCost terms {cross} {move}
theorem score : cost winner = {hi} := by decide +kernel
theorem legal : winner.Perm (List.range {n}) := by decide +kernel
"""
        if lo <= floor:
            source += f"""theorem global : ∀ p, p.Perm (List.range {n}) → {lo} ≤ cost p := by
  intro p hp
  have lo : {lo} ≤ {cross} * quartetFloor terms := by decide +kernel
  exact lo.trans (orderFloor {n} terms {cross} {move} (by decide +kernel) p hp)
"""
            scope = "all-display-orders-quartet-floor"
            counts = dict(checkedQuartets=len(qs))
        else:
            require(n <= 6, "factorial instance replay supports up to six vertices")
            source += f"""theorem global : ∀ p, p.Perm (List.range {n}) → {lo} ≤ cost p := by
  exact (checkedInterval (n:={n}) (lo:={lo}) (hi:={hi}) cost winner legal score (by decide +kernel)).2
"""
            scope = "all-display-orders-enumerated"
            counts = dict(checkedPermutations=math.factorial(n))
        roots = ["OrderedLayouts.quartetBound", "OrderedLayouts.orderFloor", "Receipt.legal"]
    roots += ["Receipt.score", "Receipt.global"]
    source += "end Receipt\nrun_cmd auditGuarantees [" + ", ".join("``"+r for r in roots) + "]\n"
    return source, roots, dict(scope=scope, lowerBound=lo, upperBound=hi, **counts)


def prepare(work):
    env = os.environ.copy()
    env["LEAN_PATH"] = os.pathsep.join([str(work), env.get("LEAN_PATH", "")])
    require(run(["lean", "--version"], work, env).startswith("Lean (version " + VERSION + ","), "unexpected Lean")
    for model in [*MODELS, AXIOMS]:
        shutil.copyfile(model, work/model.name)
        run(["lean", "-DwarningAsError=true", "-o", model.stem+".olean", model.name], work, env)
    return env


def replay(req, res, work, env):
    request, rh = read_json(req, 512*1024)
    result, sh = read_json(res, 32*1024*1024)
    source, roots, details = declaration(request, result)
    (work/"OrderCertificate.lean").write_text(source)
    run(["lean", "-DwarningAsError=true", "-o", "OrderCertificate.olean", "OrderCertificate.lean"], work, env)
    run(["sh", str(HERE.parent/"recheck-export.sh"), "OrderCertificate", *roots], work, env)
    return dict(format="semiotic-ordered-layout/1", status="lean-verified", **details,
                requestSha256=rh, resultSha256=sh, certificateSha256=sha(source.encode()),
                modelSha256={p.name:sha(p.read_bytes()) for p in MODELS}, bridgeSha256=sha(Path(__file__).read_bytes()),
                leanVersion=VERSION, theorems=roots)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("request", type=Path)
    parser.add_argument("result", type=Path)
    args = parser.parse_args()
    try:
        with tempfile.TemporaryDirectory() as temp:
            work = Path(temp)
            print(json.dumps(replay(args.request, args.result, work, prepare(work)), sort_keys=True))
    except (ValueError, OSError, TypeError, KeyError, AttributeError) as exc:
        sys.exit(str(exc))
