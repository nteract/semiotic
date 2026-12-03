#!/usr/bin/env python3
"""Bind a native hierarchy drawing and its score interval to all legal sibling orders."""
import argparse
from itertools import permutations
import json
import math
import os
import re
from pathlib import Path
import shutil
import sys
import tempfile

sys.dont_write_bytecode = True
from check import HERE, AXIOMS, VERSION, read_json, integer, name, require, fields, sha, run

MODEL = HERE / "HierarchyOrder.lean"

def branch_positions(scene, nodes, children, order):
    """Independently solve the fixed-leaf problem by enumerating positions.

    Every piecewise-linear cost has a minimizer at a breakpoint. All possible
    breakpoints are leaf positions or the attachment position supplied by the
    parent. Include reference anchors as well to check the exact tie choice.
    """
    leaves = [v for v in order if not children[v]]
    previous = {v: 300 if len(leaves) == 1 else 28 + j * 544 / (len(leaves) - 1)
                for j, v in enumerate(leaves)}
    for v in reversed(order):
        if children[v]:
            previous[v] = (previous[children[v][0]] + previous[children[v][-1]]) / 2
    reference = {v: math.floor(x * 1000 + 0.5) for v, x in previous.items()}
    xs = {}
    for v, mark in zip(order, scene["nodes"]):
        x = mark["x"]
        require(type(x) in (int, float) and 0 <= x <= 600, "invalid branch coordinate")
        xs[v] = round(x * 1000)
        require(xs[v] / 1000 == x, "branch center must lie on the scene's millipixel grid")
    require(all(xs[v] == reference[v] for v in leaves), "branch layout moved a pinned leaf")
    grid = sorted(set(xs.values()) | set(reference.values()))
    costs = {}
    spans = {}
    for v in reversed(order):
        branch = children[v]
        if not branch:
            costs[v] = [0 if x == reference[v] else math.inf for x in grid]
            spans[v] = (reference[v], reference[v])
            continue
        spans[v] = (spans[branch[0]][0], spans[branch[-1]][1])
        costs[v] = [sum(min(cost + abs(x - y) for y, cost in zip(grid, costs[c]))
                        for c in branch) for x in grid]

    receipt = scene["branchPlacement"]
    require((receipt["frame"], receipt["layer"], receipt["unit"], receipt["policy"]) ==
            ("hierarchies", "branches", "millipixel", "shortest-horizontal"), "unexpected branch placement frame, units or policy")
    require([a["id"] for a in receipt["anchors"]] == [nodes[v]["id"] for v in order],
            "branch anchor identities changed")
    root = order[0]
    optimum = min(costs[root])
    parent = {c: v for v in order for c in children[v]}
    require(integer(receipt["branchCount"]) == len(parent), "incorrect number of measured branches")
    for v, anchor in zip(order, receipt["anchors"]):
        row = costs[v]
        minimum = min(row)
        free = [x for x, cost in zip(grid, row) if cost == minimum]
        require((integer(anchor["midpointX"]), integer(anchor["low"]), integer(anchor["high"])) ==
                (reference[v], free[0], free[-1]), "branch interval or reference changed")
        if v != root:
            row = [cost + abs(x - xs[parent[v]]) for x, cost in zip(grid, row)]
        minimum = min(row)
        allowed = [x for x, cost in zip(grid, row)
                   if cost == minimum and spans[v][0] <= x <= spans[v][1]]
        require(allowed and xs[v] == min(allowed, key=lambda x: abs(x-reference[v])),
                "branch anchor differs from the nearest optimal placement")

    def travel(positions):
        return sum(abs(positions[v] - positions[p]) for v, p in parent.items())
    require(integer(receipt["lowerBound"]) == integer(receipt["horizontalTravel"]) ==
            travel(xs) == optimum, "branch travel differs from the independently minimized cost")
    require(integer(receipt["midpointTravel"]) == travel(reference), "baseline branch travel changed")
    return {v: xs[v] / 1000 for v in order}

