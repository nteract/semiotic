#!/usr/bin/env python3
"""Replay gallery transfer polygons and exercise both scoring and geometry regressions."""
import copy
import json
from pathlib import Path
import subprocess
import sys
import tempfile

HERE = Path(__file__).resolve().parent


def main():
    binary = Path(sys.argv[1]).resolve()
    cases = json.loads((HERE.parent.parent / "fixtures/network-author/flows.json").read_text())
    with tempfile.TemporaryDirectory() as temp:
        req = Path(temp) / "request.json"
        res = Path(temp) / "result.json"
        def check(data, good=True):
            res.write_text(json.dumps(data, ensure_ascii=False))
            p = subprocess.run([sys.executable, str(HERE / "check_process_clearance.py"), str(req), str(res)],
                               capture_output=True, text=True)
            assert (p.returncode == 0) == good, p.stderr or "accepted a forged process layout"
            return json.loads(p.stdout) if good else p.stderr
        for example in cases:
            if example["input"]["kind"] != "process":
                continue
            req.write_text(json.dumps(example["input"], ensure_ascii=False))
            result = json.loads(subprocess.check_output([str(binary), "author"], input=req.read_bytes()))
            proof = check(result)
            assert proof["scope"] == "time-and-drawn-process-scores"
            best = proof["candidates"][proof["selected"]]
            print(f"{example['id']}: certified {len(proof['candidates'])} displayed drawings, "
                  f"selected {best['avoidCrossings']} crossings and {best['leaveRoom']} ribbon/band overlaps")
            if example["id"] == "fulfillment":
                # Independently rounded polygon vertices once produced nine
                # strict crossings in the authored drawing. The common matrix
                # preserves all four exact endpoint ties.
                assert proof["candidates"][0]["avoidCrossings"] == 5
            if example["id"] != "process-packing":
                continue
            for field in ["leaveRoom", "avoidCrossings"]:
                changed = copy.deepcopy(result)
                c = changed["candidates"][0]
                c["metrics"][field] += 1
                changed["comparison"]["metrics"][c["poolIndex"]][field] += 1
                assert "proof replay failed" in check(changed, False)
            moved = copy.deepcopy(result)
            row = moved["candidates"][0]["scene"]["edges"][0]
            words = row["path"].split()
            words[2] = str(float(words[2])-1.0)
            row["path"] = " ".join(words)
            assert "ribbon endpoints" in check(moved, False)
            moved = copy.deepcopy(result)
            moved["candidates"][0]["scene"]["nodes"][0]["transform"] = "matrix(1 0 0 1 0 0)"
            assert "matrix" in check(moved, False)
        print("Rejected wrong crossing and band scores, a shifted SVG ribbon, and a conflicting transform.")


if __name__ == "__main__":
    main()
