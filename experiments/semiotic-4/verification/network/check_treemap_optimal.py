#!/usr/bin/env python3
"""Certify the exact worst rectangle aspect over every permitted ordered strip partition."""
import argparse
from fractions import Fraction as F
import json
import math
import os
from pathlib import Path
import shutil
import sys
import tempfile

sys.dont_write_bytecode = True
from check import AXIOMS, HERE, VERSION, fields, integer, list_of, name, read_json, require, run, sha

MODEL = HERE / "TreemapStrips.lean"


def number(x):
    fields(x, {"numerator", "denominator"})
    parts = [x[k] for k in ("numerator", "denominator")]
    require(all(isinstance(v,str) and v.isascii() and v.isdigit() and len(v)<=20 for v in parts), "invalid rational")
    a,b = map(int,parts)
    require(b > 0 and a >= b and math.gcd(a,b)==1, "expected reduced positive aspect")
    return F(a,b)


def focus(q):
    fields(q, {"kind","nodes","edges","parentId","width","height","axis","includeScene"})
    require(q["kind"]=="treemap-optimal" and q.get("edges",[])==[], "expected hierarchy")
    nodes = list_of(q["nodes"],64)
    by_id, children, roots = {}, {}, []
    for node in nodes:
        fields(node, {"id","group","label","parent","value"})
        k = name(node["id"])
        require(k not in by_id,"duplicate ID")
        by_id[k] = node
        for field in ("parent","label","group"):
            if field in node: name(node[field])
        if "value" in node: require(integer(node["value"],1_000_000)>0,"invalid value")
        if "parent" in node: children.setdefault(node["parent"],[]).append(k)
        else: roots.append(k)
    require(len(roots)==1 and set(children)<=set(by_id), "expected one root and existing parents")
    seen = set()
    def visit(k):
        require(k not in seen, "cycle in input")
        seen.add(k)
        if k in children:
            require("value" not in by_id[k],"internal nodes use subtree sums")
            return sum(visit(ch) for ch in children[k])
        return by_id[k].get("value",1)
    visit(roots[0])
    require(len(seen)==len(by_id),"disconnected hierarchy")
    seen.clear()
    parent=q.get("parentId",roots[0])
    require(parent in by_id,"unknown focus")
    ids=children.get(parent,[parent])
    return parent, ids, [visit(i) for i in ids], by_id


def row(w,h,total,values):
    s=sum(values)
    return max(F(w*total*max(values), h*s*s), F(h*s*s,w*total*min(values)))


def as_lean(f):
    return f"(({f.numerator} : ℚ) / {f.denominator})"


def inspect_geometry(scene, w, h, axis, rows, ids, weights, by_id):
    require(scene["width"]==w and scene["height"]==h and scene["edges"]==[], "wrong treemap geometry")
    require([m["id"] for m in scene["nodes"]]==ids,"wrong displayed marks")
    total=sum(weights)
    flip=axis=="vertical"
    across,deep=(h,w) if flip else (w,h)
    start=before=0
    for end in rows:
        amount=sum(weights[start:end])
        within=0
        for i in range(start,end):
            mark=scene["nodes"][i]
            require(mark["shape"]=="rect" and mark["strokeWidth"]==0 and mark["value"]==weights[i] and mark["label"]==by_id[ids[i]].get("label",ids[i]) and
                    mark.get("group")==by_id[ids[i]].get("group") and mark.get("parent")==by_id[ids[i]].get("parent"),
                    "shape, value or identity changed")
            a,b=F(across*within,amount),F(deep*before,total)
            cw,ch=F(across*weights[i],amount),F(deep*amount,total)
            left,top,width,height=(b,a,ch,cw) if flip else (a,b,cw,ch)
            expected=dict(left=left,top=top,width=width,height=height,x=left+width/2,y=top+height/2)
            require(all(isinstance(mark[k],(float,int)) and math.isclose(mark[k],float(v),rel_tol=1e-12,abs_tol=1e-12)
                        for k,v in expected.items()),"rectangle differs from the exact area-preserving tiling")
            within+=weights[i]
        start=end
        before+=amount


