#!/bin/sh
set -eu

verification_dir=$(cd "$(dirname "$0")" && pwd)
: "${PROOF_RUST:?Set PROOF_RUST to the prefix of the matching Rust nightly}"
if [ "$#" -gt 2 ]; then
  echo 'Usage: sh check-extraction.sh [new-output-directory [target]]' >&2
  exit 2
fi
if [ "$#" -eq 0 ]; then
  work=$(mktemp -d "${TMPDIR:-/tmp}/semiotic4-extraction.XXXXXXXX")
  output="$work/model"
else
  output=$1
fi
target=${2:-aarch64-apple-darwin}
sh "$verification_dir/extract-model.sh" "$verification_dir/../crates/retention" "$output" "$target"
lean_file="$output/SemioticRetention.lean"
diff -u "$verification_dir/generated/$target/SemioticRetention.lean" "$lean_file"
printf 'Matched the checked-in Lean model for %s\n' "$target"
shasum -a 256 "$verification_dir/../crates/retention/src/lib.rs" "$output/semiotic_retention.llbc" "$lean_file"
