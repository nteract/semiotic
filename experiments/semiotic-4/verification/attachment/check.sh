#!/usr/bin/env bash
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
experiment=$(cd "$here/../.." && pwd)
mode=${1:---check}
case "$mode" in --check|--write) ;; *) echo "Usage: bash verification/attachment/check.sh [--write]" >&2; exit 2 ;; esac
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cp "$here"/{Attachment,Emit,Audit}.lean "$here/../proofs/AxiomPolicy.lean" "$work/"
cd "$work"
export LEAN_PATH=".:${LEAN_PATH:-}"
lean --version | grep 'version 4.36.0'
lean -DwarningAsError=true -o Attachment.olean Attachment.lean
lean -DwarningAsError=true -o Emit.olean --run Emit.lean > transitions.js
lean -DwarningAsError=true -o AxiomPolicy.olean AxiomPolicy.lean
lean -DwarningAsError=true -o Audit.olean Audit.lean | tee audit.log
roots=()
while read -r root; do roots+=("$root"); done < <(sed -n 's/^EXPORTED //p' audit.log)
test "${#roots[@]}" -eq 10
bash "$here/../recheck-export.sh" Audit "${roots[@]}"
node "$here/bind-table.mjs" "$experiment" "$work/transitions.js" "$mode"
node "$here/check-binding.mjs"
