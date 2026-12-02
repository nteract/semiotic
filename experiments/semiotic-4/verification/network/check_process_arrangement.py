#!/usr/bin/env python3
"""Replay a structural, timed, or adjacent-path process result against the original graph in Lean and nanoda."""
import argparse
import json
import math
import os
from pathlib import Path
import shutil
import sys
import tempfile

sys.dont_write_bytecode = True
from check import AXIOMS, HERE, VERSION, fields, integer, lean_list, normalize, read_json, require, run, sha

MODEL = HERE / "ProcessArrangement.lean"
TIMED = HERE / "ProcessArrangementTimed.lean"
CLEARANCE = HERE / "ProcessClearance.lean"
PRICES = ("shortenLinks", "keepGroupsTogether", "keepOrder", "avoidCrossings", "leaveRoom")


def potential(count, pairs, movement):
    """Construct a witness. A wrong potential must still pass Lean's dual inequalities and tightness test."""
    table = [0]
    for mask in range(1, 1 << count):
        cut = sum(w for a, b, w in pairs if ((mask >> a) ^ (mask >> b)) & 1)
        last = bin(mask).count("1") - 1
        table.append(cut + min(table[mask ^ (1 << v)] + movement * abs(v - last)
                               for v in range(count) if mask & (1 << v)))
    return table


def lean_pairs(rows):
    return lean_list("⟨" + ", ".join(map(str, e)) + "⟩" for e in rows)


def potential_proof(n, table):
    # Pack fixed-width cells in small constants. Indexing a kernel-reduced
    # literal Array repeatedly forces a long chain of Array.push expressions.
    width = max(1, max(table).bit_length())
    block = min(16, len(table))
    starts = list(range(0, len(table), block))

    def tree(rows, leaf, split):
        if len(rows) == 1:
            return leaf(rows[0])
        mid = len(rows) // 2
        return split(rows[mid], tree(rows[:mid], leaf, split), tree(rows[mid:], leaf, split))

    def payload(start):
        data = sum(value << (width*i) for i, value in enumerate(table[start:start+block]))
        return hex(data)

    words = tree(starts, payload, lambda cut, a, b: f"(if m < {cut} then {a} else {b})")
    address = "m" if len(starts) > 1 else "_m"
    definitions = [f"def word ({address} : Nat) : Nat := {words}",
                   f"def D (m : Nat) := (word m >>> ({width} * (m % {block}))) % {1 << width}"]
    for start in starts:
        definitions.append(f"private theorem checked{start} : chunkCheck {n} (flows ++ groups) move D "
                           f"{start} {block} = true := by decide +kernel")
    leaves = tree(starts, lambda i: f"exact checked_chunk checked{i} (by omega) (by omega)",
                  lambda pivot, a, b: f"by_cases h : m < {pivot}\n· " + a.replace("\n", "\n  ") +
                    "\n· " + b.replace("\n", "\n  "))
    definitions += [f"theorem steps : ∀ m < {1 << n}, ∀ v < {n}, Step {n} (flows ++ groups) move D m v := by",
                    "  intro m hm", "  " + leaves.replace("\n", "\n  ")]
    return "\n".join(definitions)


def timed_source(n, flows, groups, transfers, costs, order, result, actual):
    metrics = result["metrics"]
    cross = integer(metrics["crossings"])
    overlaps = integer(metrics["bandOverlaps"])
    total = actual + cross * costs["avoidCrossings"] + overlaps * costs["leaveRoom"]
    upper = integer(result["upperBound"], 2**64-1)
    lower = integer(result["lowerBound"], upper)
    structural = integer(result["structuralLowerBound"], lower)
    require(total == upper and integer(result["gap"], upper) == upper-lower and
            result["optimal"] is (upper == lower), "result interval disagrees with its witness")
    flag = result["clearanceInCuts"]
    c = str(flag).lower()
    source = f"""import ProcessArrangementTimed
import AxiomPolicy
open ProcessArrangement ProcessArrangementTimed
namespace ArrangementCertificate
set_option maxRecDepth 100000
set_option maxHeartbeats 0
def problem : Problem := ⟨{n}, {lean_pairs(flows)}, {lean_pairs(groups)}, {lean_pairs(transfers)},
  {costs["keepOrder"]}, {costs["avoidCrossings"]}, {costs["leaveRoom"]}⟩
def winner : List Nat := {lean_list(reversed(order))}
theorem timedInterval : (geometry problem winner = ({cross}, {overlaps})) ∧
    (winner.Perm (List.range {n}) ∧ (scores problem winner {c}).1 = {upper} ∧
     ∀ order, order.Perm (List.range {n}) →
       {lower} ≤ (scores problem order {c}).1 ∧ {structural} ≤ (scores problem order {c}).2) := by
  refine ⟨by decide +kernel, ?_⟩
  apply interval (p := problem) (winner := winner) (c := {c}) (lower := {lower}) (upper := {upper}) (structural := {structural})
  · decide +kernel
  · decide +kernel
  · decide +kernel
end ArrangementCertificate
"""
    return source, ["ArrangementCertificate.timedInterval"]


