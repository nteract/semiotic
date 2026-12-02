#!/usr/bin/env python3
"""Replay an original layered DAG or forward Sankey request and its solver result."""
import argparse
import itertools
from fractions import Fraction
import json
import math
from pathlib import Path
import sys
import tempfile

from check import HERE, fields, integer, lean_list, normalize, read_json, require
from layout_replay import initialize, verify

MODELS = [HERE / f"{name}.lean" for name in ("NetworkOptimality", "ProcessClearance", "LayeredOptimality")]
PRICES = ("avoidCrossings", "protectHeavyLinks", "keepOrder")
METRICS = ("crossings", "crossingFlow", "reversedPairs")
ROOTS = ["separated_ports", "crossing_iff", "pair_minimum", "compose_minima", "subset_lower", "last_vertex_minimum", "chain_lower", "layout_interval", "adjacent_crossing", "separate_strips", "column_certificate"]

def normalized(request):
    fields(request, {"kind", "nodes", "edges", "fixedLayers", "costs", "searchBudget", "includeScene"})
    require(request["kind"] in ("dag-optimal", "sankey-optimal"), "unknown chart profile")
    ids, graph, _, _, frame = normalize(dict(version=1, kind="dag", nodes=request["nodes"], edges=request["edges"]))
    levels = {v["id"]: v["layer"] for v in frame["nodes"]}
    cols = max(levels.values()) + 1
    blocks = [[v["id"] for v in frame["nodes"] if levels[v["id"]]==i] for i in range(cols)]
    pins = request.get("fixedLayers", [])
    require(isinstance(pins,list) and all(integer(i,len(blocks)-1)==i for i in pins)
            and len(set(pins))==len(pins), "invalid pinned layers")
    if request["kind"]=="sankey-optimal":
        require(all(levels[e["target"]] == levels[e["source"]] + 1 for e in request["edges"]), "sankey-optimal requires adjacent layers")
    prices = request.get("costs", {"avoidCrossings":1})
    fields(prices,set(PRICES))
    costs = {k:(int(prices[k]) if type(prices.get(k)) is bool else integer(prices.get(k,0),1000)) for k in PRICES}
    integer(request.get("searchBudget",100000),1_000_000)
    require(type(request.get("includeScene",False)) is bool, "invalid scene switch")
    return ids, graph, blocks, pins, costs

def validate_scene(scene, request, order, report):
    """Compare mark identity, port containment and exact intersections of the supplied SVG paths."""
    nodes = {v["id"]:v for v in scene["nodes"]}
    require(len(nodes)==len(request["nodes"])==len(scene["nodes"]), "scene node count")
    eps=1e-8
    for col in order:
        for a,b in zip(col,col[1:]):
            u,v=nodes[a],nodes[b]
            require(u["x"]==v["x"] and u["top"]+u["height"]<v["top"], "scene row bands overlap or reorder")
    edges = {e["id"]:e for e in scene["edges"]}
    require(len(edges)==len(scene["edges"])==len(request["edges"]), "scene edge count")
    lines = []
    for e in request["edges"]:
        line=edges[e["id"]]
        require(all(line[k]==e[k] for k in ("source","target","value")) and line["shape"]=="line", "scene edge mismatch")
        words=line["path"].split()
        require(len(words)==6 and words[0]=="M" and words[3]=="L", "expected straight segment")
        x,y,z,w=map(Fraction, (words[1],words[2],words[4],words[5]))
        for which,ax,ay,facing in (("source",x,y,1),("target",z,w,-1)):
            node=nodes[e[which]]
            offset=node["width"]/2 if request["kind"]=="sankey-optimal" else 0
            require(abs(float(ax)-node["x"]-facing*offset)<eps, "port x coordinate")
            if request["kind"]=="sankey-optimal":
                radius=line["width"]/2
                require(node["top"]+radius-eps <= float(ay) <= node["top"]+node["height"]-radius+eps, "port outside row band")
            else:
                require(abs(float(ay)-node["y"])<eps,"DAG endpoint outside node center")
        require(x<z,"positive segment width")
        lines.append((e,(x,y,z,w)))
    def height(line,t):
        x,y,z,w=line
        return ((z-t)*y+(t-x)*w)/(z-x)
    count=flow=0
    for i,(a,line) in enumerate(lines):
        for b,other in lines[:i]:
            if {a["source"],a["target"]} & {b["source"],b["target"]}:
                continue
            l=max(line[0],other[0]); r=min(line[2],other[2])
            if l<r and (height(line,l)-height(other,l))*(height(line,r)-height(other,r))<0:
                count+=1
                flow+=min(a["value"],b["value"])
    require((count,flow)==(report["crossings"],report["crossingFlow"]), "SVG centerline score does not match reported crossings")

