#!/usr/bin/env python3
"""Certify chart-specific observations against the original recipe and projected PhysicsFrame bodies."""
import argparse
import fcntl
import json
import os
from pathlib import Path
import shutil
import sys
import tempfile

sys.dont_write_bytecode = True
from check import AXIOMS, HERE, LEAN, array, integer, normalize, read_json, record, require, run, sha, vect

MODEL = HERE / "ChartSource.lean"


def label(s):
    require(isinstance(s, str) and s and len(s.encode()) <= 128 and not any(ord(c) < 32 or 127 <= ord(c) <= 159 for c in s),
            "invalid chart label")
    # Build literals solely from decimal code points. User text never enters Lean syntax.
    return "String.ofList (" + vect(map(str, map(ord, s))) + ".map Char.ofNat)"


def nat(n):
    return integer(n, 0, 2**53-1)


def signed(n):
    return integer(n, -(2**53-1), 2**53-1)


def boolean(b):
    require(type(b) is bool, "expected Boolean")
    return "true" if b else "false"


def bit(b):
    return 1 if boolean(b) == "true" else 0


def labels(xs):
    return vect(label(x) for x in array(xs, 0, 64))


def pts(ps):
    return [signed(v) for p in ps for v in (p["x"], p["y"])]


def row(id_, tags=(), ns=()):
    return record(label(id_), vect(label(tag) for tag in tags), vect(str(signed(n)) for n in ns))


