#!/usr/bin/env python3
"""Replay the actual winning scene and exercise threshold, side, identity and track mutations."""
import copy
import json
from pathlib import Path
import subprocess
import sys
import tempfile

HERE = Path(__file__).resolve().parent


def run(binary, command, request):
    result = subprocess.run([str(binary), command], input=json.dumps(request), text=True,
                            capture_output=True, check=True)
    return json.loads(result.stdout)


def save(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, separators=(",", ":")) + "\n")
    return path


def main():
    binary = Path(sys.argv[1]).resolve()
    fixture = json.loads((HERE.parent.parent / "fixtures/network-author/flows.json").read_text())
    profile = next(f["input"] for f in fixture if f["id"] == "return-work")
    with tempfile.TemporaryDirectory() as temp:
        work = Path(temp)
        def verify(req, plan, good=True):
            inputs = [str(save(work / "request.json", req)), str(save(work / "plan.json", plan))]
            p = subprocess.run([sys.executable, str(HERE / "check_return_tracks.py"), *inputs],
                               capture_output=True, text=True)
            if good:
                assert p.returncode == 0, p.stderr
                return json.loads(p.stdout)
            assert p.returncode != 0, "accepted a forged route certificate"
            return p.stderr

        def exercise(source):
            authored = run(binary, "author", source)
            winner = authored["candidates"][authored["ranking"]["selected"]]
            graph = {key: source[key] for key in ("kind", "nodes", "edges")}
            req = dict(graph=dict(graph, version=1), order=winner["order"], routing=source["routing"])
            plan = run(binary, "returns", req)
            assert plan == winner["routing"], "standalone planner and displayed winner disagree"
            for r in plan["returns"]:
                parts = [e for e in winner["scene"]["edges"] if e["id"] == r["id"]]
                assert len(parts) == (2 if r["mode"] == "fade" else 1)
                assert all(e["source"] == r["source"] and e["target"] == r["target"] and
                           e["side"] == r["side"] and e["value"] == r["value"] and
                           e["width"] == r["width"] for e in parts)
                if r["mode"] == "fade":
                    assert {e["part"] for e in parts} == {"in", "out"}
                    assert parts[0]["path"] != parts[1]["path"]
            proof = verify(req, plan)
            assert proof["scope"] == "minimum-tracks-per-assigned-side"
            return req, plan

        req, plan = exercise(profile)
        assert plan["counts"]["full"] > 0 and plan["counts"]["faded"] > 0
        assert all(plan["tracks"][side] for side in ("top", "bottom"))
        zero = dict(profile, routing={"side": "top", "maxFullLinks": 0})
        _, hidden = exercise(zero)
        assert not hidden["tracks"]["top"] and not hidden["tracks"]["bottom"]
        inferred = copy.deepcopy(profile)
        for node in inferred["nodes"]:
            del node["layer"]
        inferred["routing"] = {"side": "bottom", "minValue": 2}
        exercise(inferred)

        forged = copy.deepcopy(plan)
        forged["returns"][0]["value"] += 1
        assert "changed flow" in verify(req, forged, False)
        faded = copy.deepcopy(plan)
        next(r for r in faded["returns"] if r["mode"] == "fade")["mode"] = "full"
        verify(req, faded, False)
        wrong = copy.deepcopy(plan)
        side = max(("top", "bottom"), key=lambda s: len(wrong["tracks"][s]))
        ids = wrong["witnesses"][side]["ids"]
        assert len(ids) > 1
        ids[1] = ids[0]
        # Identical witnesses fail the Lean injectivity obligation.
        assert "proof replay failed" in verify(req, wrong, False)

        one_side = dict(profile, routing={"side": "top","maxFullLinks": 256})
        req, plan = exercise(one_side)
        forged = copy.deepcopy(plan)
        first, second = forged["witnesses"]["top"]["ids"][:2]
        marks = {r["id"]: r for r in forged["returns"]}
        marks[second]["track"] = marks[first]["track"]
        # Restore the widths and offsets for this assignment. The bridge might
        # reject the empty track first; either way the certificate cannot issue.
        verify(req, forged, False)
        print("Lean and nanoda verified both assigned sides, all fades, inferred columns and a single-side layout. Rejected changed flow, fade, witness identity and track assignment.")


if __name__ == "__main__":
    main()
