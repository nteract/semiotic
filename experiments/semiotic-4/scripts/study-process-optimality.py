#!/usr/bin/env python3
"""Differential oracle and reproducible work measurements for the process-optimal CLI."""
import argparse
from itertools import combinations, permutations
import json
import math
from pathlib import Path
import platform
import random
import statistics
import subprocess
import time

GOALS = ("avoidCrossings", "leaveRoom", "shortenLinks", "keepGroupsTogether", "keepOrder")
METRICS = ("crossings", "bandOverlaps", "flowTravel", "groupGaps", "authoredDisplacement")
MIXED = (17, 11, 3, 5, 2)
STRUCTURAL = (0, 0, 3, 5, 2)


def request(groups, transfers):
    nodes = [dict(id=f"lane-{i}", **({"group": group} if group is not None else {}))
             for i, group in enumerate(groups)]
    edges = [dict(id=f"link-{i}", source=nodes[a]["id"], target=nodes[b]["id"],
                  value=w, startTime=t, endTime=u)
             for i, (a, b, w, t, u) in enumerate(transfers)]
    return dict(kind="process-optimal", nodes=nodes, edges=edges)


def generated(n, m, seed):
    rng = random.Random(seed)
    groups = [rng.choice([None, "x", "y", "z"]) for _ in range(n)]
    transfers = []
    for i in range(m):
        if i in (1, 2):
            # Parallel and reversed flows retain their separate times and volumes.
            a, b = transfers[0][:2] if i == 1 else transfers[0][1::-1]
        else:
            a, b = rng.sample(range(n), 2)
        t = rng.randrange(18)
        transfers.append((a, b, 1 + rng.randrange(20), t, t + 1 + rng.randrange(9)))
    return request(groups, transfers)


def contained_bands(n):
    # A cycle pins every lane's band to [10,60]. Further transfers have
    # strictly nested windows and varying source-target orientation.
    transfers = [(i, (i + 1) % n, i + 1, 10, 60) for i in range(n)]
    transfers.extend((i, (i + 3) % n, i + 2, 20+i, 42+i) for i in range(n))
    return request([str(i % 3) for i in range(n)], transfers)


def good_earth():
    # Adapt positive-duration claims from the existing docs example. The v4
    # process model infers its activity bands from incident transfer windows.
    data_dir = Path(__file__).resolve().parents[3] / "docs/src/pages/examples/data"
    data = json.loads((data_dir / "good-earth-to-lying-flat-process-sankey.json").read_text())
    nodes = [dict(id=node["id"], group=node["family"]) for node in data["nodes"]]
    stage = {node["id"]: node["stage"] for node in data["nodes"]}
    edges = []
    for i, e in enumerate(data["edges"]):
        a, b = e["source"], e["target"]
        if stage[b] > stage[a]:
            edges.append(dict(id=f"claim-{i}", source=a, target=b, value=e["value"],
                              startTime=100 * stage[a] + 12, endTime=100 * stage[b] - 12))
    return dict(kind="process-optimal", nodes=nodes, edges=edges)


def interleaved_cycles():
    # Sixteen independent cycles. Within each cycle every nontrivial prefix
    # cut has at least two unit edges; ordering along the cycle attains two.
    transfers = [(16*i+c, 16*((i+1) % 8)+c, 1, i, i+3) for i in range(8) for c in range(16)]
    return request([None] * 128, transfers)


def weighted_star(n):
    # Reverse and parallel transfers change combined weights, and every band
    # is active throughout the transfer. The authored hub begins at an edge.
    transfers = [(v, 0, (31*v) % 59 + 1, 0, 15) for v in range(1, n)]
    transfers.extend((0, v, v % 11 + 2, 0, 15) for v in range(1, n, 3))
    return request([None] * n, transfers)


def fulfillment():
    path = Path(__file__).resolve().parents[1] / "fixtures/network-author/flows.json"
    data = next(row["input"] for row in json.loads(path.read_text()) if row["id"] == "fulfillment")
    return dict(kind="process-optimal", nodes=data["nodes"], edges=data["edges"])


def long_path():
    rng = random.Random(3277)
    nodes = list(range(128))
    rng.shuffle(nodes)
    transfers = [(v, u, i + 1, i, i + 9) for i, (u, v) in enumerate(zip(nodes, nodes[1:]))]
    return request([None] * 128, transfers)


