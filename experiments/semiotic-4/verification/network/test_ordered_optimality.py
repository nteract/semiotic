#!/usr/bin/env python3
"""Native differential order study and kernel replay of the order fixtures."""
import argparse
import copy
from itertools import combinations, permutations
import json
import math
from pathlib import Path
import random
import subprocess
import sys
import tempfile
sys.dont_write_bytecode = True
from check_ordered_optimality import HERE, problem, score, replay, prepare

FIXTURES = HERE.parent.parent / "fixtures/network"


def solve(binary, request):
    return json.loads(subprocess.check_output([str(binary), "author"], input=json.dumps(request).encode()))


def check_oracle(binary):
    rng = random.Random(42911)
    checked = 0
    for i in range(24):
        n = 3 + i % 4
        nodes = [dict(id=str(v), group=str(v % 2)) for v in range(n)]
        edges = [dict(id=str(j), source=str(rng.randrange(n)), target=str(rng.randrange(n)), value=1+rng.randrange(8))
                 for j in range(n + i%6)]
        for kind in ("matrix-optimal", "chord-optimal", "radial-optimal", "arc-optimal"):
            prices = (dict(shortenLinks=i%3, keepGroupsTogether=2, keepOrder=i%4) if kind == "matrix-optimal"
                      else dict(avoidCrossings=1+i%4, keepOrder=i%3))
            req = dict(kind=kind, nodes=nodes, edges=edges, costs=prices)
            _, c, ids, groups, links = problem(req)
            optimum = min(sum(c[k]*v for k, v in score(kind, groups, links, o).items())
                          for o in permutations(range(n)))
            best = math.inf
            for budget in [0, 4, 20000]:
                ans = solve(binary, {**req, "searchBudget": budget})
                order = [ids[key] for key in ans["order"]]
                stats = score(kind, groups, links, order)
                assert stats == ans["metrics"]
                upper = sum(c[k]*v for k,v in stats.items())
                assert ans["lowerBound"] <= optimum <= upper == ans["upperBound"] <= best
                if budget == 20000:
                    assert ans["optimal"] and upper == optimum
                best = upper
                checked += 1
    # Six nested families of eight with a stronger group inside each family.
    # The nested orders of whole blocks and subblocks attain both clique floors.
    n = 48
    nodes = [dict(id=str(i)) for i in sorted(range(n), key=lambda v:(v%8,v//8))]
    links = [dict(id=f"{a}/{b}",source=str(a),target=str(b),value=1+3*(a//4==b//4))
             for a,b in combinations(range(n),2) if a//8==b//8]
    req = dict(kind="matrix-optimal", nodes=nodes, edges=links)
    x=solve(binary,req)
    assert x["upperBound"] == x["lowerBound"] == 6*math.comb(9,3)+3*12*math.comb(5,3)
    assert x["work"]["subsetStates"] == 0 and x["work"]["thresholds"] == 2
    # Above the DP cap, charged swap deltas must reproduce the direct objective.
    req["edges"].append(dict(id="bridge",source="0",target="47",value=30))
    req["costs"]=dict(shortenLinks=5,keepOrder=1)
    _, c, ids, groups, edges = problem(req)
    x=solve(binary,req)
    direct=score(req["kind"],groups,edges,[ids[v] for v in x["order"]])
    assert x["metrics"] == direct and x["upperBound"] == sum(c[k]*v for k,v in direct.items())
    print(f"{checked} bounded/exact solves agreed with exhaustive independent scoring; 48-node nested matrix optimum 864")


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("binary",type=Path)
    parser.add_argument("--out",type=Path)
    parser.add_argument("--oracle-only",action="store_true")
    args=parser.parse_args()
    binary=args.binary.resolve()
    check_oracle(binary)
    if args.oracle_only:
        return
    cases=[]
    with tempfile.TemporaryDirectory() as temp:
        path=Path(temp)
        env=prepare(path)
        request_file, result_file = path/"request.json", path/"result.json"
        def check(label,request,result,forged=False):
            request_file.write_text(json.dumps(request))
            result_file.write_text(json.dumps(result))
            try:
                receipt=replay(request_file,result_file,path,env)
            except ValueError as error:
                if forged and "proof replay failed" in str(error):
                    return
                raise
            assert not forged, "kernel accepted false optimum"
            cases.append(dict(case=label,receipt=receipt,requestJson=request_file.read_text(),resultJson=result_file.read_text()))
            print(label, receipt["scope"], receipt["lowerBound"], receipt["upperBound"], flush=True)
        for family in ["arc","chord","radial","matrix"]:
            kind=family+"-optimal"
            request=json.loads((FIXTURES/(kind+".json")).read_text())
            result=solve(binary,request)
            check(kind,request,result)
            if family=="arc":
                zero={**request,"searchBudget":0}
                out=solve(binary,zero)
                check("arc-limited",zero,out)
                # Authored order is legal with correctly reported measurements.
                # Only its claim of global optimality is forged.
                forged=copy.deepcopy(result)
                forged["order"]=[x["id"] for x in request["nodes"]]
                forged["metrics"]=result["authoredMetrics"]
                value=sum(v*result["costs"][k] for k,v in forged["metrics"].items())
                assert value>result["upperBound"]
                forged.update(upperBound=value,lowerBound=value,gap=0,optimal=True)
                check("forged",request,forged,True)
            if family=="matrix":
                forged=copy.deepcopy(result)
                forged["order"]=[x["id"] for x in request["nodes"]]
                forged["metrics"]=result["authoredMetrics"]
                value=sum(v*result["costs"][k] for k,v in forged["metrics"].items())
                assert value>result["upperBound"]
                forged.update(upperBound=value,lowerBound=value,gap=0,optimal=True)
                check("forged-matrix",request,forged,True)
    if args.out:
        args.out.parent.mkdir(parents=True,exist_ok=True)
        args.out.write_text(json.dumps(dict(format="semiotic-ordered-layout-receipts/1",cases=cases),indent=2)+"\n")


if __name__=="__main__":
    main()
