#!/usr/bin/env bash
# GitHub Actions passes the step's temporary script as the last argument.
set -euo pipefail
image=mcr.microsoft.com/playwright:v1.64.1-noble
if [[ "$1" == --build ]]; then
  # Compile on the host while the runner downloads the image for later steps.
  docker pull "$image" &
  pull=$!
  status=0
  bash -eo pipefail "$2" || status=$?
  wait "$pull" || status=$?
  exit "$status"
fi
node_bin=$(command -v node)
node_root=$(dirname "$(dirname "$node_bin")")
browser_home="$RUNNER_TEMP/semiotic-browser-home"
mkdir -p "$browser_home"
exec docker run --rm --init --ipc=host --user "$(id -u):$(id -g)" \
  --mount "type=bind,src=$GITHUB_WORKSPACE,dst=$GITHUB_WORKSPACE" \
  --mount "type=bind,src=$RUNNER_TEMP,dst=$RUNNER_TEMP" \
  --mount "type=bind,src=$node_root,dst=$node_root,readonly" \
  --workdir "$PWD" --env "HOME=$browser_home" --env CI --env PATH --env NODE_PATH --env RUNNER_TEMP \
  --env DOCS_ORIGIN --env SCATTER_TGZ --env STATIC_TGZ --env SNAPSHOT_TGZ --env ENGINES \
  "$image" bash -eo pipefail "$1"
