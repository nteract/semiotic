#!/usr/bin/env python3
"""Rebuild the force/orbit center pool, verify rendered disks, and replay its critical scale in two kernels."""
import argparse
import copy
from decimal import Decimal
from fractions import Fraction
from itertools import combinations
import json
import math
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

sys.dont_write_bytecode=True
from check import AXIOMS, HERE, VERSION, integer, lean_list, read_json, require, run, sha

MODEL=HERE/"DiskClearance.lean"


def native(binary,command,request):
    return json.loads(subprocess.check_output([str(binary),command],input=json.dumps(request).encode()))


def frac(x):
    return Fraction(Decimal(str(x)))


def milli(x):
    x=frac(x)*1000
    require(x.denominator==1,"base coordinate must be on the millipixel grid")
    return int(x)


def constraints(ds,pad,width,height):
    out=[(dict(kind="base"),1,1)]
    for n in ds:
        x,y,r=n["xMilli"],n["yMilli"],n["outerRadiusMilli"]
        for side,distance in zip(("left","right","top","bottom"),(x,width-x,y,height-y)):
            out.append((dict(kind="border",node=n["id"],side=side),(r+pad)**2,max(0,distance)**2))
    for a,b in combinations(ds,2):
        d2=(a["xMilli"]-b["xMilli"])**2+(a["yMilli"]-b["yMilli"])**2
        out.append((dict(kind="pair" if d2 else "coincident",nodes=[a["id"],b["id"]]),
                    (a["outerRadiusMilli"]+b["outerRadiusMilli"]+pad)**2,d2))
    return out


def witness_key(v):
    if v.get("kind") in ("pair","coincident"):
        return v["kind"],tuple(sorted(v["nodes"]))
    return v["kind"],v.get("node"),v.get("side")


def verify_scene(base,scene,k,pad):
    s=Fraction(k,1000)
    require(frac(scene["width"])==frac(base["width"])*s and frac(scene["height"])==frac(base["height"])*s,"wrong expanded viewport")
    for a,b in zip(base["nodes"],scene["nodes"]):
        for key in ("x","y"):
            require(frac(b[key])==frac(a[key])*s,"wrong displayed disk center")
        require({key:v for key,v in b.items() if key not in ("x","y")}=={key:v for key,v in a.items() if key not in ("x","y")},"changed disk or source data")
        r=frac(b["r"])+Fraction(5,8)+pad
        require(min(frac(b["x"]),frac(b["y"]),frac(scene["width"])-frac(b["x"]),frac(scene["height"])-frac(b["y"]))>=r,"displayed disk outside padding")
    for a,b in combinations(scene["nodes"],2):
        distance=(frac(a["x"])-frac(b["x"]))**2+(frac(a["y"])-frac(b["y"]))**2
        need=frac(a["r"])+frac(b["r"])+Fraction(5,4)+pad
        require(need**2<=distance,"displayed disks lack requested padding")
    transform=f"scale({k//1000}.{k%1000:03})"
    require(len(base["edges"])==len(scene["edges"]) and len(base["nodes"])==len(scene["nodes"]) and len(base["guides"])==len(scene["guides"]),"changed mark count")
    for a,b in zip(base["edges"],scene["edges"]):
        require(b==(a if k==1000 else {**a,"transform":transform}),"link does not follow scaled centers")
    for a,b in zip(base["guides"],scene["guides"]):
        require(a.keys()==b.keys() and all(frac(b[x])==frac(a[x])*s if x in ("r","x","y") else b[x]==a[x] for x in a),"wrong expanded orbit guide")


