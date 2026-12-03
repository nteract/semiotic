#!/bin/bash
set -euo pipefail

case "$#:${2:-}" in
  1:|2:--kernel-only|2:--mathlib-only) ;;
  *) echo "Usage: bash setup-lean.sh DEDICATED_CACHE_DIRECTORY [--kernel-only|--mathlib-only]" >&2; exit 2 ;;
esac
mode=${2:-full}
if [ "$(uname -s)/$(uname -m)" != Darwin/arm64 ]; then
  echo "This setup uses the pinned Apple Silicon release archives." >&2
  exit 1
fi

mkdir -p "$1"
cache=$(cd "$1" && pwd -P)
verification_dir=$(cd "$(dirname "$0")" && pwd -P)
lean_version=4.36.0
aeneas_tag=nightly-2026.11.29-b434e6e
aeneas_revision=b434e6e83413c88a359dd15a2068885ccc4744c2
lean="$cache/lean-$lean_version"
aeneas="$cache/aeneas-$aeneas_revision"
backend="$aeneas/backends/lean"
archives="$cache/archives"
mkdir -p "$archives"

download() {
  local url=$1 archive=$2 checksum=$3
  if [ ! -f "$archive" ]; then
    local partial
    partial=$(mktemp "$archive.XXXXXXXX")
    curl --fail --location --silent --show-error --retry 3 --output "$partial" "$url"
    printf '%s  %s\n' "$checksum" "$partial" | shasum -a 256 --check
    mv "$partial" "$archive"
  else
    printf '%s  %s\n' "$checksum" "$archive" | shasum -a 256 --check
  fi
}

checkout() {
  local url=$1 revision=$2 destination=$3 actual stage
  if [ ! -d "$destination/.git" ]; then
    mkdir -p "$(dirname "$destination")"
    stage=$(mktemp -d "$destination.XXXXXXXX")
    git -C "$stage" init --quiet
    git -C "$stage" remote add origin "$url"
    git -C "$stage" fetch --quiet --depth 1 origin "$revision"
    git -C "$stage" checkout --quiet --detach FETCH_HEAD
    mv "$stage" "$destination"
  fi
  actual=$(git -C "$destination" rev-parse HEAD)
  if [ "$actual" != "$revision" ]; then
    echo "Expected $revision in $destination, found $actual" >&2
    exit 1
  fi
  git -C "$destination" diff --quiet HEAD --
}

lean_archive="$archives/lean-$lean_version-darwin_aarch64.tar.zst"
download "https://github.com/leanprover/lean4/releases/download/v$lean_version/lean-$lean_version-darwin_aarch64.tar.zst" \
  "$lean_archive" 49acada8749ad1343eff1224a3d2510ac61ed53363d37b5e738e8c587e7deabd
if [ ! -x "$lean/bin/lean" ]; then
  unpacked=$(mktemp -d "$lean.XXXXXXXX")
  node --input-type=module -e '
    import { createReadStream } from "node:fs"
    import { pipeline } from "node:stream/promises"
    import { createZstdDecompress } from "node:zlib"
    await pipeline(createReadStream(process.argv[1]), createZstdDecompress(), process.stdout)
  ' "$lean_archive" | tar -xf - --strip-components=1 -C "$unpacked"
  mv "$unpacked" "$lean"
fi
export PATH="$lean/bin:$PATH"
if [ "$mode" = "--kernel-only" ]; then
  # These certificates import Lean's standard library and use the two external
  # proof tools distributed in the same pinned release.
  test -x "$lean/bin/leanexport" && test -x "$lean/bin/nanoda_bin"
  printf 'export PATH=%q:"$PATH"\n' "$lean/bin" > "$cache/kernel-env.sh"
  exit 0
fi
lean --version

checkout https://github.com/AeneasVerif/aeneas.git "$aeneas_revision" "$aeneas"
# Both mathlib profiles rely on the same pinned Lake manifest.
sources=("$verification_dir"/network/*.lean "$verification_dir"/frames/*.lean)
if [ "$mode" = full ]; then
  sources+=("$backend/Aeneas" "$backend/AeneasMeta" "$backend/Aeneas.lean")
  archive="$archives/$aeneas_tag-lean-build-aeneas-arm64-apple-darwin24.6.0.tar.gz"
  download "https://github.com/AeneasVerif/aeneas/releases/download/$aeneas_tag/lean-build-aeneas-arm64-apple-darwin24.6.0.tar.gz" \
    "$archive" 977704769a4b310ac38c111afced34e793e99a0e889cc04e1befac31137ef5c3
  mkdir -p "$backend/.lake"
  if [ ! -d "$backend/.lake/build" ]; then
    unpacked=$(mktemp -d "$backend/.lake/unpack.XXXXXXXX")
    tar -xzf "$archive" -C "$unpacked"
    mv "$unpacked" "$backend/.lake/build"
  fi
fi

# Shallow checkouts at Lake's recorded revisions keep the setup small.
python3 - "$backend/lake-manifest.json" > "$cache/packages.tsv" <<'PY'
import json, sys
for package in json.load(open(sys.argv[1]))["packages"]:
    print(package["url"], package["rev"], package["name"], sep="\t")
PY
while IFS=$'\t' read -r url revision name; do
  checkout "$url" "$revision" "$backend/.lake/packages/$name"
done < "$cache/packages.tsv"

# Request the transitive closure of every mathlib/Batteries import in this profile.
# Other packages imported by those modules are included by the mathlib cache.
cd "$backend"
rg -o --no-filename '^(public |meta |private |protected |all )*import (Mathlib|Batteries)(\.[[:alnum:]_]+)*' \
  "${sources[@]}" | awk '{print $NF}' | sort -u > "$cache/mathlib-roots"
test -s "$cache/mathlib-roots"
export MATHLIB_CACHE_DIR="$cache/mathlib-cache"
export XDG_CACHE_HOME="$cache/xdg-cache"
xargs lake exe cache get < "$cache/mathlib-roots"

python3 - "$lean" "$backend" "$cache/env.sh" "$mode" <<'PY'
from pathlib import Path
from shlex import quote
import sys
lean, backend, output = map(Path, sys.argv[1:4])
packages = sorted((backend / ".lake/packages").iterdir())
if sys.argv[4] == "full":
    packages.insert(0, backend)
search = [".", *(str(root / ".lake/build/lib/lean") for root in packages)]
output.write_text(f"export PATH={quote(str(lean / 'bin'))}:\"$PATH\"\n"
                  f"export LEAN_PATH={quote(':'.join(search))}\n")
PY
. "$cache/env.sh"
cd "$cache"
if [ "$mode" = full ]; then
  printf 'import Aeneas\n#check Aeneas.Std.U32\n' | lean --stdin
else
  sed 's/^/import /' "$cache/mathlib-roots" | lean --stdin
fi
printf 'Proof environment ready. Source %s/env.sh from the proof working directory.\n' "$cache"
