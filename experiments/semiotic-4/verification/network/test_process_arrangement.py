#!/usr/bin/env python3
"""Replay native structural and geometric optima and reject forged certificates."""
import argparse
import copy
import json
import runpy
from pathlib import Path
import subprocess
import sys
import tempfile

HERE = Path(__file__).resolve().parent
FIXTURES = HERE.parent.parent / "fixtures/network"
CHECK = HERE / "check_process_arrangement.py"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("binary", type=Path)
    parser.add_argument("--out", type=Path, help="write the verified receipts and hash-bound input bytes to JSON")
    parser.add_argument("--large", action="store_true", help="also replay the 12-lane branching process")
    args = parser.parse_args()
    binary = args.binary.resolve()
    receipts = []
    with tempfile.TemporaryDirectory() as temp:
        request_file = Path(temp) / "request.json"
        result_file = Path(temp) / "result.json"

        native_wire = b""

        def solve(request):
            nonlocal native_wire
            request_file.write_text(json.dumps(request))
            native_wire = subprocess.check_output([binary, "process-optimal"], input=request_file.read_bytes())
            return json.loads(native_wire)

        def replay(result, case=None, reject=False):
            result_file.write_bytes(json.dumps(result).encode() if reject else native_wire)
            run = subprocess.run([sys.executable, CHECK, request_file, result_file], text=True, capture_output=True)
            if reject:
                assert run.returncode and "proof replay failed" in run.stderr, run.stdout + run.stderr
            else:
                assert run.returncode == 0, run.stderr
                receipt = json.loads(run.stdout)
                receipts.append(dict(case=case, receipt=receipt, requestJson=request_file.read_text(),
                                     resultJson=result_file.read_text()))
                return receipt

        structural = json.loads((FIXTURES / "process-arrangement.json").read_text())
        result = solve(structural)
        receipt = replay(result, case="structural-optimum")
        assert receipt["optimum"] == 129 and receipt["checkedSubsets"] == 128
        # Reversing the returned display preserves travel and group gaps. Its
        # higher authored displacement gives a false claim of optimality
        # despite every displayed metric agreeing with the proposed order.
        forged = copy.deepcopy(result)
        forged["order"].reverse()
        y = {v["id"]: i for i, v in enumerate(structural["nodes"])}
        drift = sum(abs(i - y[v]) for i, v in enumerate(forged["order"]))
        delta = (drift-forged["metrics"]["authoredDisplacement"]) * structural["costs"]["keepOrder"]
        assert delta > 0
        forged["metrics"]["authoredDisplacement"] = drift
        for key in ("upperBound", "lowerBound", "structuralLowerBound"):
            forged[key] += delta
        replay(forged, reject=True)

        timed = json.loads((FIXTURES / "process-arrangement-timed.json").read_text())
        result = solve(timed)
        receipt = replay(result, case="timed-optimum")
        assert receipt["checkedPermutations"] == 24 and receipt["upperBound"] == receipt["lowerBound"] == 103
        assert min(result["metrics"].values()) > 0
        timed["searchBudget"] = 0
        limited = solve(timed)
        assert limited["lowerBound"] < 103 < limited["upperBound"]
        replay(limited, case="timed-limited")
        # Every reported score really is achieved. The only false statement
        # is that the open bound has closed at this suboptimal drawing.
        limited.update(lowerBound=limited["upperBound"], optimal=True, gap=0)
        replay(limited, reject=True)

        path = runpy.run_path(str(HERE.parent.parent / "scripts/study-process-optimality.py"))["long_path"]()
        result = solve(path)
        receipt = replay(result, case="adjacent-path-128")
        assert receipt["checkedLanes"] == 128 and receipt["checkedTransfers"] == 127
        assert receipt["optimum"] == 8128
        # Swap two interior rows. The rank vector is legal and all transfers
        # still exist; at least one link must now span more than one row.
        forged = copy.deepcopy(result)
        forged["order"][1], forged["order"][64] = forged["order"][64], forged["order"][1]
        authored = {v["id"]: i for i, v in enumerate(path["nodes"])}
        forged["metrics"]["authoredDisplacement"] = sum(abs(i-authored[v]) for i, v in enumerate(forged["order"]))
        replay(forged, reject=True)

        if args.large:
            large = json.loads((FIXTURES / "process-arrangement-large.json").read_text())
            result = solve(large)
            receipt = replay(result, case="structural-optimum-12")
            assert receipt["checkedSubsets"] == 4096 and receipt["optimum"] == result["upperBound"]

    if args.out:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(json.dumps(dict(format="semiotic-process-receipts/1", cases=receipts), indent=2) + "\n")
    print("Lean and nanoda verified the structural optimum, timed interval, and adjacent path. Lean rejected all forged optima.")


if __name__ == "__main__":
    main()