def source_model(source, proj):
    recipe = source["recipe"]
    chart, sp, req = recipe["chart"], recipe["spec"], proj["request"]
    require(integer(source["version"], 1, 1) == 1 and chart == req["chart"] and
            source["priority"] == req["priority"] and type(source["budget"]) is int and source["budget"] == req["budget"],
            "recipe/frame metadata differ")
    normalize(req)
    bodies = req["bodies"]
    observations = proj["semantics"]
    require(isinstance(observations, list) and [b["id"] for b in bodies] == [r["id"] for r in observations],
            "semantic/body IDs differ")
    require(req["width"] == 320 and req["height"] == 180, "expected the measured chart board")
    paired = list(zip(observations, bodies))
    data = array(sp.get("data", []), 0, 4096)
    emitted = []
    claims, roots = [], []
    extra = ""
    preamble = ""

    def edges(body):
        return [signed(body["region"]["left"]), signed(body["region"]["right"])]

    if chart == "UnitPileChart":
        unit = integer(sp["unitValue"], 1, 2**32-1)
        require(sum((nat(x["value"])+unit-1)//unit for x in data) <= 64, "unit expansion exceeds profile")
        args = vect(record(label(x["id"]), label(x["category"]), nat(x["value"])) for x in data)
        expected = f"pileRows {args} {unit}"
        emitted = [row(r["id"], [r["sourceId"],r["category"]], [nat(r["amount"]),*edges(b)]) for r,b in paired]
        claims = ["Per-row full and partial units", "Category columns", "Exact amount conservation"]
        roots = ["chunks_conserve"]
    elif chart == "GaltonBoardChart":
        lo, hi = map(signed, sp["extent"])
        bins = integer(sp["bins"], 2, 8)
        require(lo < hi, "invalid extent")
        args = vect(record(label(x["id"]),signed(x["value"])) for x in data)
        expected = f"binRows {args} ({lo}) ({hi}) {bins}"
        emitted = [row(r["id"], [], [signed(r["value"]),nat(r["bin"]),*edges(b)]) for r,b in paired]
        claims, roots = ["Clamped equal-width bins and physical columns", "Both endpoint assignments"], ["bucket_left","bucket_right"]
    elif chart == "EventDropChart":
        width = integer(sp["width"], 1, 2**32-1)
        args = vect(record(label(x["id"]),nat(x["time"]),nat(x["watermarkAtArrival"])) for x in data)
        expected = f"eventRows {args} {width}"
        emitted = [row(r["id"], [], [nat(r["time"]),nat(r["window"]),bit(r["late"]),*edges(b)]) for r,b in paired]
        claims, roots = ["Half-open event-time windows", "Arrival-watermark lateness", "Window or late column"], ["event_membership"]
    elif chart == "CollisionSwarmChart":
        lo, hi = map(signed, sp["extent"])
        require(lo < hi, "invalid extent")
        args = vect(record(label(x["id"]),label(x["group"]),signed(x["x"])) for x in data)
        expected = f"swarmRows {args} ({lo}) ({hi})"
        for r,b in paired:
            low,high = edges(b)
            emitted.append(row(r["id"], [r["group"]], [signed(r["x"]),signed(b["target"]["x"]),
                                low+b["radius"],high-b["radius"]]))
        claims = ["Group and measured value", "Scaled x target and radius-inset x confinement"]
    elif chart == "ProcessFlowChart":
        args = vect(record(label(x["id"]),label(x["stage"]),nat(x["work"])) for x in data)
        expected = f"stageRows {args} {labels(sp['stages'])}"
        emitted = [row(r["id"],[r["stage"]],[nat(r["work"]),*edges(b)]) for r,b in paired]
        claims = ["Assigned stage and work", "Declared stage column"]
    elif chart == "ChainReactionChart":
        require(len(data) <= 64, "too many tasks")
        args = vect(record(label(x["id"]),label(x["lane"]),boolean(x["done"]),labels(x["dependsOn"])) for x in data)
        expected = f"chainRows {args}"
        emitted = [row(r["id"],[r["lane"],r["state"],*array(r["prerequisites"],0,64)],
                       [nat(r["depth"]),*edges(b)]) for r,b in paired]
        claims = ["Prerequisite IDs and lane", "Dependency depth and column", "Done, ready and waiting states"]
    elif chart == "GauntletChart":
        args = vect(record(label(x["id"]),labels(x["negatives"])) for x in data)
        expected = f"gatesRows {args} {labels(sp['remove'])}"
        emitted = [row(r["id"], array(r["remaining"],0,64), [nat(r["viability"]),*edges(b)]) for r,b in paired]
        claims = ["One removal per matching attachment", "Remaining inventory, viability and column"]
    elif chart == "CrucibleChart":
        ingredients = vect(record(label(x["id"]),nat(x["amount"]),"false") for x in data)
        trades = vect(record(label(t["product"]),labels(t["sources"]),nat(t["loss"])) for t in array(sp["combines"],0,64))
        preamble = f"def ingredients : List Ingredient := {ingredients}\ndef operations : List Trade := {trades}\n"
        expected = "((ledger ingredients operations).map crucibleRows)"
        emitted = [row(r["id"],[],[nat(r["amount"]),bit(r["product"]),nat(r["totalLoss"]),*edges(b)]) for r,b in paired]
        extra = f"""theorem checkedMass : ({vect(str(nat(r["amount"])) for r in observations)} : List Nat).sum +
    {nat(observations[0]["totalLoss"])} = mass ingredients := by decide
"""
        claims, roots = ["Consumed IDs and new products", "Remaining amounts and cumulative loss", "Mass conservation"], ["combine_conserves","sequence_conserves"]
    elif chart == "PacketFlowChart":
        nodes = array(sp["nodes"],1,64)
        links = array(sp["links"],0,4096)
        u = integer(sp["unitsPerPacket"], 1, 2**32-1)
        require(sum(max(1,(2*nat(e["value"])+u)//(2*u)) for e in links if e["value"] != 0) <= 64,
                "packet expansion exceeds profile")
        pins = vect(record(label(x["id"]),signed(x["x"]),signed(x["y"])) for x in nodes)
        args = vect(record(label(e["id"]),label(e["source"]),label(e["target"]),nat(e["value"])) for e in links)
        expected = f"packetRows {args} {pins} {u}"
        emitted = [row(r["id"],[r["route"],r["source"],r["target"]],[nat(r["throughput"]),nat(r["packets"]),*pts([b["target"]])]) for r,b in paired]
        claims = ["Route and endpoints", "Rounded packet counts", "Evenly spaced axial packet targets"]
    elif chart == "FlowCircuitChart":
        mods = array(sp["modules"],1,8)
        args = vect(record(label(x["id"]),"none" if x.get("queued") is None else f"(some {nat(x['queued'])})") for x in mods)
        expected = f"circuitRows {args}"
        emitted = [row(r["id"],[],[-1 if r["queued"] is None else nat(r["queued"]),b["radius"],bit(b["fixed"]),*edges(b)]) for r,b in paired]
        claims = ["Measured zero and missing queue readings", "Fixed gauge radius and module column"]
    elif chart == "PhysicsCustomChart":
        def custom(id_, radius, fixed, start, v, target, sites):
            return row(id_, [], [nat(radius),bit(fixed),*pts([start,v,target]),*pts(array(sites,0,16))])
        expected = vect(custom(x["id"],x["radius"],x["fixed"],x["start"],x["velocity"],x["target"],x["sites"]) for x in data)
        for r,b in paired:
            require(r["fixed"] is b["fixed"], "fixed-body metadata differs")
            emitted.append(custom(r["id"],b["radius"],b["fixed"],b["position"],b["velocity"],b["target"],b["alternatives"]))
        a,b = pts([sp["gravity"]])
        x,y = pts([req["gravity"]])
        extra = f"theorem checkedGravity : (({a},{b}) : Int × Int) = ({x},{y}) := by decide\n"
        claims = ["Authored body IDs, radii and mobility", "Initial kinematics and gravity", "Targets and legal alternatives"]
    else:
        raise ValueError("no measured source semantics for " + str(chart))

    observed = vect(emitted)
    statement = "expected.isSome ∧ (expected.getD []).Perm observed" if chart == "CrucibleChart" else "expected = observed"
    kind = "Option (List Row)" if chart == "CrucibleChart" else "List Row"
    source = f"""import ChartSource
import AxiomPolicy
open PhysicsChart
namespace ChartCertificate
set_option maxRecDepth 100000
set_option maxHeartbeats 20000000
{preamble}def expected : {kind} := {expected}
def observed : List Row := {observed}
theorem checkedRows : {statement} := by decide
{extra}"""
    proof_roots = ["ChartCertificate.checkedRows"] + ["PhysicsChart."+root for root in roots]
    if extra:
        proof_roots.append("ChartCertificate." + ("checkedMass" if chart == "CrucibleChart" else "checkedGravity"))
    source += "run_cmd auditGuarantees [" + ", ".join("``" + r for r in proof_roots) + "]\nend ChartCertificate\n"
    return chart, claims, proof_roots, source


def prepare(cache, env):
    library = cache / sha(MODEL.read_bytes()+AXIOMS.read_bytes()+LEAN.encode())
    library.mkdir(parents=True, exist_ok=True)
    with (library/"compile.lock").open("a") as lock:
        fcntl.flock(lock,fcntl.LOCK_EX)
        for src in [MODEL,AXIOMS]:
            mark = library/(src.stem+".ready")
            if not mark.is_file():
                shutil.copyfile(src, library/src.name)
                run(["lean","-DwarningAsError=true","-o",src.stem+".olean",src.name], library,env)
                mark.touch()
    return library


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("source",type=Path)
    ap.add_argument("projection",type=Path)
    ap.add_argument("--cache",type=Path)
    ap.add_argument("--work",type=Path,help="save the generated theorem and receipt in a new directory")
    args = ap.parse_args()
    authored, source_hash = read_json(args.source,512*1024)
    projection, projection_hash = read_json(args.projection,2*1024*1024)
    chart, claims, roots, code = source_model(authored,projection)
    with tempfile.TemporaryDirectory(prefix="semiotic-physics-chart-") as tmp:
        work = args.work.resolve() if args.work else Path(tmp)
        if args.work:
            work.mkdir(parents=True)
        env = os.environ.copy()
        require(run(["lean","--version"],work,env).startswith(f"Lean (version {LEAN},"),"unexpected Lean version")
        lib = prepare(args.cache.resolve() if args.cache else work/"lib",env)
        env["LEAN_PATH"] = os.pathsep.join([str(work),str(lib),env.get("LEAN_PATH","")])
        (work/"ChartCertificate.lean").write_text(code)
        run(["lean","-DwarningAsError=true","-o","ChartCertificate.olean","ChartCertificate.lean"],work,env)
        run(["sh",str(HERE.parent/"recheck-export.sh"),"ChartCertificate",*roots],work,env)
        request_bytes = (json.dumps(projection["request"],ensure_ascii=False,separators=(",",":"))+"\n").encode()
        receipt = dict(format="semiotic-physics-source-lean/1",status="lean-verified",chart=chart,claims=claims,
                       theorems=roots,sourceSha256=source_hash,projectionSha256=projection_hash,
                       requestSha256=sha(request_bytes),modelSha256=sha(MODEL.read_bytes()),
                       bridgeSha256=sha(Path(__file__).read_bytes()),certificateSha256=sha(code.encode()),leanVersion=LEAN)
        wire = json.dumps(receipt,sort_keys=True)
        if args.work:
            (work/"receipt.json").write_text(wire+"\n")
        print(wire)


if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError, KeyError, TypeError, IndexError) as ex:
        sys.exit(f"Physics chart certificate rejected: {ex}")
