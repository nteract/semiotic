"""Generate a non-enumerating Lean certificate for a concrete adjacent path order."""
from pathlib import Path

from check import HERE, integer, lean_list, require, sha


def prepare_path(request, result):
    # Called after shared input admission and exact request/result price matching.
    nodes, edges, prices = request["nodes"], request["edges"], result["costs"]
    ids = {node["id"]: i for i, node in enumerate(nodes)}
    n = len(ids)
    order = [ids[item] for item in result["order"]]
    require(sorted(order) == list(range(n)), "order must contain every lane exactly once")
    rank = [0] * n
    for i, v in enumerate(order):
        rank[v] = i
    transfers = [(ids[e["source"]], ids[e["target"]], e["startTime"], e["endTime"], e["value"])
                 for e in edges]
    groups = [(i, j) for i, a in enumerate(nodes) for j, b in enumerate(nodes[i+1:], start=i+1)
              if "group" in a and a["group"] == b.get("group")]
    travel = sum(e[4] for e in transfers)
    gaps = sum(abs(rank[a] - rank[b]) - 1 for a, b in groups)
    drift = sum(abs(v - rank[v]) for v in order)
    require(prices["keepGroupsTogether"] * gaps + prices["keepOrder"] * drift == 0,
            "large path replay requires zero cost on active grouping and displacement")
    optimum = travel * prices["shortenLinks"]
    for key, value in dict(crossings=0, bandOverlaps=0, flowTravel=travel, groupGaps=gaps,
                           authoredDisplacement=drift).items():
        require(integer(result["metrics"][key], 2**64-1) == value, "incorrect reported " + key)
    for key in ("upperBound", "lowerBound", "structuralLowerBound"):
        require(integer(result[key], 2**64-1) == optimum, "incorrect reported " + key)
    require(result["optimal"] is True and integer(result["gap"]) == 0, "expected an attained lower bound")

    def records(rows):
        return lean_list("⟨" + ", ".join(map(str, row)) + "⟩" for row in rows)

    costs = " ".join(str(prices[k]) for k in ("avoidCrossings", "leaveRoom", "shortenLinks",
                                               "keepGroupsTogether", "keepOrder"))
    roots = ["ProcessPathCertificate.optimal", "ArrangementCertificate.optimalPath"]
    source = f"""import ProcessPathCertificate
import AxiomPolicy
open ProcessClearance ProcessPathGeometry ProcessPathCertificate
namespace ArrangementCertificate
set_option maxRecDepth 100000
set_option maxHeartbeats 0
def rows : List Nat := {lean_list(rank)}
def transfers : List Transfer := {records(transfers)}
def groupPairs : List (Nat × Nat) := {records(groups) if prices["keepGroupsTogether"] else "[]"}
theorem optimalPath : timeScore rows transfers = (0,0) ∧
    span (ranks rows) transfers = {travel} ∧ cost rows transfers groupPairs {costs} = {optimum} ∧
    ∀ other : List Nat, other.Perm (List.range {n}) →
      {optimum} ≤ cost other transfers groupPairs {costs} := by
  have perm : rows.Perm (List.range {n}) := by decide +kernel
  have ok := ProcessPathCertificate.optimal {n} rows transfers groupPairs {costs} perm
    (by decide +kernel) (by decide +kernel)
  have amount : (transfers.map Transfer.amount).sum = {travel} := by decide +kernel
  have exactCost : cost rows transfers groupPairs {costs} = {optimum} := by rw [ok.2.2.1,amount]
  exact ⟨ok.1,ok.2.1.trans amount,exactCost,fun other hp => exactCost ▸ ok.2.2.2 other hp⟩
end ArrangementCertificate
run_cmd auditGuarantees [``ProcessPathCertificate.optimal, ``ArrangementCertificate.optimalPath]
"""
    models = tuple(HERE / m for m in ("ProcessClearance.lean", "ProcessPathGeometry.lean",
                                       "ProcessPathCertificate.lean"))
    details = dict(scope="all-lane-permutations-adjacent-paths", checkedLanes=n, checkedTransfers=len(edges),
                   optimum=optimum, lowerBound=optimum, upperBound=optimum,
                   pathBridgeSha256=sha(Path(__file__).read_bytes()))
    return source, roots, details, models
