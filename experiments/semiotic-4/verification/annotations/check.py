"""Replay native label placements from their input geometry and audit the proofs."""
import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

HERE = Path(__file__).resolve().parent
VERIFY = HERE.parent
LAWS = ["overlap_positive", "clear_iff", "outside_subtree", "full_overlap_contains", "inside_subtree",
        "scan_minimum", "winner_minimizes", "clear_alternative", "stay_when_tied", "move_when_occluded",
        "zero_incumbent", "zero_first", "replay_locally_optimal", "priority_sequence_optimal",
        "data_within_iff", "data_excess_least", "zero_allowance_exact", "stay_within_allowance", "move_above_allowance",
        "protected_overlap_precedes_data"]
SLOTS = {"ne": "ne", "nw": "nw", "se": "se", "sw": "sw", "e": "east", "w": "west", "n": "north", "s": "south"}


def run(args, **kwargs):
    result = subprocess.run(args, text=True, capture_output=True, **kwargs)
    if result.returncode:
        raise RuntimeError(result.stdout + result.stderr)
    return result.stdout


def rect(x, y, width, height):
    return dict(x=x, y=y, width=width, height=height)


def packet(labels, obstacles=(), **opts):
    return dict(bounds=rect(0, 0, 100, 100), labels=labels, obstacles=list(obstacles), **opts)


def model_struct(items):
    return "⟨" + ", ".join(map(str, items)) + "⟩"


def model_list(items):
    return "[" + ", ".join(map(str, items)) + "]"


def model_rect(r):
    return model_struct(r[k] for k in ("x", "y", "width", "height"))


def slot(s):
    return "." + SLOTS[s]


def model_label(a):
    slots = ["some " + slot(a[k]) if k in a else "none" for k in ("previous", "preferred")]
    return model_struct([*(a[k] for k in ("x", "y", "width", "height")), *slots, a.get("allowedDataOverlap", 0)])


def model_witness(w):
    return model_struct([slot(w["slot"]), model_rect(w["rect"]), model_struct(w["score"]), w["dataOverlap"]])