def prepare(q, result):
    parent,ids,weights,by_id=focus(q)
    n=len(ids)
    w,h=integer(q.get("width",600),4096), integer(q.get("height",400),4096)
    require(w*h>0,"dimensions must be positive")
    axis=q.get("axis","either")
    require(axis in ("either","horizontal","vertical") and type(q.get("includeScene",False)) is bool,"bad axis/scene option")
    allowed=["horizontal","vertical"] if axis=="either" else [axis]
    require(result["kind"]==q["kind"] and integer(result["version"])==1 and result["parentId"]==parent and
            result["order"]==ids and result["axis"] in allowed and result["authoredAxis"] in allowed,
            "wrong scope or ordering")
    def endpoints(key):
        strips=list_of(result[key],n)
        require(all(isinstance(s,list) and s for s in strips) and sum(strips,[])==ids,"invalid contiguous partition")
        last=0
        ends=[]
        for strip in strips:
            last+=len(strip)
            ends.append(last)
        return ends
    ends=endpoints("strips")
    original=endpoints("authoredStrips")
    total=sum(weights)
    def cost(rows, orientation):
        a,b=(w,h) if orientation=="horizontal" else (h,w)
        return max(row(a,b,total,weights[i:j]) for i,j in zip([0]+rows,rows))
    opt=number(result["upperBound"])
    require(integer(result["gap"])==0 and result["optimal"] is True and
            opt==number(result["lowerBound"])==number(result["metrics"]["worstAspect"]) and
            integer(result["metrics"]["stripCount"],n)==len(ends),"inconsistent optimum")
    require(number(result["authoredMetrics"]["worstAspect"])==cost(original,result["authoredAxis"]) and
            integer(result["authoredMetrics"]["stripCount"],n)==len(original),"wrong baseline score")
    if q.get("includeScene"):
        inspect_geometry(result["scene"],w,h,result["axis"],ends,ids,weights,by_id)
        inspect_geometry(result["authoredScene"],w,h,result["authoredAxis"],original,ids,weights,by_id)
    source=f"""import TreemapStrips
import AxiomPolicy
open TreemapStrips
namespace StripCertificate
set_option maxRecDepth 100000
set_option maxHeartbeats 0
def values : List Nat := {weights}
def cuts : List Nat := {ends[::-1]}
def optimum : ℚ := {as_lean(opt)}
"""
    roots=["TreemapStrips.ratio_and_area","TreemapStrips.extremes_exact","TreemapStrips.bellmanLower","TreemapStrips.uniformBalanced_minimax","TreemapStrips.thresholdLower","TreemapStrips.thresholdUpper"]
    p,den=opt.numerator,opt.denominator
    for orientation in allowed:
        a,b=(w,h) if orientation=="horizontal" else (h,w)
        source+=f"def {orientation}Terms := terms {a} {b} values\ndef {orientation} : RatCost := rowCost {a} {b} values\n"
        if opt==1:
            source+=f"""theorem {orientation}Bound (xs : List Nat) (_ok : legal {n} xs = true) (_full : finish xs = {n}) :
    optimum ≤ worst {orientation} xs := by simpa [optimum] using unitLower {orientation} xs
"""
        else:
            reachable=[True]
            for j in range(1,n+1):
                reachable.append(any(reachable[i] and row(a,b,total,weights[i:j])<opt for i in range(j)))
            bits="["+", ".join(str(bit).lower() for bit in reachable)+"]"
            source+=f"""
def {orientation}Reach (i : Nat) : Bool := ({bits} : List Bool)[i]?.getD false
theorem {orientation}Bound (xs : List Nat) (ok : legal {n} xs = true) (full : finish xs = {n}) :
    optimum ≤ worst {orientation} xs := by
  exact thresholdLower {n} {orientation}Terms {orientation}Reach {p} {den}
    (by decide +kernel) (by decide +kernel) (by decide +kernel) (by decide +kernel)
    (by decide +kernel) xs ok full
"""
        roots.append("StripCertificate."+orientation+"Bound")
    winner=result["axis"]
    source+=f"""theorem selected : legal {n} cuts = true ∧ finish cuts = {n} ∧ worst {winner} cuts = optimum := by
  have legalCuts : legal {n} cuts = true := by decide +kernel
  have full : finish cuts = {n} := by decide +kernel
  refine ⟨legalCuts, full, le_antisymm ?_ ({winner}Bound cuts legalCuts full)⟩
  apply thresholdUpper {n} {winner}Terms {p} {den} (by decide +kernel)
    (by norm_num) cuts legalCuts
  decide +kernel
end StripCertificate
"""
    roots.append("StripCertificate.selected")
    source+="run_cmd auditGuarantees ["+", ".join("``"+r for r in roots)+"]\n"
    return source, roots, dict(parentId=parent,children=n,axis=result["axis"],permittedAxes=allowed,
                              partitionsPerAxis=str(2**(n-1)),optimum=result["upperBound"],sceneChecked=q.get("includeScene",False))


def compile_models(work):
    env=os.environ.copy()
    env["LEAN_PATH"]=os.pathsep.join([str(work),env.get("LEAN_PATH","")])
    require(run(["lean","--version"],work,env).startswith("Lean (version "+VERSION+","),"unexpected Lean version")
    for p in (MODEL,AXIOMS):
        shutil.copyfile(p,work/p.name)
        run(["lean","-DwarningAsError=true","-o",p.stem+".olean",p.name],work,env)
    return env


def replay(work,env,q,out,rq,rs):
    source,roots,facts=prepare(q,out)
    (work/"StripCertificate.lean").write_text(source)
    run(["lean","-DwarningAsError=true","-o","StripCertificate.olean","StripCertificate.lean"],work,env)
    run(["sh",str(HERE.parent/"recheck-export.sh"),"StripCertificate",*roots],work,env)
    return dict(format="semiotic-ordered-treemap/1",status="lean-verified",scope="all-ordered-strips-of-focused-parent",
                **facts,theorems=roots,requestSha256=rq,resultSha256=rs,modelSha256=sha(MODEL.read_bytes()),
                bridgeSha256=sha(Path(__file__).read_bytes()),certificateSha256=sha(source.encode()),leanVersion=VERSION)


def main():
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument("request",type=Path)
    cli.add_argument("result",type=Path)
    cli.add_argument("--work",type=Path)
    args=cli.parse_args()
    q,rq=read_json(args.request,512*1024)
    out,rs=read_json(args.result,16*1024*1024)
    with tempfile.TemporaryDirectory(prefix="treemap-optimal-") as tmp:
        work=args.work.resolve() if args.work else Path(tmp)
        if args.work: work.mkdir(parents=True)
        receipt=replay(work,compile_models(work),q,out,rq,rs)
        if args.work: (work/"receipt.json").write_text(json.dumps(receipt,indent=2)+"\n")
        print(json.dumps(receipt,sort_keys=True))


if __name__=="__main__":
    try:
        main()
    except (ValueError,KeyError,OSError,TypeError,IndexError,OverflowError) as e:
        sys.exit(f"Treemap certificate rejected: {e}")
