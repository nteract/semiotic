#!/bin/sh
set -eu

case "$#:${1:-}" in
  0:|1:--mutation) ;;
  *) echo 'Usage: sh verification/check-proofs.sh [--mutation]' >&2; exit 2 ;;
esac
base=$(cd "$(dirname "$0")" && pwd)
. "$base/proof-toolchain.sh"
case "$(lean --version)" in
  "Lean (version 4.36.0,"*) ;;
  *) echo 'Lean 4.36.0 is required.' >&2; exit 1 ;;
esac

work=$(mktemp -d "${TMPDIR:-/tmp}/semiotic4-proofs.XXXXXXXX")
trap 'rm -rf "$work"' EXIT
export LEAN_PATH=".:${LEAN_PATH:-}"

for target in aarch64-apple-darwin wasm32-unknown-unknown; do
  sh "$base/check-extraction.sh" "$work/$target" "$target"
  cd "$work/$target"
  cp "$base"/proofs/*.lean .
  for module in SemioticRetention Eviction Lifecycle Append Resize Selection RetainSelected Edits KernelStep Trace AxiomPolicy; do
    lean -DwarningAsError=true -o "$module.olean" "$module.lean"
  done
  lean -DwarningAsError=true -o Audit.olean Audit.lean > audit.log
  cat audit.log
  # Lean emits a module-qualified name after auditing each theorem. These
  # are identifiers without whitespace, already accepted by its elaborator.
  declarations=$(sed -n 's/^EXPORTED //p' audit.log)
  test -n "$declarations"
  sh "$base/recheck-export.sh" Audit $declarations
done

if [ "${1:-}" = --mutation ]; then
  sh "$base/check-mutations.sh" "$work"
fi
