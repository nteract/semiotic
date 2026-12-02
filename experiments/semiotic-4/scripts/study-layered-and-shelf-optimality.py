#!/usr/bin/env python3
"""Reproduce layered and shelf complexity measurements using the release CLI."""
import argparse
import json
import math
from pathlib import Path
import random
import statistics
import subprocess
import time

ROOT=Path(__file__).resolve().parent.parent
FIX=ROOT/"fixtures/network"

def conflict_clusters(k=8):
    cols=[[f"Dock-{j}-{i}" for j in range(k) for i in range(9)],
          [f"{m}-{j}" for j in reversed(range(k)) for m in "ABC"]]
    nodes=[dict(id=v,layer=i) for i,col in enumerate(cols) for v in col]
    dice=[[2,4,9],[1,6,8],[3,5,7]];edges=[]
    for j in range(k):
        for m,neighbors in zip("ABC",dice):
            for n in neighbors:
                edges.append(dict(id=f"link-{len(edges)}",source=f"Dock-{j}-{n-1}",target=f"{m}-{j}",value=1))
    return dict(kind="dag-optimal",nodes=nodes,edges=edges,fixedLayers=[0])

def pipeline(k=12):
    rng=random.Random(5831);cols=[[f"{i}-{j}" for j in range(3)] for i in range(k)]
    nodes=[dict(id=v,layer=i) for i,col in enumerate(cols) for v in col];edges=[]
    for a,b in zip(cols,cols[1:]):
        for u in a:
            for v in rng.sample(b,2):
                edges.append(dict(id=f"link-{len(edges)}",source=u,target=v,value=rng.randrange(1,8)))
    return dict(kind="dag-optimal",nodes=nodes,edges=edges,costs=dict(avoidCrossings=3,protectHeavyLinks=1,keepOrder=1))

def study(binary):
    small=json.loads((FIX/"dag-optimal-columns.json").read_text())
    shelf=json.loads((FIX/"circlepack-optimal.json").read_text())
    wide=dict(kind="circlepack-optimal",nodes=[dict(id=f"d{i}",value=13) for i in range(128)],width=51,clearance=2)
    cases=[("Coupled columns",small,24),("Open interval",dict(small,searchBudget=0),24),
           ("Eight cyclic components",conflict_clusters(),math.factorial(24)),("Twelve columns",pipeline(),6**12),
           ("Unequal disks",shelf,2**7),("Equal envelopes",wide,2**127)]
    for label,q,space in cases:
        payload=json.dumps(q).encode();times=[]
        for _ in range(6):
            t=time.perf_counter();r=json.loads(subprocess.check_output([binary,q["kind"]],input=payload));times.append((time.perf_counter()-t)*1000)
        w=r["work"]
        print(label, "orders", space, "interval", (r["lowerBound"],r["upperBound"]), "method",r["method"],
              "work", w, "median ms",round(statistics.median(times[1:]),2))
        if label=="Eight cyclic components":
            assert r["lowerBound"]==r["upperBound"]==104 and w["subsetStates"]==64 and w["subsetTransitions"]==96
        if label=="Twelve columns":
            assert r["optimal"] and w["columnStates"]==72 and w["columnTransitions"]==402

if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("binary",type=Path);study(p.parse_args().binary.resolve())
