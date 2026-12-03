"""Bind native Sankey port crossings to the general two-column optimum."""
import argparse
from collections import defaultdict
from fractions import Fraction
from itertools import combinations
import json
import math
import os
from pathlib import Path
import shutil
import tempfile

from check import EXPERIMENT, HERE, VERIFY, run


def require(condition, message):
    if not condition:
        raise ValueError(message)


def reversed_order(a, b, c, d):
    return (a < b and c > d) or (a > b and c < d)


def properly_cross(first, second):
    """Strict intersection of two painted centerline interiors in the original SVG coordinates."""
    def side(p, q, v):
        return (q[0] - p[0]) * (v[1] - p[1]) - (q[1] - p[1]) * (v[0] - p[0])

    a, b = first
    c, d = second
    return side(a, b, c) * side(a, b, d) < 0 and side(c, d, a) * side(c, d, b) < 0


def near(a, b):
    # JSON numbers and SVG coordinates are serialized f64 values. Bound the
    # accumulation tolerance by the precision at this coordinate.
    return abs(a - b) <= 16 * math.ulp(max(1., abs(a), abs(b)))


def port_ends(marks, returns):
    """Read the centers of both painted endpoints, including the two fade stubs."""
    if not returns:
        require(len(marks) == 1 and "side" not in marks[0], "expected one forward transfer")
        p = marks[0]["path"].split()
        require(len(p) == 6 and p[::3] == ["M", "L"], "expected a forward segment")
        require(Fraction(p[1]) < Fraction(p[4]), "forward transfer has no horizontal span")
        return (p[1], p[2]), (p[4], p[5]), "forward"

    sides = {m.get("side") for m in marks}
    require(len(sides) == 1 and sides <= {"top", "bottom"}, "missing or inconsistent return side")
    side, = sides
    if len(marks) == 1:
        p = marks[0]["path"].split()
        require("part" not in marks[0] and len(p) == 13 and p[0] == "M" and
                p[3::2] == ["H", "V", "H", "V", "H"], "invalid continuous return")
        rail = Fraction(p[6])
        ends = (Fraction(p[2]), Fraction(p[10]))
        require(rail < min(ends) if side == "top" else rail > max(ends),
                "return rail is on the wrong side")
        return (p[1], p[2]), (p[12], p[10]), side

    require(len(marks) == 2 and {m.get("part") for m in marks} == {"in", "out"},
            "a faded return needs its incoming and outgoing ports")
    ends = {}
    for m in marks:
        p = m["path"].split()
        require(len(p) == 8 and p[0] == "M" and p[3] == "Q", "invalid faded endpoint")
        x, y, ex, ey = (Fraction(p[k]) for k in (1, 2, 6, 7))
        require((ex > x if m["part"] == "out" else ex < x) and (ey < y if side == "top" else ey > y),
                "incorrect fade direction")
        ends[m["part"]] = p[1], p[2]
    return ends["out"], ends["in"], side


