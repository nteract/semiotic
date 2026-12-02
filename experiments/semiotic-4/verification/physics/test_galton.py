#!/usr/bin/env python3
"""Check a seeded replay and exercise seed, path, threshold and source binding."""
import copy
import json
from pathlib import Path
import subprocess
import sys
import tempfile

HERE = Path(__file__).resolve().parent


def main():
    binary = Path(sys.argv[1]).resolve()
    fixture = HERE.parent.parent / "fixtures/physics/galton-sample.json"
    request = json.loads(fixture.read_bytes())
    with tempfile.TemporaryDirectory(prefix="galton-replay-test-") as tmp:
        work = Path(tmp)
        input_path, output = work/"request.json", work/"sample.json"
        input_path.write_bytes(fixture.read_bytes())
        wire = subprocess.check_output([binary, "galton-sample"], input=input_path.read_bytes())
        output.write_bytes(wire)
        cmd = [sys.executable, str(HERE/"check_galton.py"), str(input_path), str(output), "--cache", str(work/"lib")]
        receipt = json.loads(subprocess.check_output(cmd))
        assert receipt["count"] == 4 and receipt["threshold"] == 2684354560
        original = json.loads(wire)
        # Preserve per-ball right counts while falsifying their order. Counting
        # rights alone would accept this mutation. Full seeded replay rejects it.
        corrupted = copy.deepcopy(original)
        corrupted["balls"][1]["turns"] = list(reversed(corrupted["balls"][1]["turns"]))
        assert corrupted != original
        output.write_text(json.dumps(corrupted))
        assert "proof replay failed" in subprocess.run(cmd, capture_output=True, text=True).stderr
        malformed = copy.deepcopy(original)
        malformed["source"]["recipe"]["spec"]["data"][0]["value"] = 0
        output.write_text(json.dumps(malformed))
        assert "chart source contradicts" in subprocess.run(cmd, capture_output=True, text=True).stderr
        output.write_bytes(wire)
        input_path.write_text(json.dumps({**request, "seed": 12}))
        assert "incorrect seed" in subprocess.run(cmd, capture_output=True, text=True).stderr
        input_path.write_bytes(fixture.read_bytes())
        malformed = copy.deepcopy(original)
        malformed["threshold"] -= 1
        output.write_text(json.dumps(malformed))
        assert "incorrect threshold" in subprocess.run(cmd, capture_output=True, text=True).stderr
    print("Lean and nanoda verified seeded Galton turns, rights, sides and bins; rejected altered turns, source rows, seed and threshold.")


if __name__ == "__main__":
    main()
