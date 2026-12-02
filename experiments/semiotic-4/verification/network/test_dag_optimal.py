#!/usr/bin/env python3
"""Native differential checks, independent kernel replays and forged DAG results."""
import argparse
import copy
import itertools
import json
import math
from pathlib import Path
import random
import runpy
import subprocess
import tempfile
from check_dag_optimal import HERE, PRICES, METRICS, init, normalized, replay, validate_scene

FIXTURES = HERE.parent.parent / "fixtures/network"

def solve(binary, request):
    q=json.dumps(request,separators=(",",":")).encode()
    r=subprocess.check_output([binary,request["kind"]],input=q)
    return q,r,json.loads(r)

def matching(size):
    return dict(kind="dag-optimal",nodes=[{"id":f"{c}{i}","layer":k} for k,c in enumerate("AB") for i in range(size)],
        edges=[dict(id=f"e{i}",source=f"A{i}",target=f"B{size-1-i}",value=1+i) for i in range(size)],fixedLayers=[0])

def oracle(request):
    _,_,cols,pins,prices=normalized(request)
    x={n:i for i,vs in enumerate(cols) for n in vs}
    original={v:r for col in cols for r,v in enumerate(col)}
    edges=request["edges"]
    def score(order):
        y={v:j for vs in order for j,v in enumerate(vs)}
        def height(e,t):
            a,b=e["source"],e["target"]
            return ((x[b]-t)*y[a]+(t-x[a])*y[b],x[b]-x[a])
        def diff(e,f,t):
            p,q=height(e,t);s,u=height(f,t)
            return p*u-s*q
        crosses=flow=0
        for i,e in enumerate(edges):
            for f in edges[:i]:
                l=max(x[e["source"]],x[f["source"]]);r=min(x[e["target"]],x[f["target"]])
                if l<r and diff(e,f,l)*diff(e,f,r)<0:
                    crosses+=1;flow+=min(e["value"],f["value"])
        rev=sum(original[a]>original[b] for col in order for a,b in itertools.combinations(col,2))
        return (crosses,flow,rev)
    feasible=itertools.product(*([vs] if i in pins else itertools.permutations(vs) for i,vs in enumerate(cols)))
    best=min(sum(u*prices[p] for u,p in zip(score(o),PRICES)) for o in feasible)
    return best,score

