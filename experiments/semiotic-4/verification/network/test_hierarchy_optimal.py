#!/usr/bin/env python3
"""Compare the three hierarchy scenes against independent complete sibling orderings."""
import argparse
import copy
import json
import math
from itertools import permutations, product
from pathlib import Path
import random
import subprocess
import sys
import tempfile

sys.dont_write_bytecode=True
from check_hierarchy_optimal import check, check_scene, HERE, prepare, require

def shapes(q):
    nodes=q["nodes"]
    children={v["id"]:[] for v in nodes}
    root=next(v["id"] for v in nodes if "parent" not in v)
    for v in nodes:
        if "parent" in v: children[v["parent"]].append(v["id"])
    def orders(v):
        if not children[v]: yield (v,); return
        options={c:list(orders(c)) for c in children[v]}
        for ranked in permutations(children[v]):
            for parts in product(*(options[c] for c in ranked)):
                yield (v,)+sum(parts,())
    return children,orders(root)

def measure(q, order, children):
    rank={v:i for i,v in enumerate(order)}
    groups={v["id"]:v.get("group") for v in q["nodes"]}
    group_list=[groups[v] for v in order if not children[v]]
    changes=sum(a!=b for a,b in zip(group_list,group_list[1:]))
    swaps=sum(rank[a]>rank[b] for siblings in children.values()
              for j,b in enumerate(siblings) for a in siblings[:j])
    return changes,swaps

def main():
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument("binary",type=Path)
    cli.add_argument("--out",type=Path)
    args=cli.parse_args()
    binary=args.binary.resolve()
    q=json.loads((HERE.parents[1]/"fixtures/network/hierarchy-optimal.json").read_text())
    verified=[]
    def solve(q):
        raw=json.dumps(q,ensure_ascii=False).encode()
        return json.loads(subprocess.check_output([binary,"author"],input=raw))
    checks=0
    rng=random.Random(1649)
    for _ in range(5):
        s=copy.deepcopy(q)
        # Include absent group labels and a ternary branch.
        for leaf in [v for v in s["nodes"] if "value" in v]:
            label=rng.choice([None,"A","B","C"])
            if label is None: leaf.pop("group",None)
            else: leaf["group"]=label
        if _%2==0:
            s["nodes"][-1]["parent"]="r0"
        children,order_iter=shapes(s)
        orders=list(order_iter)
        measured={order:measure(s,order,children) for order in orders}
        for kind in ["tree","cluster","partition"]:
            s.update(kind=kind+"-optimal",includeScene=True)
            for a,b,budget in [(0,0,0),(0,5,100000),(7,0,100000),(5,2,100000),(7,1,0)]:
                s.update(costs={"keepGroupsTogether":a,"keepOrder":b},searchBudget=budget)
                native=solve(s); order=tuple(native["order"]); m=measured[order]
                optimum=min(a*x+b*y for x,y in measured.values())
                assert m==(native["metrics"]["groupChanges"],native["metrics"]["reversedSiblings"])
                assert native["lowerBound"]<=optimum<=native["upperBound"]==a*m[0]+b*m[1]
                if budget: assert native["optimal"] and native["upperBound"]==optimum
                drawn=[node for node in native["scene"]["nodes"] if not children[node["id"]]]
                assert [node["id"] for node in sorted(drawn,key=lambda n:n["x"])]==native["leafOrder"]
                ids=[n["id"] for n in s["nodes"]]
                indexed=[[ids.index(c) for c in children[v]] for v in ids]
                check_scene(native["scene"],s["nodes"],indexed,[ids.index(v) for v in order],s["kind"])
                checks+=1
    with tempfile.TemporaryDirectory() as tmp:
        work=Path(tmp); request=work/"request.json";result=work/"result.json"
        def certify(case, q, mutate=False):
            res=solve(q)
            if mutate:
                assert res["lowerBound"]<res["upperBound"]
                res.update(lowerBound=res["upperBound"],optimal=True,gap=0)
            request.write_text(json.dumps(q))
            result.write_text(json.dumps(res))
            certdir=work/case;certdir.mkdir()
            try: receipt=check(request,result,certdir)
            except ValueError:
                if mutate:return
                raise
            require(not mutate,"forged lower bound passed")
            verified.append(dict(case=case,receipt=receipt,requestJson=request.read_text(),resultJson=result.read_text()))
        certify("service-tree",dict(q,includeScene=True))
        large=dict(kind="cluster-optimal",nodes=[dict(id=str(i),**({"parent":str((i-1)//2)} if i else {}),
                   **({"group":("A" if i%2 else "B")} if i>=31 else {})) for i in range(63)])
        certify("32-leaf-cluster",large)
        assert verified[-1]["receipt"]["legalOrders"]==str(2**31)
        ternary=copy.deepcopy(q)
        ternary["nodes"][-1]["parent"]="r0"
        ternary["kind"]="partition-optimal"
        certify("multiway-partition",dict(ternary,includeScene=True))
        forged=solve(dict(ternary,includeScene=True))
        forged["scene"]["nodes"][0]["width"]-=2
        try: prepare(dict(ternary,includeScene=True),forged)
        except ValueError: pass
        else: raise AssertionError("accepted forged partition rectangle")
        tree=dict(q,kind="tree-optimal",includeScene=True)
        forged=solve(tree)
        forged["scene"]["branchPlacement"]["horizontalTravel"]+=1
        try: prepare(tree,forged)
        except ValueError: pass
        else: raise AssertionError("accepted forged horizontal travel")
        certify("limited-tree",dict(q,searchBudget=0))
        certify("forged-tree",dict(q,searchBudget=0),True)
    if args.out:
        args.out.parent.mkdir(parents=True,exist_ok=True)
        args.out.write_text(json.dumps(dict(format="semiotic-hierarchy-receipts/1", cases=verified),indent=2)+"\n")
    print(f"{checks} exhaustive hierarchy comparisons; both kernels verified {len(verified)} intervals including 2^31 sibling orders; rejected forged optimum.")

if __name__=="__main__":
    main()