def check_scene(scene, nodes, children, order, kind):
    """Reconstruct both family geometries from the request and chosen tree order."""
    require((scene["width"],scene["height"])==(600,400), "unexpected hierarchy view box")
    require([v["id"] for v in scene["nodes"]]==[nodes[v]["id"] for v in order], "scene identity or order changed")
    pos={v:i for i,v in enumerate(order)}
    cs={v:sorted(children[v],key=pos.get) for v in order}
    root=order[0]
    depth={root:0}; height={}; values={}
    for v in order:
        for child in cs[v]: depth[child]=depth[v]+1
    for v in reversed(order):
        height[v]=max((height[c]+1 for c in cs[v]),default=0)
        values[v]=sum(values[c] for c in cs[v]) if cs[v] else nodes[v].get("value",1)
    def near(a,b,tol):
        require(type(a) in (int,float) and abs(a-b)<=tol, "scene geometry changed")
    centers={}; extents={root:(18,582)}
    if kind=="partition-optimal":
        h=364/(height[root]+1)
        for v,m in zip(order,scene["nodes"]):
            lo,hi=extents[v]; x=lo
            for c in cs[v]:
                end=x+(hi-lo)*values[c]/values[v]
                extents[c]=(x,end); x=end
            centers[v]=((lo+hi)/2,18+(depth[v]+0.5)*h)
            require(m["shape"]=="rect","expected a partition rectangle")
            for key,value in [("left",lo),("top",18+depth[v]*h),("width",hi-lo),("height",h)]:
                near(m[key],value,1e-8)
        require(not scene["edges"],"unexpected partition edges")
    else:
        xs=branch_positions(scene, nodes, cs, order)
        for v in order:
            level=depth[v] if kind=="tree-optimal" else height[root]-height[v]
            centers[v]=(xs[v], 200 if not height[root] else 22+level*356/height[root])
        edges={"parent/"+str(v)+"/"+str(c):(v,c) for v in order for c in cs[v]}
        require(len(scene["edges"])==len(edges) and set(e["id"] for e in scene["edges"])==set(edges),"scene edge identities changed")
        for e in scene["edges"]:
            v,c=edges[e["id"]]
            require((e["source"],e["target"],e["shape"])==(nodes[v]["id"],nodes[c]["id"],"line"),"scene edge changed")
            line=re.fullmatch(r"M([-0-9.]+),([-0-9.]+) L([-0-9.]+),([-0-9.]+)",e["path"])
            require(line is not None,"invalid scene line")
            for drawn,actual in zip(line.groups(),centers[v]+centers[c]):near(float(drawn),actual,0.000501)
    for v,m in zip(order,scene["nodes"]):
        n=nodes[v]
        require(m["value"]==values[v] and m["label"]==n.get("label",n["id"]) and
                m.get("parent")==n.get("parent") and m.get("group")==n.get("group"),"node identity data changed")
        if kind!="partition-optimal":require(m["shape"]=="circle" and m["r"]==7,"node radius changed")
        near(m["x"],centers[v][0],0.000501); near(m["y"],centers[v][1],0.000501)


