# Animation verification

A mark with a stable ID can receive a new target before it finishes moving. Sampling the old track at the instant of the update gives the starting pose for the new track. An author can also delay its start. Lean proves the pose at the interruption equals the old displayed pose for all nonnegative integer timestamps, delays, positive replacement durations, endpoint values and interior interpolation functions. The endpoint rule handles completed and zero-duration tracks. Two further results bound elapsed progress and show it advances monotonically with the clock. [Lean model](Motion.lean)

Each active visual channel supplies a deadline. Zero requests the next frame, a positive value permits sleep until a boundary and an empty set permits indefinite sleep. The scheduler theorem characterizes the minimum deadline as the **longest sleep** which meets every channel's constraint. A completed tween contributes no wake-up. A continuously moving particle still requests frames while visible. [Lean model](Motion.lean)

The checker feeds the native Rust CLI three ten-frame sequences with linear, cubic ease-out and smoothstep easing. Each sequence contains a delayed transition, an interruption, an exact endpoint, a freshness boundary and a final idle frame. With the WASM artifact supplied, it compares every frame field across both targets. The checker reconstructs the displayed coordinate from the current base mark and sparse overrides. It writes a Lean equality for the coordinate and requested deadline of every frame. The cases use dyadic values representable exactly in binary64. Lean audits the eight general theorems and thirty concrete statements against the repository axiom policy. The independent nanoda kernel rechecks the exports. Two negative controls change a coordinate or wake-up in the real trace and require Lean to reject it. [Replay](check.py) · [Proof environment](../lean-environment.md)

The universal results describe the logical model. The concrete replay binds those results to the supplied native observations. Coverage of other binary64 values, wall-clock scheduling, perception and chart-level ID extraction comes from the applicable execution tests and browser observations. The suite makes no universal claim about those layers.

## Reproduce

From the experiment root, use the pinned Rust compiler and source the pinned Lean environment. The optional receipt includes commands, observed frames, proof roots and content hashes.

```sh
cargo test --locked -p semiotic-motion
cargo build --locked --release -p semiotic-motion --bin motion-trace
cargo build --locked --release -p semiotic-motion --lib --target wasm32-unknown-unknown
python3 verification/animation/check.py target/release/motion-trace \
  --wasm target/wasm32-unknown-unknown/release/semiotic_motion.wasm --out target/animation-proofs.json
cargo run --locked --release -p semiotic-motion --example motion-cost > target/motion-cost.json
```

## Measured cost of a one-mark update

The release benchmark updates one stable point per second for 50 commits and takes 12 samples after each update. Two independent Rust owners start from identical targets, one receives complete snapshots and one receives keyed patches. Every commit must return the same frame from both owners. Each timer covers input JSON decoding, Rust state updates and output JSON encoding. Capture of chart marks, input construction, the WASM bridge and browser painting have separate costs. The checkout measurement ran on Apple Silicon with Rust 1.89.0. [Benchmark](../../crates/motion/examples/motion-cost.rs) · [Observed counts, packet sizes and timings](motion-cost.sample.json)

| Marks | Owner configuration | Full commit p95 | Keyed patch p95 | Sample p95 |
| ---: | --- | ---: | ---: | ---: |
| 128 | Transition, change pulse and static change cue | 0.049 ms | 3.46 µs | 1.00 µs |
| 50,000 | Transition, change pulse and static change cue | 34.205 ms | 30.17 µs | 2.33 µs |
| 50,000 | Reduced motion with static change cue | 31.941 ms | 19.62 µs | 1.50 µs |
| 50,000 | Owner forced on with all channels disabled | 27.362 ms | 9.42 µs | 0.75 µs |

The 50,000-mark update shrank from 1,527,818 input bytes to 73 bytes. An ordinary moving sample emitted a single override. Every case reached an idle deadline. The browser skips the owner entirely when animation is disabled. The final row measures what it would cost to invoke a disabled owner directly.

The browser can send an incremental patch when it knows the previous targets and the affected IDs. The owner admits patches for data commits whose channels are independent of full input order. Rank-based age, staggered transitions, connected trails and layout reprojections receive full ordered commits. The native planner still visits every mark that has active effects; a global time fade can therefore have linear sampling cost. Browser hosts which rebuild all target descriptors to find the changed IDs still pay that capture cost.

The wire admits 50,000 live marks and 262,144 input path vertices per owner. A frame can draw at most 1,024 particle glyphs across all routes, at most 32 per route by default. Authors can lower the per-route limit. Curves use 32 line segments for cached arc-length lookup. Departing marks retain at most 1,024 ghosts, and each of the 256 trail histories holds at most 64 points. The bounds limit work and memory under pressure and can omit some visual cues when a view exceeds them. Static change counts still include all removals.

## Browser timing for a visible scatterplot

A headless Chromium 156.0.8078.4 run on an Apple M3 Pro (arm64, Darwin 25.6.0) mounted the packed SVG scatterplot with 1,000 points, a 640 × 320 plot and its full HTML table. Each push added one identified point and evicted the oldest. Three blocks rotated the order of settings. Each setting had five warm-up pushes and 15 measured pushes per block, for 45 measured pushes per setting.

| Setting | Median | p95 | New marks seen partway through a fade |
| --- | ---: | ---: | ---: |
| Still | 33.1 ms | 34.7 ms | 0 / 45 |
| 220 ms linear arrival and departure fades | 33.2 ms | 34.9 ms | 45 / 45 |
| Same fades with system reduced motion | 33.1 ms | 34.7 ms | 0 / 45 |

Timing began immediately before each synchronous push and ended at the second real `requestAnimationFrame` callback. This includes ingestion, chart work and a browser paint opportunity. Physical display scanout requires a separate measurement. The check verified each accepted revision and the visible SVG mark after the two callbacks. This workload has no timing pass/fail threshold. [Reproducible browser workload](../../benchmarks/animation-browser.mjs)

Run from the experiment directory with TypeScript, Playwright and its Chromium browser installed.

```sh
node scripts/build-browser.mjs
npm pack ./packages/browser --pack-destination target --silent
node benchmarks/animation-browser.mjs
```