def prepare(request, result):
    fields(request, {"kind", "nodes", "edges", "searchBudget", "costs", "includeScene"})
    require(request["kind"] == result["kind"] == "process-optimal" and integer(result["version"]) == 1,
            "expected process-optimal v1")
    integer(request.get("searchBudget", 20_000), 100_000)
    require(type(request.get("includeScene", False)) is bool, "includeScene must be a boolean")
    require(isinstance(result["order"], list) and all(isinstance(v, str) for v in result["order"]),
            "order must be an array of lane IDs")
    require(type(result["clearanceInCuts"]) is bool, "expected clearanceInCuts flag")
    fields(result["costs"], set(PRICES))
    for key in ("crossings", "bandOverlaps"):
        integer(result["metrics"][key], 2**64-1)
    prices = request.get("costs", {"avoidCrossings": 40, "leaveRoom": 10, "shortenLinks": 1})
    fields(prices, set(PRICES))
    costs = {k: int(prices[k]) if type(prices.get(k)) is bool else integer(prices.get(k, 0), 1000)
             for k in PRICES}
    require(all(type(result["costs"].get(k)) is int and result["costs"][k] == v for k, v in costs.items()),
            "result prices differ from request")
    timed = costs["avoidCrossings"] != 0 or costs["leaveRoom"] != 0
    nodes = request["nodes"]
    ids, *_ = normalize(dict(version=1, kind="process", nodes=nodes, edges=request["edges"]))
    n = len(ids)
    if n > (4 if timed else 12) and result.get("method") == "adjacent-paths":
        from check_process_path import prepare_path
        return prepare_path(request, result)
    require(n <= (4 if timed else 12), "timed replay supports up to 4 lanes, structural replay up to 12")
    groups = [(i, j, costs["keepGroupsTogether"]) for i, v in enumerate(nodes)
              for j in range(i + 1, n) if "group" in v and v["group"] == nodes[j].get("group")]
    flows = [(ids[e["source"]], ids[e["target"]], e["value"] * costs["shortenLinks"]) for e in request["edges"]]
    move = costs["keepOrder"]
    order = [ids[key] for key in result["order"]]
    require(sorted(order) == list(range(n)), "order must contain every lane exactly once")
    rank = {node: i for i, node in enumerate(order)}
    metrics = {"flowTravel": sum(e["value"] * abs(rank[ids[e["source"]]] - rank[ids[e["target"]]])
                                 for e in request["edges"]),
               "groupGaps": sum(abs(rank[a]-rank[b])-1 for a, b, _ in groups),
               "authoredDisplacement": sum(abs(v-rank[v]) for v in order)}
    for key, expected in metrics.items():
        require(integer(result["metrics"][key], 2**64 - 1) == expected, "incorrect reported " + key)
    actual = (metrics["flowTravel"] * costs["shortenLinks"] + metrics["groupGaps"] * costs["keepGroupsTogether"]
              + metrics["authoredDisplacement"] * costs["keepOrder"])
    if timed:
        transfers = [(ids[e["source"]], ids[e["target"]], e["startTime"], e["endTime"], e["value"])
                     for e in request["edges"]]
        source, roots = timed_source(n, flows, groups, transfers, costs, order, result, actual)
        source += audit(roots)
        details = dict(scope="all-lane-permutations-timed", lowerBound=result["lowerBound"],
                       upperBound=result["upperBound"], checkedPermutations=math.factorial(n))
        return source, roots, details, (MODEL, CLEARANCE, TIMED)
    for k in ("lowerBound", "upperBound", "structuralLowerBound"):
        require(integer(result[k], 2**64 - 1) == actual, f"{k} must match the selected structural cost")
    require(result["optimal"] is True and integer(result["gap"]) == 0, "result does not claim an attained bound")
    table = potential(n, flows + groups, move)
    source = f"""import ProcessArrangement
import AxiomPolicy
open ProcessArrangement
namespace ArrangementCertificate
set_option maxRecDepth 100000
set_option maxHeartbeats 0
def flows : List Pair := {lean_pairs(flows)}
def groups : List Pair := {lean_pairs(groups)}
def move (r v : Nat) := {move} * distance r v
def winner : List Nat := {lean_list(reversed(order))}
{potential_proof(n, table)}
theorem optimal : winner.Perm (List.range {n}) ∧ rawObjective flows groups move winner = {actual} ∧
    ∀ vs : List Nat, vs.Perm (List.range {n}) → {actual} ≤ rawObjective flows groups move vs := by
  have score : rawObjective flows groups move winner = {actual} := by decide +kernel
  have legal : winner.Perm (List.range {n}) := by decide +kernel
  refine ⟨legal, score, ?_⟩
  rw [← score]
  apply raw_globally_minimal {n} flows groups move D winner
  · exact legal
  · unfold groupEndpoints
    decide +kernel
  · decide +kernel
  · exact steps
  · decide +kernel
end ArrangementCertificate
"""
    roots = ["ProcessArrangement.rank_is_display_index", "ProcessArrangement.exact_recurrence",
             "ProcessArrangement.recurrence_solves", "ProcessArrangement.subset_work",
             "ProcessArrangement.cut_decomposition",
             "ProcessArrangement.exact_suffix_completion", "ProcessArrangement.attained_lower_bound",
             "ArrangementCertificate.optimal"]
    source += audit(roots)
    details = dict(scope="all-lane-permutations-structural", optimum=actual, checkedSubsets=2**n)
    return source, roots, details, (MODEL,)