def prepare(q, out):
    fields(q, {"kind","nodes","costs","searchBudget","includeScene","edges"})
    require(q.get("edges",[])==[],"hierarchy edges come from parents")
    require(q["kind"] in {"tree-optimal","cluster-optimal","partition-optimal"} and out["kind"] == q["kind"], "hierarchy kind mismatch")
    require(1 <= len(q["nodes"]) <= 64, "expected 1..64 nodes")
    integer(q.get("searchBudget",100000),1000000)
    require(type(q.get("includeScene",False)) is bool, "includeScene must be a boolean")
    costs = q.get("costs", {"keepGroupsTogether":5, "keepOrder":1})
    fields(costs, {"keepGroupsTogether","keepOrder"})
    def price(k):
        v = costs.get(k,0)
        return int(v) if type(v) is bool else integer(v,1000)
    g, k = price("keepGroupsTogether"), price("keepOrder")
    require(out["costs"] == {"keepGroupsTogether":g,"keepOrder":k}, "price mismatch")
    nodes = q["nodes"]
    ids = [name(n["id"]) for n in nodes]
    require(len(set(ids)) == len(ids), "duplicate node")
    children = [[] for _ in nodes]
    roots = []
    for i, node in enumerate(nodes):
        fields(node, {"id","label","parent","group","value"})
        for key in ("label","parent","group"):
            if key in node: name(node[key])
        if "value" in node: require(integer(node["value"],1000000)>0,"invalid leaf value")
        if "parent" in node: children[ids.index(node["parent"])].append(i)
        else: roots.append(i)
    require(len(roots)==1, "expected a unique root")
    order = [ids.index(s) for s in out["order"]]
    require(sorted(order)==list(range(len(ids))), "expected a permutation")
    position = {v:i for i,v in enumerate(order)}
    seen = set()
    def walk(v):
        require(v not in seen, "cycle")
        seen.add(v)
        yield v
        for c in sorted(children[v], key=position.get): yield from walk(c)
    require(list(walk(roots[0]))==order, "result must be an actual hierarchy preorder")
    require(all("value" not in nodes[v] for v in order if children[v]),"internal node has a leaf value")
    leaves=[v for v in order if not children[v]]
    require([ids[v] for v in leaves]==out["leafOrder"],"leaf order mismatch")
    names=sorted({n["group"] for n in nodes if "group" in n})
    groups=[names.index(n["group"])+1 if "group" in n else 0 for n in nodes]
    breaks=sum(groups[a]!=groups[b] for a,b in zip(leaves,leaves[1:]))
    inversions=sum(position[a]>position[b] for cs in children for j,b in enumerate(cs) for a in cs[:j])
    reported=out["metrics"]
    require(integer(reported["groupChanges"])==breaks and integer(reported["reversedSiblings"])==inversions,
            "drawing metrics mismatch")
    def authored(v):
        yield v
        for c in children[v]: yield from authored(c)
    baseline=list(authored(roots[0]))
    original=[groups[v] for v in baseline if not children[v]]
    require(out["authoredMetrics"]=={"groupChanges":sum(a!=b for a,b in zip(original,original[1:])),"reversedSiblings":0},
            "authored metric mismatch")
    if q.get("includeScene"):
        check_scene(out["scene"],nodes,children,order,q["kind"])
        check_scene(out["authoredScene"],nodes,children,baseline,q["kind"])
    upper,lower=integer(out["upperBound"]),integer(out["lowerBound"])
    require(upper==g*breaks+k*inversions and lower<=upper and integer(out["gap"])==upper-lower
            and out["optimal"] is (upper==lower),"score interval mismatch")
    # A bounded expression generator for concrete receipts. The generic theorem
    # has no such limit. A binary node shares its two subtree declarations.
    require(all(len(cs)<=5 for cs in children), "instance replay supports five children per branch")
    source=["import HierarchyOrder","import AxiomPolicy","open HierarchyOrder","namespace HierarchyCertificate",
            "set_option maxHeartbeats 0","set_option maxRecDepth 200000"]
    for i in reversed(order):
        cs=children[i]
        if not cs:
            expr=f".leaf {groups[i]}"
            witness=f"⟨{groups[i]}, {groups[i]}, 0⟩"
            proof=f".leaf {groups[i]}"
        elif len(cs)==1:
            child=cs[0]
            expr,witness,proof=f"t{child}",f"w{child}",f"h{child}"
        elif len(cs)==2:
            a,b=cs
            expr=f".fork t{a} t{b}"
            swap=position[b]<position[a]
            witness=f"join {g} {k if swap else 0} w{b if swap else a} w{a if swap else b}"
            proof=f".{'backward' if swap else 'forward'} h{a} h{b}"
        else:
            variants=list(permutations(cs))
            selected=tuple(sorted(cs,key=position.get))
            def combine(perm):
                e,w,h=f"t{perm[0]}",f"w{perm[0]}",f"h{perm[0]}"
                for j,b in enumerate(perm[1:],1):
                    fee=k*sum(cs.index(a)>cs.index(b) for a in perm[:j])
                    e=f"(Layout.ordered {fee} {e} t{b})"
                    w=f"(join {g} {fee} {w} w{b})"
                    h=f"(Legal.ordered {fee} {h} h{b})"
                return e,w,h
            expr,witness,proof=combine(selected)
            idx=variants.index(selected)
            expr=combine(variants[-1])[0]
            for perm in reversed(variants[:-1]): expr=f"(Layout.either {combine(perm)[0]} {expr})"
            if idx<len(variants)-1: proof=f"(Legal.left {proof})"
            for _ in range(idx): proof=f"(Legal.right {proof})"
        source += [f"def t{i} : Layout := {expr}", f"def w{i} : Entry := {witness}",
                   f"theorem h{i} : Legal {g} {k} t{i} w{i} := {proof}"]
    root=roots[0]
    source+= [f"theorem attained : Legal {g} {k} t{root} w{root} ∧ w{root}.cost = {upper} := ⟨h{root}, by decide +kernel⟩",
              f"theorem bound : ∀ x, Legal {g} {k} t{root} x → {lower} ≤ x.cost := by",
              "  apply lower_bound", "  decide +kernel", "end HierarchyCertificate"]
    roots=["HierarchyOrder.class_floor","HierarchyOrder.sound","HierarchyOrder.complete","HierarchyCertificate.attained","HierarchyCertificate.bound"]
    source+=["run_cmd auditGuarantees ["+", ".join("``"+t for t in roots)+"]"]
    count=math.prod(math.factorial(len(cs)) for cs in children)
    return "\n".join(source)+"\n", roots, dict(lowerBound=lower,upperBound=upper,legalOrders=str(count),lanes=len(leaves))

