#!/bin/sh
# Extract the module imported by chart-core from the current checkout on each target.
set -eu
case "$#:${1:-}" in 0:|1:--mutation) ;; *) echo 'Usage: check-native.sh [--mutation]' >&2; exit 2 ;; esac
here=$(cd "$(dirname "$0")" && pwd)
verification=$(dirname "$here")
. "$verification/proof-toolchain.sh"
work=$(mktemp -d "${TMPDIR:-/tmp}/semiotic4-publication.XXXXXXXX")
trap 'rm -rf "$work"' EXIT
export LEAN_PATH=".:${LEAN_PATH:-}"
src="$verification/../crates/chart-core/src"

extract() (
  cd "$1"
  mkdir "$2"
  "$PROOF_TOOLS/charon" rustc --preset=aeneas --sysroot default \
    --start-from 'crate::append_chunk' --start-from 'crate::publish' \
    --dest-file "$2/publication.llbc" -- --target "$3" --edition=2021 --crate-type=lib \
    --crate-name publication publication.rs
  python3 "$verification/check-llbc-target.py" "$2/publication.llbc" "$3"
  "$PROOF_TOOLS/aeneas" -backend lean -warnings-as-errors -dest "$2" "$2/publication.llbc"
  if rg -n '^\s*(axiom|constant|opaque)\s|\b(sorry|admit)\b' "$2/Publication.lean"; then exit 1; fi
  cd "$2"
  lean -DwarningAsError=true -o Publication.olean Publication.lean
)

for target in aarch64-apple-darwin wasm32-unknown-unknown; do
  out="$work/$target"
  extract "$src" "$out" "$target"
  (
    cd "$out"
    cp "$verification/proofs/AxiomPolicy.lean" "$here/PublicationSpec.lean" "$here/PublicationAudit.lean" .
    lean -DwarningAsError=true -o AxiomPolicy.olean AxiomPolicy.lean
    lean -DwarningAsError=true -o PublicationSpec.olean PublicationSpec.lean
    lean -DwarningAsError=true -o PublicationAudit.olean PublicationAudit.lean > audit.log
    cat audit.log
    roots=$(sed -n 's/^EXPORTED //p' audit.log)
    test "$(printf '%s\n' "$roots" | awk 'NF { n++ } END { print n+0 }')" -eq 5
    sh "$verification/recheck-export.sh" PublicationAudit $roots
  )
done

if [ "${1:-}" = --mutation ]; then
  for witness in equal-limit discard-prefix clear-on-error; do
    dir="$work/$witness"
    mkdir "$dir"
    case "$witness" in
      equal-limit) sed 's/chunk.len() > limit/chunk.len() >= limit/' "$src/publication.rs" > "$dir/publication.rs"; claim=append_chunk_contract ;;
      discard-prefix) sed 's/output.extend_from_slice(chunk);/*output = Vec::new(); output.extend_from_slice(chunk);/' "$src/publication.rs" > "$dir/publication.rs"; claim=append_chunk_contract ;;
      clear-on-error) sed 's/Err(error) => Err(error),/Err(error) => { *current = None; Err(error) }/' "$src/publication.rs" > "$dir/publication.rs"; claim=publish_error ;;
    esac
    if cmp -s "$dir/publication.rs" "$src/publication.rs"; then echo "Missing mutation: $witness" >&2; exit 1; fi
    extract "$dir" "$dir/model" wasm32-unknown-unknown
    (
      cd "$dir/model"
      cp "$here/PublicationSpec.lean" .
      if lean -DwarningAsError=true PublicationSpec.lean > mutant.log 2>&1; then
        echo "Accepted broken writer or publication rule: $witness" >&2; exit 1
      fi
      # An import failure or unrelated error cannot serve as a mutation witness.
      python3 - "$claim" "$witness" <<'PY'
import re, sys
from pathlib import Path
claim, witness = sys.argv[1:]
text = Path('PublicationSpec.lean').read_text().splitlines()
start = next(i for i, line in enumerate(text, 1) if line.startswith('theorem ' + claim + ' '))
end = next((i for i, line in enumerate(text[start:], start + 1)
            if re.match(r'(?:theorem|def|abbrev|end) ', line)), len(text) + 1)
log = Path('mutant.log').read_text()
if not any(start <= int(i) < end for i in re.findall(r'^PublicationSpec\.lean:(\d+):\d+: error:', log, re.M)):
    raise SystemExit('Expected ' + claim + ' to reject ' + witness + '\n' + log)
print('The extracted ' + witness + ' mutation failed ' + claim)
PY
    )
  done
fi
