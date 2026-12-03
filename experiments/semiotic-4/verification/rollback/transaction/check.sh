#!/bin/sh
set -eu
case "$#:${1:-}" in 0:|1:--mutation) ;; *) echo 'Usage: check.sh [--mutation]' >&2; exit 2 ;; esac
here=$(cd "$(dirname "$0")" && pwd)
verification=$(cd "$here/../.." && pwd)
. "$verification/proof-toolchain.sh"
. "$verification/rollback/common.sh"
work=$(mktemp -d "${TMPDIR:-/tmp}/semiotic4-stream-transaction.XXXXXXXX")
trap 'rm -rf "$work"' EXIT
export LEAN_PATH=".:${LEAN_PATH:-}"
src="$verification/../crates/static/src"

sources() {
  mkdir "$1"
  cp "$src/transaction.rs" "$src/line_stream/journal_core.rs" "$src/line_stream/stream_state.rs" "$1"
  printf 'mod journal_core;\nmod stream_state;\n' > "$1/fields.rs"
}

# Compile each real Rust entry point, with dependencies taken from the same source tree.
extract() (
  cd "$1"
  target=$2 module=$3
  case "$module" in
    Transaction) crate=transaction; set -- --start-from 'crate::transact' ;;
    Fields) crate=fields; set -- --start-from 'crate::stream_state::_::checkpoint' --start-from 'crate::stream_state::_::restore' ;;
  esac
  "$PROOF_TOOLS/charon" rustc --preset=aeneas --sysroot default "$@" --dest-file "$crate.llbc" -- \
    --target "$target" --edition=2021 --crate-type=lib --crate-name "$crate" -A dead_code "$crate.rs"
  translate_llbc "$crate.llbc" "$target" "$module"
)

for target in aarch64-apple-darwin wasm32-unknown-unknown; do
  out="$work/$target"
  sources "$out"
  extract "$out" "$target" Transaction
  extract "$out" "$target" Fields
  (
    cd "$out"
    compile_axiom_policy
    audit_roots TransactionSpec TransactionAudit 6
    audit_roots FieldSpec FieldsAudit 3
    export_modules "$target" Transaction.olean* Transaction.ir* TransactionSpec.olean \
      Fields.olean* Fields.ir* FieldSpec.olean
  )
done

if [ "${1:-}" = --mutation ]; then
  for witness in omit-rollback omit-held-ids; do
    out="$work/$witness"
    sources "$out"
    case "$witness" in
      omit-rollback)
        original="$src/transaction.rs"; name=transaction.rs; module=Transaction; spec=TransactionSpec; claim=staging_failure
        sed '/state.restore(journal);/d' "$original" > "$out/$name" ;;
      omit-held-ids)
        original="$src/line_stream/stream_state.rs"; name=stream_state.rs; module=Fields; spec=FieldSpec; claim=restore_fields
        sed '/self.held_ids.rewind(undo.held_ids);/d' "$original" > "$out/$name" ;;
    esac
    if cmp -s "$original" "$out/$name"; then echo "Missing mutation: $witness" >&2; exit 1; fi
    extract "$out" wasm32-unknown-unknown "$module"
    (
      cd "$out"
      require_mutation_failure "$spec" "$claim" "$witness"
    )
  done
fi
