"""Require each one-site perturbation of a Lean implementation to fail its named theorem."""

import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile

source = Path(sys.argv[1]).resolve()
clean = Path(sys.argv[2]).resolve()
env = {**os.environ, "LEAN_PATH": os.pathsep.join([str(clean), os.environ.get("LEAN_PATH", "")])}
cases = json.load(sys.stdin)
declaration = re.compile(r'^(?:@\[.*?\]\s+)?(?:private\s+)?(?:theorem|def|end)\b')
for defect, module, theorem, old, new in cases:
    original = (source / (module + ".lean")).read_text()
    if original.count(old) != 1:
        raise SystemExit(f"Expected one source site for {defect}")
    lines = original.replace(old, new).splitlines()
    first_proof = next(i for i, line in enumerate(lines) if re.match(
        r'^(?:@\[.*?\]\s+)?(?:private\s+)?theorem\b', line))
    first = next(i for i, line in enumerate(lines) if re.match(
        r'^(?:@\[.*?\]\s+)?theorem ' + re.escape(theorem) + r'\b', line))
    last = next((i for i in range(first + 1, len(lines)) if declaration.match(lines[i])), len(lines))
    with tempfile.TemporaryDirectory(prefix="semiotic-theorem-mutation-") as tmp:
        file = module + ".lean"
        (Path(tmp) / file).write_text("\n".join(lines) + "\n")
        result = subprocess.run(["lean", "-DwarningAsError=true", file], cwd=tmp, env=env,
                                stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    positions = [int(line) for line in re.findall(
        r"^" + re.escape(file) + r":(\d+):\d+: error:", result.stdout, re.M)]
    if any(line <= first_proof for line in positions):
        raise SystemExit(f"Invalid mutated implementation for {defect}\n{result.stdout}")
    if not result.returncode or not any(first < line <= last for line in positions):
        raise SystemExit(f"Expected {theorem} to reject {defect}\n{result.stdout}")
    print(f"Rejected {defect} in {theorem}")
