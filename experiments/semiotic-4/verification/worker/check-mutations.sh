#!/usr/bin/env bash
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
clean=$(cd "${1:?Pass the clean Lean build directory}" && pwd)
test -f "$clean/Policy.olean" && test -f "$clean/Registry.olean"
export LEAN_PATH="$clean:${LEAN_PATH:-}"

python3 - "$here" <<'PY'
from pathlib import Path
import re
import subprocess
import sys
import tempfile

source = Path(sys.argv[1])
cases = [
    ("overfilled command or waiter registry", "Policy", "admission_accept_iff",
     ".check .full .full (.result .accept)", ".check .full .accept (.result .accept)"),
    ("duplicate or unknown settlement", "Policy", "consume_iff",
     ".check .pending true (.result false)", ".check .pending true (.result true)"),
    ("stale failure wins over a recovered presentation", "Policy", "presentation_recovery",
     ".check .presented presented (.check .failed failed fallback)",
     ".check .failed failed (.check .presented presented fallback)"),
    ("teardown skips its first pending ticket", "Registry", "stop_drains",
     "completed := s.completed ++ s.pending.map (fun t => (t, .reject))",
     "completed := s.completed ++ (s.pending.drop 1).map (fun t => (t, .reject))"),
    ("a command posts before it reserves its queue slot", "Dispatch", "reserve_before_clone",
     "def postOrder : List Op := [.reserve, .transmit]",
     "def postOrder : List Op := [.transmit, .reserve]"),
]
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
    with tempfile.TemporaryDirectory(prefix="semiotic-worker-mutation-") as tmp:
        file = module + ".lean"
        (Path(tmp) / file).write_text("\n".join(lines) + "\n")
        result = subprocess.run(["lean", "-DwarningAsError=true", file], cwd=tmp,
                                stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    positions = [int(line) for line in re.findall(
        r"^" + re.escape(file) + r":(\d+):\d+: error:", result.stdout, re.M)]
    if any(line <= first_proof for line in positions):
        raise SystemExit(f"Invalid mutated implementation for {defect}\n{result.stdout}")
    if not result.returncode or not any(first < line <= last for line in positions):
        raise SystemExit(f"Expected {theorem} to reject {defect}\n{result.stdout}")
    print(f"Rejected {defect} in {theorem}")
PY
