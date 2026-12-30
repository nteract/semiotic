# Release timing controls

The [timing workflow](../../../.github/workflows/semiotic-4-timing.yml) builds the four release WASM modules once and sends the same files to four fresh Ubuntu runners. Each runner measures every control twice, once with the base first and once with the candidate first, in a fresh Node process each time. A change of CPU or kernel between trials therefore cannot pass for an order effect. The first snapshot, the first control and the side order that goes first are balanced across trials. For a matrix-only startup check, compare the [isolated trials](matrix-local-2026-12-21.json).

The question is how often the **identical-output** p99 rule would flag an unchanged solve, and how often it would catch a large slowdown. The [graduation scorecard](../graduation/README.md) skips timing decisions for byte-identical modules. These diagnostics apply the ordinary identical-output allowance to them deliberately. Neither the historical compiler transition nor the strict-gain comparison is involved.

* **same** uses two instances of one module with identical requests. Each flag is a false alarm under the diagnostic comparison.
* **sparse** repeats one real candidate solve every 49 calls per frame. The delayed calls alternate which side went first. The four trials start at indices 0, 13, 26 and 39, with the same phase for both orders on a machine. About two percent of calls pay the extra cost. This tests a change concentrated near the tail. It need not double p99, since an ordinary call plus another ordinary call can still be faster than an unusually slow base call.
* **doubleSolve** adds the measured latency of a second real solve on the candidate side. Both calls must return identical bytes. A frame within the allowance is a missed detection. This control does not measure sensitivity to small regressions.
* **slowdowns** multiplies the candidate's p50 and p99 from **same** by 1.1 to 2 and counts how many frames would then cross the allowance. Slowing every call by one factor scales both ranks by it, so this needs no extra runs. It covers uniform slowdowns only.

## Candidate warning rule

