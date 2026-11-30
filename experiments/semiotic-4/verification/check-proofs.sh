#!/bin/sh
set -eu

case "$#:${1:-}" in
  0:|1:--mutation) ;;
  *) echo 'Usage: sh verification/check-proofs.sh [--mutation]' >&2; exit 2 ;;
esac
base=$(cd "$(dirname "$0")" && pwd)
: "${PROOF_RUST:?Set PROOF_RUST to the pinned extraction compiler prefix}"
if ! "$PROOF_RUST/bin/rustc" -vV | grep -qx 'host: aarch64-apple-darwin'; then
  echo 'The reviewed extraction target is aarch64-apple-darwin.' >&2
  exit 1
fi
case "$(lean --version)" in
  "Lean (version 4.36.0,"*) ;;
  *) echo 'Lean 4.36.0 is required.' >&2; exit 1 ;;
esac

work=$(mktemp -d "${TMPDIR:-/tmp}/semiotic4-proofs.XXXXXXXX")
trap 'rm -rf "$work"' EXIT
sh "$base/check-extraction.sh" "$work/model"
cd "$work/model"
export LEAN_PATH=".:${LEAN_PATH:-}"
compile() {
  lean -DwarningAsError=true -o "$1.olean" "$1.lean"
}

compile SemioticRetention
cp "$base"/proofs/*.lean .
for module in Eviction Lifecycle Append Resize Selection Audit; do
  compile "$module"
done

if [ "${1:-}" = --mutation ]; then
  # The mutant uses the requested offset for one eviction and zero for two.
  # Keeping count in the loop body preserves the extracted loop signature.
  mkdir -p "$work/mutant/src"
  src="$base/../crates/retention/src/lib.rs"
  sed 's/self\.ids\[dest + count\]/self.ids[dest + count % 2]/' "$src" > "$work/mutant/src/lib.rs"
  if cmp -s "$src" "$work/mutant/src/lib.rs"; then
    echo 'The eviction mutation did not match the source.' >&2
    exit 1
  fi
  native_window() {
    "$PROOF_RUST/bin/rustc" --edition=2021 --crate-type=lib --crate-name semiotic_retention \
      "$1" -o "$work/libsemiotic_retention.rlib"
    "$PROOF_RUST/bin/rustc" --edition=2021 "$base/mutation-window.rs" \
      --extern "semiotic_retention=$work/libsemiotic_retention.rlib" -o "$work/window"
    "$work/window"
  }
  clean_ids=$(native_window "$src")
  mutant_ids=$(native_window "$work/mutant/src/lib.rs")
  printf 'Native resize from five IDs to three: expected [7, 14, 3], original %s, mutant %s\n' \
    "$clean_ids" "$mutant_ids"
  test "$clean_ids" = '[7, 14, 3]'
  test "$mutant_ids" = '[11, 29, 7]'

  sh "$base/extract-model.sh" "$work/mutant" "$work/mutant-model"
  cd "$work/mutant-model"
  compile SemioticRetention
  cp "$base/proofs/Eviction.lean" .
  if compile Eviction > proof.log 2>&1; then
    echo 'The eviction proof accepted the wrong copy offset.' >&2
    exit 1
  fi
  # Both models compiled and the native witness observed the corrupt suffix.
  # Require a failed tactic inside the proof, excluding elaboration errors.
  grep -E '^Eviction\.lean:[0-9]+:[0-9]+: error: Tactic ' proof.log
  echo 'The compiled wrong-offset mutant failed the eviction proof.'
fi
