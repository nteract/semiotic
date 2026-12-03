#!/bin/sh
# Extract the module that LineStream uses for every map edit and its entire rewind loop.
set -eu
case "$#:${1:-}" in 0:|1:--mutation) ;; *) echo 'Usage: sh check.sh [--mutation]' >&2; exit 2 ;; esac
here=$(cd "$(dirname "$0")" && pwd)
verification=$(cd "$here/../.." && pwd)
. "$verification/proof-toolchain.sh"
. "$verification/rollback/common.sh"
src="$verification/../crates/static/src/line_stream/journal_core.rs"
work=$(mktemp -d "${TMPDIR:-/tmp}/semiotic4-stream-journal.XXXXXXXX")
trap 'rm -rf "$work"' EXIT
export LEAN_PATH=".:${LEAN_PATH:-}"

extract() (
  cd "$1"
  printf 'mod journal_core;\n' > line_journal.rs
  "$PROOF_TOOLS/charon" rustc --preset=aeneas --sysroot default \
    --start-from 'crate::journal_core::*' --dest-file line_journal.llbc -- \
    --target "$2" --edition=2021 --crate-type=lib --crate-name line_journal line_journal.rs
  translate_llbc line_journal.llbc "$2" LineJournal
)

for target in aarch64-apple-darwin wasm32-unknown-unknown; do
  mkdir "$work/$target"
  cp "$src" "$work/$target/journal_core.rs"
  extract "$work/$target" "$target"
  (
    cd "$work/$target"
    compile_axiom_policy
    audit_roots JournalSpec Audit 6
    export_modules "$target" LineJournal.olean* LineJournal.ir* JournalSpec.olean
  )
done

if [ "${1:-}" = --mutation ]; then
  for witness in overwrite-first-original discard-original; do
    dir="$work/$witness"
    mkdir "$dir"
    case "$witness" in
      overwrite-first-original)
        sed 's/if !saved.contains_cell(key) {/{/' "$src" > "$dir/journal_core.rs"
        claim=write_exact ;;
      discard-original)
        sed 's/live.replace_cell(\&key, previous);/live.replace_cell(\&key, None);/' "$src" > "$dir/journal_core.rs"
        claim=restore_exact ;;
    esac
    if cmp -s "$src" "$dir/journal_core.rs"; then echo "Missing mutation: $witness" >&2; exit 1; fi
    extract "$dir" wasm32-unknown-unknown
    (
      cd "$dir"
      require_mutation_failure JournalSpec "$claim" "$witness"
    )
  done
fi