def stage_proof(request, ids, blocks, pins, prices, lower, upper):
    """Produce a potential for the independent checker from the original links."""
    layers={v:i for i,col in enumerate(blocks) for v in col}
    incoming=[[] for _ in blocks]
    for e in request["edges"]:
        i=layers[e["target"]]
        require(i==layers[e["source"]]+1,"large positive replay requires proper layers")
        incoming[i].append((ids[e["source"]],ids[e["target"]],e["value"]))
    counts=[1 if i in pins else math.factorial(len(col)) for i,col in enumerate(blocks)]
    work=sum(a*b for a,b in zip([1]+counts,counts))
    require(work<=5000,"column certificate limit is 5,000 neighboring state transitions")
    states=[list(itertools.permutations(ids[v] for v in col)) if i not in pins else [tuple(ids[v] for v in col)] for i,col in enumerate(blocks)]
    before=[[()]]+states
    table=[{} for _ in range(len(blocks)+1)]
    table[-1]={o:0 for o in states[-1]}
    cross,heavy,keep=(prices[k] for k in PRICES)
    for i in reversed(range(len(blocks))):
        local=incoming[i]
        for prev in before[i]:
            def candidate(cur):
                score=table[i+1][cur]+keep*sum(a>b for a,b in itertools.combinations(cur,2))
                for (a,c,v),(b,d,w) in itertools.combinations(local,2):
                    if a!=b and c!=d and ((prev.index(a)<prev.index(b))!=(cur.index(c)<cur.index(d))):
                        score+=cross+heavy*min(v,w)
                return score
            table[i][prev]=min(candidate(cur) for cur in states[i])
    # A lower open bound can also be certified by these potentials. A forged
    # high root still has to meet each checked transition inequality in Lean.
    table[0][()]=lower
    table_wire=lean_list(lean_list("("+lean_list(o)+", "+str(cost)+")" for o,cost in ts.items()) for ts in table)
    edge_wire=lean_list(lean_list("⟨"+", ".join(map(str,[a,b,v,0,0]))+"⟩" for a,b,v in strip) for strip in incoming)
    cols_wire=lean_list(lean_list(ids[v] for v in col) for col in blocks)
    source=f"""
def table : Table := {table_wire}
def strips : List (List Edge) := {edge_wire}
def cols : Layout := {cols_wire}
def fee : Fee := stripFee strips {cross} {heavy} {keep}
theorem model : cols = blocks g ∧ strips = incoming g ∧
    (g.edges.all (fun e => layer g e.target == layer g e.source + 1)) = true := by decide +kernel
theorem chosenCost : columnCost fee 0 [] winner = {upper} := by decide +kernel
theorem lower (candidate : Layout) (hc : legal (blocks g) pins candidate) :
    {lower} ≤ columnCost (stripFee (incoming g) {cross} {heavy} {keep}) 0 [] candidate := by
  have h : admits (options cols pins) candidate := by rw [model.1]; exact admit_legal hc
  have checked : columnChecks table fee 0 [[]] (options cols pins) = true := by decide +kernel
  have proof := column_certificate checked (by simp : [] ∈ ([[]] : Layout)) h
  have tight : suffixBound table 0 [] = {lower} := by decide +kernel
  rw [← model.2.1]
  exact tight ▸ proof
"""
    return source,work
