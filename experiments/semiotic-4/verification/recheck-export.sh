#!/bin/sh
set -eu

if [ "$#" -lt 2 ]; then
  echo 'Usage: sh recheck-export.sh <module> <qualified-theorem> [...]' >&2
  exit 2
fi
base=$(cd "$(dirname "$0")" && pwd)
module=$1
shift
export_file=$(mktemp "${TMPDIR:-/tmp}/semiotic4-lean-export.XXXXXXXX")
trap 'rm -f "$export_file"' EXIT
leanexport "$module" -- "$@" > "$export_file"
nanoda_bin "$base/nanoda.json" < "$export_file"
printf 'External nanoda kernel checked %s theorem roots from %s and their dependencies.\n' "$#" "$module"
