#!/usr/bin/env python3
"""Independently replay the minimum height and geometry of ordered disk shelves."""
import argparse
import json
import math
from pathlib import Path
import sys
import tempfile
from check import HERE, fields, name, integer, lean_list, read_json, require
from layout_replay import initialize, verify

MODEL=HERE/"OrderedShelves.lean"
ROOTS=["suffix_lower","table_lower","equal_row_count","maximum_per_shelf","envelope_least","disk_inside","disk_gap"]

def original(q):
    fields(q,{"kind","nodes","edges","width","clearance","includeScene"})
    require(q["kind"]=="circlepack-optimal" and q.get("edges",[])==[] and type(q.get("includeScene",False)) is bool,"invalid flat-leaf request")
    width=integer(q.get("width",128),4096);gap=integer(q.get("clearance",4),128)
    nodes=q["nodes"];require(isinstance(nodes,list) and 1<=len(nodes)<=128 and width>0,"invalid shelf or leaf count")
    ids=[];values=[];ds=[]
    for n in nodes:
        fields(n,{"id","label","group","value"})
        for k in ("label","group"):
            if k in n:name(n[k])
        ids.append(name(n["id"]));v=integer(n["value"],1_000_000);require(v>0,"expected positive area");values.append(v)
        ds.append(math.isqrt(4*v-1)+1)
    require(len(set(ids))==len(ids) and max(ds)<=width,"duplicate leaf or width too small")
    return ids, values, ds, width, gap

def potential(ds,width,gap):
    # Explicit candidate bounds for Lean. Kernel inequalities bind every legal shelf.
    table=[0]*(len(ds)+1)
    for i in reversed(range(len(ds))):
        table[i]=min(max(ds[i:j])+table[j]+(gap if i else 0) for j in range(i+1,len(ds)+1)
                     if sum(ds[i:j])+gap*(j-i-1)<=width)
    return table

def decode(shelves,ids):
    require(isinstance(shelves,list) and all(isinstance(row,list) and row for row in shelves)
            and [v for row in shelves for v in row]==ids,"shelves must retain every leaf in order")
    return list(map(len,shelves))

def scene_check(scene, q, sizes, ds, width, gap, h):
    nodes=scene["nodes"]
    require(len(nodes)==len(ds) and scene["edges"]==[] and scene["width"]==width+24 and scene["height"]==h+24,"invalid sheet bounds")
    top=12;start=0
    for count in sizes:
        left=12;row=max(ds[start:start+count])
        for i in range(start,start+count):
            n=nodes[i];v=q["nodes"][i]
            require(n["shape"]=="circle" and n["strokeWidth"]==0 and n["id"]==v["id"] and n["value"]==v["value"]
                    and n["label"]==v.get("label",v["id"]) and n.get("group")==v.get("group"),"changed leaf")
            require(n["x"]==left+ds[i]/2 and n["y"]==top+row/2 and
                    n["r"]>0 and math.isclose(n["r"]**2,v["value"],rel_tol=1e-14), "incorrect circle center or area")
            left+=ds[i]+gap
        require(left-gap<=12+width,"shelf exceeds supplied width")
        top+=row+gap;start+=count
    require(top-gap==12+h,"incorrect sheet height")

def replay(qb,rb,q,r,work,env):
    ids,values,ds,width,gap=original(q)
    require(r["kind"]==q["kind"] and r["version"]==1 and r["order"]==r["authoredOrder"]==ids
            and r["width"]==width and r["clearance"]==gap and r["diameters"]==ds, "changed input or envelope")
    ks=decode(r["shelves"],ids);baseline=decode(r["authoredShelves"],ids)
    h=integer(r["upperBound"]);old=integer(r["authoredMetrics"]["height"])
    require(r["lowerBound"]==h and r["gap"]==0 and r["optimal"] is True and r["metrics"]=={"height":h,"shelves":len(ks)}
            and r["authoredMetrics"]["shelves"]==len(baseline),"inconsistent height or bound")
    if q.get("includeScene"):
        scene_check(r["scene"],q,ks,ds,width,gap,h)
        scene_check(r["authoredScene"],q,baseline,ds,width,gap,old)
    table=potential(ds,width,gap)
    roots=["OrderedShelves."+k for k in ROOTS]+["ShelfCertificate.cells","ShelfCertificate.selected","ShelfCertificate.authored","ShelfCertificate.global_minimum"]
    src=f"""import OrderedShelves
import AxiomPolicy
open OrderedShelves
namespace ShelfCertificate
set_option maxRecDepth 100000
set_option maxHeartbeats 0
def weights : List Nat := {lean_list(values)}
def p : Problem := ⟨{lean_list(ds)}, {width}, {gap}⟩
def suffixes : List Nat := {lean_list(table)}
def winner : List Nat := {lean_list(ks)}
def initial : List Nat := {lean_list(baseline)}
theorem cells : weights.length = p.diameters.length ∧ (weights.zipWith envelope p.diameters).all id = true := by decide +kernel
theorem selected : permitted p 0 winner ∧ height p 0 winner = {h} :=
  ⟨(breaks_iff _ _ _).mp (by decide +kernel),by decide +kernel⟩
theorem authored : permitted p 0 initial ∧ height p 0 initial = {old} :=
  ⟨(breaks_iff _ _ _).mp (by decide +kernel),by decide +kernel⟩
theorem global_minimum (other : List Nat) (legal : permitted p 0 other) :
    {h} ≤ height p 0 other := by
  have tight : atSuffix suffixes 0 = {h} := by decide +kernel
  exact tight ▸ table_lower p suffixes (by decide +kernel) other legal
end ShelfCertificate
run_cmd auditGuarantees ["""+", ".join("``"+s for s in roots)+"]\n"
    sig=verify(work,env,"ShelfCertificate",[MODEL],Path(__file__),src,roots,qb,rb)
    return dict(format="semiotic-ordered-shelves/1",scope="all-contiguous-width-feasible-shelves",leafCount=len(ids),
                candidateBreakSets=str(1<<(len(ids)-1)),height=h,sceneChecked=q.get("includeScene",False),**sig)

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("request",type=Path);p.add_argument("result",type=Path);args=p.parse_args()
    q,_=read_json(args.request,512*1024);r,_=read_json(args.result)
    with tempfile.TemporaryDirectory(prefix="semiotic4-shelf-proof-") as t:
        work=Path(t)
        print(json.dumps(replay(args.request.read_bytes(),args.result.read_bytes(),q,r,work,initialize(work,[MODEL])),sort_keys=True))

if __name__=="__main__":
    try: main()
    except (ValueError,TypeError,KeyError,IndexError,OSError,ArithmeticError) as e:
        sys.exit(f"Shelf certificate rejected: {e}")