def inspect_scene(request, scene):
    nodes = {n["id"]: n for n in scene["nodes"]}
    columns = {n["id"]: n["layer"] for n in request["nodes"]}
    require(nodes.keys() == columns.keys() and len(nodes) == len(scene["nodes"]), "changed node roster")
    row = {}
    for col in set(columns.values()):
        ids = sorted((i for i in nodes if columns[i] == col), key=lambda i: nodes[i]["y"])
        for j, i in enumerate(ids):
            row[i] = j
            if j:
                previous = nodes[ids[j-1]]
                require(previous["left"] == nodes[i]["left"] and previous["width"] == nodes[i]["width"]
                        and previous["top"] + previous["height"] < nodes[i]["top"], "unseparated node bands")
    fee = scene["portPlacement"]
    require((fee["frame"], fee["layer"], fee["scope"]) ==
            ("flows", "edges", "forward-links-with-the-same-column-span"), "different layout scope")
    by_id = defaultdict(list)
    for mark in scene["edges"]:
        by_id[mark["id"]].append(mark)
    require(set(by_id) == {e["id"] for e in request["edges"]}, "missing or unexpected transfer")
    loads = defaultdict(int)
    for edge in request["edges"]:
        for role in ("source", "target"):
            loads[role, edge[role]] += edge["value"]
    unit = request.get("routing", {}).get("nodeFlowHeight", 32) / max(loads.values(), default=1)
    strips = defaultdict(list)
    segments = []
    ports = defaultdict(list)
    for i, edge in enumerate(request["edges"]):
        a, b = edge["source"], edge["target"]
        marks = by_id[edge["id"]]
        width = edge["value"] * unit
        require(width > 0 and all(m["shape"] == "line" and near(m["width"], width) and
                all(m[k] == edge[k] for k in ("source", "target", "value")) for m in marks),
                "changed transfer identity, value or thickness")
        left, right, side = port_ends(marks, columns[a] >= columns[b])
        for endpoint, role, pos, opposite in [(a, "source", left, b), (b, "target", right, a)]:
            n = nodes[endpoint]
            expect_x = n["left"] + (n["width"] if role == "source" else 0)
            require(near(float(pos[0]), expect_x), "port is off its column")
            key = ({"top": 0, "forward": 1, "bottom": 2}[side], row[opposite] if side == "forward" else 0, i)
            ports[role, endpoint].append((Fraction(pos[1]), width, key))
        if side == "forward":
            segments.append((tuple(map(Fraction, left)), tuple(map(Fraction, right))))
            strips[columns[a], columns[b]].append((row[a], row[b], i, Fraction(left[1]), Fraction(right[1])))

    for (role, endpoint), stack in ports.items():
        n = nodes[endpoint]
        stack.sort()
        require(len({center for center, _, _ in stack}) == len(stack), "coincident port centers")
        keys = [key for _, _, key in stack]
        require(keys == sorted(keys), "return side or opposite-end ordering changed")
        first = n["y"] - loads[role, endpoint] * unit / 2
        require(first >= n["top"] or near(first, n["top"]), "port starts outside its node band")
        used = 0.
        for center, width, _ in stack:
            require(near(float(center), first + used + width / 2), "port gap, overlap or incorrect centering")
            used += width
        last = first + used
        bottom = n["top"] + n["height"]
        require(last <= bottom or near(last, bottom), "port ends outside its node band")
    minimum = baseline = observed = 0
    for edges in strips.values():
        for (a,b,i,l,r), (c,d,j,u,v) in combinations(edges, 2):
            require(l != u and r != v, "ports overlap at their center")
            minimum += reversed_order(a,c,b,d)
            baseline += reversed_order((a,i),(c,j),(b,i),(d,j))
            observed += reversed_order(l,u,r,v)
    if len(segments) == len(request["edges"]) and all(b == a + 1 for a, b in strips):
        # Count all pairs, including ones in different strips, without using node ranks.
        require(sum(properly_cross(u, v) for u, v in combinations(segments, 2)) == minimum,
                "adjacent-stage score missed a crossing in the drawing")
    quality = fee["quality"]
    require(observed == minimum, "avoidable straight centerline crossing")
    require(quality == dict(forwardLinks=sum(map(len, strips.values())), inputOrderCrossings=baseline,
                            minimumCrossings=minimum), "incorrect crossing receipt")
    return list(strips.values())


