#!/bin/sh
set -eu

verification_dir=$(cd "$(dirname "$0")" && pwd)
: "${PROOF_RUST:?Set PROOF_RUST to the prefix of the matching Rust nightly}"
if [ "$#" -gt 1 ]; then
  echo 'Usage: sh check-extraction.sh [new-output-directory]' >&2
  exit 2
fi
if [ "$#" -eq 0 ]; then
  work=$(mktemp -d "${TMPDIR:-/tmp}/semiotic4-extraction.XXXXXXXX")
  output="$work/model"
else
  output=$1
fi
sh "$verification_dir/extract-model.sh" "$verification_dir/../crates/retention" "$output"
host=$("$PROOF_RUST/bin/rustc" -vV | sed -n 's/^host: //p')
lean_file="$output/SemioticRetention.lean"
if [ "$host" = aarch64-apple-darwin ]; then
  diff -u "$verification_dir/generated/$host/SemioticRetention.lean" "$lean_file"
  printf 'Matched the checked-in Lean model for %s\n' "$host"
else
  printf 'No checked-in Lean model for host %s. Local extraction checks passed.\n' "$host"
fi
shasum -a 256 "$verification_dir/../crates/retention/src/lib.rs" "$output/semiotic_retention.llbc" "$lean_file"
