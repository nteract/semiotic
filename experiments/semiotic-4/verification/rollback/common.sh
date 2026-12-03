# Shared by the rollback and observation gates. Call from a fresh extraction
# directory, with here pointing to the suite's specs and verification to its root.
translate_llbc() (
  llbc=$1 target=$2 model=$3
  python3 "$verification/check-llbc-target.py" "$llbc" "$target"
  "$PROOF_TOOLS/aeneas" -backend lean -warnings-as-errors -dest . "$llbc"
  if rg -n '^\s*(axiom|constant|opaque)\s|\b(sorry|admit)\b' "$model.lean"; then
    echo "Unexpected declaration or placeholder in $model.lean" >&2
    exit 1
  else
    test "$?" -eq 1
  fi
  lean -DwarningAsError=true -o "$model.olean" "$model.lean"
)

compile_axiom_policy() {
  cp "$verification/proofs/AxiomPolicy.lean" .
  lean -DwarningAsError=true -o AxiomPolicy.olean AxiomPolicy.lean
}

audit_roots() (
  spec=$1 audit=$2 count=$3
  cp "$here/$spec.lean" "$here/$audit.lean" .
  lean -DwarningAsError=true -o "$spec.olean" "$spec.lean"
  lean -DwarningAsError=true -o "$audit.olean" "$audit.lean" > "$audit.log"
  cat "$audit.log"
  roots=$(sed -n 's/^EXPORTED //p' "$audit.log")
  test "$(printf '%s\n' "$roots" | awk 'NF { n++ } END { print n+0 }')" -eq "$count"
  sh "$verification/recheck-export.sh" "$audit" $roots
)

export_modules() (
  if [ -z "${ROLLBACK_MODULES:-}" ]; then exit 0; fi
  dest="$ROLLBACK_MODULES/$1"
  shift
  mkdir -p "$dest"
  cp "$@" "$dest/"
)

require_mutation_failure() (
  spec=$1 claim=$2 witness=$3
  cp "$here/$spec.lean" .
  if lean -DwarningAsError=true "$spec.lean" > reject.log 2>&1; then
    echo "Proof accepted the mutated Rust: $witness" >&2
    exit 1
  fi
  # A failed import or an error in a different theorem is insufficient.
  python3 - "$spec" "$claim" "$witness" <<'PY'
from pathlib import Path
import re
import sys

module, claim, witness = sys.argv[1:]
lines = Path(module + ".lean").read_text().splitlines()
declaration = re.compile(r'^(?:private )?theorem ' + re.escape(claim) + r'(?:\s|$)')
first = next(i for i, line in enumerate(lines, 1) if declaration.match(line))
last = next((i for i, line in enumerate(lines[first:], first + 1)
             if re.match(r"(?:private )?(?:theorem|def|end) ", line)), len(lines) + 1)
log = Path("reject.log").read_text()
errors = re.findall(r"^" + re.escape(module) + r"\.lean:(\d+):\d+: error:", log, re.M)
if not any(first <= int(line) < last for line in errors):
    raise SystemExit("Expected " + claim + " to reject " + witness + "\n" + log)
print("The extracted " + witness + " mutation failed " + claim)
PY
)
