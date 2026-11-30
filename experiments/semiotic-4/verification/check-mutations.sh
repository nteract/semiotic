#!/bin/sh
set -eu

base=$(cd "$(dirname "$0")" && pwd)
work=$1/mutations
mkdir "$work"
src="$base/../crates/retention/src/lib.rs"

native_witness() {
  "$PROOF_RUST/bin/rustc" --edition=2021 --crate-type=lib --crate-name semiotic_retention \
    "$1" -o "$work/libsemiotic_retention.rlib"
  "$PROOF_RUST/bin/rustc" --edition=2021 "$base/mutation-window.rs" \
    --extern "semiotic_retention=$work/libsemiotic_retention.rlib" -o "$work/window"
  "$work/window"
}

check_mutant() {
  name=$1
  substitution=$2
  expected=$3
  proof=$4
  theorem=$5
  shift 5
  crate="$work/$name"
  mkdir -p "$crate/src"
  sed "$substitution" "$src" > "$crate/src/lib.rs"
  if cmp -s "$src" "$crate/src/lib.rs"; then
    echo "Mutation did not match the source: $name" >&2
    exit 1
  fi
  actual=$(native_witness "$crate/src/lib.rs")
  printf 'Native %s mutant: %s\n' "$name" "$actual"
  test "$actual" = "$expected"
  for target in aarch64-apple-darwin wasm32-unknown-unknown; do
    model="$crate/$target"
    sh "$base/extract-model.sh" "$crate" "$model" "$target"
    (
      cd "$model"
      export LEAN_PATH=".:${LEAN_PATH:-}"
      lean -DwarningAsError=true -o SemioticRetention.olean SemioticRetention.lean
      for dependency in "$@"; do
        cp "$base/proofs/$dependency.lean" .
        lean -DwarningAsError=true -o "$dependency.olean" "$dependency.lean"
      done
      cp "$base/proofs/$proof.lean" .
      if lean -DwarningAsError=true -o "$proof.olean" "$proof.lean" > proof.log 2>&1; then
        echo "$proof accepted the $name mutant on $target" >&2
        exit 1
      fi
      # The proof must fail within the corresponding theorem and at a proof
      # goal. Missing names, syntax errors and source-extraction failures do
      # not count as a counterexample.
      python3 - "$proof" "$theorem" <<'PY'
from pathlib import Path
import re
import sys

module, theorem = sys.argv[1:]
lines = Path(f"{module}.lean").read_text().splitlines()
start = next(i for i, line in enumerate(lines, 1)
             if re.match(rf"^(?:private )?theorem {re.escape(theorem)}\b", line))
end = next((i for i, line in enumerate(lines[start:], start + 1)
            if re.match(r"^(?:private )?(?:theorem|def|end)\b", line)), len(lines) + 1)
errors = Path("proof.log").read_text()
for diagnostic in errors.splitlines():
    match = re.match(rf"^{module}\.lean:(\d+):\d+: error: (?:Tactic |unsolved goals)", diagnostic)
    if match and start <= int(match[1]) < end:
        print(diagnostic)
        break
else:
    sys.exit(f"Expected a proof failure in {theorem}.\n{errors}")
PY
      printf '%s extraction rejected the %s mutant at %s.\n' "$target" "$name" "$theorem"
    )
  done
}

clean=$(native_witness "$src")
printf 'Native unmodified kernel: %s\n' "$clean"
test "$clean" = 'ids=[7, 14, 3] selected=Some(7) revision=7 receipt=7'

check_mutant eviction 's/self\.ids\[dest + count\]/self.ids[dest + count % 2]/' \
  'ids=[11, 29, 7] selected=Some(7) revision=7 receipt=7' Eviction loop_suffix
check_mutant revision '/pub fn step(/,/fn evict_oldest(/s/self\.revision = next;/self.revision = expected_revision;/' \
  'ids=[7, 14, 3] selected=Some(7) revision=0 receipt=1' Selection Retention.select_spec Eviction Lifecycle
check_mutant selection 's/if self\.ids\[\.\.count\]\.contains(\&id)/if !self.ids[..count].contains(\&id)/' \
  'ids=[7, 14, 3] selected=None revision=7 receipt=7' Eviction Retention.evict_oldest_spec
