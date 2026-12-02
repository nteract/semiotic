#!/usr/bin/env python3
"""Replay native Mulberry32 turns, side labels and chart source values in Lean."""
import argparse
import json
import math
import os
from pathlib import Path
import shutil
import sys
import tempfile

sys.dont_write_bytecode = True
import check

MODEL = check.HERE / "GaltonSampler.lean"
ROOT = "GaltonCertificate"


def encode(req, out):
    check.fields(req, ("version", "bins"), ("pegRows", "count", "seed", "branchProbability", "priority", "budget"))
    check.integer(req["version"], 1, 1)
    bins = check.integer(req["bins"], 2, 8)
    rows = check.integer(req.get("pegRows", bins-1), 1, 64)
    count = check.integer(req.get("count", 64), 1, 64)
    seed = check.integer(req.get("seed", 1), 0, 2**32-1)
    budget = check.integer(req.get("budget", 20_000), 1, 100_000)
    priority = req.get("priority", "separation")
    check.require(priority in ("separation", "fidelity"), "unknown priority")
    probability = req.get("branchProbability", 0.5)
    check.require(type(probability) in (float, int) and math.isfinite(probability) and 0 <= probability <= 1,
                  "invalid branch probability")
    # JSON probabilities use binary64 as in the public JavaScript chart.
    numerator, denominator = float(probability).as_integer_ratio()
    threshold = (numerator * 2**32 + denominator - 1) // denominator
    check.fields(out, ("version", "seed", "pegRows", "bins", "count", "branchProbability",
                       "threshold", "balls", "source"))
    for key, value in (("version", 1), ("seed", seed), ("pegRows", rows), ("bins", bins), ("count", count),
                       ("threshold", threshold)):
        check.require(type(out[key]) is int and out[key] == value, "incorrect " + key)
    check.require(type(out["branchProbability"]) in (int, float) and out["branchProbability"] == probability,
                  "incorrect branch probability")
    expected_records = []
    terms = []
    for i, b in enumerate(check.array(out["balls"], count, count)):
        check.fields(b, ("id", "turns", "pathRights", "side", "bin"))
        check.require(b["id"] == f"mechanical-{i}", "incorrect mechanical sample identity")
        bits = check.array(b["turns"], rows, rows)
        check.require(all(type(v) is bool for v in bits), "expected Boolean turn stream")
        branch = check.integer(b["pathRights"], 0, rows)
        side = b["side"]
        check.require(side in ("left", "center", "right"), "invalid side")
        index = check.integer(b["bin"], 0, bins-1)
        terms.append(check.record(check.vect(str(v).lower() for v in bits), branch, "." + side, index))
        expected_records.append({"id": b["id"], "value": branch})
    expected = {"version": 1, "priority": priority, "budget": budget, "recipe": {
        "chart": "GaltonBoardChart", "spec": {"bins": bins, "extent": [0, rows], "data": expected_records}}}
    check.require(json.dumps(out["source"], sort_keys=True) == json.dumps(expected, sort_keys=True),
                  "encoded-bin chart source contradicts mechanical samples")
    roots = [ROOT + "." + n for n in ("checkedThreshold", "checkedTurns", "checkedValues", "checkedBounds")]
    source = f"""import GaltonSampler
import AxiomPolicy
open GaltonSampler
namespace {ROOT}
set_option maxRecDepth 100000
set_option maxHeartbeats 20000000
def observed : List Ball := {check.vect(terms)}
def generated := sample {rows} {bins} {threshold} {count} {seed}
theorem checkedThreshold (word : Nat) :
    word < {threshold} ↔ word * {denominator} < {numerator} * 4294967296 := by omega
theorem checkedTurns : generated = observed := by decide
theorem checkedValues : generated.map Ball.rights = {check.vect(str(d["value"]) for d in expected_records)} := by
  rw [checkedTurns]
  decide
theorem checkedBounds (b : Ball) (h : b ∈ observed) :
    b.path.length = {rows} ∧ b.rights ≤ {rows} ∧ b.bin < {bins} := by
  rw [← checkedTurns] at h
  exact all_paths_bounded {rows} {bins} {threshold} {count} {seed} (by decide) b h
run_cmd auditGuarantees [{", ".join("``"+r for r in roots)}]
end {ROOT}
"""
    return source, roots


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("parameters", type=Path)
    parser.add_argument("sample", type=Path)
    parser.add_argument("--cache", type=Path)
    parser.add_argument("--work", type=Path)
    args = parser.parse_args()
    params, req_hash = check.read_json(args.parameters, 512 * 1024)
    sample, sample_hash = check.read_json(args.sample, 512 * 1024)
    source, roots = encode(params, sample)
    with tempfile.TemporaryDirectory(prefix="physics-galton-") as temp:
        work = args.work.resolve() if args.work else Path(temp)
        if args.work:
            work.mkdir(parents=True)
        env = os.environ.copy()
        check.require(check.run(["lean", "--version"], work, env).startswith(f"Lean (version {check.LEAN},"),
                      "unexpected Lean version")
        library = check.prepare(args.cache.resolve() if args.cache else work/"lib", env)
        env["LEAN_PATH"] = os.pathsep.join([str(work), str(library), env.get("LEAN_PATH", "")])
        shutil.copyfile(MODEL, work/MODEL.name)
        check.run(["lean", "-DwarningAsError=true", "-o", "GaltonSampler.olean", MODEL.name], work, env)
        (work/"GaltonCertificate.lean").write_text(source)
        check.run(["lean", "-DwarningAsError=true", "-o", "GaltonCertificate.olean", "GaltonCertificate.lean"], work, env)
        check.run(["sh", str(check.HERE.parent/"recheck-export.sh"), "GaltonCertificate", *roots], work, env)
        receipt = dict(format="semiotic-physics-galton/1", status="lean-verified", scope="seeded-turn-replay",
                       requestSha256=req_hash, resultSha256=sample_hash, theorems=roots, leanVersion=check.LEAN,
                       count=sample["count"], pegRows=sample["pegRows"], seed=sample["seed"], threshold=sample["threshold"],
                       modelSha256=check.sha(MODEL.read_bytes()), certificateSha256=check.sha(source.encode()),
                       bridgeSha256=check.sha(Path(__file__).read_bytes()))
        wire = json.dumps(receipt, sort_keys=True)
        if args.work:
            (work/"receipt.json").write_text(wire + "\n")
        print(wire)


if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError, KeyError, TypeError, OverflowError) as exc:
        sys.exit(f"Galton sample rejected: {exc}")
