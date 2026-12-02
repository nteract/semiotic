"""Prove signed carry and bar endpoints, then check exact native fixtures and a binary64 rounding witness."""
import argparse
from copy import deepcopy
from fractions import Fraction
import json
import os
from pathlib import Path
import shutil
import sys
import tempfile

sys.dont_write_bytecode = True
from check import HERE, VERIFY, option, packed, require, run, sequence, sha, source_id

ROOTS = ["RollingWindow.Waterfall." + name for name in
         ("expired_append", "ordered_step", "ordered_history", "carry_offset", "visible_bars", "push_bars_are_static")]


def trace_request(cap, start, data, batches):
    return {"initial": {"chart": "waterfall", "plot": {"width": 320, "height": 160},
                        "capacity": cap, "initialValue": start, "gap": 0, "data": data},
            "pushes": batches}


def rows(start, *changes):
    return [{"id": f"event-{i}", "time": i, "value": v} for i, v in enumerate(changes, start)]


def integer(x):
    f = Fraction(x)
    require(f.denominator == 1, "expected integral source or baseline")
    return f"({f.numerator} : Int)"


def row_pairs(items):
    return sequence(f"({source_id(r['id'])},{option(r['value'], integer)})" for r in items)


def native(native_bin, request):
    buf = run([str(native_bin)], input=packed(request))
    scenes = json.loads(buf)
    require(len(scenes) == 1 + len(request["pushes"]), "wrong number of native scenes")
    return buf, scenes


def inputs(request):
    history = list(request["initial"]["data"])
    yield list(history)
    for batch in request["pushes"]:
        history.extend(batch if isinstance(batch, list) else [batch])
        yield list(history)


def compile_proof(work, env, code, roots):
    source = "\n".join(code + ["end Certificate",
        "run_cmd auditGuarantees [" + ", ".join("``"+r for r in roots)+"]"]) + "\n"
    (work/"Certificate.lean").write_text(source)
    run(["lean", "-DwarningAsError=true", "-o", "Certificate.olean", "Certificate.lean"], cwd=work, env=env)
    run(["sh", str(VERIFY/"recheck-export.sh"), "Certificate", *roots], cwd=work, env=env)
    return {"status": "lean-verified", "roots": roots, "certificateSha256": sha(source.encode())}


