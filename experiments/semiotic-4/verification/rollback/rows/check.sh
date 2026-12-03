#!/bin/sh
set -eu
case "$#:${1:-}" in 0:|1:--mutation) ;; *) echo 'Usage: check.sh [--mutation]' >&2; exit 2 ;; esac
here=$(cd "$(dirname "$0")" && pwd)
verification=$(cd "$here/../.." && pwd)
. "$verification/proof-toolchain.sh"
. "$verification/rollback/common.sh"
work=$(mktemp -d "${TMPDIR:-/tmp}/semiotic4-row-rollback.XXXXXXXX")
trap 'rm -rf "$work"' EXIT
export LEAN_PATH=".:${LEAN_PATH:-}"
src="$verification/../crates/static/src/row_window.rs"

extract() (
  out=$1 target=$2 source=$3
  mkdir "$out"
  cd "$out"
  "$PROOF_TOOLS/charon" rustc --preset=aeneas --sysroot default \
    --start-from 'crate::append' --start-from 'crate::restore' --dest-file row_window.llbc -- \
    --target "$target" --edition=2021 --crate-type=lib --crate-name row_window -A dead_code "$source"
  translate_llbc row_window.llbc "$target" RowWindow
)

for target in aarch64-apple-darwin wasm32-unknown-unknown; do
  out="$work/$target"
  extract "$out" "$target" "$src"
  (
    cd "$out"
    compile_axiom_policy
    audit_roots RowWindowSpec RowWindowAudit 7
    case "$target" in
      aarch64-apple-darwin)
        rustc -A dead_code --edition=2021 --target "$target" -O "$here/bulk_probe.rs" -o bulk_probe
        ./bulk_probe ;;
      wasm32-unknown-unknown)
        rustc -A dead_code --edition=2021 --target "$target" -O --crate-type=cdylib "$here/bulk_probe.rs" -o bulk_probe.wasm
        node --input-type=module -e '
          import { readFileSync } from "node:fs"
          import assert from "node:assert/strict"
          const { instance } = await WebAssembly.instantiate(readFileSync("bulk_probe.wasm"))
          assert.equal(instance.exports.check_row_edits(), 1296)
        ' ;;
    esac
    echo "Ran 1,296 standard Vec edit combinations on $target."
    export_modules "$target" RowWindow.olean* RowWindow.ir* RowWindowSpec.olean
  )
done

if [ "${1:-}" = --mutation ]; then
  # Keeping zero rows discards the retained suffix on a rollback.
  sed 's/E::truncate(rows, survivors);/E::truncate(rows, 0);/' "$src" > "$work/mutated.rs"
  if cmp -s "$src" "$work/mutated.rs"; then echo 'Missing wrong-survivor mutation' >&2; exit 1; fi
  extract "$work/mutant" wasm32-unknown-unknown "$work/mutated.rs"
  cd "$work/mutant"
  require_mutation_failure RowWindowSpec restore_contract wrong-survivor
fi
