# Add a chart or extend a chart in Semiotic 4

Use this guide for one bounded behavior on the protected `experiment/semiotic-4-rust-lean` branch. Suitable assignments reuse an existing owner for data, geometry and updates. The author can implement a new view of that geometry, an optional presentation feature, or a typed adapter. A new solver, objective, wire format, accessibility model or proof needs a separate design decision. [Repository agreements](../../../../AGENTS.md) · [Workspace commands](../../README.md#contributor-workflow)

## Choose a slice

For a changing chart, trace one reading across an update that keeps the same ID but changes its value. Compare the table, keyboard and pointer reading, listener state and cited answer at the same revision. Include a pause or a rejected update. See the [packed live-window case](../../scripts/live-window-reading.mjs) and [proposed transition criteria](../../../../rfcs/001-semiotic-4-reader-guarantees.md).

Start at the current v4 base. Read the v3 implementation, the v4 package export and its owner, and the handbook support record. Run the current entry point with your proposed example. List the behavior that already works and the first visible result that is missing. Histogram, heatmap and waterfall already have mounted charts with initial data and push. An archived demo, a frame membership or a layout recipe can help locate the implementation. Check which package a user can actually install or build. [Chart support records](../../../../docs/src/v4/chartSupport.js) · [Data and push contracts](../../contracts/chart-updates.md) · [Published packages and notebook downloads](../../contracts/native-delivery.md)

For a new assignment, write down the user question, the entry point and host, one distinguishing input, expected marks and source IDs, and one explicit limit. These three shipped features illustrate how to specify a new assignment. All 32 chart solver keys have Canvas mounts. Extend the named mount when adding a reading or presentation option. The [solver contract](../../contracts/chart-solvers.md#browser-mounts) lists entry points, replacement semantics and the tile imagery boundary.

| Shipped example | Owner and user-visible acceptance case |
| --- | --- |
| **Leaf-only treemap.** Show the sizes of the leaves of one authored hierarchy. | Start with the existing treemap layout and the selected candidate's rectangles. For a root with leaves A=1 and B=3, paint two identifiable leaves. The area of B is three times the area of A (the default native scene yields 51,324 and 153,972 square units). Compare each painted rectangle with the owner's actual bounds. A root with two children contributes no third leaf mark. Check an update against the same hierarchy built fresh. State the accepted update shape and surface in the assignment. [V3 component](../../../../src/components/charts/network/Treemap.tsx) · [V4 hierarchy contract](../../contracts/network-families.md) · [Existing rectangle reader](../../examples/network-author/drawing.js) |
| **Feature: waterfall connectors.** Show where one step ends and the next begins. | Use the retained waterfall geometry. With opening balance 20, capacity 2 and deltas +6, −3, +8, only the last two bars remain. An enabled connector spans their gap at balance 23. An empty or single-bar chart has zero connectors. Check that disabling the feature preserves prior bars, table rows and hit targets. [V3 controls](../../../../src/components/charts/xy/WaterfallChart.tsx) · [V4 owner and view](../../packages/layout-feed/waterfall-view.mjs) |
| **Feature: opt-in heatmap cell values.** Read an occupied count cell with sufficient room. | Use the retained bin's displayed value and bounds. In an explicit count grid push (1,0), (0,1), (1,0) at capacity 3. The two occupied cells read 2 and 1. Push another (0,1) and they read 1 and 2. Check that labels update in place or disappear with their cells and leave the cell reachable by pointer and keyboard. Start with fixed, roomy cells. Automatic label placement requires a separately defined policy. [V3 heatmap](../../../../src/components/charts/xy/Heatmap.tsx) · [V4 count view](../../packages/layout-feed/count-view.mjs) |

If the checkout already passes the case, choose an actual gap. If the owner cannot express the requested behavior, report the missing operation to the maintainer before adding one.

## Implement through the user's entry point

1. Reuse the owner and its public lifecycle. Feed initial data and pushes through the same chart. Preserve source IDs, retention and rejection behavior. A display feature should consume the committed scene. Keep state and geometry in their current owner.
2. Exercise the installed package and its declarations. Write a small typed consumer for the specific datum and callback shape. Use ordinary calls such as `await chart.ready`, `chart.push(badRow).catch(...)`, and each advertised teardown form. If the method promises a rejection, attach the handler directly to the returned promise. A surrounding `try { await … }` also catches a synchronous throw and cannot distinguish the two.
3. Verify the semantics inherited from the owner. Inspect the actual chart identity, evidence counts, missing values, source IDs, and a page of keyboard neighbors where the entry point exposes them. The table, mark, tooltip and evidence must describe the same observation. Record exactly which rendering hosts and offline packages expose the feature. [Semantic scene](../../contracts/semantic-scene.md) · [Interaction](../../contracts/interaction.md)
4. Update the handwritten support record and the contract that the online handbook renders. Give a runnable call, identify its installation channel, and keep specific missing features visible. A checkout-only export needs an explicit source-build instruction when the preview tarball predates it. Run the owning generators for generated material.

## Keep the chart report card current

Open `/v4/report-card` in the handbook and download the JSON before changing support. The [rubric](../../../../scripts/lib/v4-docs-report-card.mjs) joins public profiles, mounts, task scores, field binding results, frame examples, proof claims and named metaphor studies. Inspect the questions that should change, including shared behavior inherited by other charts. Add a fixture and update the relevant registry or the reviewed rule with its evidence path. A partial result needs a concrete limit. Use unverified when the evidence is inconclusive.

Keep stable chart and check IDs. Give a different criterion a new ID or question. Run `node scripts/check-v4-docs-coverage.mjs` and `npm run docs:v4:build` from the repository root. Use **Compare snapshot** to review the changed cells. The comparison joins identical questions and chart IDs. Check additions and retirements separately. The generated `chart-report.json` belongs to the build.

## Decide whether the feature is ready

- **Surface.** In a browser, data marks and motion encodings paint on Canvas. Annotations and decoration can be SVG, and so can a file written for delivery. Test the default with the renderer option omitted. Focus the plot, navigate by source identity and hit-test the displayed geometry. Use explicit SVG reference mode for vector geometry checks or file exports. [Canvas-first rendering](../../contracts/rendering.md)
- **Geometry.** Choose a fixture that visibly distinguishes the requested behavior from a plausible wrong implementation. For an arrival-order path, use A(2,0), B(0,2), C(1,1.5) on a 120×80 plot. The path visits (120,80), (0,0), (60,20), including a leftward turn. Test the painted path and IDs and compare batch versus incremental input.
- **Updates.** Exercise empty input, a bounded window crossing an eviction, and a mixed batch containing an invalid row. Compare the retained result before and after rejection and demonstrate a subsequent successful update. Check disposal through the actual handle.
- **Interaction.** Hover a real mark and read its tooltip. Resize the actual plot or container and assert its bounds changed. Where promised, check tooltip coverage of the mark and containment in its viewport. A distance of zero from a point to the popup can mean the popup covers the point. Dismiss hover, open the tooltip again by keyboard alone, verify its datum, then press Escape. [Tooltip contract](../../contracts/tooltip.md)
- **Checks.** From `experiments/semiotic-4`, use `pnpm task list` to find the existing package, WASM and browser commands. Put a focused regression in the existing checked path. Run the packed browser check in each engine whose support you claim. From the repository root run `node scripts/check-v4-docs-coverage.mjs` and `npm run docs:v4:build` for handbook edits. Recheck against the current PR base and inspect the actual hosted check results. [Fast and deep workflows](../../../../.github/workflows/semiotic-4.yml)

## Comments and handoff

Default to zero new source comments. A comment may explain a current local invariant that would otherwise be easy to break. Give it one or two sentences and point to the executable assertion. This applies to implementation, fixtures, tests, docstrings and generator templates. Keep TODOs, future-agent instructions, guessed rationale, and declarations of support, performance or proof out of comments. An existing comment is a lead for investigation. Read the called code and run the assertion before using it to justify a change.

Report three things in the PR.

- **Implemented** — name the export, tested chart behavior and distribution channel.
- **Verified** — give the commands that completed, their observed results and the exact hosts tested. Distinguish a native line-owner check from a server API that accepts the new chart by name.
- **Open** — identify remaining gaps, omitted checks, or an unresolved design decision with a reproducer. Report the actual disposition of CI after updating the branch.

The [connected scatterplot review](https://github.com/nteract/semiotic/pull/1813) is a worked example. Its original test demonstrated arrival order and eviction through the real package. Reviewing the callable handle, rejected push, evidence identity and keyboard-only path uncovered separate obligations when wrapping an existing chart.


## Integrate a chart with questions and other tools

Register the chart in `packages/communication/capabilities.mjs` and exercise its real owner in `scripts/check-communication-owners.mjs`. Use a fixture with known values and stable typed IDs. Verify lookup, evidence basis and units, omissions, paging and the effect of an accepted update. Distinguish retained source rows, occupied bins, reported measures and coordinates chosen by a layout. Where a recipe computes a measure, show that reading it by name returns that amount for a known ID and that its label, scope and origin survive into the answer. For overlays, exercise annotationScene against the visible labels. For a new semantic frame, identify the reader’s question and demonstrate all required facts on the same layer. For interchange, test both an exact transfer and a declined or explicitly lossy transfer. Report the commands and observed values in the PR. [Chart communication](../../contracts/chart-communication.md)

For chart assignments using the headless solver package, consult the [chart keys, input shapes and worked bubble example](../../contracts/chart-solvers.md). Use the native scene as the geometry oracle when testing a new mount.
