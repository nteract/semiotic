# Semiotic 4 chart choice · 30 December 2026

## What worked from a clean installation

The developer MCP tool received raw ticket records, field bindings and a question. For each new family the [client](../experiments/semiotic-4/scripts/check-editable-client.mjs) checked the selected component, native SVG, positive mark sizes, semantic cells, grounded maximum, stale revision, unknown ID, duplicate ID and table fallback. It then imported the returned module in Chromium against packed v4 hosts and compared source IDs and cells to the server. All eleven automatic chart choices matched, including the existing trend, comparison, two point views and four network views.

| Question using six tickets | Correct binding | Native and browser readings |
| --- | --- | --- |
| Wait time distribution | distribution, value = wait | 3, 1, 2 across three intervals |
| Count by desk and shift | distribution, x = desk, y = shift | West AM 3, East AM 1, East PM 2 |
| Running signed changes | change-detection, category = ticket, delta = change | 20, −6, 3, 4, −9, 2. Final balance 14 |

## What the local model chose

Qwen3-VL 8B Instruct Q4_K_M ran under llama.cpp b13712 with seed 42, temperature zero, a 512-token limit and a fresh conversation for each goal. The harness supplied the field help, task, available column names and observations. The model returned only intent and field roles. The developer server owned the code template. A table or refusal counts as a miss for these three chart goals.

| Trial | Wait ranges | Desk by shift | Signed steps |
| --- | --- | --- | --- |
| [Initial field help and unrestricted role combinations](reports/v4-ledgers-qwen3vl-8b-2026-12-30/attempts.json) | Table | Invalid extra role | Missing flow weight and invalid role |
| [Revised help and valid role combinations](reports/v4-ledgers-qwen3vl-8b-2026-12-30/menu.json) | Histogram | Table | Waterfall |
| [Same menu with column types](reports/v4-ledgers-qwen3vl-8b-2026-12-30/typed.json) | Histogram | Table | Waterfall |

Only the first row is unseen. Later trials reuse the prompts. Several things changed together, including requiring the stable ticket ID in the menu. This is a diagnostic comparison on one small model. It still chose a trend for the categorical count. The server declined to imply a trend. Use explicit fields for that task. Check the [binding guide](../experiments/semiotic-4/contracts/chart-communication.md#edit-a-generated-chart) and inspect the returned evidence before using a generated chart.

## Reproduce

Start at the repository root with dependencies installed, the experiment Rust toolchain and Chromium available. Use an empty temporary directory for each consumer. The browser test installs the three host tarballs and their shared dependency in its own temporary project.

```sh
set -e
work=$(mktemp -d)
npm run build:mcp
npm pack --ignore-scripts --pack-destination "$work"
(cd "$work" && npm init -y && npm install --ignore-scripts --no-audit --no-fund ./semiotic-*.tgz)
cd experiments/semiotic-4
cargo build --locked --release -p semiotic4-static -p semiotic4-scatter -p semiotic4-network
for package in host-core layout-feed static-host browser
do
  npm run build --prefix "packages/$package"
  (cd "packages/$package" && npm pack --ignore-scripts --pack-destination "$work")
done
node scripts/check-editable-client.mjs "$work/node_modules/semiotic/ai/dist/mcp-server.js" target/release \
  "$work"/semiotic-experiment-chart-feeds-*.tgz "$work"/semiotic-experiment-static-host-*.tgz "$work"/semiotic-experiment-scatter-host-*.tgz
```

To exercise the current typed menu too, start the [local 8B server](v4-ledgers.md) on port 18644 and append a new JSON output path to the last command. The archived prompts, schemas and responses preserve the earlier trials. No model runs in CI.