def certificate(work, env, request, scenes, precision=False):
    code = ["import Waterfall", "import AxiomPolicy", "open RollingWindow RollingWindow.Waterfall",
            "namespace Certificate", "set_option maxRecDepth 100000"]
    roots = list(ROOTS)
    config = request["initial"]
    cap, start = config["capacity"], integer(config["initialValue"])
    for i, (history, scene) in enumerate(zip(inputs(request), scenes)):
        require(scene["chart"] == "waterfall" and scene["capacity"] == cap and scene["revision"] == i+1,
                "unexpected waterfall revision or configuration")
        marks = scene["marks"]
        require(all(m["type"] == "rect" for m in marks), "wrong waterfall mark type")
        code += [f"namespace S{i}", f"def history : List (Nat × Option Int) := {row_pairs(history)}",
                 f"def rows : List (Nat × Option Int) := {row_pairs(scene['rows'])}",
                 "def changes := history.map Prod.snd",
                 f"def start := {start} + (expired {cap} changes).foldl addValue 0",
                 f"def nativeBaseline := {integer(scene['baseline'])}",
                 "def marks : List (Int × Int) := " +
                 sequence(f"({integer(m['baseline'])},{integer(m['cumEnd'])})" for m in marks)]
        facts = [f"rows = window {cap} history",
                 "(rows.filterMap (fun r => r.2.map (fun v => (r.1,v)))) = " +
                 sequence(f"({source_id(m['id'])},{integer(m['delta'])})" for m in marks)]
        if precision:
            # 2^53 + 1 cannot be represented. On the second frame the discrepancy
            # moves into the carried baseline after that gain has left the window.
            facts += [f"nativeBaseline = {integer(2**53)}",
                      "nativeBaseline = start" if i == 0 else "nativeBaseline + 1 = start",
                      "marks ≠ bars start (rows.map Prod.snd)"]
        else:
            facts += ["start = nativeBaseline", "bars start (rows.map Prod.snd) = marks",
                      f"(bars {start} changes).drop (bars {start} (expired {cap} changes)).length = marks"]
        code += ["theorem observed : " + " ∧\n    ".join(facts) + " := by decide +kernel", f"end S{i}"]
        roots.append(f"Certificate.S{i}.observed")
    return compile_proof(work, env, code, roots)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("native", type=Path)
    parser.add_argument("--out", type=Path)
    args = parser.parse_args()
    binary = args.native.resolve()
    env = {**os.environ, "LEAN_PATH": ".:" + os.environ.get("LEAN_PATH", "")}
    examples = [
        ("signed-arrivals", trace_request(3, -7, rows(0, 4, None, -6, 3),
            [rows(4, 0)[0], [], rows(5, 5, -8, None, 15, -3), rows(10, -19, 4), rows(12, None)])),
        ("empty-then-negative", trace_request(1, 9, [],
            [rows(0, None)[0], rows(1, -12, 1, None), rows(4, 0)[0], rows(5, 3)[0]])),
        ("precision-boundary", trace_request(1, 2**53, rows(0, 1), [rows(1, -1)[0]]))
    ]
    models = [HERE/"RollingWindow.lean", HERE/"Waterfall.lean"]
    results = []
    with tempfile.TemporaryDirectory(prefix="semiotic4-waterfall-") as tmp:
        work = Path(tmp)
        require("version 4.36.0" in run(["lean", "--version"]).decode(), "expected pinned Lean 4.36.0")
        for path in [*models, VERIFY/"proofs/AxiomPolicy.lean"]:
            shutil.copyfile(path, work/path.name)
            run(["lean", "-DwarningAsError=true", "-o", path.stem+".olean", path.name], cwd=work, env=env)
        for name, request in examples:
            buf, scenes = native(binary, request)
            for history, scene in zip(inputs(request), scenes):
                full = {**request["initial"], "data": history}
                _, (static,) = native(binary, {"initial": full, "pushes": []})
                require({**scene, "revision": static["revision"]} == static, "push disagrees with full native input")
            proof = certificate(work, env, request, scenes, precision=(name == "precision-boundary"))
            results.append({"case": name, "requestJson": packed(request).decode(), "traceJson": buf.decode(),
                            "receipt": {**proof, "requestSha256": sha(packed(request)), "traceSha256": sha(buf)}})
        request = examples[0][1]
        _, scenes = native(binary, request)
        for field in ("baseline", "cumEnd"):
            forged = deepcopy(scenes)
            if field == "baseline":
                forged[1]["baseline"] += 1
            else:
                forged[1]["marks"][-1]["cumEnd"] -= 1
            try:
                certificate(work, env, request, forged)
            except RuntimeError as error:
                require("Certificate.lean" in str(error) and "decide" in str(error), "mutation failed outside the kernel")
            else:
                raise ValueError(f"forged {field} passed")
    if args.out:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(json.dumps({"format":"semiotic4-waterfall-certificates/1",
            "modelSha256":{p.name:sha(p.read_bytes()) for p in models}, "bridgeSha256":sha(Path(__file__).read_bytes()),
            "cases":results, "refuted":["baseline","cumEnd"]}, indent=2)+"\n")
    exact = sum(len(req["pushes"]) + 1 for name, req in examples if name != "precision-boundary")
    witness = len(examples[-1][1]["pushes"]) + 1
    print(f"Lean and nanoda checked {exact} exact native waterfall scenes and {witness} rounding-witness scenes; Lean rejected two forgeries.")


if __name__ == "__main__":
    main()
