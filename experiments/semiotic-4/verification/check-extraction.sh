#!/bin/sh
set -eu

: "${PROOF_TOOLS:?Set PROOF_TOOLS to the absolute directory containing the pinned charon and aeneas binaries}"
: "${PROOF_RUST:?Set PROOF_RUST to the absolute prefix of the matching Rust nightly}"

export PATH="$PROOF_RUST/bin:$PATH"
export CHARON_TOOLCHAIN_IS_IN_PATH=1
case "$(uname -s)" in
  Darwin) export DYLD_LIBRARY_PATH="$PROOF_RUST/lib${DYLD_LIBRARY_PATH:+:$DYLD_LIBRARY_PATH}" ;;
  Linux) export LD_LIBRARY_PATH="$PROOF_RUST/lib${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}" ;;
esac

check_version() {
  if [ "$1" != "$2" ]; then
    printf 'Expected %s, found %s\n' "$2" "$1" >&2
    exit 1
  fi
}
check_version "$("$PROOF_TOOLS/charon" version)" '0.1.329 (d8d7ce8db0d39b017f79d139ecf838134e22c14e)'
check_version "$("$PROOF_TOOLS/aeneas" -version)" 'aeneas nightly-2026.11.29-b434e6e'
check_version "$(rustc -vV | sed -n 's/^commit-hash: //p')" '739adecd444342128b4ef32cbbd8352856cb1651'

verification_dir=$(cd "$(dirname "$0")" && pwd)
cd "$verification_dir/../crates/retention"
output=$(mktemp -d "${TMPDIR:-/tmp}/semiotic4-extraction.XXXXXXXX")
printf 'Extracting in %s\n' "$output"
"$PROOF_TOOLS/charon" rustc --preset=aeneas --sysroot default \
  --start-from 'crate::Retention::new' --start-from 'crate::Retention::step' \
  --dest-file "$output/semiotic_retention.llbc" -- \
  --edition=2021 --crate-type=lib --crate-name semiotic_retention src/lib.rs
"$PROOF_TOOLS/aeneas" -backend lean -warnings-as-errors -dest "$output" "$output/semiotic_retention.llbc"
lean_file="$output/SemioticRetention.lean"
for definition in new evict_oldest step; do
  if ! rg -q "^def Retention\\.$definition([ (]|$)" "$lean_file"; then
    printf 'Missing generated definition Retention.%s\n' "$definition" >&2
    exit 1
  fi
done
if rg -n '^\s*(axiom|constant|opaque)\s|\b(sorry|admit)\b' "$lean_file"; then
  printf 'Command-path extraction contains an opaque declaration or proof placeholder\n' >&2
  exit 1
fi
host=$(rustc -vV | sed -n 's/^host: //p')
if [ "$host" = aarch64-apple-darwin ]; then
  diff -u "$verification_dir/generated/$host/SemioticRetention.lean" "$lean_file"
  printf 'Matched the checked-in Lean model for %s\n' "$host"
else
  printf 'No checked-in Lean model for host %s. Local extraction checks passed.\n' "$host"
fi
shasum -a 256 src/lib.rs "$output/semiotic_retention.llbc" "$lean_file"
