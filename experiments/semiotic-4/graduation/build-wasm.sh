#!/usr/bin/env bash
set -euo pipefail
# The candidate and base use identical Cargo commands and isolated target directories.
work=$(cd "$1/experiments/semiotic-4" && pwd)
mkdir -p "$2"
dest=$(cd "$2" && pwd)
cd "$work"
export CARGO_TARGET_DIR="$dest/target"
rustup target add wasm32-unknown-unknown
cargo build --locked --release --target wasm32-unknown-unknown -p semiotic-static-wasm
cargo build --locked --release --target wasm32-unknown-unknown -p semiotic4-network --example network_author
cargo build --locked --release --target wasm32-unknown-unknown --manifest-path crates/physics/Cargo.toml --example physics_feed
cp "$CARGO_TARGET_DIR/wasm32-unknown-unknown/release/semiotic_static_wasm.wasm" "$dest/"
for module in network_author physics_feed; do
  cp "$CARGO_TARGET_DIR/wasm32-unknown-unknown/release/examples/$module.wasm" "$dest/"
done
if [[ -f crates/chart-solvers/Cargo.toml ]]; then
  cargo build --locked --release --lib --target wasm32-unknown-unknown -p semiotic4-chart-solvers
  cp "$CARGO_TARGET_DIR/wasm32-unknown-unknown/release/semiotic4_chart_solvers.wasm" "$dest/"
fi
# Bind any compiler-transition allowance to the workspace manifest used in this build.
node -e 'const fs = require("node:fs"); const crypto = require("node:crypto"); fs.writeFileSync(process.argv[1], crypto.createHash("sha256").update(fs.readFileSync("Cargo.toml")).digest("hex") + "\n")' "$dest/workspace.sha256"
