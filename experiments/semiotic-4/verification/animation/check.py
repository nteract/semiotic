"""Bind the actual Rust motion CLI to exact binary64-representable replay cases."""
import argparse
import copy
from fractions import Fraction
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

HERE = Path(__file__).resolve().parent
VERIFY = HERE.parent
ROOTS = ["Motion." + name for name in (
    "progress_bounded", "progress_monotone", "continuous_retarget", "complete",
    "idle_iff", "earliest_spec", "longest_safe_sleep", "settled_idle")]


def run(command, **kwargs):
    proc = subprocess.run(command, capture_output=True, **kwargs)
    if proc.returncode:
        raise RuntimeError((proc.stdout + proc.stderr).decode())
    return proc.stdout


def wire(value):
    return json.dumps(value, allow_nan=False, separators=(",", ":")).encode()


def digest(data):
    return hashlib.sha256(data).hexdigest()


def request(easing):
    def marks(x): return [{"id": "probe", "x": x, "y": 0}]
    return [
        {"op": "open", "animation": {"transition": {"durationMs": 8, "delayMs": 2, "enter": "none", "easing": easing},
                                       "stale": {"afterMs": 12}}, "now": 0, "marks": marks(0)},
        {"op": "commit", "now": 4, "marks": marks(16)},
        {"op": "sample", "now": 6},
        {"op": "sample", "now": 8},
        {"op": "commit", "now": 8, "marks": marks(-8)},
        {"op": "sample", "now": 9},
        {"op": "sample", "now": 12},
        {"op": "sample", "now": 18},
        {"op": "sample", "now": 20},
        {"op": "sample", "now": 100},
    ]


def rational(value):
    number = Fraction(value)  # Reconstruct the binary64 read by the browser/native bridge.
    return f"(({number.numerator} : Rat) / {number.denominator})"


def certificate(work, env, cases):
    code = ["import Motion", "import AxiomPolicy", "open Motion", "namespace Certificate"]
    roots = list(ROOTS)
    for easing, commands, frames in cases:
        if len(commands) != len(frames):
            raise ValueError("trace length mismatch")
        start, duration, source = 0, 0, 0
        origin, target = "0", "0"
        fn = f"(interpolate .{easing})"
        for i, (cmd, frame) in enumerate(zip(commands, frames)):
            now = cmd["now"]
            if cmd["op"] == "commit":
                origin = f"(sample {fn} {start} {duration} {now} {origin} {target})"
                start, duration, source = now + 2, 8, now
                target = rational(cmd["marks"][0]["x"])
            overrides = frame["marks"]
            if len(overrides) > 1 or (overrides and (overrides[0]["id"] != "probe" or overrides[0]["exiting"])):
                raise ValueError("unexpected animation mark identity")
            # Sparse presentation uses the current base geometry for an absent override.
            position = rational(overrides[0]["x"]) if overrides else target
            position_spec = f"sample {fn} {start} {duration} {now} {origin} {target}"
            delay = frame["nextMs"]
            if delay is not None and (float(delay).is_integer() is False or delay < 0):
                raise ValueError("expected a nonnegative integral deadline")
            delay_out = "none" if delay is None else f"(some {int(delay)})"
            extra = f"(if {now} < {source + 12} then [{source+12} - {now}] else [])"
            schedule = f"earliest (tweenDeadlines {start} {duration} {now} ++ {extra})"
            name = f"{easing}{i}"
            code.append(f"theorem {name} : ({position_spec} = {position}) ∧ ({schedule} = {delay_out}) := by decide +kernel")
            roots.append("Certificate." + name)
    code += ["end Certificate", "run_cmd auditGuarantees [" + ", ".join("``"+name for name in roots) + "]"]
    proof = "\n".join(code) + "\n"
    (work / "Certificate.lean").write_text(proof)
    run(["lean", "-DwarningAsError=true", "-o", "Certificate.olean", "Certificate.lean"], cwd=work, env=env)
    run(["sh", str(VERIFY / "recheck-export.sh"), "Certificate", *roots], cwd=work, env=env)
    return {"roots": roots, "certificateSha256": digest(proof.encode())}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("native", type=Path)
    parser.add_argument("--wasm", type=Path, help="also compare every native observation with the WebAssembly export")
    parser.add_argument("--out", type=Path)
    args = parser.parse_args()
    binary = args.native.resolve()
    cases = []
    for easing in ["linear", "easeOut", "easeInOut"]:
        commands = request(easing)
        frames = json.loads(run([str(binary)], input=wire(commands)))
        if args.wasm:
            wasm_frames = json.loads(run(["node", str(HERE / "wasm-trace.mjs"), str(args.wasm.resolve())], input=wire(commands)))
            if wasm_frames != frames:
                raise ValueError(f"{easing} native/WASM frame mismatch")
        cases.append((easing, commands, frames))
    with tempfile.TemporaryDirectory(prefix="semiotic4-motion-proof-") as temp:
        work = Path(temp)
        env = {**os.environ, "LEAN_PATH": ".:" + os.environ.get("LEAN_PATH", "")}
        for file in [HERE / "Motion.lean", VERIFY / "proofs/AxiomPolicy.lean"]:
            shutil.copyfile(file, work / file.name)
            run(["lean", "-DwarningAsError=true", "-o", file.stem + ".olean", file.name], cwd=work, env=env)
        checked = certificate(work, env, cases)
        for field in ("position", "deadline"):
            forged = copy.deepcopy(cases)
            # First later target is half-way through the interrupted first track.
            f = forged[0][2][4]
            if field == "position": f["marks"][0]["x"] += 1
            else: f["nextMs"] += 1
            try:
                certificate(work, env, forged)
            except RuntimeError as failure:
                if "Certificate.lean" not in str(failure) or "decide" not in str(failure):
                    raise
            else:
                raise ValueError(f"forged {field} accepted")
    if args.out:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(json.dumps({
            "format": "semiotic4-motion-certificates/1", "modelSha256": digest((HERE / "Motion.lean").read_bytes()),
            "bridgeSha256": digest(Path(__file__).read_bytes()), "checked": checked,
            "nativeSha256": digest(binary.read_bytes()),
            "wasmSha256": digest(args.wasm.read_bytes()) if args.wasm else None,
            "cases": [{"easing": e, "commands": commands, "frames": frames,
                       "traceSha256": digest(wire(frames))} for e, commands, frames in cases],
            "refuted": ["position", "deadline"],
        }, indent=2) + "\n")
    targets = "native/WASM" if args.wasm else "native"
    print(f"Lean and nanoda verified 8 general animation theorems and 30 {targets} frames. Lean rejected 2 forgeries.")


if __name__ == "__main__":
    main()
