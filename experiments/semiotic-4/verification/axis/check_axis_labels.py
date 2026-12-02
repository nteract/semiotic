#!/usr/bin/env python3
"""Replay a measured tick-label request and result with Lean and nanoda."""
import argparse
import bisect
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

HERE = Path(__file__).resolve().parent
VERIFICATION = HERE.parent
MODEL = HERE / "AxisLabels.lean"
POLICY = VERIFICATION / "proofs/AxiomPolicy.lean"
ROOTS = ["AxisLabels." + name for name in (
    "reward_eq", "table_upper", "lex_of_encoded", "pins_must_fit", "plan_upper",
    "global_best", "recover_attains", "predecessor_iff", "predecessor_monotone", "envelope_clearance",
    "all_visible_bound", "fits_from_adjacent", "cut_partitions", "constructs_bounds",
    "optimal_for_sorted", "pin_priority")]
VERSION = "4.36.0"


def ensure(condition, reason):
    if not condition:
        raise ValueError(reason)


def object_fields(value, required, optional=()):
    ensure(type(value) is dict and set(required) <= value.keys()
           and value.keys() <= set(required) | set(optional), "invalid object fields")


def int_in(value, lo, hi):
    ensure(type(value) is int and lo <= value <= hi, "integer outside wire bounds")
    return value


def parse(data):
    def object_pairs(pairs):
        ensure(len(pairs) == len(dict(pairs)), "duplicate JSON key")
        return dict(pairs)
    return json.loads(data, object_pairs_hook=object_pairs)


def validate(request):
    object_fields(request, ["gap", "plans"])
    int_in(request["gap"], 0, 2**32-1)
    plans = request["plans"]
    ensure(type(plans) is list and 1 <= len(plans) <= 64, "invalid plan count")
    total = 0
    for plan in plans:
        object_fields(plan, ["penalty", "labels"])
        int_in(plan["penalty"], 0, 2**32-1)
        labels = plan["labels"]
        ensure(type(labels) is list and len(labels) <= 50_000, "invalid label count")
        total += len(labels)
        for label in labels:
            object_fields(label, ["start", "end", "weight"], ["required"])
            int_in(label["start"], -(2**31), 2**31-1)
            int_in(label["end"], label["start"], 2**31-1)
            int_in(label["weight"], 0, 2**32-1)
            ensure(type(label.get("required", False)) is bool, "expected a mandatory-label flag")
    ensure(total <= 65_536, "too many labels")


def lean_list(items):
    return "[" + ",".join(map(str, items)) + "]"


def table(labels, gap, radix, bonus):
    """Construct candidate prefix bounds. Lean checks every branch geometrically."""
    order = sorted(range(len(labels)), key=lambda i: (labels[i]["end"], labels[i]["start"], i))
    ends = [labels[i]["end"] for i in order]
    prefix = [0]
    result = []
    for j, i in enumerate(order):
        a = labels[i]
        before = bisect.bisect_right(ends, a["start"]-gap, hi=j)
        gain = a["weight"]*radix + 1 + bonus*int(a.get("required", False))
        bound = max(prefix[-1], gain + prefix[before])
        result.append((i, j-before, bound))
        prefix.append(bound)
    return reversed(result)