class Oracle:
    """Score ranks via oriented segment intersections and open rectangle clipping."""
    def __init__(self, graph):
        ids = {node["id"]: i for i, node in enumerate(graph["nodes"])}
        self.edges = [(ids[e["source"]], ids[e["target"]], e["value"], e["startTime"], e["endTime"])
                      for e in graph["edges"]]
        self.length = len(ids)
        self.groups = [(i, j) for i, j in combinations(range(self.length), 2)
                       if "group" in graph["nodes"][i]
                       and graph["nodes"][i]["group"] == graph["nodes"][j].get("group")]
        lo = min((t for a, b, w, t, u in self.edges), default=0)
        hi = max((u for a, b, w, t, u in self.edges), default=1)
        self.max_value = max((w for a, b, w, t, u in self.edges), default=1)
        bands = []
        for v in range(self.length):
            attached = [e for e in self.edges if v in e[:2]]
            bands.append((min((e[3] for e in attached), default=lo),
                          max((e[4] for e in attached), default=hi)))
        self.pairs = [(e, f) for e, f in combinations(self.edges, 2)
                      if not set(e[:2]).intersection(f[:2]) and max(e[3], f[3]) < min(e[4], f[4])]
        self.boxes = []
        for a, b, value, t, u in self.edges:
            for v, (lo, hi) in enumerate(bands):
                if v in (a, b) or max(lo, t) >= min(hi, u):
                    continue
                half_width = 7 * (self.max_value + value)
                self.boxes.append((a, b, v, u-t, max(lo, t)-t, min(hi, u)-t, half_width))

    def metrics(self, order):
        y = [0] * self.length
        for position, v in enumerate(order):
            y[v] = position

        # Strict orientations of both segment endpoints in the (time, row)
        # plane. Touching, collinear and shared-node pairs contribute zero.
        def opposite(e, f):
            a, b, _, t, u = e
            c, d, _, p, q = f
            area_c = (u-t) * (y[c]-y[a]) - (y[b]-y[a]) * (p-t)
            area_d = (u-t) * (y[d]-y[a]) - (y[b]-y[a]) * (q-t)
            return area_c * area_d < 0

        crossings = sum(opposite(e, f) and opposite(f, e) for e, f in self.pairs)
        overlaps = 0
        for a, b, v, duration, left, right, half_width in self.boxes:
            # Solve for the open time interval inside the band's vertical
            # bounds, expanded by ribbon half-width. Intersect with its time
            # bounds using integer numerators, without rounding pixel positions.
            delta = (y[b] - y[a]) * 56 * self.max_value
            origin = (y[a] - y[v]) * 56 * self.max_value
            if delta < 0:
                delta, origin = -delta, -origin
            start = max(left * delta, (-half_width - origin) * duration)
            end = min(right * delta, (half_width - origin) * duration)
            overlaps += start < end
        span = sum(w * abs(y[a] - y[b]) for a, b, w, t, u in self.edges)
        gaps = sum(abs(y[a] - y[b]) - 1 for a, b in self.groups)
        drift = sum(abs(i - v) for i, v in enumerate(order))
        return crossings, overlaps, span, gaps, drift


def total(metrics, costs):
    return sum(x * w for x, w in zip(metrics, costs))


def solve(binary, graph, costs, budget):
    raw = json.dumps(dict(graph, searchBudget=budget, costs=dict(zip(GOALS, costs))))
    start = time.perf_counter()
    proc = subprocess.run([str(binary), "process-optimal"], input=raw, text=True,
                          capture_output=True, check=True)
    elapsed = (time.perf_counter() - start) * 1000
    return json.loads(proc.stdout), elapsed


def checked(binary, graph, oracle, costs, budget, optimum=None):
    ans, elapsed = solve(binary, graph, costs, budget)
    ids = {v["id"]: i for i, v in enumerate(graph["nodes"])}
    order = [ids[s] for s in ans["order"]]
    assert sorted(order) == list(range(oracle.length))
    expected = oracle.metrics(order)
    assert tuple(ans["metrics"][s] for s in METRICS) == expected, (graph, order, ans, expected)
    lo, hi = ans["lowerBound"], ans["upperBound"]
    assert lo <= hi == total(expected, costs)
    assert ans["gap"] == hi - lo and ans["optimal"] == (hi == lo)
    if optimum is not None:
        assert lo <= optimum <= hi, (graph, order, budget, lo, optimum, hi)
    return ans, elapsed


def exhaustive(binary):
    graphs = [generated(4 + seed % 3, 5 + seed % 7, seed) for seed in range(18)]
    same = request(["a", "b", "a", None], [(0, 1, 3, 2, 9), (0, 2, 2, 2, 9),
                   (0, 3, 1, 2, 9), (2, 0, 2, 2, 9)])
    # Contact exactly on band/ribbon clearance, and large absolute times.
    q = 2**32 - 40
    boundary = request([None] * 5, [(0, 4, 1, q, q+16), (1, 3, 1, q+3, q+4),
                       (4, 1, 1, q+12, q+13), (2, 0, 1, q+16, q+17)])
    nested = contained_bands(5)
    graphs += [nested, same, boundary, request([None], [])]
    goals = [MIXED, STRUCTURAL, (29, 9, 0, 0, 0), (0, 7, 0, 0, 0)]
    budgets = [0, 4, 64, 100_000]
    orders = solves = 0
    for g in graphs:
        oracle = Oracle(g)
        scores = [oracle.metrics(p) for p in permutations(range(oracle.length))]
        orders += len(scores)
        for prices in goals:
            optimum = min(total(row, prices) for row in scores)
            old_lo, old_hi = 0, math.inf
            for b in budgets:
                ans, _ = checked(binary, g, oracle, prices, b, optimum)
                assert old_lo <= ans["lowerBound"] and ans["upperBound"] <= old_hi
                old_lo, old_hi = ans["lowerBound"], ans["upperBound"]
                if (g is same or g is nested) and prices == (0, 7, 0, 0, 0):
                    assert ans["clearanceInCuts"] and ans["work"]["geometryPrefixes"] == 0
                solves += 1
            assert old_hi == old_lo == optimum
    return len(graphs), orders, solves


