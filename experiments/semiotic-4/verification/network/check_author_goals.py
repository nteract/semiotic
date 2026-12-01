#!/usr/bin/env python3
"""Replay actual native candidate costs with Lean and the independent nanoda kernel."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
# This order is also the raw-value tiebreak order in Rust's Goal enum.
GOALS = ["avoidCrossings", "keepGroupsTogether", "shortenLinks", "leaveRoom", "keepOrder", "balanceShapes"]


def run(args, directory, env, data=None):
    p = subprocess.run(args, input=data, capture_output=True, cwd=directory, env=env)
    if p.returncode:
        raise ValueError((p.stderr + p.stdout).decode()[:6000])
    return p.stdout


def digest(data):
    return hashlib.sha256(data).hexdigest()


def literal(value):
    # Integers, lists and tuples are the only values passed to Lean source.
    return json.dumps(value, separators=(",", ":"))


def certificate(report, supplied, number):
    candidates = report["candidates"]
    rank = report["ranking"]
    rows = report.get("comparison", {}).get("metrics", [c["metrics"] for c in candidates])
    goals = [g for g in GOALS if g in rank["weights"]]
    if not goals or set(goals) != set(report["measures"]) or any(set(r) != set(goals) for r in rows):
        raise ValueError("inconsistent measures")
    weights = [rank["weights"][g] for g in goals]
    if any(type(w) is not int or not 0 <= w <= 100 for w in weights):
        raise ValueError("invalid weights")
    if supplied is not None:
        expected = {g: (100 if v is True else 0 if v is False else v) for g, v in supplied.items()}
        if weights != [expected.get(g, 0) for g in goals]:
            raise ValueError("authored weights differ from report")
    raw = [[r[g] for g in goals] for r in rows]
    if any(type(v) is not int or v < 0 for row in raw for v in row):
        raise ValueError("invalid raw metric")
    bounds = [rank["ranges"][g] for g in goals]
    if bounds != [[min(col), max(col)] for col in zip(*raw)]:
        raise ValueError("reported ranges differ from the candidate pool")
    dims = [f"⟨{w},{lo},{hi}⟩" for w, (lo, hi) in zip(weights, bounds)]
    scores = [sum(w * (10000 * (v - lo) // (hi - lo)) for w, v, (lo, hi) in zip(weights, row, bounds) if hi != lo) for row in raw]
    active = [i for i,w in enumerate(weights) if w]
    best = min(range(len(raw)), key=lambda i: (scores[i], [raw[i][j] for j in active], i))
    visible = [c.get("poolIndex", i) for i,c in enumerate(candidates)]
    if any(i < 0 or i >= len(rows) or rows[i] != c["metrics"] for i,c in zip(visible, candidates)):
        raise ValueError("visible costs differ from candidate pool")
    if [scores[i] for i in visible] != rank["scores"] or visible[rank["selected"]] != best:
        raise ValueError("reported winner or score disagrees with the independently checked pool")
    ns = f"Setting{number}"
    code = f"""namespace {ns}
def dims : List Dimension := [{','.join(dims)}]
def rows : List (List Nat) := {literal(raw)}
def selected : List Nat := {literal(raw[best])}
theorem checked : validRanges dims rows = true ∧ wins dims rows selected = true ∧
    total dims selected = {scores[best]} := by decide
theorem minimum : ∀ r ∈ rows, total dims selected ≤ total dims r := bestCompared checked.2.1
end {ns}
"""
    return code, [ns + ".checked", ns + ".minimum"]


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("binary",type=Path)
    parser.add_argument("--out",type=Path)
    args=parser.parse_args()
    binary=args.binary.resolve()
    env=os.environ.copy()
    cases=[]
    for path in sorted((ROOT/"fixtures/network-author").glob("*.json")):
        records=json.loads(path.read_text())
        cases.extend(records if isinstance(records,list) else [records])
    if not cases:
        raise ValueError("no chart inputs")
    proofs, roots, receipts=[], ["NetworkAuthor.increasingWeight"], []
    for example in cases:
        settings = [("default",example["input"])]
        if example["id"]=="process-packing":
            settings.extend([("off",{**example["input"],"goals":{}}),
                             ("weighted",{**example["input"],"goals":{"avoidCrossings":35,"keepGroupsTogether":True}})])
        for label, data in settings:
            request = (json.dumps(data, ensure_ascii=False, separators=(",",":"))+"\n").encode()
            output = run([binary,"author"],ROOT,env,request)
            report = json.loads(output)
            source, names = certificate(report, data.get("goals"), len(proofs))
            proofs.append(source)
            roots.extend(names)
            receipts.append(dict(example=example["id"],setting=label,requestSha256=digest(request),resultSha256=digest(output)))
    model=HERE/"AuthorGoals.lean"
    with tempfile.TemporaryDirectory(prefix="sem-network-goals-") as directory:
        wd=Path(directory)
        env["LEAN_PATH"]=os.pathsep.join([str(wd),env.get("LEAN_PATH","")])
        version=run(["lean","--version"],wd,env).decode()
        if not version.startswith("Lean (version 4.36.0,"):
            raise ValueError("unexpected Lean version")
        shutil.copy(model,wd/model.name)
        shutil.copy(HERE.parent/"proofs"/"AxiomPolicy.lean",wd/"AxiomPolicy.lean")
        for mod in ["AxiomPolicy","AuthorGoals"]:
            run(["lean","-DwarningAsError=true","-o",mod+".olean",mod+".lean"],wd,env)
        source="import AuthorGoals\nimport AxiomPolicy\nopen NetworkAuthor\nset_option maxRecDepth 100000\nset_option maxHeartbeats 8000000\n"+"\n".join(proofs)
        source+="run_cmd auditGuarantees ["+",".join("``"+r for r in roots)+"]\n"
        (wd/"AuthorCases.lean").write_text(source)
        run(["lean","-DwarningAsError=true","-o","AuthorCases.olean","AuthorCases.lean"],wd,env)
        run(["sh",HERE.parent/"recheck-export.sh","AuthorCases",*roots],wd,env)
    if args.out:
        args.out.write_text(json.dumps(dict(leanVersion=version.strip(),modelSha256=digest(model.read_bytes()),certificateSha256=digest(source.encode()),settings=receipts),indent=2)+"\n")
    print(f"Lean and nanoda verified weighted minima for {len(receipts)} settings and monotonic response to increasing one weight.")


if __name__=="__main__":
    main()
