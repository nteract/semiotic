# Semiotic 4 work remaining

Start with a chart someone already uses. Change its data, read it without a mouse, export it, then try to explain the same observation to a colleague. A migration is successful when the reader can still make the decision they came for.

This is the work queue for the [reader guarantees proposal](../../rfcs/001-semiotic-4-reader-guarantees.md). Keep the IDs stable. Split a broad item when one behavior ships. Check off only the tested part, link the evidence and leave exclusions visible. The [chart report card](../../scripts/lib/v4-docs-report-card.mjs) tracks capabilities per chart. This list tracks missing work across charts. Neither measures the percentage of a release that is complete.

## Starting point

At `35f3e9b6e` on the experiment branch, compared with Semiotic 3.15.2. Keep this snapshot fixed when recording progress. Recount from [chart support](../../docs/src/v4/chartSupport.js), [feature support](../../docs/src/v4/featureSupport.js) and the report card when resetting the baseline.

* Of 65 v3 tools, 42 have a same-name mount and seven have a different migration destination. Twelve have a headless implementation and four still need a destination. Additional v4 views bring the mounted inventory to 52. A matching name says little about matching props.
* All 52 mounts have a keyboard path, selectable table, observed state and automated accessibility checks. There are 54 native styled exports. Canvas covers 47 views and SVG 13 in the browser. Three have limited hydration evidence. None has verified fidelity for every rendering path or a completed screen-reader study.
* Across 70 report entries and 112 checks, 45 participate in Rust ranking, ten adjust defaults, eight can be suggested from fields, eight have ready MCP generation and 21 participate in the metaphor atlas. Editable source generation covers three. Two support a portable communication specification. One has replaceable geometry.
* Twelve offer a bounded window, eight transitions and two an automatic still direction cue. A live replacement, an incremental input and bounded retention are three different promises.
* The [formal claims](contracts/formal-claims.md) register covers [19 families](graduation/claims.json) at pinned revisions. Keep implementation tests, exact-revision certificates and human findings separate.

## Checkpoint · 19 December 2026