def check(request,result,work):
    q,qhash=read_json(request,512*1024)
    out,ohash=read_json(result,8*1024*1024)
    source,roots,details=prepare(q,out)
    env=os.environ.copy()
    env["LEAN_PATH"]=os.pathsep.join([str(work), env.get("LEAN_PATH","")])
    require(run(["lean","--version"],work,env).startswith("Lean (version "+VERSION+","),"unexpected Lean version")
    for p in (MODEL,AXIOMS):
        shutil.copyfile(p,work/p.name)
        run(["lean","-DwarningAsError=true","-o",p.stem+".olean",p.name],work,env)
    (work/"HierarchyCertificate.lean").write_text(source)
    run(["lean","-DwarningAsError=true","-o","HierarchyCertificate.olean","HierarchyCertificate.lean"],work,env)
    run(["sh",str(HERE.parent/"recheck-export.sh"),"HierarchyCertificate",*roots],work,env)
    return dict(format="semiotic-hierarchy-order/1",status="lean-verified",scope="all-sibling-orders",
                requestSha256=qhash,resultSha256=ohash,modelSha256=sha(MODEL.read_bytes()),
                bridgeSha256=sha(Path(__file__).read_bytes()),certificateSha256=sha(source.encode()),
                leanVersion=VERSION,theorems=roots,**details)

if __name__=="__main__":
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument("request",type=Path)
    cli.add_argument("result",type=Path)
    args=cli.parse_args()
    try:
        with tempfile.TemporaryDirectory() as d:
            print(json.dumps(check(args.request,args.result,Path(d)),sort_keys=True))
    except (ValueError, KeyError, TypeError, OSError) as e:
        sys.exit("Hierarchy receipt rejected: "+str(e))
