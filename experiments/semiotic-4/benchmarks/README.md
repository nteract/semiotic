# Semiotic 3.15.0 static scatterplot baseline

The streaming evaluation compares full-scene and retained updates in the same renderer and repeats the original TypeScript/WASM control. It records the current single-engine decision and the limits of the timing data. [Streaming results](stream-updates.md) · [Current decision](../contracts/chart-updates.md)

The M6 decision record compares this release with the two dynamic engines and a compiled snapshot on fixed and live workloads. It includes the source revisions, raw samples, replay commands and recommendations for each delivery profile. [M6 decision](m6-decision.md)

The M3 browser comparison measures the packed TypeScript and Rust/WASM engines through the same Canvas host. It includes cold loads, bounded streams, keyboard response and ownership after disposal. [Browser results and raw data](browser-results.md)

The first arm A measurement times the public CommonJS `semiotic/server` call
`renderChartWithEvidence("Scatterplot", props)` in an external npm consumer.
Each render lays out 128 ordered, deterministic points on two linear scales
and produces an SVG with axes, an accessible name and render evidence. The
clock starts after package import and input construction and stops when the
call returns. SVG verification happens after each timing.

The fixture uses integer coordinates and a fixed viewport. With 508 by 254
pixels of plot area, point `i` must land at `(4i, 254 − 2((73i) mod 128))` in
plot coordinates. The harness checks every circle's coordinates, radius and
fill, the exact domains, point count, plot rectangle, accessible name,
description and absence of warnings or nonfinite output.

[The recorded sample](./v3-scatter-svg.sample.json) contains each of the 50
timings after ten warmup calls, nearest-rank p50 and p95, process and machine
versions, installed packages, harness hash and loaded Semiotic bundle hashes.
The reference tarball was built from release commit
`9e65b9bdb2c99264f22dfdfb94836a29d35180cf`. It and tag `v3.15.0` /
`71fe19895621e33e8aaaca1aebeae42d9fe5d49a` share Git tree
`d594a3004bfa31333cbfaff7fbb3bbdd253064fc`.

The first run measured 2.172 ms p50 and 2.811 ms p95. Replaying the same workload in a second consumer measured 2.340 ms p50 and 3.180 ms p95. Both passed the same assertions. Record between-run variation when applying comparative thresholds. [Replay samples](v3-scatter-svg.replay.json)

## Reproduce

Start in this directory with Node 22.23.2 and npm 10.9.8. Use the 3.15.0
release tarball or create one in a clean checkout of the pinned revision
with `npm ci`, `npm run dist:prod` and `npm pack --ignore-scripts`. Set
`v3_tarball` to its absolute path. The commands below create an isolated npm
consumer and fix transitive dependency versions to the recorded run.

```sh
v3_tarball=/absolute/path/to/semiotic-3.15.0.tgz
v3_consumer=$(mktemp -d)
node --input-type=commonjs - "$v3_consumer" "$v3_tarball" <<'JS'
const fs = require("node:fs")
const path = require("node:path")
const [directory, tarball] = process.argv.slice(2)
const { semiotic, react, "react-dom": reactDom, ...overrides } =
  require("./v3-scatter-svg.sample.json").installedVersions
fs.writeFileSync(path.join(directory, "package.json"), JSON.stringify({
  private: true,
  dependencies: { semiotic: "file:" + tarball, react, "react-dom": reactDom },
  overrides
}))
JS
npm install --prefix "$v3_consumer" --omit=optional --ignore-scripts --no-audit --no-fund
NODE_ENV=production node v3-scatter-svg.mjs "$v3_consumer"
```

Use this workload for a cross-arm comparison once each implementation renders
equivalent geometry, axes, accessibility and evidence. The measured interval
covers warm static rendering in one Node process. Browser startup, payload,
streaming commits, interaction, memory and native executable startup each
need a separate workload.
