#!/bin/sh
set -eu

case "$#:${1:-}" in
  0:|1:--mutation) ;;
  *) echo 'Usage: sh verification/check-projection.sh [--mutation]' >&2; exit 2 ;;
esac
base=$(cd "$(dirname "$0")" && pwd)
. "$base/proof-toolchain.sh"
work=$(mktemp -d "${TMPDIR:-/tmp}/semiotic4-projection.XXXXXXXX")
trap 'rm -rf "$work"' EXIT
target=aarch64-apple-darwin
export LEAN_PATH=".:${LEAN_PATH:-}"

extract() (
  cd "$1"
  mkdir "$2"
  "$PROOF_TOOLS/charon" rustc --preset=aeneas --sysroot default \
    --start-from 'crate::project_snapshot' --dest-file "$2/projection.llbc" -- \
    --target "$target" --edition=2021 --crate-type=lib --crate-name semiotic_projection projection.rs
  python3 "$base/check-llbc-target.py" "$2/projection.llbc" "$target"
  "$PROOF_TOOLS/aeneas" -backend lean -warnings-as-errors -dest "$2" "$2/projection.llbc"
  if rg -n '^\s*(axiom|constant|opaque)\s|\b(sorry|admit)\b' "$2/Projection.lean"; then exit 1; fi
)
compile() { lean -DwarningAsError=true -o "$1.olean" "$1.lean"; }

src="$base/../crates/scatter/src"
extract "$src" "$work/clean"
cd "$work/clean"
diff -u "$base/generated/$target/Projection.lean" Projection.lean
shasum -a 256 "$src/projection.rs" projection.llbc Projection.lean
cp "$base/proofs/Snapshot.lean" "$base/proofs/AxiomPolicy.lean" "$base/proofs/ProjectionAudit.lean" .
compile Projection
compile Snapshot
compile AxiomPolicy
compile ProjectionAudit > audit.log
cat audit.log
declarations=$(sed -n 's/^EXPORTED //p' audit.log)
test -n "$declarations"
sh "$base/recheck-export.sh" ProjectionAudit $declarations

if [ "${1:-}" = --mutation ]; then
  mkdir "$work/mutant-src"
  sed -e 's/x_domain: scene.x_domain,/x_domain: scene.y_domain,/' \
      -e 's/y_domain: scene.y_domain,/y_domain: scene.x_domain,/' "$src/projection.rs" > "$work/mutant-src/projection.rs"
  if cmp -s "$src/projection.rs" "$work/mutant-src/projection.rs"; then exit 1; fi
  extract "$work/mutant-src" "$work/mutant"
  cd "$work/mutant"
  compile Projection
  cp "$base/proofs/Snapshot.lean" .
  if compile Snapshot > mutation.log 2>&1; then
    echo 'The projection proof accepted the substituted domain.' >&2
    exit 1
  fi
  grep -E '^Snapshot\.lean:[0-9]+:[0-9]+: error: (Type mismatch|Application type mismatch|Tactic)' mutation.log
  echo 'The re-extracted axis substitution failed the observation-preservation theorem.'
fi