def differential(binary):
    # A four-column interpolation formerly rounded the second column to a
    # slightly smaller x. The long edge then cut a short edge at its start.
    contact=dict(kind="dag-optimal",nodes=[dict(id=f"{i}-{j}",layer=i) for i,k in enumerate([1,2,1,4]) for j in range(k)],
                 edges=[dict(id="long",source="0-0",target="3-3",value=1),dict(id="short",source="1-1",target="2-0",value=1)],
                 fixedLayers=[0,1,2,3],includeScene=True)
    _,_,current=solve(binary,contact)
    validate_scene(current["scene"],contact,current["order"],current["metrics"])
    legacy=dict(kind="dag",nodes=contact["nodes"],edges=contact["edges"])
    gallery=json.loads(subprocess.check_output([binary,"author"],input=json.dumps(legacy).encode()))
    for candidate in gallery["candidates"]:
        cross=candidate["metrics"]["avoidCrossings"]
        validate_scene(candidate["scene"],legacy,candidate["order"],dict(crossings=cross,crossingFlow=cross))
    rng=random.Random(37841)
    graphs=orders=runs=0
    for i in range(45):
        sizes=[rng.choice([2,3]),3,2];cols=[[f"{k}-{j}" for j in range(size)] for k,size in enumerate(sizes)]
        nodes=[dict(id=v,layer=k) for k,col in enumerate(cols) for v in col];edges=[]
        for k in range(rng.randrange(4,12)):
            l=rng.choice([0,1]);r=rng.choice([1,2]) if l==0 and i%3==0 else l+1
            edges.append(dict(id=f"e{k}",source=rng.choice(cols[l]),target=rng.choice(cols[r]),value=rng.randrange(1,8)))
        q=dict(kind=("sankey-optimal" if i%3==1 else "dag-optimal"),nodes=nodes,edges=edges,
               fixedLayers=[j for j in range(3) if rng.random()<0.4],costs=dict(zip(PRICES,[rng.randrange(4) for _ in PRICES])),includeScene=True)
        actual,score=oracle(q)
        for budget in (0,8,100000):
            q["searchBudget"]=budget
            _,_,result=solve(binary,q)
            assert result["lowerBound"]<=actual<=result["upperBound"]
            assert tuple(result["metrics"][k] for k in METRICS)==score(result["order"])
            assert result["upperBound"]==sum(result["metrics"][k]*q["costs"][p] for k,p in zip(METRICS,PRICES))
            validate_scene(result["scene"],q,result["order"],result["metrics"])
            if budget==100000: assert result["optimal"] and result["upperBound"]==actual
            runs+=1
        graphs+=1;orders+=math.prod(math.factorial(s) for j,s in enumerate(sizes) if j not in q["fixedLayers"])
    print(f"Layered oracle verified {runs} intervals across {graphs} seeded graphs and {orders} feasible row orders.")

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("binary",type=Path);p.add_argument("--out",type=Path)
    p.add_argument("--oracle-only",action="store_true")
    args=p.parse_args();binary=args.binary.resolve();differential(binary)
    if args.oracle_only:return
    receipts=[]
    with tempfile.TemporaryDirectory(prefix="semiotic4-dag-replay-") as tmp:
        work=Path(tmp);env=init(work)
        def check(name,q,mutate=None):
            q={**q,"includeScene":True};qb,rb,r=solve(binary,q)
            receipt=replay(qb,rb,q,r,work,env)
            receipts.append(dict(case=name,receipt=receipt,requestJson=qb.decode(),resultJson=rb.decode()))
            if mutate is not None:
                forged=copy.deepcopy(r);mutate(forged)
                try:replay(qb,json.dumps(forged).encode(),q,forged,work,env)
                except ValueError:pass
                else:raise AssertionError("accepted forged "+name)
            return r
        def reverse_score(r):
            r["metrics"]["reversedPairs"]+=1
        one=json.loads((FIXTURES/"dag-optimal.json").read_text())
        assert check("cyclic-fixed-neighbor-preferences",one,reverse_score)["upperBound"]==39
        joint=json.loads((FIXTURES/"dag-optimal-columns.json").read_text())
        joint["kind"]="sankey-optimal"
        def shift_port(r):r["scene"]["edges"][0]["path"]="M 0 0 L 1 1"
        assert check("weighted-forward-ports",joint,shift_port)["upperBound"]==2
        joint["searchBudget"]=0
        def close_gap(r):
            r.update(lowerBound=r["upperBound"],optimal=True,gap=0)
        limited=check("joint-open-interval",joint,close_gap)
        assert (limited["lowerBound"],limited["upperBound"])==(0,3)
        skip=json.loads((FIXTURES/"dag-optimal-skips.json").read_text())
        assert check("skip-layer-segments",skip)["upperBound"]==20
        wide=matching(32)
        assert check("wide-acyclic-preferences",wide)["upperBound"]==0
        pipeline=runpy.run_path(str(HERE.parent.parent/"scripts/study-layered-and-shelf-optimality.py"))["pipeline"]()
        assert check("twelve-coupled-columns",pipeline)["upperBound"]==92
        assert receipts[-1]["receipt"]["checkedColumnTransitions"]==402
    if args.out:
        args.out.parent.mkdir(parents=True,exist_ok=True);args.out.write_text(json.dumps(dict(cases=receipts),indent=2)+"\n")
    print("Lean and nanoda checked six layered receipts. Incorrect scores, moved ports and a false optimality claim were rejected.")

if __name__=="__main__":main()
