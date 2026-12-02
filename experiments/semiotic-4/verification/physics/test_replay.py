#!/usr/bin/env python3
"""Exercise genuine Rust output, independent Lean replays and deliberate false claims."""
from copy import deepcopy
import json
from pathlib import Path
import subprocess
import sys
import tempfile

HERE = Path(__file__).resolve().parent
EXPERIMENT = HERE.parent.parent
NATIVE = Path(sys.argv[1]).resolve()
def P(x, y):
    return {"x": x, "y": y}


def native(request, mode=None):
    command = [str(NATIVE)] + ([mode] if mode else [])
    return json.loads(subprocess.check_output(command, input=json.dumps(request).encode()))


def write(path, value):
    path.write_text(json.dumps(value, separators=(",",":"), ensure_ascii=False)+"\n")


def replay(tmp, source, report, script="check.py", reject=None):
    a,b = tmp/"input.json", tmp/"out.json"
    write(a,source)
    write(b,report)
    run = subprocess.run([sys.executable,str(HERE/script),str(a),str(b),"--cache",str(tmp/"models")],
                         text=True,capture_output=True)
    if reject is None:
        assert run.returncode == 0, run.stderr
        return json.loads(run.stdout)
    assert run.returncode != 0 and reject in run.stderr, (run.returncode,run.stderr)


def frame_tests(tmp):
    # The centers reach exact tangency on tick 1. Equal masses exchange the x velocities.
    request = dict(version=1,chart="CollisionSwarmChart",width=32,height=28,gravity=P(0,0),ticks=2,
                   contacts="exchange",priority="separation",budget=1000,bodies=[
                       dict(id="a",radius=3,position=P(8,14),velocity=P(2,0),target=P(12,14),
                            alternatives=[P(12,14),P(10,20)]),
                       dict(id="b",radius=3,position=P(17,14),velocity=P(-1,0),target=P(12,14),
                            alternatives=[P(12,14),P(18,14)])])
    output = native(request)
    assert [(s["x"],s["vx"]) for s in output["trace"][1]] == [(10,-1),(16,2)]
    assert output["optimized"]["score"] == {"displacement":36,"overlaps":0,"penetration":0}
    receipt = replay(tmp,request,output)
    assert receipt["scope"] == "global-optimum" and receipt["feasibleLayouts"] == "6"
    assert receipt["traceFrames"] == 3

    bad = deepcopy(output)
    bad["trace"][1][0]["vx"] = 2
    replay(tmp,request,bad,reject="is false")
    bad = deepcopy(output)
    bad["optimized"]["score"]["displacement"] += 1
    replay(tmp,request,bad,reject="is false")
    bad = deepcopy(output)
    bad["optimized"] = bad["authored"]
    replay(tmp,request,bad,reject="is false")
    bad = deepcopy(output)
    bad["optimized"]["positions"][0] = P(11,11)
    replay(tmp,request,bad,reject="is false")
    bad = deepcopy(output)
    bad["searchSpace"] += 1
    replay(tmp,request,bad,reject="incorrect feasible placement count")

    fidelity = dict(request,priority="fidelity")
    chosen = native(fidelity)
    assert chosen["optimized"]["score"] == {"displacement":0,"overlaps":1,"penetration":36}
    assert replay(tmp,fidelity,chosen)["primaryMinimum"]

    capped = dict(request,budget=1)
    report = native(capped)
    assert report["status"] == "budget-limited"
    limited = replay(tmp,capped,report)
    assert limited["scope"] == "baseline-dominance" and limited["primaryMinimum"]
    report["status"] = "exhaustive"
    replay(tmp,capped,report,reject="incorrect search status")

    # Contact with a fixed disk reflects the mobile velocity. The subsequent region wall stops it.
    wall = dict(request,width=24,height=20,ticks=5,gravity=P(0,0),budget=100,bodies=[
        dict(id="free",radius=2,position=P(8,10),velocity=P(3,0),target=P(5,10),
             region={"left":3,"right":18,"top":2,"bottom":18},alternatives=[]),
        dict(id="fixed",radius=2,position=P(14,10),velocity=P(0,0),target=P(14,10),
             fixed=True,alternatives=[])])
    result = native(wall)
    assert [(s[0]["x"],s[0]["vx"]) for s in result["trace"]] == [(8,3),(11,-3),(8,-3),(5,0),(5,0),(5,0)]
    assert all(s[1] == result["trace"][0][1] for s in result["trace"])
    assert replay(tmp,wall,result)["traceFrames"] == 6
    print("Verified tangent exchanges, fixed-disk reflection, wall confinement, both optima and bounded dominance")
    print("Rejected wrong tick, wrong score, suboptimal/illegal placements, false count and exhaustive claim")


