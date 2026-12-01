#!/usr/bin/env python3
"""Check a PhysicsFrame request and the native command's entire trace and placements."""
import argparse
import fcntl
import hashlib
import json
import math
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

HERE = Path(__file__).resolve().parent
MODEL = HERE / "PhysicsFrame.lean"
AXIOMS = HERE.parent / "proofs/AxiomPolicy.lean"
LEAN = "4.36.0"
CHARTS = {
    "StreamPhysicsFrame", "PhysicsCustomChart", "GaltonBoardChart", "UnitPileChart",
    "CollisionSwarmChart", "EventDropChart", "ProcessFlowChart", "PacketFlowChart",
    "CrucibleChart", "GauntletChart", "ChainReactionChart", "FlowCircuitChart",
}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def read_json(path, max_size):
    require(path.stat().st_size <= max_size, "input exceeds size limit")

    def unique(pairs):
        obj = {}
        for key, val in pairs:
            require(key not in obj, f"duplicate field {key}")
            obj[key] = val
        return obj

    data = path.read_bytes()
    return json.loads(data.decode("utf-8"), object_pairs_hook=unique), sha(data)


def fields(value, mandatory, optional=()):
    require(isinstance(value, dict) and set(mandatory) <= value.keys() <= set(mandatory) | set(optional),
            "missing or unknown object fields")


def integer(n, low, high):
    require(type(n) is int and low <= n <= high, f"expected integer in [{low},{high}]")
    return n


def array(values, low, high):
    require(isinstance(values, list) and low <= len(values) <= high, "invalid array length")
    return values


def point(p, low_x, high_x, low_y, high_y):
    fields(p, ("x", "y"))
    return integer(p["x"], low_x, high_x), integer(p["y"], low_y, high_y)


def record(*members):
    return "⟨" + ", ".join(map(str, members)) + "⟩"


def vect(values):
    return "[" + ", ".join(values) + "]"


def normalize(req):
    fields(req, ("version", "chart", "width", "height", "gravity", "ticks", "priority", "budget", "bodies"),
           ("contacts",))
    require(integer(req["version"], 1, 1) == 1 and req["chart"] in CHARTS, "unknown chart profile")
    width, height = (integer(req[key], 2, 4096) for key in ("width", "height"))
    gravity = point(req["gravity"], -256, 256, -256, 256)
    ticks = integer(req["ticks"], 0, 120)
    budget = integer(req["budget"], 1, 100_000)
    priority, contacts = req["priority"], req.get("contacts", "observe")
    require(priority in ("separation", "fidelity") and contacts in ("observe", "exchange"),
            "unknown priority or contact rule")
    bodies = array(req["bodies"], 1, 64)
    names = set()
    encoded = []
    alternatives = []
    for b in bodies:
        fields(b, ("id", "radius", "position", "velocity", "target", "alternatives"), ("fixed", "region"))
        name = b["id"]
        require(isinstance(name, str) and name.strip() and len(name.encode()) <= 128 and
                not any(ord(c) < 32 or 127 <= ord(c) <= 159 for c in name) and name not in names,
                "invalid or duplicate body ID")
        names.add(name)
        r = integer(b["radius"], 1, 2048)
        region = b.get("region", {"left": 0, "top": 0, "right": width, "bottom": height})
        fields(region, ("left", "top", "right", "bottom"))
        left = integer(region["left"], 0, width)
        right = integer(region["right"], left + 2*r, width)
        top = integer(region["top"], 0, height)
        bottom = integer(region["bottom"], top + 2*r, height)
        bounds = left+r, right-r, top+r, bottom-r
        position = point(b["position"], *bounds)
        velocity = point(b["velocity"], -4096, 4096, -4096, 4096)
        target = point(b["target"], 0, width, 0, height)
        alts = [point(p, *bounds) for p in array(b["alternatives"], 0, 16)]
        fixed = b.get("fixed", False)
        require(type(fixed) is bool and (not fixed or (velocity == (0, 0) and not alts)),
                "invalid fixed body")
        alternatives.append(alts)
        encoded.append(record(r, record(left, top, right, bottom), record(*position, *velocity),
                              "true" if fixed else "false", record(*target), vect(record(*p) for p in alts)))
    return vect(encoded), alternatives, gravity, ticks, contacts, priority, width, height, budget


