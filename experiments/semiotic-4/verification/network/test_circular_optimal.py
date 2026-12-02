#!/usr/bin/env python3
"""Replay circular side-routing receipts and require rejection of invalid claims."""
import argparse
import copy
import json
from pathlib import Path
import subprocess
import sys
import tempfile

sys.dont_write_bytecode = True
from check import HERE, sha
from check_circular_optimal import compile_models, replay


def many_returns(count):
    nodes = [dict(id=f"stage-{j}", layer=j) for j in range(6)]
    edges = []
    for i in range(count):
        a, b = sorted((i % 6, (3*i+2) % 6))
        edges.append(dict(id=f"return-{i}", source=nodes[b]["id"], target=nodes[a]["id"], value=1+i % 11))
    return dict(kind="circular-optimal", nodes=nodes, edges=edges)


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("binary", type=Path)
    cli.add_argument("--out", type=Path)
    args = cli.parse_args()
    binary = str(args.binary.resolve())
    fixture = json.loads((HERE.parent.parent/"fixtures/network/circular-optimal.json").read_text())
    bundle = []
    with tempfile.TemporaryDirectory(prefix="semiotic-joint-circular-") as tmp:
        work = Path(tmp)
        env = compile_models(work)
        def solve(req):
            raw = json.dumps(req, separators=(",", ":"))
            answer = subprocess.check_output([binary, "circular-optimal"], input=raw.encode()).decode()
            return raw, answer, json.loads(answer)
        def certify(name, req):
            raw, wire, actual = solve(req)
            receipt = replay(work, env, req, actual, sha(raw.encode()), sha(wire.encode()))
            bundle.append(dict(case=name, requestJson=raw, resultJson=wire, receipt=receipt))
            return actual
        def reject(req, altered):
            try:
                replay(work, env, req, altered, "", "")
            except ValueError as exc:
                assert "proof replay failed" in str(exc), exc
            else:
                raise AssertionError("accepted a forged global optimum")

        tight = certify("opposing-pins", fixture)
        assert tight["minimumPeak"] == tight["trackCap"] == 3 and tight["upperBound"] == 70
        relaxed = certify("one-extra-track", dict(fixture, extraTracks=1))
        assert relaxed["minimumPeak"] == 3 and relaxed["peakTracks"] == 4 and relaxed["upperBound"] == 62
        many = certify("40-unpinned-returns", many_returns(40))
        assert many["method"] == "balanced-interval-sweep" and many["work"]["flowSolves"] == 0

        # A valid three-track plan with the more expensive return on the bottom.
        # Its geometry, track packing and claimed objective all agree with each
        # other. Complementary prices still expose the cheaper legal assignment.
        wrong = copy.deepcopy(tight)
        forced = copy.deepcopy(fixture)
        forced["routing"]["sides"].update(rework="bottom", replace="top", repair="top")
        _, _, plan = solve(forced)
        for field in ("routing", "metrics", "peakTracks", "upperBound", "lowerBound"):
            wrong[field] = plan[field]
        assert wrong["peakTracks"] == 3 and wrong["upperBound"] > 70
        reject(fixture, wrong)
        # Remove the price at the second bottleneck. The one-column story
        # cannot justify the three-track minimum.
        wrong = copy.deepcopy(tight)
        wrong["evidence"]["peakPrices"]["bottom"] = [0]*3
        reject(fixture, wrong)

    if args.out:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(json.dumps(dict(format="semiotic-circular-receipts/1", cases=bundle), indent=2)+"\n")
    print("Lean and nanoda verified three joint routing results; Lean rejected two forged certificates.")


if __name__ == "__main__":
    main()