def native(binary, req, audit):
    output = json.loads(run([str(binary), "annotation-placement"], input=json.dumps(dict(req, audit=audit))))
    rows = output["placements"]
    ordered = sorted(req["labels"], key=lambda a: (-a.get("priority", 0), a["id"].encode("utf-8")))
    if [row["id"] for row in rows] != [a["id"] for a in ordered]:
        raise ValueError("native priority/ID ordering differs from the request")
    return ordered, rows, output["work"]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("native", type=Path, help="path to semiotic4-static")
    binary = parser.parse_args().native.resolve()
    statements, checks = [], []

    def replay(name, req):
        labels, rows, work = native(binary, req, False)
        _, audited, _ = native(binary, req, True)
        winners = [{k: v for k, v in a.items() if k != "candidates"} for a in audited]
        if rows != winners:
            raise ValueError(f"{name}: audit and production placements differ")
        scene = model_struct([model_rect(req["bounds"]), model_list(map(model_rect, req["obstacles"])), req.get("gap", 4)])
        statements.append(f"def {name}Scene : Scene := {scene}")
        statements.append(f"def {name}Labels : List Label := {model_list(map(model_label, labels))}")
        reserved = model_list(map(model_rect, req.get("reservedLabels", [])))
        statements.append(f"def {name}Reserved : List Rect := {reserved}")
        statement = f"replay {name}Scene {name}Reserved {name}Labels = {model_list(map(model_witness, rows))}"
        checks.append((name, statement))
        return rows, audited, work

    a = dict(id="lag", **rect(50, 50, 15, 9))
    first, _, first_work = replay("initial", packet([a]))
    if first[0]["slot"] != "ne" or first_work["candidates"] != 1:
        raise ValueError("initial scene should accept the first clear position")
    stable = dict(a, previous=first[0]["slot"], preferred="sw")
    replay("irrelevantPush", packet([stable], [rect(5, 3, 2, 2)]))
    # The new mark sits inside the previously drawn label. Keep the bounds and anchor fixed.
    moved, _, _ = replay("occludingPush", packet([stable], [rect(55, 39, 5, 4)]))
    if moved[0]["slot"] == first[0]["slot"] or moved[0]["score"][:3] != [0, 0, 0]:
        raise ValueError("expected relocation to a fully clear alternative")
    after, _, recovered_work = replay("eviction", packet([dict(a, previous=moved[0]["slot"])]))
    if after[0]["slot"] != moved[0]["slot"] or recovered_work["candidates"] != 1:
        raise ValueError("eviction should preserve an equally legible previous position")

    # Positive marks accumulate while the original side remains fully inside the plot and clear of labels.
    threshold = 6
    budget_note = dict(a, previous=first[0]["slot"], allowedDataOverlap=threshold, preferred="sw")
    marks = []
    for size, name in [(5, "belowAllowance"), (1, "atAllowance"), (1, "aboveAllowance")]:
        marks.append(rect(55 + sum(m["width"] for m in marks), 38, size, 1))
        rows, audited, work = replay(name, packet([budget_note], marks))
        if name == "atAllowance":
            boundary_receipt = rows[0]
        previous = budget_note["previous"]
        old = next(c for c in audited[0]["candidates"] if c["slot"] == previous)
        raw = sum(m["width"] * m["height"] for m in marks)
        if (old["dataOverlap"], old["score"][2]) != (raw, max(0, raw - threshold)):
            raise ValueError(f"{name}: incorrect raw or excess overlap")
        if raw <= threshold and (rows[0]["slot"] != previous or work["candidates"] != 1):
            raise ValueError(f"{name}: the eligible incumbent should remain after one evaluation")
        if raw > threshold and (rows[0]["slot"] == previous or rows[0]["score"][2]):
            raise ValueError(f"{name}: the old side exceeds the allowance and has a clear alternative")
        budget_note = dict(budget_note, previous=rows[0]["slot"])
    replay("postThresholdEviction", packet([budget_note]))
    replay("mixedAllowances", packet([dict(a, id="strict", priority=2, allowedDataOverlap=0),
                                      dict(a, id="lenient", priority=1, allowedDataOverlap=threshold)], marks))

    fixed = [rect(55, 38, 3, 2)]
    fixed_result, fixed_audit, _ = replay("reservedCaption",
        packet([dict(a, previous="ne", allowedDataOverlap=99)], fixed, reservedLabels=fixed))
    incumbent = next(c for c in fixed_audit[0]["candidates"] if c["slot"] == "ne")
    if incumbent["score"][1:3] != [6, 0] or fixed_result[0]["slot"] == "ne":
        raise ValueError("data allowance failed to protect the fixed caption")

    replay("empty", packet([]))
    replay("allCovered", packet([dict(a, previous="s")], [rect(0, 0, 100, 100)] * 2))
    replay("plotEdge", packet([dict(id="outside", **rect(-8, 4, 28, 9))], gap=0))
    prior = [dict(a, id="z", priority=-0.0), dict(a, id="a"), dict(a, id="m", priority=0.5)]
    replay("orderedLabels", packet(prior, [rect(66, 33, 0, 4), rect(65, 30, 7, 7)]))

    # Three coincident anchors and >12 obstacles retained in their envelope engage the spatial tree.
    indexed = [rect(x, y, 3, 2) for x in range(33, 71, 6) for y in (40, 52, 60)]
    _, receipts, indexed_work = replay("spatialIndex", packet(prior[:2], indexed))
    if not indexed_work["dataNodeVisits"]:
        raise ValueError("spatial-index replay did not exercise the tree")
    # Inspect every candidate in one audit independently of the native index.
    receipt = receipts[0]["candidates"]
    if [w["slot"] for w in receipt] != list(SLOTS):
        raise ValueError("audit omitted or reordered a candidate")
    slots = model_list(slot(s) for s in SLOTS)
    model = f"{slots}.map (witness spatialIndexScene [] {model_label(prior[1])})"
    checks.append(("candidateCosts", model + " = " + model_list(map(model_witness, receipt))))

    # The first label prefers southeast. It would help the second label to take east instead.
    counter = [dict(id="first", priority=1, **rect(1, 2, 6, 4)), dict(id="second", **rect(1, 4, 6, 4))]
    replay("priorityTradeoff", dict(packet(counter, gap=0), bounds=rect(0, 0, 12, 12)))
    statements.append("def sharedInk (keys : List (List Nat)) := (keys.map (fun key => key[1]?.getD 0)).sum")
    checks.append(("aggregateCounterexample",
                   "sharedInk ((replay priorityTradeoffScene [] priorityTradeoffLabels).map (fun w => w.score.key)) = 12 ∧ "
                   "sharedInk (given priorityTradeoffScene [] priorityTradeoffLabels [.east, .se]) = 0"))

    source = ["import AnnotationPlacement", "import AxiomPolicy", "open AnnotationPlacement",
              "namespace AnnotationReplay", "set_option maxRecDepth 16000", "set_option maxHeartbeats 4000000"]
    roots = ["AnnotationPlacement." + law for law in LAWS] + ["AnnotationReplay." + name for name, _ in checks]
    audit = "run_cmd auditGuarantees [" + ", ".join("``" + name for name in roots) + "]"
    env = dict(os.environ, LEAN_PATH="." + os.pathsep + os.environ.get("LEAN_PATH", ""))
    with tempfile.TemporaryDirectory(prefix="semiotic4-annotation-proof-") as temp:
        work = Path(temp)
        def compile_module(module):
            return run(["lean", "-DwarningAsError=true", "-o", module + ".olean", module + ".lean"], cwd=work, env=env)
        for path in [HERE / "AnnotationPlacement.lean", VERIFY / "proofs/AxiomPolicy.lean"]:
            shutil.copy(path, work / path.name)
            compile_module(path.stem)
        theorems = [f"theorem {name} : {statement} := by decide +kernel" for name, statement in checks]
        (work / "Packet.lean").write_text("\n".join([*source, *statements, *theorems, "end AnnotationReplay", audit, ""]))
        compile_module("Packet")
        run(["sh", str(VERIFY / "recheck-export.sh"), "Packet", *roots], cwd=work, env=env)
        # Retain the stale initial placement after the obstructing push.
        stale = model_list(map(model_witness, first))
        undercount = model_list([model_witness(dict(boundary_receipt, dataOverlap=threshold-1))])
        for case, forged in [("occludingPush", stale), ("atAllowance", undercount)]:
            incorrect = f"example : replay {case}Scene [] {case}Labels = {forged} := by decide +kernel"
            (work / "Forged.lean").write_text("\n".join([*source, *statements, incorrect, "end AnnotationReplay", ""]))
            try:
                compile_module("Forged")
            except RuntimeError as error:
                if "decide" not in str(error) or "is false" not in str(error):
                    raise
            else:
                raise ValueError(f"Lean accepted a forged placement for {case}")
    print(f"Lean and nanoda checked {len(LAWS)} placement laws and {len(checks)} native replay and boundary certificates; "
          "Lean rejected a stale placement and a false raw-overlap receipt.")


if __name__ == "__main__":
    main()
