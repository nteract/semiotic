#!/usr/bin/env bash
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
host="$here/../../packages/browser/src"
mode=${1:---check}
case "$#:$mode" in 0:--check|1:--check|1:--write|1:--mutation) ;; *) echo 'Usage: bash verification/worker/check.sh [--check|--write|--mutation]' >&2; exit 2 ;; esac
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cp "$here"/*.lean "$here/../proofs/AxiomPolicy.lean" "$work/"
cd "$work"
export LEAN_PATH=".:${LEAN_PATH:-}"
lean --version | grep 'version 4.36.0'
for module in Policy Registry Dispatch AxiomPolicy; do
  lean -DwarningAsError=true -o "$module.olean" "$module.lean"
done
lean -DwarningAsError=true -o Audit.olean Audit.lean | tee audit.log
roots=()
while read -r root; do roots+=("$root"); done < <(sed -n 's/^EXPORTED //p' audit.log)
test "${#roots[@]}" -eq 18
sh "$here/../recheck-export.sh" Audit "${roots[@]}"
lean -DwarningAsError=true --run Emit.lean > worker-policy.ts
lean -DwarningAsError=true --run DispatchEmit.lean > worker-post.ts
for module in worker-policy.ts worker-post.ts; do
  if [ "$mode" = --write ]; then cp "$module" "$host/$module"
  else diff -u "$host/$module" "$module"; fi
done
lean -DwarningAsError=true --run Emit.lean --cases > cases.json
node "$here/check-policy.mjs" cases.json
if [ "$mode" = --mutation ]; then bash "$here/check-mutations.sh" "$work"; fi
