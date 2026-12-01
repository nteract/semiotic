#!/usr/bin/env python3
"""Verify a bounded-search result that reaches every component's lower bound."""
import argparse
import json
import os
from pathlib import Path
import shutil
import sys
import tempfile

sys.dont_write_bytecode = True
import check

MODEL = check.HERE / "SeparableOptimum.lean"
ROOT = "PhysicsCertificate.checkedSeparableOptimum"


def eligible(request, result):
    stage = result["optimized"]
    if stage["score"]["overlaps"] or stage["score"]["penetration"]:
        return False
    for b, center, final in zip(request["bodies"], stage["positions"], result["trace"][-1]):
        def error(p):
            return sum((p[k] - b["target"][k]) ** 2 for k in ("x", "y"))
        if any(error(p) < error(center) for p in [final, *b["alternatives"]]):
            return False
    return True


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("request", type=Path)
    parser.add_argument("result", type=Path)
    parser.add_argument("--cache", type=Path)
    parser.add_argument("--work", type=Path, help="save declarations and receipt in a new directory")
    parser.add_argument("--optional", action="store_true", help="print JSON null for inapplicable witnesses")
    args = parser.parse_args()
    request, req_hash = check.read_json(args.request, 512 * 1024)
    result, result_hash = check.read_json(args.result, 2 * 1024 * 1024)
    base, _, count, exact = check.declarations(request, result)
    if exact or not eligible(request, result):
        if args.optional:
            print("null")
            return
        raise ValueError("expected a bounded-search result at every independent lower bound")
    # Use the full original trace replay. A layout proof about the terminal domain
    # must bind that domain to the actual simulated initial conditions and actions.
    source = "import SeparableOptimum\n" + base + f"""
namespace PhysicsCertificate
set_option maxRecDepth 100000
set_option maxHeartbeats 20000000
theorem checkedSeparableOptimum (priority : PhysicsFrame.Priority) :
    PhysicsFrame.GlobalOptimum priority bodies
      (PhysicsFrame.choices bodies (PhysicsFrame.terminal
        (PhysicsFrame.simulate gravity mode bodies {request["ticks"]} (PhysicsFrame.initial bodies)))) best bestCost := by
  rw [checkedTrace]
  exact PhysicsFrame.checkSeparable_sound bodies opts best bestCost (by decide) priority
run_cmd auditGuarantees [``PhysicsCertificate.checkedSeparableOptimum]
end PhysicsCertificate
"""
    with tempfile.TemporaryDirectory(prefix="physics-lower-bound-") as temp:
        work = args.work.resolve() if args.work else Path(temp)
        if args.work:
            work.mkdir(parents=True)
        env = os.environ.copy()
        check.require(check.run(["lean", "--version"], work, env).startswith(f"Lean (version {check.LEAN},"),
                      "unexpected Lean version")
        library = check.prepare(args.cache.resolve() if args.cache else work / "lib", env)
        env["LEAN_PATH"] = os.pathsep.join([str(work), str(library), env.get("LEAN_PATH", "")])
        shutil.copyfile(MODEL, work / MODEL.name)
        check.run(["lean", "-DwarningAsError=true", "-o", "SeparableOptimum.olean", MODEL.name], work, env)
        (work / "BoundCertificate.lean").write_text(source)
        check.run(["lean", "-DwarningAsError=true", "-o", "BoundCertificate.olean", "BoundCertificate.lean"], work, env)
        roots = [ROOT, "PhysicsFrame.checkSeparable_sound", "PhysicsFrame.nearest_displacement_le"]
        check.run(["sh", str(check.HERE.parent / "recheck-export.sh"), "BoundCertificate", *roots], work, env)
        stage = result["optimized"]
        receipt = dict(format="semiotic-physics-separable/1", status="lean-verified", scope="global-optimum",
                       method="independent-nearest", chart=request["chart"], priority=request["priority"],
                       priorities=["separation", "fidelity"], score=stage["score"], positions=stage["positions"],
                       feasibleLayouts=str(count), theorems=roots, leanVersion=check.LEAN,
                       requestSha256=req_hash, resultSha256=result_hash, modelSha256=check.sha(MODEL.read_bytes()),
                       baseModelSha256=check.sha(check.MODEL.read_bytes()),
                       baseBridgeSha256=check.sha(Path(check.__file__).read_bytes()),
                       bridgeSha256=check.sha(Path(__file__).read_bytes()), certificateSha256=check.sha(source.encode()))
        wire = json.dumps(receipt, sort_keys=True)
        if args.work:
            (work / "receipt.json").write_text(wire + "\n")
        print(wire)


if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError, KeyError, TypeError) as exc:
        sys.exit(f"PhysicsFrame lower bound rejected: {exc}")
