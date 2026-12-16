#!/usr/bin/env node
/**
 * Chunk-aware entry graph size gate.
 *
 * After shared ESM chunks, family facades (`xy.module.min.js`, etc.) are ~2 KB
 * re-export shells. Classic size-limit measures only those shells against
 * 95–135 KB budgets and always passes. This script walks each entry's static
 * `import` graph (including `chunk-*.module.min.js`), sums gzip sizes, and
 * enforces budgets that reflect real cold-load cost.
 *
 * Usage (after `npm run dist:prod`):
 *   node scripts/check-entry-graph-size.mjs
 *   node scripts/check-entry-graph-size.mjs --print
 */

import { readFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { measureEntryGraphs, compareEntryGraphs, formatEntryGraphDetails } from "./lib/entry-graph-analysis.mjs"

const __dirname = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = resolve(__dirname, "..")
const DIST = option("--dist") ?? join(REPO_ROOT, "dist")
const printOnly = process.argv.includes("--print")

/**
 * Budgets are gzip totals for entry + reachable static ESM chunks. They guard
 * whole-facade cold loads (a CDN or unbundled `import * from "semiotic/xy"`).
 * What an application actually ships for one named import is gated by
 * `npm run check:cold-consumer` (code-split, eager graph) and
 * `scripts/treeshake-isolation.test.mjs`.
 */
const ENTRY_GRAPHS = [
  // Build pipeline changes (2026-11-10), measured on the same commit, Node
  // 22.23.2 and dependencies, gzip KiB, in two steps.
  //
  // 1. One Terser configuration per chunk instead of a 14-run search
  //    (scripts/lib/minify-library-chunk.mjs): root 405.0 -> 407.3, xy 169.2 ->
  //    170.5, line 128.5 -> 129.0, artifact 126.7 -> 127.0, ordinal 136.1 ->
  //    136.9, network 174.0 -> 174.7, geo 112.9 -> 113.4, realtime 182.2 ->
  //    183.0, physics 186.5 -> 186.9, server 288.2 -> 288.5, AI 659.0 -> 661.6,
  //    atlas 314.1 -> 315.0, utils 111.9 -> 112.9. That is +0.1% to +0.9% for a
  //    consumer loading a whole facade without bundling, bought with a
  //    production build that fell from 368 s to 41-45 s on the same machine.
  //    Named imports in a bundling application are unchanged (+0.04% across
  //    the cold-consumer table).
  // 2. Each built-in network layout and XY plugin in its own published chunk
  //    (publishedChunkAnchors in scripts/build.mjs): root 407.3 -> 415.2 (79 ->
  //    111 files), xy 170.5 -> 175.0 (55 -> 78), line 129.0 -> 131.4 (41 -> 54),
  //    ordinal 136.9 -> 137.5, network 174.7 -> 178.3 (47 -> 59), geo 113.4 ->
  //    114.0, realtime 183.0 -> 187.6 (57 -> 81), physics 186.9 -> 187.3, AI
  //    661.6 -> 669.4, atlas 315.0 -> 318.6. Smaller files share less gzip
  //    context, so a whole unbundled facade costs 0.2% to 2.6% more. In
  //    exchange a bundling application's initial load drops by 15-22 KiB for
  //    every network chart and by 8-9 KiB for the scatter, heatmap,
  //    candlestick, waterfall and stacked-area charts; the five-subpath
  //    consumer in check-multi-import-size.mjs falls 334226 -> 331635 bytes.
  //
  // 3. Behavior changes merged on the same day, measured together on one
  //    production build. Structured validation issues, alias-aware
  //    suggestions, and the React-only prop declarations the validator now
  //    reads grow every graph that carries the validation map: AI 669.4 ->
  //    671.8, artifact 127.0 -> 128.4, utils 112.9 -> 114.3. Selection-aware
  //    frameProps styles, the lazily built hit-test index, and the box plot
  //    outlier radius grow the chart families by 0.1 to 0.8: root 415.2 ->
  //    416.2, xy 175.0 -> 175.8, line 131.4 -> 131.9, ordinal 137.5 -> 138.3,
  //    network 178.3 -> 178.7, geo 114.0 -> 114.6, realtime 187.6 -> 187.8,
  //    atlas 318.6 -> 318.9, server 288.5 -> 288.7. The attribution within
  //    each group was not measured separately.
  //
  // Limits below keep about 0.2 KiB over these measurements. No dependency
  // changed; step 3 adds five exported validation types.
  // Description semantics (#1372/#1373): category/stack aggregation, x-ordered
  // endpoints, missing/signed inputs, ties and intraday labels add ~1 KiB to
  // root/AI/artifact/utils. Statistics now share one linear accumulator with
  // recipes; no renderer-family graph grows. Reserve 1 KiB only on those four
  // complete graphs for this behavior. Named access/evidence consumers also
  // retain descriptions (29822/45792 gzip bytes); refresh their measured
  // baseline with the owning generator, preserving variance/isolation limits.
  // Cross-entry provider identity (2026-11-01): WordCloud's independent ESM
  // graph now shares selection, observation, theme and category-color contexts
  // with the primary chart graphs. Separate theme and interaction entries keep
  // theme-only utilities from loading selection state. With Node 22.23.2 and
  // unchanged dependencies, full graphs measure root 404.2, XY 169.3, line
  // 128.6, ordinal 136.5, network 174.3, geo 113.1, physics 186.5, AI 658.3
  // and Atlas 314.3 KiB. The extra module boundaries cost about 0.7–1 KiB;
  // WordCloud falls to 101.2 KiB and utils to 110.8 KiB. Reserve <=0.25 KiB
  // over measured graphs, lowering the recovered WordCloud/utils budgets.
  // ESM/CJS provider semantics and real browser selection/observation isolation
  // cover the correctness change; cold-consumer and isolation limits stay fixed.
  // WordCloud story-group hulls (2026-10-31), same Node 22.23.2/deps as
  // the preceding network-frame migration: wordcloud 101.7 -> 102.8 KiB,
  // server 287.4 -> 288.4, AI 656.1 -> 657.3. This optional public feature
  // adds rounded group backgrounds to React and static/MCP output. Hull
  // geometry is shared with lineage recipes; no dependency is added and
  // other chart graphs are unchanged. Multi-import stays 332582 bytes.
  // Reserve <=0.2 KiB headroom for these measured feature costs only.

  // WordCloud migration onto StreamNetworkFrame (2026-10-31), measured
  // against the dedicated-frame build at 6ddb8001b, same Node 22.23.2/deps:
  // wordcloud 36.7 -> 101.7 KiB, network 173.2 -> 173.4, server 286.1 ->
  // 287.4, atlas 313.2 -> 313.4. The opt-in cloud now includes the shared
  // network pipeline and interaction runtime; live SVG/keyboard additions
  // account for the shared growth. Root shrinks 403.5 -> 403.2, XY
  // 169.0 -> 168.5, line 128.3 -> 127.9, AI 656.8 -> 656.1. No cloud
  // engine reaches ordinary chart imports (treeshake-isolation.test.mjs).
  // Refresh the measured feature costs while lowering recovered budgets.

  // Native text and WordCloud (2026-10-31), clean c39ecf387 -> feature,
  // identical Node 22.23.2 and installed dependencies, gzip KiB:
  // root 403.0 -> 403.5, xy 168.5 -> 169.0, line 127.8 -> 128.3,
  // realtime 181.9 -> 182.6, server 282.8 -> 286.1, AI 650.3 -> 656.8.
  // Native text hit testing/SVG/accessibility account for the shared increase;
  // server validation/serialization and the AI chart catalog own the rest.
  // The 36.7 KiB wordcloud entry bundles d3-cloud as a build dependency.
  // Engine isolation and CommonJS execution are tested independently. Named
  // LineChart imports grow 522-559 bytes; no raster engine reaches them.
  // Keep <=0.3 KiB headroom on affected graphs; no tolerance is widened.
  // Streaming fixes and axis-free layouts (2026-10-29): clean 0a351c567 ->
  // 532ebdc21, identical Linux amd64/Node 24.22.1/dependencies, gzip KiB:
  // root 398.9 -> 402.8, xy 166.1 -> 168.4, line 125.7 -> 127.8,
  // artifact 125.3 -> 125.6, ordinal 132.0 -> 135.1, network 171.4 -> 173.0,
  // realtime 179.1 -> 181.9, physics 184.0 -> 185.7, server 278.7 -> 282.6,
  // AI 641.3 -> 650.1, Atlas 311.4 -> 313.0. Retained-input comparison
  // attributes the growth to shared legend geometry, fitted gauge layouts,
  // date ticks, push capabilities, and stream-schema normalization/ranking.
  // No external dependency input was added; primary ESM outputs fell 120 ->
  // 119. Keep <=0.25 KiB headroom only on affected facades. Named-import
  // measurements are regenerated for this same payload: RealtimeLineChart
  // 125808 -> 130057 gzip bytes, GaltonBoardChart 96871 -> 98437, renderChart
  // 307145 -> 310949, ChoroplethMap 110133 -> 111757. All measurement
  // tolerances and tree-shaking/isolation limits remain unchanged.
  // Error recovery must retain chart/mode defaults and composed viewport sizes
  // (#1358, #1671). Compared with merged recovery commit 49202da63, identical
  // Node 22.22.1/dependencies: realtime 179.0 -> 179.1045 KiB, physics 183.8 ->
  // 183.9619, Atlas 311.2 -> 311.4131. Graph counts remain 57/21/54 files.
  // Reuse the existing mode/default resolvers; value cards retain their own
  // small resolver. Eighteen size/recovery cases and all three browsers cover
  // the added behavior. Round only these affected facade limits to 0.1 KiB;
  // the combined consumer grows 325758 -> 325884 bytes within its unchanged
  // budget, and named-consumer tolerances/dependency/isolation limits stay fixed.
  // Realtime aggregate/balance/freshness contracts (#1344/#1345/#1357).
  // Clean 03bfb99f2 -> feature, identical Node 22.22.2/dependencies, gzip KiB:
  // root 396.7 -> 398.9, xy 165.3 -> 165.9, line 125.1 -> 125.5,
  // network 171.0 -> 171.2, realtime 176.8 -> 178.9, server 277.5 -> 278.7,
  // AI 639.0 -> 641.3, Atlas 311.0 -> 311.2. Utils shifts within 111.5
  // from shared-chunk encoding. The added payload owns bounded cached window
  // summaries, opt-in idle/future policies, carried balances, and independent
  // wall-clock freshness. Shared ingestion/activity helpers avoid duplication;
  // graph file counts and dependencies are unchanged. Keep <=0.3 KiB headroom
  // only on affected facades; named-consumer and isolation limits stay fixed.
  // Streaming retention and interaction lifecycle (2026-10-28, #1315/#1314).
  // Clean cef77e32f -> feature, identical Node/dependencies, gzip KiB:
  // root 395.7 -> 396.5, line 124.2 -> 124.9, realtime 175.7 -> 176.6,
  // AI 638.2 -> 638.8. Monotonic FIFO extents, reactive capped retention,
  // atomic replacement, and focus/hover cleanup account for this payload.
  // Mutation handles and replacement scheduling are shared; no dependency
  // was added. Keep roughly 0.3 KiB headroom only for these affected facades.
  // All other graph budgets and cold-consumer/isolation limits stay fixed.
  // Compositional row routing and grouped keyboard navigation (2026-10-27).
  // Clean 9f54b35b0 -> feature build, same Node/dependencies, gzip KiB:
  // root 394.6 -> 395.0, network 170.4 -> 170.8, realtime 174.7 -> 175.2,
  // AI 637.1 -> 637.5, recipes 106.5 -> 107.8, Atlas 310.4 -> 310.8.
  // Shared spatial navigation was consolidated before measuring. The new
  // route modes, scroll parity, headless hook and opt-in groups account for
  // the growth; reachable file counts and dependency boundaries are unchanged.
  // Only these facade budgets change, retaining <0.5 KiB headroom. Cold-consumer
  // and isolation limits stay fixed. See the PR's clean-build comparison.
  // Log-sample channels and heatmap key projection (2026-10-23, #1641).
  // Local production gzip KiB: semiotic 393.0, realtime 173.3, physics 182.9,
  // ai 635.2, atlas 309.6, network 169.6. Those limits keep about 0.8 KiB
  // for Linux variance. Graphs still inside their previous slack stay put.
  // Canvas none-paint, plotted log domains, heatmap band ticks, and
  // accessible count nouns (2026-10-22, #1641). Local production gzip KiB:
  // semiotic 392.3, realtime 172.6, physics 182.4, ai 634.5, atlas 309.0,
  // network 169.0, recipes 106.5. Each of those limits keeps about 0.8 KiB
  // for Linux production variance. Graphs this change did not grow stay put.
  // Intentional fix cost (2026-10-22, review follow-ups): Escape dismissal for
  // physics pointer tooltips, overlay semantic-item hover and its default
  // tooltip, worker host-edit tracking, the live-program registry, and atlas
  // reader tooltips with flow-circuit pipe hit strokes. Production gzip KiB:
  // physics 180.5 -> 181.5, AI 631.1 -> 632.3, Atlas 306.9 -> 308.1. Other
  // facades did not grow; the registry also drops EventDrop live code from
  // Galton-only imports and the server graph (277.7 -> 274.3). Only those
  // three limits change below, each keeping 0.5 KiB headroom.
  // User-approved live physics feature cost (2026-10-21): travel, clock-driven
  // emitters, live admission/camera/retirement, and worker/snapshot parity.
  // Production gzip KiB: root 390.017, artifact 125.195, physics 180.505,
  // server 277.673, AI 631.144, Atlas 306.886, utils 111.206. Keep less than
  // 0.7 KiB headroom, with all unaffected limits and isolation checks intact.
  // Approved physics transition cost (2026-10-20): source/window ledger, glyphs,
  // themes, and static/AI evidence parity. Clean production graphs measure
  // root 389.6, artifact 124.7, physics 172.2, server 270.9, AI 622.1,
  // Atlas 298.5, and utils 110.8 KiB gzip in both local and Linux CI builds.
  // No dependency or module-count increase; retain <1 KiB headroom and keep
  // all unaffected graph limits, isolation checks, and coverage floors intact.
  // Approved 3.13.0 budget refresh (2026-10-20): CI reports server 266.9,
  // AI 617.3, and recipes 105.7 KiB gzip. Their limits rise to 267.5, 618,
  // and 106.5 KiB, keeping less than 1 KiB headroom for each. All other
  // entry limits and the multi-import consumer budget remain unchanged.
  // That refresh restored allowances a stale-base merge (4e2a379a3) had
  // reverted together with their reasons: server 264.5 -> 265 (2026-10-13)
  // retains computed Sankey/hierarchy accessibility totals; server +2 KiB
  // (2026-10-18) adds the public exportNetworkViewSVG helper and analytic
  // symbol-path bounds (264.9 -> 266.7 KiB), which named server imports still
  // tree-shake; AI 615.5 -> 616 covers S6 invisible-node paint skipping,
  // prepared rectangle hits and native pointer dispatch (615.9 KiB); AI
  // 616 -> 617 (2026-10-19) covers explicit network edge identity, atomic
  // mutation and SSR propagation (616.7 KiB), with the compositional solver
  // kept in recipes; recipes 105 -> 106 (2026-10-10) is CI rounding headroom.
  // Intentional feature cost (2026-10-19): tooltip slots read chrome ownership
  // from the rendered root element (`data-semiotic-tooltip-chrome` through any
  // wrapper components, and no box for content that renders nothing), re-read
  // on nested DOM changes, and place from the re-measured box. The code lives
  // in the shared tooltip chunk, so every facade that reaches FlippingTooltip
  // or TooltipRoot grows by about 0.3 KiB gzip (0.8 KiB raw) versus a built
  // unmodified HEAD: root 388.2 -> 388.5, xy 164.9 -> 165.2, line 123.4 ->
  // 123.7, ordinal 132.2 -> 132.5, network 168.5 -> 168.8, realtime 170.8 ->
  // 171.1, physics 169.6 -> 170.0, AI 615.4 -> 615.7, Atlas 293.2 -> 293.5.
  // No module, dependency or family coupling was added. Only those allowances
  // change below, each keeping 0.2 KiB headroom.
  // Intentional perspective integration features (2026-10-05): compare a clean
  // HEAD build with this change using the same dependencies and production
  // options. Root 387.8 -> 388.2 KiB, network 168.1 -> 168.5, server 262.4 ->
  // 264.4, atlas 292.1 -> 293.1. These add the shared placement identity module,
  // chrome bounds/options, precision-safe SVG, and Flow Circuit's projected
  // renderer. Artifact grows by 33 bytes with the token-rim schema option.
  // The sizing helpers have their own entry; the pictogram kit is unchanged.
  // Named multi-import output grows less than 0.1 KiB, with its
  // 308 KiB limit unchanged. Isolation, Vite 7/8 worker retention, and ESM/CJS
  // identity tests cover the graph boundaries. See the integration audit for
  // measurement commands and the API/behavior changes that own these costs.
  // Intentional feature cost (2026-10-05): shared chart-size defaults,
  // responsive empty/loading slots, and outlined crosshairs. Defaults are
  // split by family and placeholders resize through CSS; no family coupling
  // or dependency was added. Production graphs measure about 387.8 KiB (root),
  // 615.3 KiB (AI), and 292.1 KiB (Atlas), versus the prior feature's
  // 387.3/614.7/291.8 KiB. Only those three allowances change below, retaining
  // <0.25 KiB headroom. All 19 isolation/minifier tests pass and the named
  // multi-import consumer remains 307.8/308 KiB with its limit unchanged.
  // Intentional feature cost (2026-10-04): centered histogram bins, scoped/
  // controlled linked crosshairs, declarative chart/theme tooltip chrome, and
  // ordering of pre-click hover work add 1.1–2.0 KiB gzip versus a built
  // unmodified HEAD. No dependency or family coupling was added: 19 isolation/
  // minifier tests pass and the named multi-import graph remains 307.6/308 KiB.
  // Only affected facade budgets below include this public runtime growth;
  // each retains less than 0.5 KiB headroom over its measured production graph.
  // Bumped 360→375: CrucibleChart + netEnsemble/wordTrails recipe growth
  // pushed the full facade to ~362.6 KB gzip; other family budgets absorbed
  // the same growth with headroom to spare.
  // Bumped 375→376 (3.8.6): the native BigNumber static renderer makes the
  // formerly React-only value card render-evidence-capable through
  // semiotic/server. This is a measured sub-KiB graph increase, not a new
  // shared runtime; keep the one-KiB headroom narrow.
  // Bumped 376→377: SVG axis/legend/title text now carries a plain
  // `font-size` presentation-attribute fallback alongside the existing
  // CSS-var style, so consumers with no CSS engine over the SVG (a
  // style-stripping sanitizer, the Figma plugin's importer, static
  // rasterizers) still get a sane size instead of silently inheriting the
  // host document's. Sub-KiB text-attribute growth across the shared SVG
  // overlay chunk, not a new dependency.
  // Bumped 377→384: ProcessSankey's renderer-aware quality scorer, capped/
  // hugged lane placement, reusable 1D layout kernel, and scene-repaint
  // invalidation add 5.4 KiB gzip to the full facade. The kernel remains
  // comfortably inside the recipes-specific budget below; this is chart
  // functionality, not a new runtime dependency. The production graph is
  // 382.4 KiB, leaving 1.6 KiB of headroom.
  // Bumped 384→396: ProcessSankey packing/ordering refinements, worker client,
  // bonded multi-slot units, feeder runway, and quality product surface land
  // in the full facade. Production graph measures 394.4 KiB gzip.
  // Bumped 396→397: subsequent shared-frame behavior and documentation
  // surfaces measure 396.5 KiB gzip; retain half a KiB of headroom.
  // Bumped 397→399: the shared tooltip/theme accessibility surface adds
  // 1.8 KiB gzip to the canonical facade (398.8 KiB measured).
  // Bumped 399→400: production gzip can vary by a few hundred bytes around
  // the rounded 399.0 KiB measurement; retain a full KiB of guard headroom.
  // Lowered 400→385 (2026-09-30): the facade measures 383.7 KiB gzip after
  // XY transitions moved to an on-demand chunk; keep a narrow guard band
  // instead of 16 KiB of unreviewed headroom.
  // Bumped 385→387 (2026-09-30): the facade exports DirectManipulationMarkers
  // and pointerToLocalPoint, XY/ordinal frames gain the interactiveGraphics
  // control layer, and diagnoseConfig gains the annotation field-typo check;
  // measures 385.5 KiB gzip.
  // Feature graph: 387.3 KiB (previous built HEAD: 385.9 KiB).
  // Bumped 393.8→395: shared log-domain repair and heatmap band projection
  // (explicit empty ends, cached numeric keys) measure 394.2 KiB gzip.
  // Standalone circle enclosure (d3-hierarchy 3.1.3 packaging): moving the
  // annotation primitive into our artifacts adds 0.7–0.8 KiB to whole-facade
  // accounting, which excludes external dependencies. It removes the eager
  // D3 hierarchy import from ordinary consumers; cold-consumer tolerances and
  // the new hierarchy-isolation regression remain unchanged.
  // #1461: container state ownership, notification focus, export feedback,
  // and shared/scoped styles (including MobileChartContainer) add 647 B gzip
  // (426,920 → 427,567 B), measured
  // against clean main with the same production toolchain. Allocate 0.6 KiB
  // to these corrections, retaining ~0.15 KiB headroom. No new dependency or
  // entry-graph reachability; family-entry budgets remain unchanged.
  // #1364: Date-preserving config/selection metadata, strict restoration,
  // omission reports, and UTF-8 URL transport add 940 B gzip
  // (427,567 → 428,507 B). Allocate 0.9 KiB while retaining the narrow guard band;
  // no chart-family graph or dependency is added.
  // Controlled XY brush (brushExtent, onBrushEnd) and StackedAreaChart's
  // brush wiring: 428,598 → 428,789 B gzip (+191 B). 418.6 → 418.8 KiB is
  // the smallest step that covers it.
  // Fill patterns (2026-11-23): the `fillPattern` style key, dashed outlines
  // on every filled mark, and area series that split at an x threshold. The
  // cell-layout engine loads on demand, so it sits outside every entry graph
  // but `server` and `recipes`; what stays static is the paint-path hook, the
  // area split, the dash helper and the wire schema, plus a few hundred bytes
  // of chunk boundaries: shared chunks the lazy engine reaches split from the
  // ones it does not. Measured against main with the same toolchain:
  // 427,630 → 431,085 B gzip (+3,455 B). 418.8 → 422.2 KiB carries the
  // previous headroom forward and adds none.
  // Data states and zones (2026-11-24): data states, a zoned time axis for bar charts,
  // intro kinds, threshold tags and the controls behind them. Measured on one
  // production build against the fill-pattern build (same toolchain), gzip B:
  //   every chart family +2.9 to +4.3 KB: the state looks and their paint
  //     hook (dataStateStyle, renderBackend), the dataStateLegend helper each
  //     family exports, the intro resolver (kind, stagger, order, replay),
  //     threshold end labels and tags, and rounded bars as SVG paths;
  //   xy +8,361 and realtime +9,689: the above plus the zone layout, the
  //     zoned scale, per-zone ticks and chrome, and the bin planner (ladder
  //     sizes, mean, edge-bin joining), all reached from the bar plugin.
  // The texture engine, the transition engines and the intro code load on
  // demand and are outside these graphs. The scale planner is not: it decides
  // every bar's geometry, so a server render and the hydration render need it
  // synchronously, where a decoration can arrive a frame late. It stays in the
  // bar plugin's chunk, so named imports of other charts do not carry it.
  // Limits are the measured size plus under 0.5 KiB.
  // Histogram bin boundaries (2026-12-02): bins between explicit edges, a
  // binary-search span lookup, binSize-or-binBoundaries validation, and
  // bin-snapped keyboard brush steps; 430.7 KiB measured. 430.4 -> 431.1 KiB.
  // Motion timing (2026-12-09): per-mark intro schedules, transitions timed
  // by how far marks travel, the transition-end report, hover runs on the
  // tooltip and the mount for the SVG cursor in the XY and ordinal frames;
  // ChartContainer's content swap; and the helpers this entry exports
  // (frontSchedule, durationForTravel, cubicBezier, mixOklab). The schedule
  // planner, the travel measure and the SVG cursor itself load on demand and
  // are outside this graph. 433.4 KiB measured. 431.1 -> 433.6 KiB.
  // Network perspective (2026-12-16). Shared network projection, label
  // placement, legend composition and icon painters.
  { entry: "semiotic.module.min.js", label: "semiotic", limitKb: 435.9 },
  // Bumped 150→154: custom-layout painter registration now loads on demand
  // rather than retaining every painter in every chart HOC. The lightweight
  // readiness bridge and fallback paint selection live in the shared XY
  // runtime; the measured LineChart graph is 154.6 KiB gzip. Leave a full
  // KiB guard band for changes to that shared runtime.
  // LineChart moved into the primary identity graph so providers from
  // `semiotic/themes/react` and `LinkedCharts` share store instances with it.
  // This costs the family ~3 KiB but removes a split-instance correctness bug.
  // Bumped 159→160 (3.9.2): shared XY frame title/accessibility defaults
  // add a sub-KiB shared-graph increase.
  // Bumped 160→161: multi-series edge snapping, keyboard multi focus, and
  // histogram column hover (bar plugin) measure 160.01 KiB gzip.
  // Bumped 161→162: BumpChart's text-sized endpoint-label margins (shared
  // with renderChart) measure 161.43 KiB gzip.
  // Bumped 162→163: 3.11.1 left xy at 161.96 KiB; BumpChart's per-glyph
  // endpoint-label width estimate measures 162.04 KiB gzip.
  // Bumped 163→164: BumpChart's UTC Date x labels (locale/time-zone-free, so
  // browser and renderChart agree) and time-aware default tooltip dates
  // measure 163.02 KiB gzip after trimming both helpers.
  // Bumped 164→165: one hatch tile for canvas and SVG (device-resolution
  // canvas tile, lineOpacity), value-banded bar fills, domain-anchored
  // semantic area fills, and tooltip flip state measure 164.5 KiB gzip.
  // Lowered 165→163.5 (2026-09-30): the XY transition engine loads on demand
  // (only `animate`/`transition` charts fetch it); measures 162.3 KiB gzip.
  // Feature graph: 164.6 KiB (previous built HEAD: 163.2 KiB).
  // Controlled XY brush and StackedAreaChart's brush wiring:
  // 180,921 → 181,109 B gzip (+188 B); 176.7 → 176.9 KiB covers it.
  // Approved regression fixes (2026-11-19): nested-series normalization,
  // post-gap anomaly marking and controlled-brush corrections measure
  // 177.0 KiB in CI. Reserve 0.2 KiB above that measured graph.
  // Fill patterns (2026-11-23): the paint-path hook, the area series split at
  // an x threshold and dashed outlines: 181,096 → 183,897 B gzip (+2,801 B).
  // The cell-layout engine is a lazy chunk outside this graph.
  // Data states and zones (2026-11-24, see the note on `semiotic`): states, intros, tags, and the zoned bar axis. 180.0 -> 188.3 KiB.
  // Histogram bin boundaries (2026-12-02, see the note on `semiotic`); 188.5 KiB measured. 188.3 -> 188.9 KiB.
  // Motion timing (2026-12-09, see the note on `semiotic`): the parts that sit in the frames; 189.2 KiB measured. 188.9 -> 189.5 KiB.
  { entry: "xy.module.min.js", label: "xy", limitKb: 189.5 },
  // One-chart micro boundary: LineChart registers only its line/area/mixed
  // renderer family. Keep the budget narrow so unrelated HOCs or direct
  // StreamXYFrame consumers cannot quietly rejoin this graph.
  // Bumped 121→122: shared selection matching of covered ranges (histogram
  // bins against point selections) and multi-series edge snapping measure
  // 121.24 KiB gzip.
  // Bumped 122→123: under-layer band fills (canvas and SVG pre-render pass,
  // shared by every StreamXYFrame chart) measure 122.02 KiB gzip.
  // Bumped 123→124: the shared hatch tile, var()-safe label boxes, and
  // tooltip flip state (all shared by every StreamXYFrame chart) measure
  // 123.2 KiB gzip.
  // Lowered 124→122 (2026-09-30): on-demand transitions measure 121.0 KiB gzip.
  // Feature graph: 123.3 KiB (previous built HEAD: 121.9 KiB).
  // Combined line-gap, navigation, and touch fixes measure 124.23 KiB.
  // Controlled XY brush (frame overlay props and LineChart pass-through):
  // 135,949 → 135,996 B gzip (+47 B); 132.8 → 132.9 KiB covers it.
  // Fill patterns (2026-11-23): the area renderer's series split and dashed
  // top stroke plus the paint-path hook: 135,810 → 138,290 B gzip (+2,480 B).
  // Data states and zones (2026-11-24, see the note on `semiotic`): states, intros, tags, and line series that split at an x rule. 135.4 -> 139.8 KiB.
  { entry: "semiotic-line.module.min.js", label: "line", limitKb: 139.8 },
  // The opt-in text adapter stays isolated. This budgets Semiotic's code;
  // @chenglou/pretext remains an external optional peer, like React.
  { entry: "semiotic-text.module.min.js", label: "text (adapter)", limitKb: 2 },
  // Fill patterns (2026-11-23): the shared network frame's paint-path hook,
  // dashed node outlines and style pass-through: 102,894 → 104,535 B gzip
  // (+1,641 B).
  // Data states and zones (2026-11-24, see the note on `semiotic`): the shared paint hook, intro resolver and network intro loader. 103.2 -> 105.5 KiB.
  // Network perspective (2026-12-16). Shared network frame, first-paint
  // readiness and SVG stacking.
  { entry: "semiotic-wordcloud.module.min.js", label: "wordcloud", limitKb: 106.0 },
  // Opt-in isometric pictograms + perspective toggle; no frame or engine code.
  { entry: "semiotic-network-perspective.module.min.js", label: "network/perspective (kit)", limitKb: 4 },
  // Access contracts compose AI grounding/audit systems; keep them off chart
  // production graphs while retaining a narrow tooling budget.
  // Bumped 35→36: authored hierarchy rollups and choropleth coverage/range/
  // rank branches replace the former flat mark dump. Production measures
  // 35.4 KiB gzip; these are the public navigation semantics, not a runtime
  // dependency leak.
  // Bumped 36→37: the contract marker lattice now includes policy lineage and
  // correction provenance in the access surface. Measured graph reaches
  // 36.1 KiB gzip.
  { entry: "semiotic-access.module.min.js", label: "access", limitKb: 37 },
  // Evidence envelopes include data profiles and grounding; this is tooling,
  // not a chart runtime dependency. The public aesthetic-evaluation evidence
  // adds its reusable color-evidence normalization here. CI measures 50.1 KiB
  // gzip, so retain a narrow one-KiB guard band rather than the inherited
  // 180 KiB ceiling that could not detect accidental runtime coupling.
  // Its isolated neutral build now measures 46.4 KiB, so restore the original
  // 51 KiB ceiling instead of carrying forward shared-chunk inflation.
  { entry: "semiotic-evidence.module.min.js", label: "evidence", limitKb: 51 },
  // New renderer-independent interpretation-contract boundary. This includes
  // claims, time, policy, grounding, collection, and loss-aware transfer
  // utilities without React or a chart renderer. The initial surface measured
  // 107.6 KiB gzip.
  // Closed structural validation, bound identity/time checks, correction
  // lineage, and collection-scoped transfer audits complete that public
  // contract. Its isolated graph measures 113.4 KiB gzip; keep a reviewable
  // 3.6 KiB guard band.
  // Bumped 117→118→119→120→121: policy telemetry sidecar support and policy
  // lineage provenance fields increase the shared contract surface. Production
  // graph now measures 120.8 KiB gzip.
  // light metadata path on this shared chart contract boundary.
  {
    entry: "semiotic-artifact.module.min.js",
    label: "artifact",
    // NA5 binds prepared Atlas payloads as data and registers three chart
    // identities. The published contract graph now measures 121.6 KiB gzip.
    // Bumped 122→123: histogram valueBands and annotation labelColor in the
    // chart specs measure 122.2 KiB gzip.
    // Fill patterns (2026-11-23): the `fillPattern` wire schema on style rules
    // adds 50 B gzip (131,660 → 131,710 B), 24 B over the old limit. 0.1 KiB
    // is the smallest step.
    // Data states and zones (2026-11-24): data-state accessibility audits. 128.7 -> 129.5 KiB.
    limitKb: 129.5
  },
  {
    entry: "semiotic-artifact-react.module.min.js",
    label: "artifact/react",
    limitKb: 8
  },
  // Bumped 130→131: the shared hatch tile, var()-safe label boxes, and
  // tooltip flip state measure 130.0 KiB gzip, level with the old limit.
  // Feature graph: 132.1 KiB (previous built HEAD: 131.0 KiB).
  // Push-mode size encoding (#1355): clean 986f3a79c -> fix, identical
  // Node 22.22.1/zlib/dependencies, ordinal 135.1387 -> 135.5840 KiB gzip
  // (+456 bytes). Swarm now shares the finite domain/size bridge with XY
  // and geo charts, including sparse pushes, empty-domain clamping and clear.
  // Root shrinks 23 bytes; XY grows 4 bytes. No dependency or public export
  // was added. Keep <0.13 KiB headroom only here; all other graph and
  // named-import limits stay put.
  // Fill patterns (2026-11-23): the paint-path hook, patterned connector
  // polygons and dashed bar/wedge outlines: 142,240 → 144,012 B gzip
  // (+1,772 B). The cell-layout engine is a lazy chunk outside this graph.
  // Data states and zones (2026-11-24, see the note on `semiotic`): states, intro kinds (the engine itself now loads on demand), tags. 141.0 -> 144.3 KiB.
  { entry: "ordinal.module.min.js", label: "ordinal", limitKb: 144.3 },
  // Bumped 140→147: ProcessSankey layout/worker/ordering growth on the network
  // subpath. Production graph measures 144.8 KiB gzip.
  // Bumped 147→148: topology-safe boundary-fan centering and exclusive sibling
  // row reuse measure 147.1 KiB gzip, retaining less than 1 KiB of headroom.
  // Bumped 148→149 (3.9.0): the opt-in accessible-table portal keeps focusable
  // summary controls outside consumer-owned role=img roots. After lazy-splitting
  // the portal implementation, the network graph measures 148.1 KiB gzip.
  // Bumped 149→151 (3.9.0): shared legend/axis chrome now reserves the
  // actual frameProps legend side and keeps direct/static chart geometry in
  // parity. The shared client graph measures 149.8 KiB gzip; retain a
  // reviewable KiB of headroom instead of splitting common chrome at release.
  // The custom-layout readiness bridge is shared by StreamXYFrame consumers.
  // Current production graphs: network 154.3 KiB, geo 111.6 KiB gzip.
  // Bumped 156→157: visualization text now inherits the theme font family,
  // including network labels in live and SSR frames. Linux CI measures the
  // resulting network graph at 156.2 KiB; retain less than 1 KiB headroom.
  // Bumped 157→163: network `perspective`. Every network chart registers the
  // projection engine so a JSON/SSR `perspective="isometric"` renders on first
  // paint; ground grid, plates, regions, routing and extrusion lazy-load. The
  // graph measures 162.2 KiB gzip (main 152.4 KiB).
  // Bumped 163→164.5: perspective pieces have thickness by default (tokens,
  // slab side walls, stacked hierarchy levels, edge shadows). It is the first
  // paint of every projected chart, so it ships with the eager engine, not the
  // lazy extras. Measures 163.9 KiB gzip.
  // Bumped 164.5→165.5: custom-layout decorations follow a perspective
  // (exported NetworkPerspectiveGround/Billboard, a realm-shared lazy context
  // so recipes and frames in separate bundles meet, invisible-fill wall guards,
  // a dev warning for unplaced decorations). Measures 164.7 KiB gzip.
  // Bumped 165.5→166.5: the shared hatch tile, var()-safe label boxes, and
  // tooltip flip state measure 165.8 KiB gzip.
  // Shared lazy-module loading changes measure 166.7 KiB; retain narrow headroom.
  // Feature graph: 167.9 KiB (previous built HEAD: 166.8 KiB).
  // Fill patterns (2026-11-23): the paint-path hook, dashed node outlines and
  // `fillPattern`/`strokeDasharray` pass-through in every layout: 183,720 →
  // 185,613 B gzip (+1,893 B).
  // Data states and zones (2026-11-24, see the note on `semiotic`): states, intro kinds, tags. 181.5 -> 185.8 KiB.
  // Network perspective (2026-12-16). Handle occlusion and icon spacing even
  // without lazy extras. Includes shared canvas and SVG particle ordering,
  // distance sampling and hierarchy legends.
  { entry: "network.module.min.js", label: "network", limitKb: 188.9 },
  // Fill patterns (2026-11-23): the paint-path hook and shared dash helper:
  // 118,200 → 119,713 B gzip (+1,513 B).
  // Data states and zones (2026-11-24, see the note on `semiotic`): states, the intro resolver, tags. 117.0 -> 120.6 KiB.
  { entry: "geo.module.min.js", label: "geo", limitKb: 120.6 },
  // Bumped 160→161 (3.9.0): compact-frame legend reservation now carries the
  // resolved plot height through every realtime chart so legends cannot erase
  // the drawable area. Production graph measures 160.2 KiB gzip.
  // Bumped 161→163 (3.9.0): shared legend/axis/title chrome also respects
  // final frameProps overrides and prevents static/live plot geometry drift.
  // The reachable graph measures 162.0 KiB gzip; keep one KiB headroom.
  // Bumped 163→164: histogram category breakdowns, column multi hover, and
  // bin time-range selection matching measure 163.45 KiB gzip.
  // Bumped 164→165: under-layer band fills for histogram and line annotations
  // measure 164.26 KiB gzip.
  // Bumped 165→168: StreamNetworkFrame's perspective shell (projected outline
  // painting, ordered paint, loader). Frame-only bundles fetch the engine on
  // first use rather than bundling it; measures 167.6 KiB gzip.
  // Bumped 168→168.5: the same frame shell now shares its perspective context
  // across bundles, guards walls on invisible fills and warns in development
  // about unplaced layout decorations (168.1 KiB measured). The placement
  // components themselves stay out of this graph.
  // Bumped 168.5→170: histogram value-banded fills (canvas and SVG), the
  // shared hatch tile, and tooltip flip state measure 169.3 KiB gzip.
  // Lowered 170→168.5 (2026-09-30): on-demand XY transitions measure
  // 167.4 KiB gzip.
  // Feature graph: 170.5 KiB (previous built HEAD: 168.5 KiB).
  // Bumped 174.1→175: the same shared XY domain and heatmap projection
  // measure 174.4 KiB gzip.
  // Fill patterns (2026-11-23): inherits the XY graph's paint-path hook, area
  // series split and dashed outlines: 192,863 → 195,466 B gzip (+2,603 B).
  // Data states and zones (2026-11-24, see the note on `semiotic`): states, intros, tags, the zoned bar axis and the histogram props. 191.3 -> 200.8 KiB.
  { entry: "realtime.module.min.js", label: "realtime", limitKb: 200.8 },
  // Bumped 160→161 (3.8.6): PacketFlow and Crucible now join the shared
  // physics selection contract. The chart-local split keeps source modules
  // bounded, while the reachable graph gains less than one KiB gzip.
  // Bumped 161→162: the current shared graph measures 161.2 KiB gzip.
  // Bumped 162→163: the consistent tooltip/theme surface adds 0.7 KiB gzip
  // to the physics facade (162.7 KiB measured).
  // Bumped 163→164 (3.9.0): physics frames share the opt-in accessible-table
  // portal contract. The lazy implementation leaves the graph at 163.1 KiB.
  // Bumped 164→166 (3.9.0): title and legend chrome now shares the same
  // theme/placement contract across rendering families. The common client
  // graph measures 164.3 KiB gzip; retain a narrow release headroom.
  // The shared StreamXYFrame custom-layout bridge measures 166.8 KiB here.
  // Bumped 168→169: the shared hatch tile and tooltip flip state measure
  // 167.9 KiB gzip.
  // Feature graph: 169.4 KiB (previous built HEAD: 168.3 KiB).
  // Fill patterns (2026-11-23): patterned bodies route through the on-demand
  // engine; the static cost is the hook in the body painters: 192,683 →
  // 194,057 B gzip (+1,374 B).
  // Data states and zones (2026-11-24, see the note on `semiotic`): states, the intro resolver, tags. 189.6 -> 192.9 KiB.
  // Beside tooltip placement: physics shares the theme lookup and on-demand
  // loader with the other frames. Measured 193.3 KiB (192.9 -> 193.5 KiB).
  { entry: "physics.module.min.js", label: "physics", limitKb: 193.5 },
  // Bumped 240→242 (3.9.0): static Gauge SVG content and opt-in geometry
  // precision add serializer/runtime code to the server entry.
  // Bumped 242→244: the published Atlas readers and renderer-aware server
  // configs add 1.6 KiB gzip to the reachable graph (243.6 KiB measured).
  // Bumped 244→245: Linux CI measures 244.2 KiB gzip; retain 0.8 KiB headroom.
  // Bumped 245→246: BumpChart endpoint-label margins, Gauge center content,
  // and area opacity parity reach the static renderer (245.69 KiB measured).
  // Bumped 246→248: MinimapChart's static overview brush (mask, handles,
  // extent labels) and the LinearBrush geometry and label layout it shares
  // with the browser reach the static renderer (247.66 KiB measured).
  // Bumped 248→249: static under-layer band fills and GaugeChart hub-fitted
  // centers reach the static renderer (248.26 KiB measured).
  // Bumped 249→260: static rendering installs the perspective engine and its
  // extras synchronously so renderChart/MCP draw every perspective feature
  // (259.3 KiB measured).
  // Bumped 260→261.5: perspective thickness (tokens, slab walls, edge
  // shadows) in the same engine (260.8 KiB measured).
  // Bumped 261.5→262.5: static value-banded histogram bars, standalone-safe
  // (var()-free) annotation label paints, and the shared hatch tile measure
  // 261.8 KiB gzip.
  // Static ordinal axes honour showCategoryTicks: 296,645 → 296,672 B gzip
  // (+27 B); 289.7 → 289.8 KiB is the smallest step that covers it.
  // Approved regression fixes (2026-11-19): restored nested line/area
  // preparation, default gap breaks and post-gap anomaly marking measure
  // 289.9 KiB in CI. Reserve 0.2 KiB above that measured graph.
  // Fill patterns (2026-11-23): a server render is synchronous, so this is
  // the one entry that carries the whole cell-layout engine (regions, lattice
  // layout, SVG and canvas painters) plus the area series split: 296,845 →
  // 307,951 B gzip (+11,106 B).
  // Data states and zones (2026-11-24, see the note on `semiotic`): the same features, with the engines installed up front. 301.0 -> 308.6 KiB.
  // Motion timing (2026-12-09, see the note on `semiotic`): the animated GIF renderer imports the XY transition engine, so the schedule planner and the travel measure are in this graph; 309.4 KiB measured. 308.6 -> 309.7 KiB.
  // Network perspective (2026-12-16). Server rendering includes the same
  // placement, icons, masking and legend resolution.
  { entry: "server.module.min.js", label: "server", limitKb: 312.6 },
  // Bumped 450→460: the public numeric audit + chart contract evaluator adds
  // ~5–6 KB gzip to the AI graph; ChartContainer loads the same code lazily.
  // Bumped 460→462 (3.8.6): BumpChart (+ its ribbon geometry) joins the AI graph.
  // Bumped 462→475 (3.8.6): ChainReactionChart's physics runtime, schema, and
  // capability wiring join the AI surface. Keep the canonical AI catalog whole.
  // Bumped 475→480 (3.8.6): the current shared capability/accessibility graph
  // measures 477.3 KB gzip after the portable-policy and audit work; this keeps
  // a narrow 2.7 KB headroom without changing the canonical AI catalog.
  // Bumped 481→487: the same ProcessSankey layout capabilities join the
  // canonical AI chart catalog. The production graph is 485.8 KiB, leaving
  // 1.2 KiB of headroom.
  // Bumped 487→500: ProcessSankey continues to expand on the AI catalog path.
  // Production graph measures 498.0 KiB gzip.
  // Bumped 500→501: current gzip measurements reach 500.1 KiB; retain
  // sub-KiB headroom for the stable, canonical AI chart catalog.
  // Bumped 503→504: boundary-hub ordering and its typed helper add 0.1 KiB
  // gzip to the AI catalog (503.1 KiB measured); retain reviewable headroom.
  // Bumped 504→505: production CI graph measures 504.3 KiB gzip after the
  // release hardening pass. Keep one KiB of explicit headroom so the AI
  // endpoint does not fail on a sub-KiB boundary fluctuation.
  // Bumped 505→506: BumpChart's validated ranking capability, collision-safe
  // label controls, and AI description/caveat handling add 0.1 KiB to the
  // reachable graph. Retain one KiB of explicit headroom.
  // Bumped 506→510: the unified evaluateChart data/deception/accessibility
  // surface is exported from the AI entry point. The current graph measures
  // 508.1 KiB; retain reviewable headroom for the evaluator's shared audits.
  // Bumped 510→512 (3.9.0): composable/schema-aware intents, identifier-safe
  // profiling and re-derivation, suggestion prop contracts, and semantic
  // viability evidence measure 511.1 KiB after dependency and registry splits.
  // Bumped 512→514 (3.9.0): typed suggestion preparation, narration
  // diagnostic refresh, and render-evidence memoization complete the public
  // AI repair/render flow. Production graph measures 512.4 KiB gzip.
  // Bumped 514→516 (3.9.0): the shared legend/axis/title hardening reaches
  // the canonical AI chart catalog through the client-primary graph. It
  // measures 514.5 KiB gzip; keep one KiB of explicit, reviewable headroom.
  // Bumped 523→527: the canonical AI catalog reaches the same shared
  // custom-layout readiness path. Current production graph: 526.4 KiB gzip.
  // Bumped 527→532 (semiotic/line): moving LineChart into the primary client
  // identity graph shares ThemeProvider/LinkedCharts store instances with the
  // micro entry. This adds ~4.1 KiB to AI's shared graph; measured 530.5 KiB,
  // leaving 1.5 KiB headroom.
  // Bumped 532→538: the two built-in portable recipe pilots add their
  // manifests plus calendar/parallel runtime layouts to the generic
  // ChartRecipe host. Production measures 536.0 KiB gzip; the raw layouts
  // remain shared with semiotic/recipes rather than duplicated HOCs.
  // Bumped 538→540 after completing the recipe and semantic-navigation
  // tranches: production measures 538.6 KiB gzip. Keep less than 1.5 KiB of
  // runway around the canonical catalog rather than dropping accepted schema
  // or reader behavior to preserve a stale round number.
  // Bumped 540→545: the public aesthetic-policy evaluator and its color-
  // evidence normalization join the canonical AI catalog. Linux CI measures
  // 543.5 KiB gzip; retain 1.5 KiB of reviewable headroom for that accepted
  // public analysis surface.
  // Bumped 545→570: the AI compatibility surface re-exports the renderer-
  // independent contract evaluator, claim/time audits, refusal outcomes, and
  // safe grounding helpers. Production measures 567.2 KiB gzip; chart-family
  // entries do not inherit this opt-in tooling graph.
  // Bumped 570→579→582: the completed contract hardening above is also exported
  // from this compatibility surface. Production measures 582.4 KiB gzip;
  // retain 1.5 KiB of headroom without widening chart-family entries.
  // Chart-config reports now bind component/recipe identity, the full
  // contract, and serialized payload, while a missing report fails closed.
  // Focused policy/hash boundaries leave the compatibility graph at 576.2 KiB
  // without widening chart families; retain 3.8 KiB of review headroom.
  // Bumped 584→586: esbuild 0.28.2 plus overlay/format/brush catalog work
  // measure 584.8 KiB gzip. Keep ~1 KiB of headroom; chart-family budgets
  // still have unused runway.
  // Bumped 586→594: the published Atlas reader catalog and compatibility
  // surface add 7.2 KiB gzip (593.2 KiB measured).
  // Bumped 594→595: multi-series edge snapping (shared with keyboard focus)
  // and index-keyed LineChart gap segments add 0.7 KiB gzip; production
  // measures 594.7 KiB.
  // Bumped 595→596: histogram category breakdowns, column multi hover, and
  // corrected realtime/physics tooltip specs measure 595.45 KiB gzip.
  // Bumped 596→597: adaptiveTimeTicks label options and rendered-tick
  // relabeling of index-aware formatters measure 596.03 KiB gzip.
  // Bumped 597→598: BumpChart text-sized endpoint-label margins measure
  // 597.27 KiB gzip.
  // Bumped 598→599: 3.11.1 left 598.0 KiB with no headroom; GaugeChart
  // hub-fitted primitive centers measure 598.03 KiB gzip.
  // Bumped 599→600: under-layer band fills, per-glyph BumpChart label widths,
  // and histogram tooltip time ranges measure 599.02 KiB gzip.
  // Bumped 600→610: the AI graph carries the network charts' perspective
  // engine and the static renderer's extras (609.5 KiB measured).
  // Bumped 610→612: perspective thickness in that engine (611.2 KiB measured).
  // Bumped 612→614: axis-config key validation, value-banded histogram
  // fills, and the shared hatch tile measure 613.5 KiB gzip.
  // Feature graph: 614.7 KiB (previous built HEAD: 613.3 KiB).
  // Bumped 636→637: the same shared XY domain and heatmap projection
  // measure 636.4 KiB gzip.
  // User-approved 3.13.2 refresh (2026-10-27): the production AI graph
  // measures 652,373 bytes (637.083 KiB) gzip across 78 files. Allow 637.5 KiB,
  // retaining about 0.4 KiB headroom for the patch's correctness fixes.
  // #1461 shares the container chunk with the root: 688,685 → 689,334 B
  // (+649 B gzip). The matching 0.6 KiB allocation retains ~0.12 KiB
  // headroom without widening family budgets or the dependency graph.
  // #1364 shares the root's serialization implementation: +936 B gzip
  // (689,334 → 690,270 B), with the matching 0.9 KiB allocation.
  // Controlled XY brush, StackedAreaChart's brush and their validation
  // entries: 690,369 → 690,572 B gzip (+203 B); 674.2 → 674.4 KiB covers it.
  // Fill patterns (2026-11-23): the `fillPattern` wire schema on every chart's
  // style rules, texture-aware accessibility audits and the chart graphs'
  // paint-path hook: 690,400 → 694,131 B gzip (+3,731 B).
  // Data states and zones (2026-11-24, see the note on `semiotic`): the features above plus their wire schemas. 678.1 -> 688.5 KiB.
  // Data states and zones, rebased on main (2026-11-24): main's Vega-Lite conversion
  // diagnostics join the same graph; 688.6 KiB measured. 688.5 -> 688.8 KiB.
  // Consumer looks (2026-11-28): the theme's dataStates threaded to every
  // paint path, bins on the graphics scales, legend swatches, the opacity
  // ramp in the wire schema; 689.1 KiB measured. 688.8 -> 689.4 KiB.
  // Explicit-tick label gaps (2026-11-30): xyAxisTicks keeps explicit ticks
  // whose labels fit pair by pair; 689.5 KiB measured. 689.4 -> 689.9 KiB.
  // Histogram bin boundaries (2026-12-02): the binBoundaries spec and its
  // validation; 690.1 KiB measured. 689.9 -> 690.5 KiB.
  // Motion timing (2026-12-09, see the note on `semiotic`): the same parts,
  // plus `travelDuration` in the wire schema; 691.5 KiB measured.
  // 690.5 -> 691.8 KiB.
  // Network perspective (2026-12-16). Shared chart rendering and the serialized
  // fit and label options.
  { entry: "semiotic-ai.module.min.js", label: "ai", limitKb: 693.7 },
  // Bumped 100→101: transitDiagramLayout's public detail modes, source-rooted
  // line derivation, and station-rendering contract extend the curated recipes
  // entry. Linux CI measures 100.3 KiB gzip; retain a reviewable 0.7 KiB
  // runway for this accepted public API growth.
  // Bumped 101→102: motifBraidLayout joins the recipes entry so NetworkCustomChart
  // SSR/CSR parity can consume the Motif Braid scene. Production measures
  // 101.4 KiB gzip; keep a sub-KiB runway for this accepted layout export.
  // NA5's public static readers repartition the shared layout chunk: +292
  // gzip bytes for this complete facade. The retained waffleLayout consumer
  // remains 1,765 bytes (+1 gzip byte / -1 raw byte); no new retained runtime.
  // Bumped 102.5→104: the complete reader graph measures 103.2 KiB gzip
  // after the published Atlas layout exports were included.
  // Bumped 104→105: every network recipe places its decorations under a
  // `perspective` (ground/billboard placement, declared fit bounds, Mermaid's
  // solid pieces). Measures 104.5 KiB gzip.
  // Fill patterns (2026-11-23): `layoutCellGrid` exposes the whole-cell
  // lattice layout and region tests as a pure recipe, so that part of the
  // engine is static here by design: 110,582 → 115,153 B gzip (+4,571 B).
  // Data states and zones (2026-11-24, see the note on `semiotic`): fill-pattern options (motion, edge row, per-axis anchor). 112.8 -> 113.5 KiB.
  // Network perspective (2026-12-16). NetworkPerspectiveGround can mask
  // decorations on a named mark.
  { entry: "semiotic-recipes.module.min.js", label: "recipes", limitKb: 114.0 },
  // Optional readers reuse the existing network/physics hosts and stores.
  // Initial complete graphs: 272.3 KiB for readers, 13.4 KiB for pure Core.
  // Bumped 275→277: the published reader graph measures 276.7 KiB gzip
  // after the complete Atlas surface was wired into the package entry.
  // Approved 256-byte allowance for dense-pile settling: 283,747 bytes gzip,
  // with unchanged simulation output and a faster Linux coverage regression.
  // Bumped 277.25→286.5: Atlas readers reuse NetworkCustomChart, which now
  // registers the perspective engine (285.8 KiB measured).
  // Bumped 286.5→288: perspective thickness in that engine (287.4 KiB measured).
  // Bumped 288→289.5: Atlas layouts (dependency forest) and NetworkCustomChart
  // place their decorations under a perspective (288.7 KiB measured).
  // Bumped 289.5→290.5: the shared hatch tile, var()-safe label boxes, and
  // tooltip flip state measure 289.8 KiB gzip.
  // Shared lazy-module loading changes measure 290.5 KiB; allow 0.5 KiB headroom.
  // Feature graph: 291.8 KiB (previous built HEAD: 290.6 KiB).
  // Fill patterns (2026-11-23): inherits the chart families' paint-path hook
  // and dashed outlines: 327,395 → 329,542 B gzip (+2,147 B).
  // Data states and zones (2026-11-24, see the note on `semiotic`): the shared network and annotation changes. 322.0 -> 326.5 KiB.
  // Network perspective (2026-12-16). Atlas retains the shared network frame and
  // projection engine.
  { entry: "semiotic-atlas.module.min.js", label: "atlas", limitKb: 329.0 },
  { entry: "semiotic-atlas-core.module.min.js", label: "atlas/core", limitKb: 15 },
  // Config serialization preserves and validates the optional interpretation
  // sidecar. Isolating the neutral utility graph removes unrelated shared
  // contract chunks and returns production to 96.5 KiB, so restore the 110 KiB
  // ceiling rather than retaining transient graph-inflation allowances.
  // #1364 exposes the same Date-preserving serializers through utils/core;
  // the utils facade adds 951 B gzip (117,086 → 118,037 B) without retaining
  // chart families. The 0.9 KiB allocation keeps ~0.13 KiB headroom.
  // Fill patterns (2026-11-23): accessibility audits read a declared
  // `fillPattern` as a texture: 118,104 → 118,171 B gzip (+67 B), two bytes
  // over the old limit. 0.1 KiB is the smallest step.
  // Data states and zones (2026-11-24, see the note on `semiotic`): data-state audits and the wider validation map. 115.5 -> 116.4 KiB.
  // Motion timing (2026-12-09, see the note on `semiotic`): the four exported helpers and the hover-run grace constant; 117.5 KiB measured. 116.4 -> 117.8 KiB.
  // Network perspective (2026-12-16). Export shadeColor with the shared hex
  // parser for matching wall colors.
  { entry: "semiotic-utils.module.min.js", label: "utils", limitKb: 118.0 },
  { entry: "semiotic-value.module.min.js", label: "value", limitKb: 25 }
]

function option(name) {
  const index = process.argv.indexOf(name)
  if (index < 0) return
  const value = process.argv[index + 1]
  if (!value || value.startsWith("--")) throw new Error(`${name} requires a path`)
  return resolve(value)
}

function formatKb(bytes) {
  return `${(bytes / 1024).toFixed(1)} KB`
}

if (!existsSync(DIST)) {
  console.error("dist/ missing — run `npm run dist:prod` first")
  process.exit(1)
}

const metadataPath = join(DIST, "bundle-inputs.json")
const report = measureEntryGraphs(DIST, ENTRY_GRAPHS,
  existsSync(metadataPath) ? JSON.parse(readFileSync(metadataPath, "utf8")) : {})
const baseline = option("--compare")
const comparison = baseline ? compareEntryGraphs(JSON.parse(readFileSync(baseline, "utf8")), report) : undefined
const destination = option("--report") ?? join(DIST, "entry-graph-report.json")
mkdirSync(dirname(destination), { recursive: true })
// Save the complete evidence before the failure exit, including changes that
// do not fit in the concise console report. These JSON files are not packaged.
writeFileSync(destination, JSON.stringify({ ...report, ...(comparison ? { comparison } : {}) }, null, 2) + "\n")

console.log("Chunk-aware entry graph sizes (entry + static ESM imports, gzip):")

function printRows(rows) {
  for (const row of rows) {
    const mark = row.gzipBytes <= row.limit ? "✓" : "✗"
    console.log(
      `  ${mark} ${row.label.padEnd(10)} ${formatKb(row.gzipBytes).padStart(10)} / ${formatKb(row.limit).padStart(10)}  (${row.chunks.length} files, raw ${formatKb(row.rawBytes)})`
    )
  }
}

const passing = report.entries.filter((row) => row.gzipBytes <= row.limit)
const failing = report.entries.filter((row) => row.gzipBytes > row.limit)
console.log("\nPassing entry graphs:")
printRows(passing)
console.log("\nFailing entry graphs:")
if (!failing.length) console.log("  none")
else printRows(failing)
for (const { entry, label } of report.missing) console.error(`  ✗ ${label}: missing ${entry}`)
const details = formatEntryGraphDetails(report, comparison,
  (process.argv.includes("--details") ? report.entries : failing).map(({ label }) => label))
if (details) console.log("\n" + details)
console.log(`\nFull entry-graph report: ${destination}`)

if (printOnly) process.exit(0)
if (failing.length || report.missing.length) {
  console.error(
    "\nOne or more entry graphs are missing or exceed their chunk-aware gzip budget.\n" +
      "  Facades alone are ~2 KB; budgets measure the reachable shared-chunk graph.\n" +
      "  Compare a saved report with --compare <report.json>.\n" +
      "  Raise limits only with a PR note, or split the heavy shared chunk."
  )
  process.exit(1)
}
console.log("\n✓ all entry graphs within chunk-aware budgets")