The [previous run](https://github.com/nteract/semiotic/actions/runs/51840597448) saw 334 of 32,768 unchanged candidate calls above their paired base p99 on the expanded grouped bar and 702 after delaying about 2% of calls. The 1.25× ratio detected none of the eight delays. Test a frequency cutoff halfway between a nominal 1% tail and 2% before considering a new gate.

For each snapshot, count candidate calls strictly above its paired base p99. A trial votes only when that share exceeds 1.5% in **both** orders. Two distinct trials on fresh runners must vote for the same snapshot for a warning. This requires at least 62 of 4,096 calls or 5 of 320 per order. The smaller schedule has coarser resolution. Count false warnings on unchanged controls and detections in each positive control separately. Inspect the `repeated` trial IDs for frequency and `flagged` for the older ratio rule. They use different confirmation rules.

Each entry in `experiments` delays just one snapshot in its own process. Compare expanded grouped bar against stacked bar, initial violin against box, and expanded matrix against treemap. The other state of each target also runs unchanged. Check the neighbor flags separately. A threshold that misses an isolated delay or repeatedly flags unchanged frames needs further investigation. Keep these warnings advisory. The scorecard and graduation policy are unchanged.

## Reading the artifact

Download `semiotic-4-timing-controls` from a completed run and open `timing-report.json`. The workflow summary reports both denominators. Four trials with two side orders give each full control 992 frame comparisons in eight runs. One frame exceeding the allowance flags the entire run. Each of three isolated controls compares four frames per run. An incomplete or mismatched comparison fails the reporting step. A noisy measurement remains in the results.

* `pairs` contains every trial, including the checkout, module hashes, runner, order and nearest-rank p50 and p99 in nanoseconds. Sampling follows the scorecard. Time covers the WASM solve and excludes startup, buffer transfers and output validation.
* New runs record `repeated` for each frame. The summary checks the actual count of timed extra solves against the schedule. `medianFlags` applies each frame's allowance to the measured p50 for comparison with the p99 flags. The forward order is unchanged, sparse, double solve, isolated bars, distribution and layout. Half the trials reverse it. The 22 December runs predate the sparse and isolated controls.
* `rows` groups outcomes by fixture and snapshot. Each of 18 solver families, 12 author controls and 32 headless charts supplies two frames. Two more DAG refinement frames are recorded with `gated: false` and excluded from both denominators.
* `sides` splits the unchanged flags by which side went first, over the same machines.
* `matched` pairs the two orders of the same fixture and snapshot on the same machine, separately for each control. Four trials give 496 gated pairs. Each pair counts once under neither order, base first only, candidate first only or both orders. `trialsWithRepeat` counts machines with at least one frame flagged in both orders. Two runs can each raise an alarm on entirely different frames. A repeat is a diagnostic observation and has no effect on graduation.
* `runs` lists flag counts for each control, machine and side order. Look for concentration on one runner, one starting order or a single fixture before attributing a failure to code. Frames on the same runner share conditions. Eight runs on four machines are too few to establish a low long-term false-alarm rate.

## Fresh CI machines · 22 December 2026

This round and its replication used the earlier schedule, with one side order per machine.

In [run 51093958679](https://github.com/nteract/semiotic/actions/runs/51093958679), **11 of 496 unchanged frames** crossed 1.25×. They flagged **three of four full runs**. The double solve crossed the allowance on 496 of 496 frames. Both matrix snapshots stayed within the allowance in all unchanged trials. No unchanged frame flagged twice.

| Trial | Runner CPU | First snapshot | First side | First control | Unchanged flags | Slowdowns detected |
| ---: | --- | --- | --- | --- | ---: | ---: |
| 0 | Xeon Platinum 8573C | Initial | Base | Same | 0/124 | 124/124 |
| 1 | EPYC 7763 | Expanded | Base | Double | 1/124 | 124/124 |
| 2 | Xeon 6975P-C | Initial | Candidate | Double | 4/124 | 124/124 |
| 3 | Xeon 6975P-C | Expanded | Candidate | Same | 6/124 | 124/124 |

Ten of the eleven flags came from the two candidate-first trials. Both used the same CPU model and kernel. This run cannot separate a runner effect from run order. Repeat across machines with both orders on each CPU model before recommending any change to the timing policy. Ordinary graduation measures affected families, so the full-run rate here cannot estimate the failure rate of a typical pull request.

[All trials](release-ci-2026-12-22.json) retain runner metadata, module and frame hashes and the unrounded p50 and p99 for each side. Within each frame, `trials` follows trial number and each array follows `columns`. Recomputing the report from the four separate uploads reproduced the combined artifact byte for byte.

## Replication

[Run 51096238501](https://github.com/nteract/semiotic/actions/runs/51096238501) used the same four module hashes, frame inputs and output bytes on another four machines. Rebuilding the combined report from the four uploaded trials again matched it byte for byte. The [replication data](release-ci-2026-12-22-repeat.json) uses the same columns as the first round.

| Trial | Runner CPU | First snapshot | First side | First control | Unchanged flags | Slowdowns detected |
| ---: | --- | --- | --- | --- | ---: | ---: |
| 0 | EPYC 9V74 | Initial | Base | Same | 2/124 | 124/124 |
| 1 | Xeon Platinum 8573C | Expanded | Base | Double | 2/124 | 124/124 |
| 2 | EPYC 7763 | Initial | Candidate | Double | 5/124 | 124/124 |
| 3 | EPYC 7763 | Expanded | Candidate | Same | 3/124 | 124/124 |

**Across both rounds**, 23 of 992 unchanged comparisons (2.3%) crossed the allowance at p99, enough to flag seven of eight full runs. None of those 23 crossed it at p50. All 992 double solves were detected. The initial tile-map frame and expanded gauge frame flagged twice each. The expanded funnel frame flagged three times. Neither matrix frame flagged.

As a sensitivity check, reversing the labels on the unchanged measurements puts 18 base p99 values more than 25% above the candidate, across seven runs. This uses the same samples and adds no independent trials. A few unusually slow calls on either side can change which frames trip the limit.

The four candidate-first trials accounted for 18 flags and the four base-first trials for five. Only the EPYC 7763 ran both orders, with one base-first trial and two candidate-first trials. That motivated running both orders on each machine.

## Both orders on each runner · 25 December 2026

In the first five completed rounds of the new schedule, **122 of 4,960 unchanged frames flagged 37 of 40 runs**. The same frame crossed the allowance in both orders on only 6 of 2,480 matched pairs. Those repeats were spread over five of the 20 runner trials. Requiring a repeat would still leave false alarms. Every real double solve crossed the allowance in both orders.

| Workflow | Unchanged flags / 992 | Runs flagged / 8 | Base first only | Candidate first only | Both orders | Trials with a repeat / 4 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| [51735130139](https://github.com/nteract/semiotic/actions/runs/51735130139) | 15 | 7 | 6 | 7 | 1 | 1 |
| [51739018494](https://github.com/nteract/semiotic/actions/runs/51739018494) | 21 | 7 | 5 | 10 | 3 | 2 |
| [51741039395](https://github.com/nteract/semiotic/actions/runs/51741039395) | 31 | 8 | 17 | 12 | 1 | 1 |
| [51747184522](https://github.com/nteract/semiotic/actions/runs/51747184522) | 28 | 7 | 16 | 10 | 1 | 1 |
| [51803850205](https://github.com/nteract/semiotic/actions/runs/51803850205) | 27 | 8 | 16 | 11 | 0 | 0 |

The [paired measurements](release-ci-2026-12-25.json) share the four module hashes, frame inputs, outputs and sampling settings. The archive records each workflow’s tested checkout and report digest. Each frame’s `timings` follows `runs` in order, with values in `columns` order. Group by workflow, trial, fixture and snapshot before comparing sides. Each report was recomputed from its included pairs. Rebuilding the fifth report from the four separate trial uploads also matched the combined artifact byte for byte.

The one-sided counts split 60 to 50, with different orders leading in different rounds. On the same data a p50 comparison would flag 2 of 4,960 unchanged frames. Scaling every candidate call to 1.5× gives 4,958 detections at p50 and 4,736 at p99.

## Occasional extra work · 25 December 2026

[Run 51829507604](https://github.com/nteract/semiotic/actions/runs/51829507604) added a second real solve to roughly one call in 49. The [paired measurements](release-ci-2026-12-25-sparse.json) use the same ordering as the preceding archive. The last column counts timed repeats for that frame and run. Rebuilding the complete report from the four runner uploads matched the combined artifact byte for byte.

| Control | p50 flags / 992 | p99 flags / 992 | Runs flagged by p99 / 8 | Same frame flagged in both orders / 496 |
| --- | ---: | ---: | ---: | ---: |
| Unchanged | 0 | 22 | 7 | 0 |
| One extra solve every 49 calls | 1 | 633 | 8 | 265 |
| Two solves on every call | 992 | 992 | 8 | 496 |

A median alone missed almost every occasional delay. A p99 comparison flagged 63.8% of those frames, including 176 of 192 physics comparisons and none of the 16 arc or 16 layered DAG comparisons. Requiring a repeat in both orders would have eliminated all unchanged flags here but also discarded 103 pairs with just one sparse flag. A slowdown on a single frame can therefore escape even though all eight runs with delays on every frame raised an alarm. Repeat the experiment before proposing a new policy. These controls leave graduation unchanged.

## Isolating a single delay

In [the first isolated run](https://github.com/nteract/semiotic/actions/runs/51838351925), none of the eight orders detected the deliberately delayed snapshot. Each candidate had 83 or 84 extra solves in 4,096 calls. Its p99 increased in every comparison but stayed below the 1.25× allowance. No other snapshot raised a flag in those isolated runs. The full sparse sweep flagged 642 of 992 comparisons. The contrast shows why the whole-run result alone cannot tell us whether a specific regression would be detected.

Subsequent reports also count the calls on each side strictly above that comparison's base p99. Compare the expanded grouped bar's counts with its unchanged control. Equal times at the cutoff do not count. These frequency counts are diagnostic and set no additional pass condition.

The full sweeps slow every gated frame in the positive controls. In the additional `isolated` run, only the expanded grouped bar repeats a candidate solve every 49 calls. Its original snapshot and both stacked bar snapshots run normally in that process. The report checks all four input and output hashes, sample sizes and actual repeat counts against the full sweeps. A flag on an unchanged neighbor goes in `unrelated` and cannot count as a detection. Each runner uses both side orders.

For each control, `confirmation` lists the distinct trial indices where a fixture and snapshot exceed the p99 allowance in at least one order. Count one vote per machine in the CI matrix. The local reproduction reuses a machine and cannot demonstrate independence. The table below recounts the full sweeps of [the first sparse run](https://github.com/nteract/semiotic/actions/runs/51829507604) and [its replication](https://github.com/nteract/semiotic/actions/runs/51832063288), before the isolated run was introduced. Each column counts distinct snapshots out of 124. Both rounds flagged all 124 double solves on every machine.

| Minimum machines flagging the same snapshot | Unchanged, first | Unchanged, repeat | Sparse, first | Sparse, repeat |
| ---: | ---: | ---: | ---: | ---: |
| 1 | 20 | 20 | 115 | 116 |
| 2 | 2 | 4 | 107 | 106 |
| 3 | 0 | 0 | 84 | 86 |
| 4 | 0 | 0 | 62 | 61 |

For diagnosis, keep the first flag and repeat the identical fixture, snapshot and binaries in the opposite order and on fresh machines. Prioritize investigation when two or more machines flag the same snapshot. Retain single-machine results as unresolved, including runner details and the base tail. Requiring three machines would have hidden 40 and 38 of the sparse regressions respectively. Avoid treating a quiet rerun as a pass on a prior failure. Graduation still uses the original scorecard. A policy change needs separate review.

## Smaller slowdowns

Scaling the 992 unchanged comparisons from the two December 22 rounds shows what the 1.25× allowance would catch. The first row is the false-alarm rate.

| Uniform slowdown | Over the allowance at p50 | Over the allowance at p99 |
| ---: | ---: | ---: |
| 1× | 7 (0.7%) | 23 (2.3%) |
| 1.1× | 60 (6.0%) | 81 (8.2%) |
| 1.25× | 513 (51.7%) | 540 (54.4%) |
| 1.4× | 992 (100%) | 942 (95.0%) |
| 1.5× | 992 (100%) | 966 (97.4%) |
| 1.75× | 992 (100%) | 991 (99.9%) |
| 2× | 992 (100%) | 992 (100%) |

A slowdown equal to the allowance is caught about half the time, as expected. At p99 the rule can still miss a 1.5× slowdown when the base has an unusually slow call. At p50 the same limit raised a third as many false alarms on these samples and missed nothing from 1.4× up. It would not see a change that slows only the tail. That makes p50 worth testing beside p99 in a separately reviewed policy change. The current limits stay as they are.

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

## Sample counts and replication

For each of 1.25%, 1.50%, 1.75% and 2.00%, the report’s `sensitivity` rows count a frame only when both orders strictly exceed the cutoff on at least two distinct trials. Separate the 32 frames with 320 observations from the 92 with 4,096. The 1.50% minimum counts are 5 and 62. With 320 observations, 1.25% also needs 5. Treat these neighboring cutoffs as a sensitivity check and leave the graduation gate unchanged.

Replaying the four [existing trial artifacts](https://github.com/nteract/semiotic/actions/runs/51849715946) at 1.50% recovered all 124 sparse delays and 124 double solves with zero unchanged warnings. At 2.00% the sparse counts fell to 31 of 32 and 91 of 92. Each fresh workflow measures four new trials. Inspect unchanged controls, isolated neighbors and the real candidate before interpreting any warning.

### Four-runner replication on 25 December

Rebuilt the [four fresh timing pairs](https://github.com/nteract/semiotic/actions/runs/51857403921) for the review kit at `8c34af8e2d53e5201f04d34be9deeca3e8f0e634`. The local JSON report matched the workflow artifact byte for byte. Two runners reported Intel Xeon Platinum 8573C processors and two reported AMD EPYC 7763 processors. All used the same modules on both sides. Only the positive controls add work.

| Samples per frame | Frames | Unchanged warnings | Intermittent delays detected | Double solves detected |
| ---: | ---: | ---: | ---: | ---: |
| 320 | 32 | 3 | 31 | 32 |
| 4,096 | 92 | 0 | 90 | 92 |

At 1.50% the three unchanged warnings were the expanded layered DAG and both circular snapshots. The intermittent misses were the initial layered DAG, axis labels and bump chart. Raising the cutoff to 1.75% removed the three false warnings but reduced intermittent detections to 28 of 32 and 89 of 92. The two sample budgets cover different fixtures, so these counts cannot isolate the effect of sample size.

The isolated violin and matrix delays repeated on all four trials without a confirmed neighbor. The isolated expanded grouped bar repeated on none. The delayed counts in its four order pairs were (122, 41), (75, 53), (58, 62) and (38, 48) out of 4,096 calls per order. The pooled rate of 497 in 32,768 exceeds 1.50%, yet no pair reaches 62 on both sides. Pooling would hide that disagreement.

The [matched replay](#matched-replay-on-30-december) repeats these cases at both budgets. Reproduce any suspected regression against the actual base and candidate modules before treating it as a release blocker.

## Dashboard replay

On 29 December the [dashboard rehearsal](../RELEASE-CANDIDATE.md) revisited the three repeated unchanged warnings above, plus the axis solver that changed in the dashboard build. The [base artifacts](https://github.com/nteract/semiotic/actions/runs/52582996996) came from `6f23b477`, before the formatting and texture changes. The [timing build](https://github.com/nteract/semiotic/actions/runs/52620624944) used `4359418a`. Its static module matched the review kit byte for byte. The network module from the base's offline network example was identical to the candidate's. The static module differed. All six requests returned identical bytes between builds.

The [compressed JSON](dashboard-timing-2026-12-29.json.gz) contains the paired nanosecond samples, module and frame digests, runner, order, ranks and counts. Each row below shows candidate calls above that run's base p99 in the first comparison. The columns are trial indices in execution order. Trials 0 and 2 start with the initial snapshot, 3 and 1 with the expanded one. These are fresh Node processes on **one Apple M3 Pro**. They cannot supply independent runner votes.

| Frame | Calls per side | 0 · Base first | 2 · Candidate first | 3 · Candidate first | 1 · Base first |
| --- | ---: | ---: | ---: | ---: | ---: |
| Layered DAG, initial | 320 | 1 | 8 | 7 | 4 |
| Layered DAG, expanded | 320 | 1 | 5 | 1 | 4 |
| Circular, initial | 320 | 5 | 0 | 1 | 5 |
| Circular, expanded | 320 | 0 | 3 | 3 | 4 |
| Axis labels, initial | 4,096 | 146 | 38 | 515 | 10 |
| Axis labels, expanded | 4,096 | 75 | 42 | 533 | 11 |

The axis p99 rose from 958 to 1,209 ns and from 1,000 to 1,292 ns in trial 3. Of those 515 and 533 overruns, 505 and 525 occurred in the first quarter of the timed samples. Trial 1 reversed the difference. The largest axis ratio was 1.083× on the full repeat and 1.045× in isolation. Neither isolated snapshot reached 62 overruns in any order. The initial excursion warrants keeping the trace. These replays did not establish a reproducible slowdown. The graduation limits are unchanged.

To inspect the file, run `gzip -dc evidence/dashboard-timing-2026-12-29.json.gz` from the experiment directory. Under `replay`, `ci` and `repeat` compare the two builds, `unmodified` compares two instances of the candidate, and `isolated` and `isolatedSame` repeat those comparisons for axis labels alone. Each frame's `rawNs.base[i]` and `rawNs.candidate[i]` are a pair. The first side alternates between calls.

To reproduce from the repository root, set `BASE_CHECKOUT` and `CANDIDATE_CHECKOUT` to clean checkouts of the two revisions. Build both with the pinned compiler. Compare module hashes before interpreting a new run. Platform and build path can affect the bytes. For another warning, pass the fixture IDs in the timing report, without a snapshot suffix. A trace always runs both snapshots, refuses different answers and never injects a delay.

```sh
set -eu
out=$(mktemp -d)
root=experiments/semiotic-4
bash "$root/graduation/build-wasm.sh" "$BASE_CHECKOUT" "$out/base"
bash "$root/graduation/build-wasm.sh" "$CANDIDATE_CHECKOUT" "$out/candidate"
for trial in 0 2 3 1
do
  node "$root/scripts/measure-release-timing.mts" trace "$out/base" "$out/candidate" \
    "$trial" "$out/trace-$trial.json" layered-dag circular axis-labels
done
```

## Matched replay on 30 December

[Run 52788907884](https://github.com/nteract/semiotic/actions/runs/52788907884) tested the diagnostic change at `aec805574` on four fresh Ubuntu machines with Node 22.23.2. Each machine used identical modules, inputs and answers in both orders at both budgets. In a separate process per case, only the target snapshot repeats a candidate solve every 49 calls. The opposite snapshot stays unchanged. The grouped bar also has a stacked bar neighbor. These controls measure detection reliability. They use the pre-dashboard build.

The table counts machines where **both** starting orders exceeded 1.5% above the paired base p99. Two votes confirm a warning. Each entry has four opportunities.

| Isolated delay | 320 samples | 4,096 samples |
| --- | ---: | ---: |
| Initial layered DAG | 4 | 4 |
| Initial circular | 4 | 4 |
| Initial axis labels | 2 | 3 |
| Initial bump | 3 | 2 |
| Expanded grouped bar | 1 | 1 |

Neither budget confirmed any of the 12 unchanged snapshots or seven undelayed neighbors. The three earlier unchanged warnings did not recur. At 320 samples, 10 of 48 unchanged pairs exceeded the threshold only with base first, 12 only with candidate first and two in both orders. At 4,096 the split was two, two and zero. Each budget detected four of the five delays. More samples reduced one-sided false signals here. They did not resolve the grouped bar miss.

Grouped bar counts, in trial order as (base first, candidate first), were (10, 6), (5, 4), (3, 7), (4, 8) at 320 and (116, 130), (43, 71), (83, 45), (60, 124) at 4,096. The cutoffs were 5 and 62. Of the 83 injected calls in the last trial at 4,096, only 18 exceeded the base cutoff in one order and 82 in the other. The faster side varied by trial. Keep the warning advisory and the graduation limits unchanged.

The [compact archive](release-tails-2026-12-30.json.gz) retains each machine, hashes, ranks, counts and paired timings for every injected call, every base call at or above p99 and every candidate overrun. Each `tailNs` row gives the zero-based call, base ns, candidate ns and whether a solve was added. The full `timing-repeat.json` in CI has SHA-256 `cf8e5ba266bbe19e02d0e0c918e9d2e9df7be160d076861f259f22c7f69bf3d1`. Recomputing from raw samples matched the workflow report byte for byte.

To reproduce with the WASM directory from [Reproduction](#reproduction), run these commands from the repository root. Use the workflow to obtain independent machines.

```sh
script=experiments/semiotic-4/scripts/repeat-release-timing.mts
for trial in 0 1 2 3
do
  node "$script" trial "$out" "$trial" "$out/repeat-$trial.json"
done
node "$script" summary "$out/timing-repeat.json" "$out"/repeat-*.json
node "$script" archive "$out/tails.json" "$out"/repeat-*.json
gzip -9nc "$out/tails.json" > "$out/tails.json.gz"
```