At [`a877c9467`](https://github.com/nteract/semiotic/commit/a877c94672fb9e099a05092c90b7c75acbd7ff87), the strongest evidence is for preserving a reading when the data changes or a request fails. The next release decision depends on whether someone can migrate, operate and explain a whole dashboard. Keep the starting snapshot above fixed.

* **What changed.** [Coverage #1893](https://github.com/nteract/semiotic/pull/1893) added paired controls for supplied rankings and eleven physics recipes. [Runtime #1894](https://github.com/nteract/semiotic/pull/1894) lets valid empty feeds wait while refusing malformed inputs, retires trapped engines and bounds native rendering. [Chart answers](contracts/chart-communication.md) retain the count of tied extremes, cite up to eight rows and reject a stale callout even if a replacement source reuses the revision number.
* **What was verified.** [Lab #28](https://github.com/nteract/semiotic-math-lab/pull/28) and [standing certification](https://github.com/nteract/semiotic/actions/runs/50541025231) bind the registered claims for 19 families to this runtime. The [proof boundaries](contracts/formal-claims.md) matter. Theorems concern specified models. A successful replay checks a particular result. Reader understanding needs its own test.
* **What got faster.** All 124 measured frames matched their baseline bytes. Taking the median candidate/base p99 ratio per frame across the available CI attempts, then the median across frames, gives 0.876 for 22 physics recipe frames, 0.986 for 30 direct network frames and 0.994 for 64 headless chart frames. The clearest gain is in recipe compilation and solving. These measurements cover WASM calls. They cannot establish end-to-end dashboard latency.
* **What remains uncertain.** [Attempt 10](https://github.com/nteract/semiotic/actions/runs/50536549765/attempts/10) passed all checks together. Nine earlier attempts on the same artifacts exceeded a timing limit on varying frames. The initial matrix frame also warrants investigation even though it passed. Its median p99 ratio was 1.152 in CI and 0.978 in ten isolated local replays of the same binaries. See P2 below.
* **Adoption.** The [report card](../../scripts/lib/v4-docs-report-card.mjs) still counts 52 mounts. Of 65 v3 tools, 42 have a same-name mount, seven have another destination, twelve have headless geometry and four lack a migration path. Twenty entries accept incremental input, twelve offer bounded retention and only three have limited hydration evidence. All 52 mounts have keyboard and automated accessibility coverage. Completing the task with assistive technology remains open.

## First milestone · migrate an ordinary dashboard

Use a sales table with out-of-order days, a missing reading, refunds, tied regions, repeated categories and one late correction. Show a multi-series trend, ranked horizontal bars, a scatterplot and a distribution. Brush the interval, find the same region in every view and explain the change from the keyboard. Keep a readable first response before JS. Compare the same IDs, values, exclusions, labels and units after hydration, a push, resize, restyle and native export.

| ID | Status | Smallest behavior to close | Evidence needed |
| --- | --- | --- | --- |
| O1 | Verified locally | Stable bar ranking by signed value or magnitude, horizontal projection, zero target and gap-local line ordering | [Native scene](crates/static/tests/semantic_scene.rs), [packed browser](scripts/check-static-host.mjs), [v3 reference](scripts/check-v3-profile.mjs) |
| O2 | Partial | [Named lines](contracts/line-ingestion.md), gaps and epoch conversion covered. Finish multi-series area, date formatting, zones, curves and end labels | Replay a late point, duplicate time and hidden series. No line crosses a missing interval or changes series color |
| O3 | Partial | [Explicit reduction and source IDs](contracts/v3-react-profile.md), grouped and diverging stacks in both orientations. Carry the trace into native export and live bar owners | Reconcile the exported contributors with the filtered total at the same revision |
| O3a / C1a | Verified locally | [Trace regional totals](contracts/v3-react-profile.md#tracing-a-correction) by source ID, unit, revision, filter and omission. Replay a refund correction and recover mean and normalization denominators | [Packed profile](scripts/check-v3-profile.mjs), [dashboard](../../docs/src/v4/TransactionScatterDemo.jsx), [browser replay](../../scripts/lib/check-v4-transactions.mjs) |
| O4 | Partial | Symbol per row, regression shorthand and custom marks | Verify ink, hit targets, observation IDs and exclusions across renderers |
| O4a | Verified locally | [Explicit scatter area or radius scales and exact coincidence counts](contracts/live-scatter.md#sizing-and-coincident-readings). Keep zero, missing and overlapping observations distinct through resize, correction and eviction | [Native geometry and hit tests](crates/cli/tests/semantic_scene.rs), [WASM](scripts/check-wasm-parity.mjs), [packed SVG, Canvas and worker](scripts/check-browser-host.mjs) |
| O4b / C1b | Verified locally | [Trace histogram bars and heatmap cells](contracts/chart-updates.md#tracing-a-bin) to retained IDs, weights, units and omissions. Reconcile overlapping points with occupied cells before and after a refund moves | [Native edges and eviction](crates/static/src/count.rs), [packed trace](scripts/check-packed-chart-feeds.mjs), [mounted correction](scripts/check-mounted-counts.mjs), [transaction replay](../../scripts/lib/check-v4-transactions.mjs) |
| O5 | Partial | Grouped vertical boxes share a value scale. Finish the other ordinal summaries, radial projection and explicit scale limits across filtered views | Compare quantiles, outliers, missing bins, axis orientation and pointer targets with v3 |
| O5a / C1c | Verified locally | [Trace grouped box plots](contracts/chart-solvers.md#tracing-a-box-plot) through a correction and an empty date filter. Keep ties, zeroes, outliers, missing amounts and filtered rows distinct | [Ranks and omissions](packages/control-ts/check-box-plot.mts), [scale and inset](crates/chart-solvers/tests/geometry.rs), [native SVG](crates/static/tests/solver.rs), [packed Canvas](scripts/check-solver-mounts.mjs), [browser replay](../../scripts/lib/check-v4-transactions.mjs) |
| O6 | Open | Axis formatting, tick density, legend filtering, labels, responsive margins and tooltip customization | Test long localized labels, narrow plots, theme changes and consistent table, tooltip and export units |
| M1 | Partial | [Five chart conversions](contracts/v3-react-profile.md) and two React wrappers. Field-based scatter sizing covers the released radius defaults. Extend fitted views. Distinguish portable options, host callbacks and refused inputs with a field path and remedy | Run real released server fixtures and browser interactions. Cover old defaults, unsupported props, ref updates and clipping |
| M1a | Open | Check legacy defaults against 3.15.3 alongside the pinned 3.15.2 reference | Compare omitted, automatic and numeric legend margins on a narrow plot. Exercise both node ID accessor spellings. Show a migration diagnostic for any change to the plot, key or selection before changing a default |
| M2 | Open | Decide the destination of BigNumber, Minimap, Ridgeline and CalendarHeatmap. Document renamed tools and replacement recipes | Give each v3 tool a tested import, conversion or explicit limitation. Verify against the current stable package as well as the pinned reference |
| M3 | Open | First-install and upgrade paths for JS, React, Vue, Angular, Rust and Python | Use packed artifacts in clean projects. Test SSR, hydration, errors, disposal, version skew and feature discovery |
| M4 | Open | Image export and renderer comparison by feature | Compare SVG, Canvas, server, PNG and native outputs for marks, text, clipping, themes, annotation placement, evidence and fallback. Record unsupported combinations |

**Dashboard evidence.** [Released comparisons and packed conversions](scripts/check-v3-profile.mjs) cover two regions, a missing day, a late refund and explicit aggregation. [Native cases](scripts/native-chart-requests.mjs) share the portable inputs. [Browser checks](scripts/check-static-host.mjs) compare the table, marks and tooltip with native output.

**Next up · C2 and H2.** Carry the same date interval and pinned region into the trend and ranked bars. Keep the pin when the order changes, and distinguish it from a temporary hover.

### The next dashboard test

Ask **which region leads after the refund, and which orders account for the change?** Start with the existing [transaction demo](../../docs/src/v4/TransactionScatterDemo.jsx). Use the same records for all four views. Treat the following as proposed acceptance tests.

1. **Trace the distribution (O5a, C1c).** The longer ledger in the [transaction demo](../../docs/src/v4/TransactionScatterDemo.jsx) shares a day cutoff and region filter across totals, boxes, points and cells. Moving the refund from North (−$5) to South (−$7) changes North's median from $25 to $30 and South's from $27 to $26. The refund joins Wholesale as an outlier. An empty interval clears all the readings. The cutoff is a keyboard slider. A two-ended brush and cross-view pin remain open.
2. **Coordinate the views (C2, H2).** Brush dates and pin a region from the keyboard. Reorder the bars while a correction arrives. The table, focused mark, tooltip, pinned selection and answer must either agree at one revision or explain what went stale. Repeat on a phone with tap, lock and dismiss. A transient hover must leave the pin intact.
3. **Carry the result across hosts (M1, M3, M4).** Compare the released 3.x source, first server response, hydrated chart, resized browser and native export. Check the winning IDs and actual annotation text and position. Include an ID-only anchor, a coordinate control, a missing ID and a source replacement with a reused revision. Report unsupported options with a field path and a remedy.
4. **Explain the change (I2, A1, H1).** Preserve the original question when recommending a different view. Show what the new view reveals and what it hides. Ask a reader to locate the changed order, explain the reversal and repeat the task on unfamiliar data. Record wrong answers and recovery separately from automated checks.

Run P2 alongside this work. Revisit the remaining catalog and migration decisions when this exercise identifies a concrete missing capability.

## Next work across frames

| ID | Work remaining | Test that earns completion |
| --- | --- | --- |
| C1 | Extend [bar](contracts/v3-react-profile.md#tracing-a-correction), [bin](contracts/chart-updates.md#tracing-a-bin) and [box](contracts/chart-solvers.md#tracing-a-box-plot) traces to ordering, other summaries, hierarchy and joins | Follow a source ID into a group, recover its contributors, denominator, unit and omission reason, then repeat after a correction |
| C2 | ChartGrid, ContextLayout, small multiples, linked brushes, legends, selection and controls | A keyboard filter changes four views at one revision. Focus survives a reorder and eviction is announced |
| C2a | Extend [single shared selection](contracts/interaction.md#linked-selection) to independent named filters and a persistent pin | Replay a v3 linked dashboard through a framework host and a plain JS host. Clearing a hover or a date filter leaves the other clauses intact. Reentrant listeners see one coherent change and no feedback loop |
| C3 | Make an annotation usable as a mark or chart. Extend custom geometry beyond one view | Promote an annotated trend to its own chart and back. Preserve evidence, shape, hit area, selection, accessibility and static export |
| F1 | Interactive ForceDirectedGraph and ProcessSankey, network edge navigation, pan and zoom, extra geographic projections | Follow an edge through relayout and a geographic selection through reprojection. Verify hover, focus and dismissal after zoom and resize |
| F2 | Resolve the ten headless physics tools and custom simulations | Mount or document a supported alternative for each. Compare pause, deterministic replay, constraints and a no-motion reading |
| S1 | Extend bounded ingestion, corrections, interruption and stable layouts | Follow a connection from stacked bars to Sankey, map and tree. Budget displacement, preserve identity and state when stability would mislead |
| S1a | Replay a burst after a pause or reconnect | Replay the same late event, rejected batch and eviction after restoring state. Compare retained IDs, dropped counts, watermark, revision and the presented answer. Document backpressure and how to recover when replay is incomplete |
| S1b | Measure worker hit testing and frame transfer before expanding the protocol | Compare direct and worker hits during resize, lag and pause. Record bytes and latency. Keep the [one-step delta rule](packages/browser/src/frame-policy.ts) until the lab checks any replacement rule and its skipped-revision recovery |
| S2 | Extend [motion annotations](contracts/motion-annotations.md) and density tests | Compare speed, velocity, trajectory and rotation with playback off. Suppress cues that hide marks. Explain crowded bars, occlusion and weak separation |
| I1 | Broaden [insight detection](contracts/insights.md) beyond the built-in 2×2 rate reversal | Test temporal, distributional, comparative, hierarchical, network, geographic and multidimensional patterns with positive and adversarial tables |
| I2 | Rank a view or arrangement over changes in evidence, intent and reader skill | Compare current cost, lost answers and switching cost over updates. State assumptions and provide a counterexample for every rejected shortcut |
| I3 | Teach via [chart metaphors](contracts/chart-metaphors.md), shared color, annotation and cross-highlighting | Three readers meet the same table. Show a familiar bridge, a higher-order reading, a case where the metaphor fails and when the bridge can be retired |
| A1 | Extend MCP, observable answers and editable source across frames | Run first-attempt tasks from clean installs, inspect actual marks and refusals and check emitted code across frameworks |
| A1a | Adapt the [3.x generation and grounding tasks](../../evals/README.md) to the dashboard | Compare image-only, combined and evidence-only answers before and after the refund. Include an unanswerable question. Record incorrect claims, abstentions, citations and repair attempts separately for each version |
| P1 | Extend revision-bound Lean claims to consistent publication, honest aggregation, reachable evidence and planning under change | Enumerate small counterexamples, connect each theorem to a runtime comparison and certify the exact source. Keep human claims out of the proof |
| P2 | Establish how often the [graduation comparison](graduation/README.md) raises a false alarm or misses a slowdown | On fresh runners, pair identical binaries and a deliberately slowed control. Record per-frame and whole-run failure rates, runner details, p50 and p99. Isolate matrix startup and run order. Publish all trials and detection results before proposing a separately reviewed policy change. Preserve existing limits during diagnosis |
| H1 | Measure attention, trust, literacy transfer and accessibility | Test novelty and decoration against first look, accuracy, confidence, return visits and delayed transfer. Include screen-reader users and unfamiliar charts |
| H2 | Keep linked interactions usable across touch, keyboard and assistive technology | Test [linked selection](contracts/interaction.md#linked-selection) alongside an independent date brush and legend filter. Verify focus, spoken filter state, a non-color cue, touch dismissal, and an announced eviction on the same task |

Suggested allocation for the next cycle is 30% ordinary charts and migration, 25% transformations and composition, 20% streaming and legibility, 15% insight and learning, and 10% developer and reader studies. Adjust when the dashboard exposes a blocker. Prefer one shared implementation with evidence in several hosts.

## Evidence log

* **O1 · chart order and migration.** [Static requests](contracts/static-chart.md) and the [v3 converter](contracts/v3-react-profile.md) use one Rust display order for image, table, annotation targets and navigation. Retention uses ingestion order. Negative tests cover conflicting scales and order settings. The [Canvas and SVG comparison](scripts/check-canvas-defaults.mjs) exercises a reorder, keyboard reading, hover and resize. Checked against the 3.15.0 and 3.15.2 server renderers. See O2 and O3 for multi-series and repeated categories.
* **C1 · first ordering distinction.** A sorted chart reports the sorting rule and last retained ID. A latest-arrival annotation stays with the arriving record even if it enters at the top of a ranking. A [regression check](scripts/check-annotation-types.mjs) also distinguishes a late input from the end of a line. Contributor and unit records remain open.
* **O4b / C1b · orders behind the cells.** Five plotted orders occupy four cells. Moving the refund to day 3 leaves five orders in three cells. The zero gift still counts and Pending stays out. [The demo](../../docs/src/v4/TransactionScatterDemo.jsx) checks membership against the drawn point IDs after each filter and correction. Each owner has its own revision. A shared revision across charts and a native exported trace remain open.
* **Report correction.** GeoFrame and GeoCustomChart both accept incremental patches. [Tests](scripts/check-geo-frame.mjs) cover rejection, recovery and retention of an untouched point. The other five map mounts still accept replacements. This corrects the incremental-input count from 18 to 20 without adding a new chart.
* **I2 · why plan for change.** In [the view comparison](scripts/measure-view-evidence.mjs), withholding individually sufficient views leaves 57 questions. Arrangements recover ten, 41 cannot be answered from the remaining evidence and six lack partial views. In 2,602 of 7,063 individual cases the current snapshot can still be answered even though no general solution exists. Retest on update before carrying a recommendation forward.

### What changes when the reader learns a new chart?

Run `node scripts/measure-view-updates.mjs` from this directory. Across all 64 four-stop forward timetables, each of six links can change once, giving 384 directed edits. Ask whether A connects directly to D. Start with a reader who can use a reachability grid, a count of links and a count of routes skipping one stop. Then give them the ability to read a route diagram.

The table charges one unit per panel, summed across all 64 initial cases. A lost answer means that refreshing the existing panels leaves two possible timetables with opposite answers. Switches count how often replanning would choose different panels. The first policy uses the current recommender. The other two are comparisons computed by enumeration.

| Reader | What must the plan cover? | Total cost | Lost answers | Lost despite unchanged truth | Switches |
| --- | --- | ---: | ---: | ---: | ---: |
| Grid and counts | Current data | 100 | 90 | 81 | 164 |
| Grid and counts | Current data and any one edit | 159 | 0 | 0 | 164 |
| Grid and counts | Every timetable | 192 | 0 | 0 | 0 |
| Also reads routes | Current data | 64 | 56 | 55 | 112 |
| Also reads routes | Current data and any one edit | 64 | 0 | 0 | 32 |
| Also reads routes | Every timetable | 64 | 0 | 0 | 0 |

For example, start with AB, AC and BD. The grid and link count establish that there is no direct AD service. Add BC. The answer stays the same, but the updated grid and count now also fit AB, AD, BC and BD. A count of services that skip one stop distinguishes the two timetables.

Once the reader can read the route diagram, one panel suffices for every timetable. The current tie breaker still sometimes chooses a more fragile one-panel view. **I2 should test continuity as a tie breaker before charging readers for extra panels.** These are counts of evidence failures under fixed costs. Reader comprehension, a production policy and a Lean proof remain open.
