"""Bind real delta-trace packets to full Rust scenes and independently replay in Lean."""
import argparse
from copy import deepcopy
from fractions import Fraction
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

sys.dont_write_bytecode = True
from cases import cases

HERE = Path(__file__).resolve().parent
VERIFY = HERE.parent
THEOREMS = ["patch_exact", "retained_length", "window_append", "all_histories", "drop_project",
            "projection_patch", "survivor_projection", "reproject_survivors", "literal_lower_bound",
            "optimal_payload", "coalesce_cost", "occurrence_update", "occupied_iff"]


def require(condition, message):
    if not condition:
        raise ValueError(message)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def run(args, **kwargs):
    p = subprocess.run(args, capture_output=True, **kwargs)
    if p.returncode:
        raise RuntimeError(p.stdout.decode() + p.stderr.decode())
    return p.stdout


def packed(x):
    return json.dumps(x, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode()


def sequence(xs):
    return "[" + ",".join(map(str, xs)) + "]"


def option(x, format_value=str):
    return "none" if x is None else f"(some {format_value(x)})"


def rational(x):
    f = Fraction(x)
    return f"(({f.numerator} : Rat) / {f.denominator})"


def source_id(x):
    if type(x) is int and 0 <= x < 2**32:
        return 2*x
    require(isinstance(x, str) and x, "invalid source id")
    return 2*int.from_bytes(b"\x01"+x.encode(), "big") + 1


def row_literal(row, source):
    return f"⟨{source_id(source)}, {option(row.get('x'), rational)}, {option(row.get('y'), rational)}⟩"


def view(s):
    pairs = s["sourceMap"]
    mapping = dict(pairs)
    require(len(mapping) == len(pairs) == len(s["rows"]) and
            [r["id"] for r in s["rows"]] == [i for i, _ in pairs], "source-map identity mismatch")
    return {
        "rows": sequence(row_literal(r, mapping[r["id"]]) for r in s["rows"]),
        "map": sequence(f"({i},{source_id(source)})" for i, source in pairs),
        "marks": sequence(f"⟨{source_id(mapping[i])}, {rational(x)}, {rational(y)}⟩" for i,x,y in s["marks"]),
        "omitted": sequence(f"({source_id(mapping[i])}, {sequence(['xy'.index(k) for k in keys])})" for i,keys in s["omissions"]),
    }


def domains(s):
    def pair(ab):
        return f"({rational(ab[0])}, {rational(ab[1])})"
    return f"({option(s['xDomain'],pair)}, {option(s['yDomain'],pair)})"


def certificate(request, trace):
    lines = ["import MeasuredPatch", "import AxiomPolicy", "open RollingWindow RollingWindow.Replay",
             "namespace StreamCertificate", "set_option maxRecDepth 100000", "set_option maxHeartbeats 0"]
    roots = ["RollingWindow." + t for t in THEOREMS]
    steps = trace["steps"]
    require(len(steps)==len(request["commands"]), "command count differs")
    prior = trace["initial"]
    require(prior["rows"] == [] and prior["sceneRevision"] == 0, "invalid initial scene")
    stats = {"patches": 0, "reprojected": 0, "rejected": 0, "fullRefreshes": 0}
    for i, (cmd, step) in enumerate(zip(request["commands"], steps)):
        after, delta = step["snapshot"], step["delta"]
        before, prior = prior, after
        if "error" in step["result"]:
            require(before == after and delta is None, "rejection mutated scene")
            stats["rejected"] += 1
            continue
        replacement = cmd["op"] == "replace" and delta is not None
        if cmd["op"] not in ("append", "appendBatch", "select") and not replacement:
            require(delta is None, "unexpected incremental operation")
            stats["fullRefreshes"] += 1
            continue
        require(delta is not None, "append or selection hid its patch")
        stats["patches"] += 1
        require(before["capacity"]==after["capacity"] and before["plot"]==after["plot"], "unexpected layout reset")
        require(before["sceneRevision"]==delta["baseRevision"]==cmd["expectedRevision"] and
                after["sceneRevision"]==delta["revision"]==step["result"]["revision"]==delta["baseRevision"]+1,
                "nonconsecutive packet")
        if cmd["op"]=="select":
            selected=dict((sid,handle) for handle,sid in after["sourceMap"]).get(cmd.get("id"))
        else:
            selected=before["selected"] if before["selected"] in dict(after["sourceMap"]) else None
        require(delta["selected"]==after["selected"]==selected, "wrong selected identity")
        changed=before["xDomain"]!=after["xDomain"] or before["yDomain"]!=after["yDomain"]
        require(changed == ("geometry" in delta), "geometry refresh guard differs")
        if changed:
            geometry={k:after[k] for k in ("xDomain","yDomain")}
            geometry.update({k:after["presentation"][k] for k in ("viewport","plotRect","axes")})
            require(delta["geometry"]==geometry, "reprojection axis or viewport differs")
            stats["reprojected"] += 1
        else:
            require(all(before["presentation"][k]==after["presentation"][k] for k in ("axes","viewport","plotRect")),
                    "layout changed without new geometry")
        cap=after["capacity"]
        offered = [cmd["row"]] if cmd["op"]=="append" else cmd.get("rows", [])
        u,v,p=view(before),view(after),view(delta)
        domain=domains(after)
        geom=f"{rational(after['plot']['width'])} {rational(after['plot']['height'])}"
        lines += [f"namespace S{i}", f"def old : List Row := {u['rows']}", f"def newRows : List Row := {v['rows']}",
                  f"def offered : List Row := {sequence(row_literal(r,r['id']) for r in offered)}",
                  f"def added : List Row := {p['rows']}", f"def oldMarks : List Mark := {u['marks']}",
                  f"def newMarks : List Mark := {v['marks']}", f"def addedMarks : List Mark := {p['marks']}",
                  f"def projectAfter := project {domain} {geom}",
                  f"def newID (r : Row) : Bool := !(old.map Row.id).contains r.id"]
        d, dm, do = delta["dropRows"], delta["dropMarks"], delta["dropOmissions"]
        require(all(type(x) is int and x>=0 for x in (d,dm,do)),"invalid prefix counts")
        facts=[
            f"{d} ≤ old.length" if replacement else f"{d} = evict {cap} old.length offered.length",
            "(∀ x ∈ added, newID x)" if replacement else f"added = incoming {cap} offered",
            f"newRows = applyPatch old {d} added",
            f"newRows = window {cap} offered" if replacement else f"newRows = window {cap} (old ++ offered)",
            f"domains old = {domains(before)}", f"domains newRows = {domain}",
            f"old.filterMap (project {domains(before)} {geom}) = oldMarks",
            f"added.filterMap projectAfter = addedMarks",
            "newRows.filterMap projectAfter = newMarks",
            f"{dm} = (((old.take {d}).filterMap (project {domains(before)} {geom})).length)",
            f"{do} = (((old.take {d}).filterMap omittedFields).length)",
            f"added.filterMap omittedFields = {p['omitted']}",
            f"(applyPatch {u['omitted']} {do} {p['omitted']} : List Omission) = {v['omitted']}",
            f"newRows.filterMap omittedFields = {v['omitted']}",
            f"(applyPatch {u['map']} {d} {p['map']} : List (Nat × Nat)) = {v['map']}",
            f"((old.drop {d}).filterMap projectAfter ++ addedMarks) = newMarks" if changed else
            f"applyPatch oldMarks {dm} addedMarks = newMarks",
        ]
        lines += ["theorem packet : " + " ∧\n    ".join(facts) + " := by decide +kernel",
                  f"theorem minimum (drop : Nat) (literal : List Row)",
                  f"    (ok : applyPatch old drop literal = newRows) : added.length ≤ literal.length := by",
                  "  have oldKeys : ∀ r ∈ old, ¬newID r := by decide +kernel",
                  "  have newKeys : ∀ r ∈ added, newID r := by decide +kernel",
                  f"  have state : old.drop {d} ++ added = newRows := by decide +kernel",
                  f"  exact literal_lower_bound newID old (old.drop {d}) added literal drop oldKeys newKeys (state.trans ok.symm)",
                  f"end S{i}"]
        roots += [f"StreamCertificate.S{i}.packet", f"StreamCertificate.S{i}.minimum"]
    require(stats["patches"]>0, "no patches replayed")
    lines += ["end StreamCertificate","run_cmd auditGuarantees ["+", ".join("``"+t for t in roots)+"]"]
    return "\n".join(lines)+"\n",roots,stats


def compile_models(work,env):
    for path in [HERE/"RollingWindow.lean", HERE/"MeasuredPatch.lean", VERIFY/"proofs/AxiomPolicy.lean"]:
        shutil.copyfile(path,work/path.name)
        run(["lean","-DwarningAsError=true","-o",path.stem+".olean",path.name],cwd=work,env=env)


def replay(work,env,request,trace):
    src,roots,stats=certificate(request,trace)
    (work/"StreamCertificate.lean").write_text(src)
    run(["lean","-DwarningAsError=true","-o","StreamCertificate.olean","StreamCertificate.lean"],cwd=work,env=env)
    run(["sh",str(VERIFY/"recheck-export.sh"),"StreamCertificate",*roots],cwd=work,env=env)
    return {**stats,"status":"lean-verified","certificateSha256":sha(src.encode()),"roots":roots}


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("native", type=Path)
    parser.add_argument("--out",type=Path)
    args=parser.parse_args()
    native=args.native.resolve()
    examples=[]
    env={**os.environ,"LEAN_PATH":".:"+os.environ.get("LEAN_PATH","")}
    with tempfile.TemporaryDirectory(prefix="semiotic4-window-") as tmp:
        work=Path(tmp)
        require("version 4.36.0" in run(["lean","--version"]).decode(),"expected pinned Lean 4.36.0")
        compile_models(work,env)
        for name,request in cases().items():
            qb=packed(request)
            tb=run([str(native),"delta-trace"],input=qb)
            trace=json.loads(tb)
            full=json.loads(run([str(native),"trace"],input=qb))
            require(full=={**trace,"steps":[{k:v for k,v in s.items() if k!="delta"} for s in trace["steps"]]},
                    "delta trace does not contain full canonical scenes")
            if name == "static-array-overlapping-window":
                for step, added in zip(trace["steps"][1:3], [1, 0]):
                    require(step["delta"] is not None and len(step["delta"]["rows"]) == added,
                            "matching static replacement failed to reuse retained rows")
            receipt=replay(work,env,request,trace)
            examples.append({"case":name,"requestJson":qb.decode(),"traceJson":tb.decode(),
                "receipt":{**receipt,"requestSha256":sha(qb),"traceSha256":sha(tb)}})
        case=examples[0]
        request,trace=json.loads(case["requestJson"]),json.loads(case["traceJson"])
        # Mutate a real packet leaving the successful native scene and inputs fixed.
        for field in ("dropMarks","dropRows","coordinate"):
            forged=deepcopy(trace)
            patch=forged["steps"][2]["delta"]
            if field=="coordinate":
                patch["marks"][0][1]+=1
            else:
                patch[field]+=1
            try:
                replay(work,env,request,forged)
            except RuntimeError as e:
                require("StreamCertificate.lean" in str(e) and "decide" in str(e),
                        "mutation did not fail a kernel proof")
            else: raise ValueError(f"forged {field} accepted")
        bundle={"format":"semiotic4-window-certificates/1",
            "scope":"fixed-capacity recurrence and integral/dyadic native packet geometry",
            "modelSha256":{p.name:sha(p.read_bytes()) for p in [HERE/"RollingWindow.lean",HERE/"MeasuredPatch.lean"]},
            "bridgeSha256":sha(Path(__file__).read_bytes()),"cases":examples,"refuted":["dropMarks","dropRows","coordinate"]}
        if args.out:
            args.out.parent.mkdir(parents=True,exist_ok=True)
            args.out.write_text(json.dumps(bundle,sort_keys=True,indent=2)+"\n")
        print(f"Lean and nanoda checked {len(examples)} traces and {sum(x['receipt']['patches'] for x in examples)} native delta packets; Lean rejected three forged packets.")


if __name__=="__main__":
    main()