def evidence(binary,request,result):
    kind=request["kind"]
    require(kind in ("force-optimal","orbit-optimal") and result["kind"]==kind,"wrong layout")
    layout=request.get("layout","candidates")
    pad=integer(request.get("padding",12),128)
    require(result["padding"]==pad and result["layout"]==layout and layout in ("authored","candidates"),"wrong settings")
    base={k:v for k,v in request.items() if k in ("nodes","edges")}
    base["kind"]=kind.split("-")[0]
    ref=native(binary,"family",base)["candidates"]
    if layout=="authored":
        ref=ref[:1]
    require(len(ref)==len(result["candidates"]),"wrong layout pool")
    pool=[]
    squares=[]
    for c,r in zip(result["candidates"],ref):
        s=r["scene"]
        ds=[dict(id=n["id"],xMilli=milli(n["x"]),yMilli=milli(n["y"]),outerRadiusMilli=milli(n["r"])+625) for n in s["nodes"]]
        require(c["order"]==r["order"] and c["name"]==r["name"] and c["nodes"]==ds,"incorrect reference layout")
        require((result["baseWidth"],result["baseHeight"])==(s["width"],s["height"]),"incorrect base dimensions")
        limits=constraints(ds,1000*pad,1000*s["width"],1000*s["height"])
        best=None if any(d==0 for _,_,d in limits) else max(Fraction(n,d) for _,n,d in limits)
        obj=None if best is None else dict(numerator=best.numerator,denominator=best.denominator)
        require(c["scaleSquared"]==obj,"incorrect continuous minimum")
        ticks=None
        if best is not None:
            ticks=math.isqrt(best.numerator*1000000//best.denominator)
            ticks+=ticks*ticks*best.denominator<best.numerator*1000000
        require(c["scaleTicks"]==ticks,"incorrect display scale")
        witnesses={witness_key(w) for w,n,d in limits if (0==d if best is None else Fraction(n,d)==best)}
        require(witness_key(c["witness"]) in witnesses,"incorrect witness")
        pool.append(ds)
        squares.append(best)
    selected=integer(result["selected"],len(ref)-1)
    finite=[v for v in squares if v is not None]
    best=min(finite) if finite else None
    winner=result["candidates"][selected]
    require(squares[selected]==best and result["scaleSquared"]==winner["scaleSquared"] and result["witness"]==winner["witness"] and result["order"]==winner["order"],"wrong selected layout")
    k=winner["scaleTicks"]
    require(result["feasible"] is bool(finite) and result["optimal"] is bool(finite) and result["lowerBound"]==result["upperBound"]==k and result["gap"]==(0 if finite else None),"incorrect result interval")
    require(result["metrics"]==dict(scaleTicks=k) and result["authoredMetrics"]==dict(scaleTicks=result["candidates"][0]["scaleTicks"]),"incorrect reported scale")
    if request.get("includeScene",False):
        require(result["authoredScene"]==ref[0]["scene"],"wrong authored drawing")
        if finite:
            verify_scene(ref[selected]["scene"],result["scene"],k,pad)
        else:
            require(result["scene"]==ref[0]["scene"],"incorrect infeasible drawing")
    return pool,selected,best,k


def theorem(pool,idx,best,ticks,pad):
    def disks(rows):
        return lean_list("⟨{xMilli},{yMilli},{outerRadiusMilli}⟩".format(**v) for v in rows)
    source="""import DiskClearance
import AxiomPolicy
open DiskClearance
namespace Receipt
set_option maxHeartbeats 0
set_option maxRecDepth 100000
"""
    for i,ds in enumerate(pool):
        source+=f"def disk{i} : List Disk := {disks(ds)}\n"
    source+="def geometries : List (List Limit) := "+lean_list(f"limits 600000 400000 {pad*1000} disk{i}" for i in range(len(pool)))+"\n"
    if best is not None:
        source+=f"""
def num := {best.numerator}
def den := {best.denominator}
def winner := limits 600000 400000 {pad*1000} disk{idx}
theorem continuous {{K : Type*}} [Field K] [LinearOrder K] [IsStrictOrderedRing K] :
    feasible winner ((num:K)/den) ∧ ∀ cs ∈ geometries, ∀ t : K, feasible cs t → (num:K)/den ≤ t := by
  refine ⟨attained num den (by decide +kernel) winner (by decide +kernel),?_⟩
  have checked : ∀ cs ∈ geometries, lower num den cs = true := by decide +kernel
  intro cs hc t ht
  exact minimal num den (by decide +kernel) cs (checked cs hc) t ht
theorem displayTicks : num*1000000 ≤ {ticks}^2*den ∧
    ∀ k, num*1000000 ≤ k^2*den → {ticks} ≤ k := by
  exact minimumTicks num den {ticks} (by decide +kernel) (by decide +kernel) (by decide +kernel)
"""
        roots=["Receipt.continuous","Receipt.displayTicks","DiskClearance.sweepPrune","DiskClearance.closestPairDominates"]
    else:
        source+="""
theorem noFiniteScale {K : Type*} [Field K] [LinearOrder K] :
    ∀ cs ∈ geometries, ∀ t : K, ¬feasible cs t := by
  have bad : ∀ cs ∈ geometries, cs.any (fun c => decide (c.haveSpace=0)) = true := by decide +kernel
  intro cs hc
  exact impossible cs (bad cs hc)
"""
        roots=["Receipt.noFiniteScale"]
    return source+"end Receipt\nrun_cmd auditGuarantees ["+", ".join("``"+r for r in roots)+"]\n",roots


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("binary",type=Path)
    parser.add_argument("--request",type=Path)
    parser.add_argument("--result",type=Path)
    parser.add_argument("--out",type=Path)
    args=parser.parse_args()
    if bool(args.request)!=bool(args.result):
        parser.error("supply both request and result")
    binary=args.binary.resolve()
    if args.request:
        cases=[("custom",args.request.read_bytes(),args.result.read_bytes())]
    else:
        cases=[]
        for k in ["force","orbit"]:
            req=(HERE.parent.parent/"fixtures/network"/(k+"-optimal.json")).read_bytes()
            ans=native(binary,"author",json.loads(req))
            cases.append((k,req,json.dumps(ans).encode()))
        deep=dict(kind="orbit-optimal",nodes=[dict(id=str(i),**({"parent":str(i-1)} if i else {})) for i in range(22)],layout="authored",includeScene=True)
        cases.append(("coincident",json.dumps(deep).encode(),json.dumps(native(binary,"author",deep)).encode()))
    receipts=[]
    with tempfile.TemporaryDirectory() as tmp:
        work=Path(tmp)
        env=os.environ.copy()
        env["LEAN_PATH"]=str(work)+os.pathsep+env.get("LEAN_PATH","")
        require(run(["lean","--version"],work,env).startswith("Lean (version "+VERSION+","),"unexpected Lean version")
        for p in [MODEL,AXIOMS]:
            shutil.copyfile(p,work/p.name)
            run(["lean","-DwarningAsError=true","-o",p.stem+".olean",p.name],work,env)
        for label,raw,wire in cases:
            (work/"input.json").write_bytes(raw)
            (work/"result.json").write_bytes(wire)
            q,rh=read_json(work/"input.json",512*1024)
            out,sh=read_json(work/"result.json",32*1024*1024)
            pool,idx,sq,k=evidence(binary,q,out)
            source,roots=theorem(pool,idx,sq,k,q.get("padding",12))
            (work/"DiskCertificate.lean").write_text(source)
            run(["lean","-DwarningAsError=true","-o","DiskCertificate.olean","DiskCertificate.lean"],work,env)
            run(["sh",str(HERE.parent/"recheck-export.sh"),"DiskCertificate",*roots],work,env)
            receipt=dict(format="semiotic-disk-clearance/1",status="lean-verified",scope="minimum-uniform-expansion-of-emitted-layouts",
                         layouts=len(pool),feasible=sq is not None,scaleSquared=out["scaleSquared"],scaleTicks=k,
                         requestSha256=rh,resultSha256=sh,certificateSha256=sha(source.encode()),modelSha256=sha(MODEL.read_bytes()),
                         bridgeSha256=sha(Path(__file__).read_bytes()),leanVersion=VERSION,theorems=roots)
            print(label,receipt["layouts"],receipt["scaleSquared"],receipt["scaleTicks"],flush=True)
            receipts.append(dict(case=label,receipt=receipt,requestJson=raw.decode(),resultJson=wire.decode()))
            if label=="force":
                bad=copy.deepcopy(out);bad["scene"]["nodes"][0]["x"]+=1
                try:evidence(binary,q,bad)
                except ValueError:pass
                else:raise ValueError("accepted moved rendered node")
                (work/"DiskCertificate.lean").write_text(source.replace("def num := "+str(sq.numerator),"def num := "+str(sq.numerator+sq.denominator)))
                try:run(["lean","-DwarningAsError=true","DiskCertificate.lean"],work,env)
                except ValueError:pass
                else:raise ValueError("kernel accepted a forged continuous minimum")
    if args.out:
        args.out.parent.mkdir(parents=True,exist_ok=True)
        args.out.write_text(json.dumps(dict(format="semiotic-disk-receipts/1",cases=receipts),indent=2)+"\n")


if __name__=="__main__":
    main()
