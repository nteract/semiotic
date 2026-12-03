# Data in motion

Open the standalone `target/stream-updates/index.html` after building from the
Semiotic 4 experiment root. The packer also writes a sibling
`time-charts.html` for the linked waterfall and ordinary swarm. Both pages
contain their chart runtimes and example data and work offline.

```sh
node scripts/build-browser.mjs
node scripts/build-browser.mjs static
node scripts/build-chart-feeds.mjs
node scripts/pack-stream-updates.mjs
node scripts/check-stream-updates.mjs target/stream-updates/index.html
```

The scripts use the repository's installed TypeScript, esbuild and Playwright
tools and Rust's `wasm32-unknown-unknown` target. To exercise the source page
through a local development server, omit the HTML path from the last command.
Set `STREAM_BROWSER=firefox` or `STREAM_BROWSER=webkit` to select another
installed Playwright engine.

Select a chart, then push one shipment or a batch of four. Each chart starts
from static data. Scatter, histogram and heatmap retain the latest eight
shipments. The line, bar, dependency and unit pile examples keep the full
session. Point to a mark or use the keyboard to inspect it. Reset restores the
original four shipments.

The data byte counts measure the actual data arguments in UTF-8 JSON. The
latest update also identifies the Rust scene patch, changed counts, full frame
or layout report. With a fixed display scale the count views change only the
DOM cells in the returned packet. The comparison performs a separate fresh
static computation after each push and compares the complete presentation or
report, ignoring revision counters that describe the history. The page includes
this extra work to make the equivalence inspectable. For timing results, run
the experiment's [streaming benchmark](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/benchmarks/compare-stream-updates.mjs).
The [streaming proofs](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/streaming/README.md) describe the
formal bounds on window retention and transported rows and cells.
