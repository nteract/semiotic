#!/usr/bin/env python3
"""Replay practical, uniform, and drilled-in ordered treemap optima and reject mutations."""
import argparse
import copy
import json
from pathlib import Path
import subprocess
import sys
import tempfile

sys.dont_write_bytecode=True
from check import HERE, sha
from check_treemap_optimal import compile_models, replay


def main():
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument("binary",type=Path)
    cli.add_argument("--out",type=Path)
    args=cli.parse_args()
    binary=str(args.binary.resolve())
    portfolio=json.loads((HERE.parent.parent/"fixtures/network/treemap-optimal.json").read_text())
    portfolio["includeScene"]=True
    bundle=[]
    with tempfile.TemporaryDirectory(prefix="semiotic-strip-proofs-") as tmp:
        work=Path(tmp)
        env=compile_models(work)
        def certify(label,q):
            qwire=json.dumps(q,separators=(",",":"))
            wire=subprocess.check_output([binary,"author"],input=qwire.encode()).decode()
            out=json.loads(wire)
            receipt=replay(work,env,q,out,sha(qwire.encode()),sha(wire.encode()))
            bundle.append(dict(case=label,requestJson=qwire,resultJson=wire,receipt=receipt))
            return out
        def reject(q,forged,reason):
            try:
                replay(work,env,q,forged,"","")
            except ValueError as exc:
                assert reason in str(exc), exc
            else:
                raise AssertionError("accepted forged treemap result")
        result=certify("ordered-portfolio",portfolio)
        assert result["upperBound"]=={"numerator":"27","denominator":"8"}
        drilled=certify("one-subtree",dict(portfolio,parentId="housing",axis="horizontal"))
        assert drilled["order"]==["retrofits","new-homes"]
        uniform=dict(kind="treemap-optimal",axis="either",width=280,height=280,includeScene=True,
                     nodes=[dict(id="root")]+[dict(id=f"tile-{i}",parent="root",value=2) for i in range(49)])
        equal=certify("49-equal-squares",uniform)
        assert equal["method"]=="balanced-uniform-strips" and equal["work"]["stripEvaluations"]==0 and equal["upperBound"]["numerator"]=="1"

        # The greedy layout really attains the claimed score. Its claimed
        # global optimality fails the separately recomputed Bellman bound.
        forged=copy.deepcopy(result)
        for target,source in (("axis","authoredAxis"),("strips","authoredStrips"),("metrics","authoredMetrics"),("scene","authoredScene")):
            forged[target]=forged[source]
        forged["lowerBound"]=forged["upperBound"]=forged["metrics"]["worstAspect"]
        reject(portfolio,forged,"proof replay failed")
        moved=copy.deepcopy(result)
        moved["scene"]["nodes"][0]["width"]+=1
        reject(portfolio,moved,"rectangle differs")

    if args.out:
        args.out.parent.mkdir(parents=True,exist_ok=True)
        args.out.write_text(json.dumps(dict(format="semiotic-treemap-receipts/1",cases=bundle),indent=2)+"\n")
    print("Lean and nanoda verified three treemaps including a 49-item square tiling. A forged optimum and changed rectangle were rejected.")


if __name__=="__main__":
    main()