def chart_tests(tmp):
    fixtures = json.loads((EXPERIMENT/"fixtures/physics/review.json").read_text())
    # A separate false observation for every chart protects the source-to-body handoff.
    mutation_field = {
        "UnitPileChart": "amount", "GaltonBoardChart":"bin", "EventDropChart":"late",
        "CollisionSwarmChart":"x", "ProcessFlowChart":"work", "PacketFlowChart":"packets",
        "ChainReactionChart":"depth", "GauntletChart":"viability","CrucibleChart":"amount",
        "FlowCircuitChart":"queued","PhysicsCustomChart":"target",
    }
    seen = set()
    for fixture in fixtures:
        source = fixture["source"]
        chart = source["recipe"]["chart"]
        if chart in seen:
            continue
        seen.add(chart)
        projection = native(source,"project")
        proof = replay(tmp,source,projection,"check_source.py")
        assert proof["chart"] == chart and proof["claims"] and proof["status"] == "lean-verified"
        bad = deepcopy(projection)
        field = mutation_field[chart]
        if chart == "PhysicsCustomChart":
            bad["request"]["bodies"][0]["target"]["x"] += 1
        else:
            entry = bad["semantics"][0]
            old = entry[field]
            entry[field] = not old if type(old) is bool else (1 if old is None else old+1)
        replay(tmp,source,bad,"check_source.py",reject="is false")
    assert seen == set(mutation_field)
    print("Certified and then rejected a corrupted source projection for each of the eleven chart recipes")

    def projected(chart, spec):
        recipe = dict(version=1, priority="separation", budget=30, recipe=dict(chart=chart, spec=spec))
        result = native(recipe,"project")
        replay(tmp,recipe,result,"check_source.py")
        return recipe,result

    # Clamp both outliers; include exact endpoints and an interior bin boundary.
    galton, bins = projected("GaltonBoardChart", dict(extent=[-10,10], bins=4, data=[
        dict(id=str(i),value=v) for i,v in enumerate([-17,-10,-5,10,19])]))
    assert [r["bin"] for r in bins["semantics"]] == [0,0,1,3,3]
    wrong_zone = deepcopy(bins)
    wrong_zone["request"]["bodies"][0]["region"]["left"] -= 1
    replay(tmp,galton,wrong_zone,"check_source.py",reject="is false")
    _,events = projected("EventDropChart", dict(width=5,data=[
        dict(id="before",time=4,watermarkAtArrival=4),dict(id="closed",time=4,watermarkAtArrival=5),
        dict(id="next",time=5,watermarkAtArrival=5)]))
    assert [(r["window"],r["late"]) for r in events["semantics"]] == [(0,False),(0,True),(1,False)]
    _,ledger = projected("CrucibleChart", dict(data=[dict(id=k,amount=v) for k,v in
        [("iron",9),("copper",3),("tin",2),("reserve",4)]],combines=[
        dict(product="alloy",sources=["iron","copper"],loss=2),
        dict(product="finished",sources=["alloy","tin"],loss=3)]))
    assert {r["id"]: r["amount"] for r in ledger["semantics"]} == {"finished":9,"reserve":4}
    assert all(r["totalLoss"] == 5 for r in ledger["semantics"])
    print("Verified bin outliers, watermark equality and two successive losses; rejected wrong physical bin column")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="semiotic-physics-regressions-") as work:
        frame_tests(Path(work))
        chart_tests(Path(work))