def source_for(request,result):
    ids,graph,blocks,pins,c=normalized(request)
    require(result["kind"]==request["kind"] and result["version"]==1 and result["costs"]==c
            and result["authoredOrder"]==blocks and result["fixedLayers"]==pins,"result profile, prices or layers changed")
    order=result["order"]
    require(len(order)==len(blocks) and all(sorted(o)==sorted(b) and (i not in pins or o==b)
            for i,(o,b) in enumerate(zip(order,blocks))), "illegal layout")
    lower,upper=(integer(result[k],2**53-1) for k in ("lowerBound","upperBound"))
    require(lower<=upper and result["gap"]==upper-lower and result["optimal"] is (lower==upper), "inconsistent interval")
    vals=tuple(integer(result["metrics"][k],2**53-1) for k in METRICS)
    auth=tuple(integer(result["authoredMetrics"][k],2**53-1) for k in METRICS)
    if request.get("includeScene"):
        for key,layout,m in (("scene",order,"metrics"),("authoredScene",blocks,"authoredMetrics")):
            validate_scene(result[key],request,layout,result[m])
    count=math.prod(math.factorial(len(b)) for i,b in enumerate(blocks) if i not in pins)
    staged=lower>0 and count>720
    prices=" ".join(str(c[k]) for k in PRICES)
    rows=lean_list(lean_list(ids[v] for v in b) for b in order)
    flags=lean_list("true" if i in pins else "false" for i in range(len(blocks)))
    def tup(metrics,total): return "("+", ".join(map(str,(*metrics,total)))+")"
    verify_lower = "exact Nat.zero_le _" if lower==0 else """
  apply layout_interval g (options (blocks g) pins) """+prices+" "+str(lower)+""" (by decide +kernel) candidate
  exact admit_legal _legalCandidate"""
    roots=[f"LayeredOptimality.{name}" for name in ROOTS]+["LayeredCertificate.valid","LayeredCertificate.measured","LayeredCertificate.authored","LayeredCertificate.lower"]
    staged_work=0
    if staged:
        lower_theorem,staged_work=stage_proof(request,ids,blocks,pins,c,lower,upper)
        roots.extend(["LayeredCertificate.model","LayeredCertificate.chosenCost"])
    else:
        lower_theorem=f"""theorem lower (candidate : Layout) (_legalCandidate : legal (blocks g) pins candidate) :
    {lower} ≤ (scoring g candidate {prices}).2.2.2 := by
  {verify_lower}"""
    code=f"""import LayeredOptimality
import AxiomPolicy
open LayeredOptimality NetworkOptimality
namespace LayeredCertificate
set_option maxHeartbeats 0
set_option maxRecDepth 100000
def g : Graph := {graph}
def winner : Layout := {rows}
def pins : List Bool := {flags}
theorem valid : legal (blocks g) pins winner := legalB_iff _ _ _ |>.mp (by decide +kernel)
theorem measured : scoring g winner {prices} = {tup(vals,upper)} := by decide +kernel
theorem authored : scoring g (blocks g) {prices} = {tup(auth,sum(v*c[k] for v,k in zip(auth,PRICES)))} := by decide +kernel
{lower_theorem}
end LayeredCertificate
run_cmd auditGuarantees ["""+", ".join("``"+r for r in roots)+"]\n"
    return code, roots, dict(legalLayouts=str(count),checkedColumnTransitions=staged_work,lowerBound=lower,upperBound=upper,sceneChecked=request.get("includeScene",False))

def init(work):
    return initialize(work, MODELS)

def replay(qb,rb,request,result,work,env):
    src,roots,details=source_for(request,result)
    signed=verify(work,env,"LayeredCertificate",MODELS,Path(__file__),src,roots,qb,rb)
    return dict(format="semiotic-layered-layout/1",scope="all-orders-of-unpinned-layers",**details,**signed)

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("request",type=Path);p.add_argument("result",type=Path);args=p.parse_args()
    q,_=read_json(args.request,512*1024);r,_=read_json(args.result)
    with tempfile.TemporaryDirectory(prefix="semiotic4-layered-proof-") as tmp:
        work=Path(tmp)
        print(json.dumps(replay(args.request.read_bytes(),args.result.read_bytes(),q,r,work,init(work)),sort_keys=True))

if __name__=="__main__":
    try: main()
    except (ValueError,TypeError,KeyError,IndexError,OSError,ArithmeticError) as e:
        sys.exit(f"Layered certificate rejected: {e}")