def generate(request, result):
    plans, gap = request["plans"], request["gap"]
    radix = 1 + max(len(p["labels"]) for p in plans)
    bonus = (1 + max(sum(a["weight"] for a in p["labels"]) for p in plans))*radix
    lines = ["import AxisLabels", "import AxiomPolicy", "open AxisLabels",
             "namespace AxisCertificate", "set_option maxRecDepth 1000000",
             "set_option maxHeartbeats 0", f"def spacing : Nat := {gap}",
             f"def radix : Nat := {radix}", f"def bonus : Nat := {bonus}"]
    for j, plan in enumerate(plans):
        labels = plan["labels"]
        names = []
        for i, a in enumerate(labels):
            name = f"tick{j}_{i}"
            pin = str(a.get("required", False)).lower()
            lines.append(f"def {name} : Label := ⟨{i}, {a['start']}, {a['end']}, {a['weight']}, {pin}⟩")
            names.append(name)
        rows = (f"⟨{names[i]}, {cut}, {bound}⟩" for i, cut, bound in table(labels, gap, radix, bonus))
        lines.append(f"def plan{j} : Plan := ⟨{j}, {plan['penalty']}, {lean_list(names)}, {lean_list(rows)}⟩")
    lines.append("def plans : List Plan := " + lean_list(f"plan{i}" for i in range(len(plans))))
    roots = list(ROOTS)
    if result == {"error": "requiredLabelsCannotFit"}:
        lines += [
            "theorem impossible (p : Plan) (member : p ∈ plans) (keep : Nat → Bool) :",
            "    ¬ admissible spacing p keep := by",
            "  have failed : plans.all (fun p => !decide (Clear spacing (p.input.filter Label.required))) = true := by decide +kernel",
            "  intro ok",
            "  have contradiction := List.all_eq_true.mp failed p member",
            "  simp [pins_must_fit spacing p keep ok] at contradiction"]
        roots.append("AxisCertificate.impossible")
    else:
        object_fields(result, ["plan", "selected", "score", "weight", "count"])
        j = int_in(result["plan"], 0, len(plans)-1)
        count = int_in(result["count"], 0, len(plans[j]["labels"]))
        weight = int_in(result["weight"], 0, 50_000*(2**32-1))
        score = int_in(result["score"], 1-2**32, 50_000*(2**32-1))
        picked = result["selected"]
        ensure(type(picked) is list and len(picked) == count, "incorrect selected count")
        for i in picked:
            int_in(i, 0, len(plans[j]["labels"])-1)
        ensure(picked == sorted(set(picked)), "selection must use unique input indices in order")
        lines += [
            f"def chosen : Plan := plan{j}",
            f"def indices : List Nat := {lean_list(picked)}",
            "def mask (id : Nat) := indices.contains id",
            "theorem attained :",
            f"    admissible spacing chosen mask ∧ (selected chosen mask).map Label.id = indices ∧",
            f"    weight (selected chosen mask) = {weight} ∧ score chosen mask = ({score}) ∧",
            f"    (selected chosen mask).length = {count} := by decide +kernel",
            "theorem traceback : checkExact spacing radix bonus chosen.rows = true ∧",
            "    ((recover radix bonus chosen.rows).map Label.id).Perm indices := by decide +kernel",
            "theorem best (p : Plan) (member : p ∈ plans) (other : Nat → Bool)",
            f"    (legal : admissible spacing p other) : score p other < ({score}) ∨",
            f"    score p other = ({score}) ∧ ((selected p other).length < {count} ∨",
            f"    (selected p other).length = {count} ∧ {j} ≤ p.index) :=",
            f"  global_best spacing radix bonus {j} {count} ({score}) plans",
            "    (by decide +kernel) (by decide +kernel) p member other legal"]
        roots += ["AxisCertificate.attained", "AxisCertificate.traceback", "AxisCertificate.best"]
    lines += ["end AxisCertificate", "run_cmd auditGuarantees " + lean_list("``" + r for r in roots)]
    return "\n".join(lines) + "\n", roots


def sha(data):
    return hashlib.sha256(data).hexdigest()


def run(args, work, env):
    proc = subprocess.run(args, cwd=work, env=env, text=True, capture_output=True)
    if proc.returncode:
        raise RuntimeError(" ".join(map(str, args)) + "\n" + proc.stdout + proc.stderr)
    return proc.stdout


def initialize(work):
    env = os.environ.copy()
    env["LEAN_PATH"] = os.pathsep.join([str(work), env.get("LEAN_PATH", "")])
    ensure(run(["lean", "--version"], work, env).startswith(f"Lean (version {VERSION},"),
           "unexpected Lean version")
    for path in [MODEL, POLICY]:
        shutil.copyfile(path, work / path.name)
        run(["lean", "-DwarningAsError=true", "-o", path.stem + ".olean", path.name], work, env)
    return env


def replay(qb, rb, work, env):
    ensure(len(qb) <= 8*1024*1024, "request exceeds 8 MiB")
    req, res = parse(qb), parse(rb)
    validate(req)
    source, roots = generate(req, res)
    module = "AxisCertificate"
    (work / (module + ".lean")).write_text(source)
    run(["lean", "-DwarningAsError=true", "-o", module + ".olean", module + ".lean"], work, env)
    run(["sh", str(VERIFICATION / "recheck-export.sh"), module, *roots], work, env)
    return {
        "format": "semiotic-axis-labels/1", "status": "lean-verified",
        "outcome": "infeasible" if "error" in res else "optimal",
        "plans": len(req["plans"]), "candidatesByPlan": [len(p["labels"]) for p in req["plans"]],
        "requestSha256": sha(qb), "resultSha256": sha(rb), "modelSha256": sha(MODEL.read_bytes()),
        "bridgeSha256": sha(Path(__file__).read_bytes()), "certificateSha256": sha(source.encode()),
        "leanVersion": VERSION, "theorems": roots}


def arguments():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("request", type=Path, nargs="?")
    parser.add_argument("result", type=Path, nargs="?")
    parser.add_argument("--test", type=Path, metavar="NATIVE_BINARY")
    parser.add_argument("--out", type=Path)
    parser.add_argument("--measured-request", type=Path)
    parser.add_argument("--measured-result", type=Path)
    return parser.parse_args()


def main():
    args = arguments()
    with tempfile.TemporaryDirectory(prefix="semiotic4-axis-proof-") as name:
        work = Path(name)
        env = initialize(work)
        if args.test:
            ensure(not args.request and not args.result, "choose suite or individual replay")
            from axis_cases import run_suite
            output = run_suite(args, work, env, replay)
        else:
            ensure(args.request and args.result and not args.measured_request and not args.measured_result,
                   "supply request and result files")
            output = replay(args.request.read_bytes(), args.result.read_bytes(), work, env)
        serialized = json.dumps(output, sort_keys=True, indent=2)
        if args.out:
            args.out.write_text(serialized + "\n")
        else:
            print(serialized)


if __name__ == "__main__":
    try:
        main()
    except (ValueError, RuntimeError, OSError) as error:
        sys.exit(str(error))
