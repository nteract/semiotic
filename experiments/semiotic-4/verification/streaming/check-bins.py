"""Independently classify fixture coordinates and audit real native count frames and packets."""
import argparse
from copy import deepcopy
import json
import os
from pathlib import Path
import shutil
import sys
import tempfile

sys.dont_write_bytecode = True
from check import HERE, VERIFY, option, packed, rational, require, run, sequence, sha

ROOTS = ["RollingWindow.FixedBins." + name for name in
         ["counts_exact", "all_bin_histories", "sparse_exact", "optimal_sparse"]]


def bins_request(chart, axis, initial, pushes, y=None):
    config = {"chart": chart, "capacity": 4, "x": axis, "data": initial}
    if y is not None:
        config["y"] = y
    return {"initial": config, "pushes": pushes}


def cases():
    x = {"start": -1, "step": 0.5, "bins": 4}
    h = lambda *xs: [{"x": v} for v in xs]
    heat = lambda *pairs: [{"x": a, "y": b} for a, b in pairs]
    return {
        "histogram-boundaries": bins_request("histogram", x, h(-2, -1, -0.5, 0.5), [
            {"x": -0.75}, {"x": 1}, {"x": None}, [],
            h(0.5, -100, 1, -0.51, -0.25, 0), h(1, -0.51, -0.25, 0), h(None, 3, 4, -10)]),
        "heatmap-boundaries": bins_request("heatmap", x, heat((-1, 2), (0.5, 3.5), (1, 5), (None, 3)), [
            {"x": -1, "y": 2}, {"x": None, "y": None}, {"x": -2, "y": 2}, [],
            heat((0, None), (4, 4), (1, 4), (-0.5, 3), (0, 1)),
            heat((8, 9), (2, 100), (-0.5, 3), (0, 1)), heat((None, None), (-2, 0), (-0.5, 0), (-1, None))],
            {"start": 2, "step": 1, "bins": 2})
    }


def axis(a):
    return f"⟨{rational(a['start'])}, {rational(a['step'])}, {a['bins']}⟩"


def samples(rows):
    return sequence(f"({option(r.get('x'), rational)}, {option(r.get('y'), rational)})" for r in rows)


