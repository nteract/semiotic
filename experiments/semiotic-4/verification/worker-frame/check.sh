#!/usr/bin/env bash
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
mode=${1:---check}
case "$#:$mode" in 0:--check|1:--check|1:--write|1:--mutation) ;; *) echo 'Usage: bash verification/worker-frame/check.sh [--check|--write|--mutation]' >&2; exit 2 ;; esac
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cp "$here"/*.lean "$here/../proofs/AxiomPolicy.lean" "$work/"
cd "$work"
export LEAN_PATH=".:${LEAN_PATH:-}"
lean --version | grep 'version 4.36.0'
for module in Policy Trace AxiomPolicy; do
  lean -DwarningAsError=true -o "$module.olean" "$module.lean"
done
lean -DwarningAsError=true -o Audit.olean Audit.lean | tee audit.log
roots=()
while read -r root; do roots+=("$root"); done < <(sed -n 's/^EXPORTED //p' audit.log)
test "${#roots[@]}" -eq 21
sh "$here/../recheck-export.sh" Audit "${roots[@]}"
lean -DwarningAsError=true --run Emit.lean > frame-policy.ts
host="$here/../../packages/browser/src/frame-policy.ts"
if [ "$mode" = --write ]; then cp frame-policy.ts "$host"
else diff -u "$host" frame-policy.ts; fi
lean -DwarningAsError=true --run Emit.lean --cases > cases.json
node "$here/check-policy.mjs" cases.json
if [ "$mode" = --mutation ]; then bash "$here/check-mutations.sh" "$work"; fi