def run(command, cwd, env):
    p = subprocess.run(command, cwd=cwd, env=env, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    if p.returncode:
        raise ValueError("proof replay failed:\n" + p.stdout[-5000:])
    return p.stdout


def prepare(cache, env):
    # Use an explicitly caller-owned build cache. Each concrete theorem is re-elaborated and rechecked.
    library = cache / sha(MODEL.read_bytes() + AXIOMS.read_bytes() + LEAN.encode())
    library.mkdir(parents=True, exist_ok=True)
    with (library / "compile.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        for source in (MODEL, AXIOMS):
            mark = library / (source.stem + ".ready")
            if not mark.is_file():
                shutil.copyfile(source, library / source.name)
                run(["lean", "-DwarningAsError=true", "-o", source.stem + ".olean", source.name], library, env)
                mark.touch()
    return library


def encode_stage(stage, count, width, height):
    fields(stage, ("positions", "score"))
    pos = vect(record(*point(p, 0, width, 0, height)) for p in array(stage["positions"], count, count))
    keys = ["overlaps", "penetration", "displacement"]
    fields(stage["score"], keys)
    measures = record(*(integer(stage["score"][k], 0, 2**53-1) for k in keys))
    return pos, measures


def declarations(req, result):
    bodies, alternatives, gravity, ticks, mode, priority, w, h, budget = normalize(req)
    n = len(alternatives)
    fields(result, ("version", "chart", "priority", "trace", "authored", "local", "optimized",
                    "status", "evaluated", "localEvaluated", "effectiveBudget", "searchSpace"))
    require(integer(result["version"], 1, 1) == 1 and result["chart"] == req["chart"] and
            result["priority"] == priority, "result metadata contradicts request")
    frames = array(result["trace"], ticks+1, ticks+1)
    encoded = []
    for frame in frames:
        states = []
        for s in array(frame, n, n):
            fields(s, ("x", "y", "vx", "vy"))
            x, y = integer(s["x"], 0, w), integer(s["y"], 0, h)
            # Each axis gains at most 256 per tick for up to 120 ticks.
            # Cardinal exchanges select or negate existing axis components.
            vx, vy = (integer(s[k], -34816, 34816) for k in ("vx", "vy"))
            states.append(record(x, y, vx, vy))
        encoded.append(vect(states))
    domains = [list(dict.fromkeys([(s["x"], s["y"]), *alts])) for s,alts in zip(frames[-1], alternatives)]
    count = math.prod(map(len, domains))
    neighborhood = 1 + sum(len(domain)-1 for domain in domains)
    def nearest(domain,b):
        target = b["target"]
        return min(domain, key=lambda p: (p[0]-target["x"])**2 + (p[1]-target["y"])**2)
    changed = sum(nearest(domain,b) != domain[0] for domain,b in zip(domains,req["bodies"]))
    cap = min(budget, max(1, 10_000_000 // (1+n+n*(n-1)//2)))
    require(integer(result["effectiveBudget"], 1, budget) == cap, "incorrect evaluation budget")
    evaluations = integer(result["evaluated"], 1, cap)
    expected_space = count if count <= 2**53-1 else None
    require(type(result["searchSpace"]) is type(expected_space) and result["searchSpace"] == expected_space,
            "incorrect feasible placement count")
    exact = count <= cap
    reserve = int(not exact and cap >= 2 and changed >= 2)
    require(integer(result["localEvaluated"], 1, evaluations) == min(neighborhood,cap-reserve),
            "incorrect local neighborhood count")
    require(result["status"] == ("exhaustive" if exact else "budget-limited") and
            (not exact or evaluations == count), "incorrect search status or evaluation count")
    base, base_score = encode_stage(result["authored"], n, w, h)
    local, local_score = encode_stage(result["local"], n, w, h)
    best, best_score = encode_stage(result["optimized"], n, w, h)
    source = f"""import PhysicsFrame
import AxiomPolicy
open PhysicsFrame
namespace PhysicsCertificate
set_option maxRecDepth 100000
set_option maxHeartbeats 20000000
def bodies : List Body := {bodies}
def gravity : Point := {record(*gravity)}
def observed : List (List Phase) := {vect(encoded)}
def mode : Contacts := .{mode}
def rule : Priority := .{priority}
def opts := choices bodies (terminal observed)
def authored : Layout := {base}
def first : Layout := {local}
def best : Layout := {best}
def originCost : Score := {base_score}
def firstCost : Score := {local_score}
def bestCost : Score := {best_score}
theorem checkedTrace : simulate gravity mode bodies {ticks} (initial bodies) = observed := by decide
theorem checkedSafety (frame : List Phase) (h : frame ∈ observed) :
    Fits bodies frame ∧ frame.length = bodies.length ∧ BoardFits {w} {h} bodies (frame.map Phase.center) := by
  rw [← checkedTrace] at h
  have safe := trace_safety gravity mode bodies {ticks} (initial bodies)
    ((fitsB_iff _ _).mp (by decide)) h
  exact ⟨safe.1, safe.2, fits_board (by decide) safe.1⟩
theorem checkedAuthored : authored = terminal observed ∧ Verified bodies opts authored originCost :=
  ⟨by decide, (checkedScore_iff _ _ _ _).mp (by decide)⟩
theorem checkedProgress : noWorse rule firstCost originCost ∧ noWorse rule bestCost firstCost ∧
    noWorse rule bestCost originCost := by decide
"""
    roots = ["checkedTrace", "checkedSafety", "checkedAuthored", "checkedProgress"]
    if exact:
        source += """theorem checkedLocal : LocalOptimum rule bodies opts authored first firstCost :=
  checkLocal_sound _ _ _ _ _ _ (by decide)
theorem checked : GlobalOptimum rule bodies opts best bestCost := checkGlobal_sound _ _ _ _ _ (by decide)
theorem checkedPrimaryMinimum (other : Layout) (legal : Feasible opts other) :
    primary rule bestCost ≤ primary rule (score bodies other) := primary_le (checked.2 other legal)
"""
        roots.append("checkedPrimaryMinimum")
    else:
        source += """theorem checkedLocal : Verified bodies opts first firstCost ∧ changes authored first ≤ 1 :=
  ⟨(checkedScore_iff _ _ _ _).mp (by decide), by decide⟩
theorem checked : Verified bodies opts best bestCost := (checkedScore_iff _ _ _ _).mp (by decide)
"""
    primary_value = result["optimized"]["score"]["overlaps" if priority == "separation" else "displacement"]
    if not exact and primary_value == 0:
        source += """theorem checkedPrimaryMinimum (other : Layout) :
    primary rule bestCost ≤ primary rule (score bodies other) := by
  have zero : primary rule bestCost = 0 := by decide
  rw [zero]
  exact Nat.zero_le _
"""
        roots.append("checkedPrimaryMinimum")
    roots.extend(["checkedLocal", "checked"])
    source += f"""theorem checkedPlacementCount : (placements opts).length = {count} :=
  (placements_length _).trans (by decide)
"""
    roots.append("checkedPlacementCount")
    source += """theorem checkedPlacementBounds : boundedLayout bodies best = true := by decide
"""
    roots.append("checkedPlacementBounds")
    roots = ["PhysicsCertificate." + root for root in roots] + [
        "PhysicsFrame.trace_safety", "PhysicsFrame.trace_length", "PhysicsFrame.fits_board",
        "PhysicsFrame.contact_pair_energy", "PhysicsFrame.positive_deficit_iff", "PhysicsFrame.zero_overlaps_iff",
        "PhysicsFrame.mem_placements_iff",
    ]
    source += "run_cmd auditGuarantees [" + ", ".join("``" + r for r in roots) + "]\nend PhysicsCertificate\n"
    return source, roots, count, exact


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("request", type=Path)
    parser.add_argument("result", type=Path)
    parser.add_argument("--cache", type=Path, help="reuse model compilation in an explicitly owned directory")
    parser.add_argument("--work", type=Path, help="retain the Lean theorem and receipt in a new directory")
    args = parser.parse_args()
    request, request_hash = read_json(args.request, 512 * 1024)
    result, result_hash = read_json(args.result, 2 * 1024 * 1024)
    source, roots, count, exact = declarations(request, result)
    with tempfile.TemporaryDirectory(prefix="semiotic-physics-proof-") as tmp:
        work = args.work.resolve() if args.work else Path(tmp)
        if args.work:
            work.mkdir(parents=True)
        env = os.environ.copy()
        require(run(["lean", "--version"], work, env).startswith(f"Lean (version {LEAN},"), "unexpected Lean version")
        library = prepare(args.cache.resolve() if args.cache else work/"lib", env)
        env["LEAN_PATH"] = os.pathsep.join([str(work), str(library), env.get("LEAN_PATH", "")])
        (work/"PhysicsCertificate.lean").write_text(source)
        run(["lean", "-DwarningAsError=true", "-o", "PhysicsCertificate.olean", "PhysicsCertificate.lean"], work, env)
        run(["sh", str(HERE.parent/"recheck-export.sh"), "PhysicsCertificate", *roots], work, env)
        scope = "global-optimum" if exact else "baseline-dominance"
        receipt = dict(format="semiotic-physics-lean/1", status="lean-verified", scope=scope,
                       chart=request["chart"], priority=request["priority"], score=result["optimized"]["score"],
                       positions=result["optimized"]["positions"], feasibleLayouts=str(count), theorems=roots,
                       primaryMinimum="PhysicsCertificate.checkedPrimaryMinimum" in roots,
                       stages=dict(authored="authored-score", local="one-body-optimum" if exact else "baseline-dominance",
                                   optimized=scope), traceFrames=len(result["trace"]), leanVersion=LEAN,
                       requestSha256=request_hash, resultSha256=result_hash, modelSha256=sha(MODEL.read_bytes()),
                       bridgeSha256=sha(Path(__file__).read_bytes()), certificateSha256=sha(source.encode()))
        wire = json.dumps(receipt, sort_keys=True)
        if args.work:
            (work/"receipt.json").write_text(wire+"\n")
        print(wire)


if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError, KeyError, TypeError) as exc:
        sys.exit(f"PhysicsFrame certificate rejected: {exc}")