def certify(work, env, request, trace):
    config = request["initial"]
    is_heat = config["chart"] == "heatmap"
    cells = config["x"]["bins"] * (config["y"]["bins"] if is_heat else 1)
    classifier = ("heatmap " if is_heat else "histogram ") + axis(config["x"])
    if is_heat:
        classifier += " " + axis(config["y"])
    cap = config["capacity"]
    code = ["import FixedBins", "import AxiomPolicy", "open RollingWindow RollingWindow.FixedBins",
            "namespace CountCertificate", "set_option maxRecDepth 100000", "set_option maxHeartbeats 0",
            f"def classify : Sample → Option Nat := {classifier}"]
    roots = list(ROOTS)
    require(len(trace["steps"]) == len(request["pushes"]), "count trace length differs")
    prior = trace["initial"]
    history = list(config.get("data", []))

    def frame(scope, observed, rows):
        require(observed["chart"] == config["chart"] and observed["capacity"] == cap and
                observed["x"] == config["x"] and observed.get("y") == config.get("y"), "bin configuration changed")
        require(len(observed["counts"]) == cells, "missing count cells")
        code.extend([f"namespace {scope}", f"def rows : List Sample := window {cap} {samples(rows)}",
                     f"def counts : List Nat := {sequence(observed['counts'])}",
                     "theorem measured :",
                     f"    counts = (List.range {cells}).map (count classify rows) ∧",
                     f"    rows.length = {observed['retained']} ∧ counts.sum = {observed['counted']} ∧",
                     f"    (rows.filterMap classify).length + {observed['omitted']} = rows.length := by decide +kernel",
                     f"end {scope}"])
        roots.append(f"CountCertificate.{scope}.measured")

    frame("Initial", prior, history)
    for i, (offered, step) in enumerate(zip(request["pushes"], trace["steps"])):
        batch = offered if isinstance(offered, list) else [offered]
        history.extend(batch)
        current, patch = step["scene"], step["patch"]
        for key in ("revision", "retained", "omitted", "counted"):
            require(patch[key] == current[key], "incorrect patch " + key)
        before = "Initial" if i == 0 else f"S{i-1}"
        after = f"S{i}"
        frame(after, current, history)
        edits = sequence(f"({k},{v})" for k, v in patch["changes"])
        code.extend([f"namespace Step{i}", f"def edits : List (Nat × Nat) := {edits}",
                     f"def old (k : Nat) := {before}.counts.getD k 0", f"def next (k : Nat) := {after}.counts.getD k 0",
                     f"theorem packet : edits = sparsePacket {cells} old next ∧",
                     f"    (List.range {cells}).map (readCell old edits) = {after}.counts ∧",
                     f"    (List.range {cells}).map (update classify {cap} {before}.rows {samples(batch)} old) = {after}.counts",
                     "    := by decide +kernel",
                     f"theorem minimum (other : List (Nat × Nat)) (ok : ∀ k < {cells}, readCell old other k = next k) :",
                     "    edits.length ≤ other.length := by rw [packet.1]; exact optimal_sparse _ old next other ok",
                     f"end Step{i}"])
        roots += [f"CountCertificate.Step{i}.{n}" for n in ("packet", "minimum")]
    code += ["end CountCertificate", "run_cmd auditGuarantees [" + ", ".join("``" + r for r in roots) + "]"]
    src = "\n".join(code) + "\n"
    (work/"CountCertificate.lean").write_text(src)
    run(["lean", "-DwarningAsError=true", "-o", "CountCertificate.olean", "CountCertificate.lean"], cwd=work, env=env)
    run(["sh", str(VERIFY/"recheck-export.sh"), "CountCertificate", *roots], cwd=work, env=env)
    return {"status": "lean-verified", "roots": roots, "certificateSha256": sha(src.encode())}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("native", type=Path)
    parser.add_argument("--out", type=Path)
    args = parser.parse_args()
    records = []
    env = {**os.environ, "LEAN_PATH": ".:" + os.environ.get("LEAN_PATH", "")}
    models = [HERE/"RollingWindow.lean", HERE/"FixedBins.lean"]
    with tempfile.TemporaryDirectory(prefix="semiotic4-bins-") as tmp:
        work = Path(tmp)
        require("version 4.36.0" in run(["lean", "--version"]).decode(), "expected pinned Lean 4.36.0")
        for p in [*models, VERIFY/"proofs/AxiomPolicy.lean"]:
            shutil.copyfile(p, work/p.name)
            run(["lean", "-DwarningAsError=true", "-o", p.stem+".olean", p.name], cwd=work, env=env)
        for name, request in cases().items():
            qb = packed(request)
            tb = run([str(args.native.resolve())], input=qb)
            trace = json.loads(tb)
            proof = certify(work, env, request, trace)
            records.append({"case": name, "requestJson": qb.decode(), "traceJson": tb.decode(),
                            "receipt": {**proof, "requestSha256": sha(qb), "traceSha256": sha(tb)}})
        trace = json.loads(records[0]["traceJson"])
        request = json.loads(records[0]["requestJson"])
        for mutation in ("missingAssignment", "redundantAssignment", "wrongCount"):
            forged = deepcopy(trace)
            changed = next(step for step in forged["steps"] if step["patch"]["changes"])
            if mutation == "missingAssignment":
                changed["patch"]["changes"].pop()
            elif mutation == "redundantAssignment":
                quiet = next(step for step in forged["steps"] if not step["patch"]["changes"])
                quiet["patch"]["changes"].append([0, quiet["scene"]["counts"][0]])
            else:
                changed["scene"]["counts"][0] += 1
            try:
                certify(work, env, request, forged)
            except RuntimeError as error:
                require("CountCertificate.lean" in str(error) and "decide" in str(error), "mutation did not fail a kernel proof")
            else:
                raise ValueError("forged count packet passed")
        if args.out:
            args.out.parent.mkdir(parents=True, exist_ok=True)
            args.out.write_text(json.dumps({"format": "semiotic4-count-certificates/1",
                "modelSha256": {p.name: sha(p.read_bytes()) for p in models},
                "bridgeSha256": sha(Path(__file__).read_bytes()), "cases": records,
                "refuted": ["missingAssignment", "redundantAssignment", "wrongCount"]}, indent=2)+"\n")
    print(f"Lean and nanoda checked {len(records)} fixed-bin traces and {sum(len(q['pushes']) for q in cases().values())} packets; Lean rejected three count forgeries.")


if __name__ == "__main__":
    main()
