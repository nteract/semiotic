#!/usr/bin/env bash
# Run independent extractions concurrently, then compose only modules from this run.
set -euo pipefail
case "$#:${1:-}" in 0:|1:--mutation) ;; *) echo 'Usage: bash verification/rollback/check.sh [--mutation]' >&2; exit 2 ;; esac
here=$(cd "$(dirname "$0")" && pwd)
verification=$(dirname "$here")
. "$here/common.sh"
work=$(mktemp -d "${TMPDIR:-/tmp}/semiotic4-feed-proof.XXXXXXXX")
trap 'rm -rf "$work"' EXIT
export ROLLBACK_MODULES="$work/modules"
export LEAN_PATH=".:${LEAN_PATH:-}"

suites=(rows journal transaction)
pids=()
for suite in "${suites[@]}"; do
  sh "$here/$suite/check.sh" "$@" > "$work/$suite.log" 2>&1 &
  pids+=("$!")
done
status=0
for index in "${!suites[@]}"; do
  if ! wait "${pids[$index]}"; then status=1; fi
  cat "$work/${suites[$index]}.log"
done
if [ "$status" -ne 0 ]; then exit "$status"; fi

for target in aarch64-apple-darwin wasm32-unknown-unknown; do
  (
    cd "$ROLLBACK_MODULES/$target"
    compile_axiom_policy
    audit_roots FeedRollback FeedAudit 4
    echo "Verified complete feed rollback and retry on $target."
  )
done