def audit(roots):
    return "run_cmd auditGuarantees [" + ", ".join("``" + r for r in roots) + "]\n"


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("request", type=Path)
    cli.add_argument("result", type=Path)
    cli.add_argument("--work", type=Path, help="retain replay in a new directory")
    args = cli.parse_args()
    request, request_hash = read_json(args.request, 512 * 1024)
    result, result_hash = read_json(args.result, 32 * 1024 * 1024)
    source, roots, details, models = prepare(request, result)
    with tempfile.TemporaryDirectory(prefix="semiotic-arrangement-") as tmp:
        work = args.work.resolve() if args.work else Path(tmp)
        if args.work:
            work.mkdir(parents=True)
        env = os.environ.copy()
        env["LEAN_PATH"] = os.pathsep.join([str(work), env.get("LEAN_PATH", "")])
        require(run(["lean", "--version"], work, env).startswith("Lean (version " + VERSION + ","), "unexpected Lean version")
        for path in (*models, AXIOMS):
            shutil.copyfile(path, work / path.name)
            run(["lean", "-DwarningAsError=true", "-o", path.stem + ".olean", path.name], work, env)
        (work / "ArrangementCertificate.lean").write_text(source)
        run(["lean", "-DwarningAsError=true", "-o", "ArrangementCertificate.olean", "ArrangementCertificate.lean"], work, env)
        run(["sh", str(HERE.parent / "recheck-export.sh"), "ArrangementCertificate", *roots], work, env)
        receipt = dict(format="semiotic-process-arrangement/1", status="lean-verified", **details,
                       requestSha256=request_hash, resultSha256=result_hash,
                       modelsSha256={m.name: sha(m.read_bytes()) for m in models}, bridgeSha256=sha(Path(__file__).read_bytes()),
                       certificateSha256=sha(source.encode()), theorems=roots, leanVersion=VERSION)
        wire = json.dumps(receipt, sort_keys=True)
        if args.work:
            (work / "receipt.json").write_text(wire + "\n")
        print(wire)


if __name__ == "__main__":
    try:
        main()
    except (ValueError, TypeError, KeyError, OSError, IndexError, AttributeError, OverflowError) as error:
        sys.exit(f"Process arrangement certificate rejected: {error}")
