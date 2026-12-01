#!/usr/bin/env python3
"""Public wire regression for a polynomial certificate on a non-exhaustive search."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile

HERE = Path(__file__).resolve().parent


def wire(obj):
    return json.dumps(obj, separators=(",", ":")).encode() + b"\n"


def main():
    binary = Path(sys.argv[1]).resolve()
    request = json.loads((HERE.parent.parent / "fixtures/physics/lower-bound.json").read_text())
    with tempfile.TemporaryDirectory(prefix="physics-bound-test-") as temp:
        work = Path(temp)
        source = work / "request.json"
        output = work / "result.json"
        command = [sys.executable, str(HERE / "check_lower_bound.py"), str(source), str(output),
                   "--cache", str(work / "lib")]
        def solve():
            source.write_bytes(wire(request))
            output.write_bytes(subprocess.check_output([binary], input=source.read_bytes()))

        solve()
        found = json.loads(output.read_bytes())
        assert found["evaluated"] == 2 and found["localEvaluated"] == 1
        proof = json.loads(subprocess.check_output(command))
        assert proof["feasibleLayouts"] == "531441" and proof["score"] == {
            "displacement": 108, "overlaps": 0, "penetration": 0}
        assert proof["priorities"] == ["separation", "fidelity"]
        request["budget"] = 1
        solve()
        assert json.loads(subprocess.check_output([*command, "--optional"])) is None

        # Every chosen center is now nearest, so a forged zero-overlap score
        # passes the cheap applicability filter. Lean must reject it on replay.
        for body in request["bodies"]:
            body["target"] = body["position"]
        solve()
        report = json.loads(output.read_bytes())
        assert report["optimized"]["score"]["overlaps"] == 66
        report["optimized"]["score"] = {"overlaps": 0, "penetration": 0, "displacement": 0}
        output.write_bytes(wire(report))
        rejected = subprocess.run(command, capture_output=True, text=True)
        assert rejected.returncode and "proof replay failed" in rejected.stderr, rejected.stderr
    print("Certified 531441 placements from independent minima; rejected an inapplicable assignment and forged overlap score.")


if __name__ == "__main__":
    main()
