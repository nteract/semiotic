#!/usr/bin/env python3
"""Exercise shelf layouts through the native entry, actual disks and independent kernels."""
import argparse
import copy
import json
import math
from pathlib import Path
import random
import subprocess
import tempfile

from check_circlepack_optimal import HERE, MODEL, original, initialize, replay, scene_check

def solve(binary,q):
    qb=json.dumps(q,separators=(",",":")).encode();rb=subprocess.check_output([binary,"circlepack-optimal"],input=qb)
    return qb,rb,json.loads(rb)

def oracle(ds,width,gap):
    optimum=math.inf
    for mask in range(1<<(len(ds)-1)):
        rows=[];start=0
        for i in range(1,len(ds)+1):
            if i==len(ds) or mask & (1<<(i-1)):
                rows.append(ds[start:i]);start=i
        if all(sum(row)+(len(row)-1)*gap<=width for row in rows):
            optimum=min(optimum,sum(map(max,rows))+(len(rows)-1)*gap)
    return optimum

def main():
    cli=argparse.ArgumentParser(description=__doc__);cli.add_argument("binary",type=Path);cli.add_argument("--out",type=Path);args=cli.parse_args()
    binpath=args.binary.resolve()
    rng=random.Random(22007);sets=0
    for i in range(100):
        n=rng.randrange(1,10);vs=[rng.randrange(1,145) for _ in range(n)];width=rng.randrange(25,66);gap=rng.randrange(8)
        q=dict(kind="circlepack-optimal",nodes=[dict(id=f"v{k}",value=v) for k,v in enumerate(vs)],width=width,clearance=gap,includeScene=True)
        _,_,r=solve(binpath,q);_,_,ds,_,_=original(q)
        best=oracle(ds,width,gap);assert r["lowerBound"]==r["upperBound"]==best
        scene_check(r["scene"],q,list(map(len,r["shelves"])),ds,width,gap,best);sets+=1<<(n-1)
    print(f"Independent shelf oracle checked 100 drawings against {sets} break sets.")
    receipts=[]
    with tempfile.TemporaryDirectory(prefix="semiotic4-shelf-replay-") as t:
        work=Path(t);env=initialize(work,[MODEL])
        def check(case,q,mutation=None):
            q={**q,"includeScene":True};qb,rb,r=solve(binpath,q)
            receipt=replay(qb,rb,q,r,work,env)
            receipts.append(dict(case=case,receipt=receipt,requestJson=qb.decode(),resultJson=rb.decode()))
            if mutation is not None:
                forged=copy.deepcopy(r);mutation(forged)
                try:replay(qb,json.dumps(forged).encode(),q,forged,work,env)
                except ValueError:pass
                else:raise AssertionError("accepted forged "+case)
            return r
        fixture=json.loads((HERE.parent.parent/"fixtures/network/circlepack-optimal.json").read_text())
        def false_optimality(r):
            r["shelves"]=r["authoredShelves"];r["scene"]=r["authoredScene"];r["metrics"]=r["authoredMetrics"];r["upperBound"]=r["lowerBound"]=r["metrics"]["height"]
        r=check("unequal-disks",fixture,false_optimality)
        assert r["upperBound"]==208 and r["authoredMetrics"]["height"]==232
        flat=dict(kind="circlepack-optimal",nodes=[dict(id=f"d{i}",value=13) for i in range(32)],width=51,clearance=2)
        def move(r):r["scene"]["nodes"][0]["r"]+=1
        r=check("equal-envelopes",flat,move)
        assert r["method"]=="equal-diameters" and r["work"]["feasibleShelves"]==0 and r["upperBound"]==68
    if args.out:
        args.out.parent.mkdir(parents=True,exist_ok=True);args.out.write_text(json.dumps(dict(cases=receipts),indent=2)+"\n")
    print("Lean and nanoda checked both shelf optima. A suboptimal feasible packing and a changed disk were rejected.")

if __name__=="__main__":main()
