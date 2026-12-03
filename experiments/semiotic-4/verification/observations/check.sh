#!/usr/bin/env bash
set -euo pipefail
case "$#:${1:-}" in 0:|1:--mutation) ;; *) echo 'Usage: bash verification/observations/check.sh [--mutation]' >&2; exit 2 ;; esac
here=$(cd "$(dirname "$0")" && pwd)
verification=$(dirname "$here")
. "$verification/proof-toolchain.sh"
. "$verification/rollback/common.sh"
work=$(mktemp -d "${TMPDIR:-/tmp}/semiotic4-observations.XXXXXXXX")
trap 'rm -rf "$work"' EXIT
export LEAN_PATH=".:${LEAN_PATH:-}"
src="$verification/../crates/scatter/src"

sources() {
  mkdir "$1"
  cp "$src/observation.rs" "$src/observation_domain.rs" "$src/projection.rs" "$1/"
  printf 'mod observation;\nmod observation_domain;\nmod projection;\n' > "$1/observations.rs"
}

extract() {
  local target=$1
  "$PROOF_TOOLS/charon" rustc --preset=aeneas --sysroot default \
    --start-from 'crate::observation::project_rows' --start-from 'crate::observation_domain::scan' \
    --start-from 'crate::projection::project_snapshot' --dest-file observations.llbc -- \
    --target "$target" --edition=2021 --crate-type=lib --crate-name observations -A dead_code observations.rs
  translate_llbc observations.llbc "$target" Observations
}

prerequisite() {
  cp "$here/$1.lean" .
  lean -DwarningAsError=true -o "$1.olean" "$1.lean"
}

verify() (
  sources "$work/$1"
  cd "$work/$1"
  extract "$1"
  compile_axiom_policy
  prerequisite Partition
  prerequisite Accounting
  prerequisite Domain
  audit_roots ObservationContract ObservationAudit 10
  echo "Verified scatter observation contracts on $1."
)

# Re-extract a change to a single piece of shipping Rust. Matching exactly once
# keeps the witness tied to the current expression when that code is edited.
substitute() {
  python3 - "$@" <<'PY'
import sys
from pathlib import Path
path, old, new = sys.argv[1:]
file = Path(path)
source = file.read_text()
if source.count(old) != 1:
    raise SystemExit(f"Expected one occurrence of {old!r} in {path}")
file.write_text(source.replace(old, new))
PY
}

mutations() (
  for witness in wrong-mark-id wrong-missing-axis wrong-domain-axis dropped-table; do
    sources "$work/$witness"
    cd "$work/$witness"
    case "$witness" in
      wrong-mark-id)
        substitute observation.rs 'marks.push((row.id, px, py))' 'marks.push((0, px, py))'
        spec=Partition claim=scan ;;
      wrong-missing-axis)
        substitute observation.rs 'fields.push("x")' 'fields.push("y")'
        spec=Partition claim=missing_exact ;;
      wrong-domain-axis)
        substitute observation_domain.rs '([x, x], [y, y])' '([x, x], [x, x])'
        spec=Domain claim=scan_loop_exact ;;
      dropped-table)
        substitute projection.rs 'table: scene.rows' 'table: Vec::new()'
        spec=ObservationContract claim=snapshot_exact ;;
    esac
    extract wasm32-unknown-unknown
    if [ "$spec" = ObservationContract ]; then prerequisite Partition; prerequisite Domain; fi
    require_mutation_failure "$spec" "$claim" "$witness"
  done
)

# The two target audits and temporary mutants share only the pinned toolchain.
jobs=(aarch64-apple-darwin wasm32-unknown-unknown)
pids=()
for target in "${jobs[@]}"; do
  verify "$target" > "$work/$target.log" 2>&1 &
  pids+=("$!")
done
if [ "${1:-}" = --mutation ]; then
  mutations > "$work/mutations.log" 2>&1 &
  pids+=("$!")
  jobs+=(mutations)
fi
status=0
for i in "${!pids[@]}"; do
  if ! wait "${pids[$i]}"; then status=1; fi
  cat "$work/${jobs[$i]}.log"
done
exit "$status"
