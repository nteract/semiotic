# Release timing controls

The [timing workflow](../../../.github/workflows/semiotic-4-timing.yml) builds the four release WASM modules once and sends the same files to four fresh Ubuntu runners. Each runner starts a fresh Node process per control. Reversing the first snapshot, first side and first control across trials balances the run order. For a matrix-only startup check, compare the [isolated trials](matrix-local-2026-12-21.json).

The question is how often the **identical-output** p99 rule would flag an unchanged solve, and how often it would catch a large slowdown. The [graduation scorecard](../graduation/README.md) skips timing decisions for byte-identical modules. These diagnostics apply the ordinary identical-output allowance to them deliberately. Neither the historical compiler transition nor the strict-gain comparison is involved.

* **same** uses two instances of one module with identical requests. Each flag is a false alarm under the diagnostic comparison.
* **doubleSolve** adds the measured latency of a second real solve on the candidate side. Both calls must return identical bytes. A frame within the allowance is a missed detection. This control does not measure sensitivity to small regressions.

## Reading the artifact

Download `semiotic-4-timing-controls` from a completed run and open `timing-report.json`. The workflow summary reports both denominators. Each control has 496 frame comparisons in four trials. One frame exceeding the allowance flags the entire trial. An incomplete or mismatched comparison fails the reporting step. A noisy measurement remains in the results.

* `pairs` contains every trial, including the checkout, module hashes, runner, order and nearest-rank p50 and p99 in nanoseconds. Sampling follows the scorecard. Time covers the WASM solve and excludes startup, buffer transfers and output validation.
* `rows` groups outcomes by fixture and snapshot. Each of 18 solver families, 12 author controls and 32 headless charts supplies two frames. Two more DAG refinement frames are recorded with `gated: false` and excluded from both denominators.
* `runs` lists flag counts for each control on each machine. Look for concentration on one runner, one starting order or a single fixture before attributing a failure to code. Frames on the same runner share conditions. Four runs are too few to establish a low long-term false-alarm rate.

## Local rehearsal · 22 December 2026

On an Apple M3 Pro with Node 22.23.2 and the WASM built from `4a6823a4f`, one of 496 unchanged comparisons exceeded 1.25×. That single frame flagged one of four runs. All 496 double solves exceeded the allowance. The initial force frame in the fourth run moved from 345,666 to 442,208 ns at p99 while its p50 moved from 305,500 to 307,084 ns. The machine was also running development checks. Treat this as a reproduction of tail noise on one machine. Keep fresh CI observations separate.

## Reproduction

From the repository root, with the pinned Node version and the experiment Rust toolchain, run the following for a local check. Use the workflow for independent machines. Local trials share the same hardware.

```sh
set -eu
out=$(mktemp -d)
bash experiments/semiotic-4/graduation/build-wasm.sh "$PWD" "$out"
script=experiments/semiotic-4/scripts/measure-release-timing.mts
for trial in 0 1 2 3
do
  node "$script" pair "$out" "$trial" "$out/pair-$trial.json"
done
node "$script" summary "$out/timing-report.json" "$out"/pair-*.json
```

Keep the report with the release evidence before CI artifacts expire. Changes to the thresholds require separate review.