def study(binary, repeats):
    cases = [
        ("Full-width activity with nested transfers", contained_bands(12), (0, 11, 3, 5, 2), 0),
        ("Arbitrary weighted transfers", generated(16, 35, 78), STRUCTURAL, 0),
        ("Arbitrary weighted transfers", generated(20, 50, 59), STRUCTURAL, 0),
        ("Good Earth, positive-duration claims", good_earth(), MIXED, 5_000),
        ("Fulfillment shifts", fulfillment(), (40, 10, 1, 0, 0), 0),
        ("Fulfillment shifts", fulfillment(), (40, 10, 1, 0, 0), 20_000),
        ("Full geometry, small", generated(8, 15, 340), MIXED, 100_000),
        ("Full geometry, bounded", generated(12, 36, 340), MIXED, 0),
        ("Full geometry, bounded", generated(12, 36, 340), MIXED, 5_000),
        ("Geometry-only, dense", generated(12, 55, 30), (29, 9, 0, 0, 0), 5_000),
        ("Beyond the subset limit", generated(21, 45, 58), MIXED, 5_000),
        ("16 interleaved eight-lane cycles", interleaved_cycles(), (0, 0, 3, 0, 0), 0),
        ("Weighted dispatch hub", weighted_star(128), (17, 11, 3, 0, 0), 5_000),
        ("Shuffled path", long_path(), (17, 11, 3, 0, 0), 5_000),
    ]
    print("| Workload | Lanes / transfers | Budget | Lower–upper | Subsets | Predecessors | Swap evaluations | Geometric prefixes | Median ms |")
    print("| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |")
    for label, graph, prices, budget in cases:
        oracle = Oracle(graph)
        first, _ = checked(binary, graph, oracle, prices, budget)
        if label == "Weighted dispatch hub":
            assert first["optimal"] and first["work"]["subsetStates"] == first["work"]["geometryPrefixes"] == 0
        if label == "16 interleaved eight-lane cycles":
            assert first["lowerBound"] == first["upperBound"] == 3 * 16 * 2 * (8 - 1)
        timings = []
        for _ in range(repeats):
            ans, ms = solve(binary, graph, prices, budget)
            assert ans == first
            timings.append(ms)
        n, m = len(graph["nodes"]), len(graph["edges"])
        w = first["work"]
        print(f"| {label} | {n} / {m} | {budget:,} | {first['lowerBound']:,}–{first['upperBound']:,} "
              f"| {w['subsetStates']:,} | {w['subsetTransitions']:,} | {w['swapEvaluations']:,} | {w['geometryPrefixes']:,} "
              f"| {statistics.median(timings):.1f} |")


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("binary", type=Path)
    cli.add_argument("--repeats", type=int, default=5, help="timed CLI launches per study row")
    cli.add_argument("--oracle-only", action="store_true", help="only run exhaustive differential checks")
    cli.add_argument("--study-only", action="store_true", help="only run measurement workloads")
    cli.add_argument("--fulfillment-oracle", action="store_true",
                     help="exhaust every order of the ten-lane fulfillment example (slow)")
    args = cli.parse_args()
    if args.repeats < 1 or sum((args.oracle_only, args.study_only, args.fulfillment_oracle)) > 1:
        cli.error("expected positive repeats and at most one mode")
    binary = args.binary.resolve(strict=True)
    if args.fulfillment_oracle:
        graph = fulfillment()
        oracle = Oracle(graph)
        prices = (40, 10, 1, 0, 0)
        # Score both orientations to keep the oracle independent of symmetry reductions.
        best_cost, best_order = min((total(oracle.metrics(order), prices), order)
                                    for order in permutations(range(oracle.length)))
        for budget in (0, 20_000, 100_000):
            answer, _ = checked(binary, graph, oracle, prices, budget, best_cost)
            print(f"Budget {budget:,} returned {answer['lowerBound']}–{answer['upperBound']}")
        print(f"All {math.factorial(oracle.length):,} fulfillment orders give minimum {best_cost}, "
              f"witness {[graph['nodes'][i]['id'] for i in best_order]}")
        return
    if not args.study_only:
        graphs, orders, solves = exhaustive(binary)
        print(f"Oracle agreed on {graphs} graphs, {orders:,} distinct lane orders across graphs, "
              f"four price profiles and four budgets ({solves:,} CLI results).")
    if not args.oracle_only:
        print(f"\n{platform.system()} {platform.machine()}, Python {platform.python_version()}, "
              f"medians of {args.repeats} warmed CLI launches.\n")
        study(binary, args.repeats)


if __name__ == "__main__":
    main()
