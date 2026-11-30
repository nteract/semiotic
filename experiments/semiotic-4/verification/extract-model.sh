#!/bin/sh
set -eu

. "$(dirname "$0")/proof-toolchain.sh"

if [ "$#" -lt 2 ] || [ "$#" -gt 3 ]; then
  echo 'Usage: sh extract-model.sh <crate-directory> <new-output-directory> [target]' >&2
  exit 2
fi
target=${3:-aarch64-apple-darwin}
checker=$(cd "$(dirname "$0")" && pwd)/check-llbc-target.py
mkdir "$2"
output=$(cd "$2" && pwd)
cd "$1"
printf 'Extracting in %s\n' "$output"
"$PROOF_TOOLS/charon" rustc --preset=aeneas --sysroot default \
  --start-from 'crate::Retention::new' --start-from 'crate::Retention::step' \
  --start-from 'crate::Retention::retain_selected' \
  --start-from 'crate::Retention::acknowledge' --start-from 'crate::Retention::commit_order' \
  --dest-file "$output/semiotic_retention.llbc" -- \
  --target "$target" --edition=2021 --crate-type=lib --crate-name semiotic_retention src/lib.rs
# Charon records the actual translation target. Checking the metadata here
# catches a forwarded --target being dropped, even if the Lean text matches.
python3 "$checker" "$output/semiotic_retention.llbc" "$target"
"$PROOF_TOOLS/aeneas" -backend lean -warnings-as-errors -dest "$output" "$output/semiotic_retention.llbc"
lean_file="$output/SemioticRetention.lean"
for definition in new evict_oldest step retain_selected acknowledge commit_order; do
  if ! rg -q "^def Retention\\.$definition([ (]|$)" "$lean_file"; then
    printf 'Missing generated definition Retention.%s\n' "$definition" >&2
    exit 1
  fi
done
if rg -n '^\s*(axiom|constant|opaque)\s|\b(sorry|admit)\b' "$lean_file"; then
  printf 'Command-path extraction contains an opaque declaration or proof placeholder\n' >&2
  exit 1
fi