def rejects(request, forged, label):
    try:
        inspect_scene(request, forged)
    except ValueError:
        return
    raise ValueError("accepted forged port " + label)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("network", type=Path)
    native = str(parser.parse_args().network.resolve())
    fixtures = EXPERIMENT / "fixtures"
    dispatch = json.loads((fixtures / "frames/port-layout.json").read_text())
    # A forced crossing, parallel transfers, unequal widths, and a skip link.
    mixed = dict(kind="sankey", goals={}, nodes=[{"id": key, "layer": col} for col, keys in
                 enumerate(["ab", "cd", "ef"]) for key in keys], edges=[
        {"id": str(i), "source": a, "target": b, "value": i+1}
        for i, (a,b) in enumerate(["ad","bc","ac","ad","be","af","df","de"])])
    # Opposite extremes of the accepted amount range share a port stack.
    extremes = dict(mixed, edges=[dict(e, value=1_000_000 if i == 1 else 1)
                                  for i, e in enumerate(mixed["edges"])])
    stages = {n["id"]: n["layer"] for n in mixed["nodes"]}
    adjacent = dict(mixed, edges=[e for e in mixed["edges"] if stages[e["target"]] == stages[e["source"]] + 1])
    circle = json.loads((fixtures / "network/circular-optimal.json").read_text())
    requests = [dispatch, dict(dispatch, kind="circular"), mixed, adjacent, extremes, dict(mixed, kind="circular",
                edges=mixed["edges"]+[dict(id="back",source="f",target="a",value=2),
                dict(id="loop",source="c",target="c",value=3)], routing={"maxFullLinks":1}),
                dict(kind="sankey-optimal", nodes=dispatch["nodes"], edges=dispatch["edges"], includeScene=True),
                dict(circle, includeScene=True), dict(kind="sankey", nodes=dispatch["nodes"], edges=[])]
    statements = []
    names = []
    scenes = 0
    checked_forward = checked_return = False
    for request in requests:
        out = json.loads(run([native,"author"],input=json.dumps(request)))
        drawings = ([c["scene"] for c in out["candidates"]] if "candidates" in out
                    else [out["scene"],out["authoredScene"]])
        for drawing in drawings:
            scenes += 1
            for edges in inspect_scene(request, drawing):
                k = len(names)
                def array(xs):
                    return "[" + ",".join(map(str,xs)) + "]"
                edge_list = array(f"⟨{a},{b},{i}⟩" for i,(a,b,_,_,_) in enumerate(edges))
                positions = lambda side: [sorted(e[side] for e in edges).index(e[side]) for e in edges]
                ls, rs = positions(3), positions(4)
                price = sum(reversed_order(ls[i],ls[j],rs[i],rs[j]) for i,j in combinations(range(len(edges)),2))
                statements.extend([f"def strip{k} : List Edge := {edge_list}",
                    f"def left{k} (e : Edge) : Nat := ({array(ls)} : List Nat)[e.serial]?.getD 0",
                    f"def right{k} (e : Edge) : Nat := ({array(rs)} : List Nat)[e.serial]?.getD 0",
                    f"theorem scene{k} : score sortedPrice strip{k} = {price} ∧ "
                    f"score forced strip{k} = {price} ∧ score (priceAt left{k} right{k}) strip{k} = {price} := by decide +kernel"])
                statements.extend([
                    f"theorem optimal{k} (l r : Edge → Nat)",
                    f"    (hl : ∀ a ∈ strip{k}, ∀ b ∈ strip{k}, a.source < b.source → l a < l b)",
                    f"    (hr : ∀ a ∈ strip{k}, ∀ b ∈ strip{k}, a.target < b.target → r a < r b) :",
                    f"    score (priceAt left{k} right{k}) strip{k} ≤ score (priceAt l r) strip{k} := by",
                    f"  rw [(scene{k}).2.2, ← (scene{k}).1]",
                    f"  exact optimal strip{k} l r hl hr"])
                names.append(f"PortReplay.optimal{k}")
            if not checked_forward and request == dispatch:
                for changed in ("geometry", "bound", "thickness", "gap"):
                    forged = json.loads(json.dumps(drawing))
                    first, second = forged["edges"][:2]
                    if changed == "bound":
                        forged["portPlacement"]["quality"]["minimumCrossings"] += 1
                    elif changed == "thickness":
                        first["width"] /= 2
                    else:
                        p, q = first["path"].split(), second["path"].split()
                        if changed == "geometry":
                            p[2], q[2] = q[2], p[2]
                        else:
                            p[2] = str(float(p[2]) + 0.01)
                        first["path"], second["path"] = " ".join(p), " ".join(q)
                    rejects(request, forged, changed)
                checked_forward = True
            if not checked_return and any(e.get("part") for e in drawing["edges"]):
                fade = next(e["id"] for e in drawing["edges"] if e.get("part"))
                for removed in ("in", "both"):
                    forged = dict(drawing, edges=[
                        e for e in drawing["edges"] if e["id"] != fade or
                        (removed == "in" and e.get("part") == "out")])
                    rejects(request, forged, "missing fade " + removed)
                # Keep both painted stubs while pretending they attach to the same end.
                forged = json.loads(json.dumps(drawing))
                for e in forged["edges"]:
                    if e["id"] == fade:
                        e["part"] = "out"
                rejects(request, forged, "duplicate fade end")
                checked_return = True
    require(checked_forward and checked_return, "mutation probes require both forward and faded transfers")
    with tempfile.TemporaryDirectory(prefix="semiotic4-port-proof-") as tmp:
        work = Path(tmp)
        env = {**os.environ, "LEAN_PATH":"."+os.pathsep+os.environ.get("LEAN_PATH","")}
        def compile_module(name):
            run(["lean","-DwarningAsError=true","-o",name+".olean",name+".lean"],cwd=work,env=env)
        for p in [HERE/"FlowPorts.lean", VERIFY/"proofs/AxiomPolicy.lean"]:
            shutil.copy(p,work/p.name)
            compile_module(p.stem)
        roots = ["FlowPorts.sorted_attains","FlowPorts.pair_floor","FlowPorts.optimal","FlowPorts.strips_optimal", *names]
        (work/"PortReplay.lean").write_text("\n".join(["import FlowPorts","import AxiomPolicy","open FlowPorts",
            "namespace PortReplay", *statements,"end PortReplay",
            "run_cmd auditGuarantees ["+", ".join("``"+r for r in roots)+"]",""]))
        compile_module("PortReplay")
        run(["sh",str(VERIFY/"recheck-export.sh"),"PortReplay",*roots],cwd=work,env=env)
    print(f"Lean and nanoda checked port optimality and {len(names)} strips in {scenes} native drawings. Seven altered reports were rejected.")


if __name__ == "__main__":
    main()
