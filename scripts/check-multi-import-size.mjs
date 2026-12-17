#!/usr/bin/env node
/**
 * Multi-subpath import budget gate.
 *
 * Pre-shared-chunk packaging inlined Stream frames into every family entry, so
 * `semiotic/ai` + `semiotic/xy` + `semiotic/network` + `semiotic/geo` +
 * `semiotic/realtime` cost roughly the sum of each cold import (~1 MB gz).
 * Multi-entry ESM with shared chunks makes that cost closer to the union of
 * the graphs (~300 KB gz).
 *
 * This gate re-packs the current dist as a temporary package, bundles a
 * representative multi-subpath consumer with esbuild (tree-shaking on,
 * sideEffects:false honored), and fails if the gzip total regresses past the
 * budget. Single-file size-limit cannot see this because entry facades are now
 * tiny re-export shells.
 *
 * Usage (after `npm run dist:prod`):
 *   node scripts/check-multi-import-size.mjs
 *   node scripts/check-multi-import-size.mjs --print
 */

import { build } from "esbuild"
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { constants as zlibConstants, gzipSync } from "node:zlib"

const __dirname = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = resolve(__dirname, "..")
const printOnly = process.argv.includes("--print")
const analyze = process.argv.includes("--analyze")

// Budget for the "someone uses AI tooling + several chart families" path that
// previously paid the full fat-entry tax. Allow headroom for d3/platform noise
// without letting the old ~800KB–1MB regression return.
// Bumped 386→388: access and artifact contract marker/lineage growth adds about
// 1.3 KiB gzip to the representative AI + family import union. Keep narrow
// but explicit headroom so regressions toward the old multi-entry size are still
// visible.
// Bumped 388→390: esbuild 0.28.2 plus overlay/format/brush catalog work
// measure 389.0 KiB gzip on the same union. Keep ~1 KiB of headroom.
// Bumped 390→392: the published Atlas reader catalog and shared accessibility
// surface add 1.4 KiB gzip to the representative union (391.4 KiB measured).
// Bumped 392→393: multi-series edge snapping, histogram category breakdowns,
// and column multi hover reach the shared client graph (392.4 KiB measured).
// Bumped 393→395: bin time-range selection matching, index-aware tick
// relabeling, top-level showAxes, and BumpChart label margins measure
// 393.9 KiB on the same union.
// Bumped 395→396: under-layer band fills, per-glyph BumpChart label widths,
// and hub-fitted gauge centers measure 395.3 KiB on the same union.
// Bumped 396→407: SankeyDiagram registers the network perspective engine, and
// this non-splitting consumer build also inlines its lazily loaded extras
// (406.0 KiB measured on the same union).
// Bumped 407→408.5: that engine now draws perspective pieces with thickness
// (tokens, slab walls, edge shadows) on first paint (407.6 KiB measured).
// Bumped 408.5→410: one hatch tile for canvas and SVG, value-banded
// histogram fills, var()-safe label paints, and tooltip flip state measure
// 409.6 KiB on the same union.
// Lowered 410→308 (2026-09-30): component definitions became pure
// initializers, chart registration moved to render, and inert side-effect-only
// chunk imports are dropped, so this union no longer retains every chart that
// shares a published chunk (306.0 KiB measured). The note above about a
// "non-splitting" build was inaccurate: this check has always split and
// counted only the static graph.
// Bumped 308→308.5 (2026-10-19): tooltip slots read chrome ownership from the
// rendered root element and re-place from the re-measured box (308.2 KiB
// measured on the same union).
// Physics transition evidence and schema growth measure 309.6 KiB on this
// unchanged consumer union; keep 0.4 KiB headroom with isolation still enforced.
// User-approved live physics/schema cost (2026-10-21): the unchanged named-import
// union measures 317,480 bytes (310.039 KiB). Keep under 0.5 KiB headroom;
// tree-shaking and cross-entry identity checks remain required.
// Canvas none-paint, plotted log domains, heatmap band ticks, and accessible
// count nouns (2026-10-22, #1641) land in this shared union. Local production
// measures 319,921 bytes (312.4 KiB). Keep about 0.8 KiB for Linux variance.
// Log-sample channels and heatmap key projection (2026-10-23, #1641) measure
// 320,804 bytes (313.3 KiB) on the same union.
// Empty-axis log rescue and cached heatmap keys (2026-10-23, #1641) measure
// 321,995 bytes on Linux CI and 322,001 bytes locally (314.5 KiB).
// Authored owner/row keyboard groups (2026-10-27) add 504 bytes versus clean
// 9f54b35b0 with identical dependencies: 322,286 -> 322,790 bytes (315.2 KiB).
// Both builds reach 28 files; no family coupling or dependency was added.
// This requested navigation behavior retains less than 0.3 KiB of headroom.
// Composed line-gap, ordinal-navigation, and touch fixes measure at most
// 315.56 KiB gzip. Keep a narrow 0.04 KiB margin for this correctness payload.
// Streaming lifecycle (2026-10-28, #1315/#1314), same-dependency clean
// cef77e32f -> feature: 323,128 -> 323,791 bytes (315.55 -> 316.20 KiB).
// The union still reaches 28 files, with no dependency/family coupling added.
// This is the measured retention/extent/interaction payload after sharing
// mutation handles and replacement scheduling. Keep <0.3 KiB headroom;
// cold-consumer baselines and tree-shaking isolation limits stay unchanged.
// Realtime aggregate/balance/freshness contracts (#1344/#1345/#1357): clean
// 03bfb99f2 -> feature with identical Node 22.22.2/dependencies measures
// 323,872 -> 325,685 bytes (316.28 -> 318.05 KiB), still 28 files. Bounded
// aggregate caches, idle/future policies, and shared wall-clock activity account
// for this intentional runtime cost; no dependency or graph duplication.
// Keep ~0.25 KiB headroom; all cold-consumer/isolation limits remain fixed.
// Streaming fixes and axis-free layouts (2026-10-29): clean 0a351c567 ->
// 532ebdc21, identical Linux amd64/Node 24.22.1/dependencies, measure
// 325,871 -> 330,251 bytes (318.23 -> 322.51 KiB), still 28 files. Shared
// legend geometry, date ticks, push capabilities, and AI schema/ranking own
// the retained payload; the primary graph adds no external dependency input.
// Keep <0.2 KiB headroom for this measured feature cost. Named-consumer
// tolerances and tree-shaking/isolation limits remain unchanged; regenerated
// named-import measurements are documented in check-entry-graph-size.mjs.
// Native text/WordCloud catalog, clean c39ecf387 -> feature, same Node
// 22.23.2/dependencies: 330409 -> 332827 bytes (29 reachable files). This
// retains native text and the new schema; isolated named chart consumers do
// not retain d3-cloud. Keep 0.2 KiB headroom; isolation limits stay unchanged.
// Shared network-frame migration: 332827 -> 332583 bytes; recover 0.2 KiB.
// Shared provider identity across WordCloud and primary ESM graphs (2026-11-01):
// the same 29-file consumer union measures 333093 bytes versus 332582 before
// the fix. Canonical selection/observation/theme/color contexts add 511 gzip
// bytes (0.5 KiB); no dependency or chart family was added. Real cross-entry
// hover, provider isolation, and ESM/CJS theme tests cover the correctness cost.
// Retain <0.25 KiB headroom; cold-consumer and isolation limits are unchanged.
// Description correctness (#1372/#1373): this consumer explicitly imports
// describeChart and retains the aggregation, order, missing/signed-value and
// tie handling. It measures 334226 bytes across the same 29 files. Budget that
// ~1 KiB payload with <0.2 KiB headroom; named-chart/isolation limits stay fixed.
// Separate published chunks per network layout and XY plugin (2026-11-10,
// publishedChunkAnchors in scripts/build.mjs): the same 29-file consumer union
// measures 331635 bytes, down from 334226, because layouts and
// plugins it does not render stay out of its initial load. The single Terser
// configuration adopted in the same change costs it nothing measurable.
// Lower the budget with the saving and keep about 0.2 KiB headroom.
// Structured validation issues and the React-only prop declarations the
// validator reads (2026-11-10): this consumer imports semiotic/ai, so the same
// 29-file union measures 332099 bytes, 464 more. Still 2127 bytes under the
// figure before the chunk split.
// Isolating annotation circle enclosure from d3-hierarchy 3.1.3 restores
// ordinary charts' lazy layout boundary. This mixed AI/chart consumer already
// needs the full hierarchy engine, so it also retains the standalone helper:
// same dependencies and bundler, 332246 -> 332999 bytes (+753 B, 0.23%).
// Keep ~0.2 KiB headroom; named-import tolerances and isolation stay fixed.
// Requested dependency patches and restored regression fixes (2026-11-19):
// with the same updated dependencies, 877ddbd28 measures 334405 bytes and
// the restored fixes measure 334474 bytes (+69), both across 29 files.
// Tree-shaking isolation checks pass. Keep less than 0.2 KiB headroom above
// the corrected graph, following the approved budget refresh.
// Fill patterns (2026-11-23): the chart families' paint-path hook, the area
// series split, dashed outlines and the `fillPattern` wire schema, plus the
// lazy engine boundary (three more files): 334503 -> 337292 bytes (+2789 B,
// 0.83%) across 32 files. The cell-layout engine itself is not in this
// consumer's static graph. 326.8 -> 329.6 KiB carries the same headroom.
// Data states and zones (2026-11-24), rebased on main: data states and their paint
// expansion, the zoned bar axis and bin ladder, intro kinds and replay, the
// realtime wrappers' new props and their wire schemas. Clean aafa5cb16 ->
// feature with the same toolchain and dependencies: 334381 -> 345025 bytes
// (+10644 B, 3.2%, fill patterns included), 28 -> 31 files. The pattern
// engine and the XY, ordinal and network motion code stay lazy chunks
// outside this graph. 329.6 -> 337.2 KiB keeps about 0.3 KiB of headroom.
// Consumer looks (2026-11-28): the theme's dataStates threaded to every paint
// path, bins on the graphics scales, legend swatches and the opacity ramp in
// the wire schema: 345025 -> 345369 bytes (+344 B). 337.2 -> 337.6 KiB keeps
// the same headroom.
// Histogram bin boundaries (2026-12-02): bins between explicit edges, their
// validation, and bin-snapped keyboard brush steps: 345369 -> 345741 bytes
// (+372 B). 337.6 -> 338.0 KiB keeps about 0.4 KiB of headroom.
// Motion timing (2026-12-09): per-mark intro schedules, travel-timed
// transitions, the transition-end report, hover runs and the SVG cursor mount
// in the XY and ordinal frames, the exported motion helpers and
// `travelDuration` in the wire schema: 345741 -> 346830 bytes (+1089 B).
// The schedule planner, the travel measure and the cursor itself are lazy
// chunks outside this graph. 338.0 -> 339.0 KiB keeps about 0.3 KiB of
// headroom.
// Network perspective (2026-12-16). The shared frame paints particles
// between edges and nodes. The projection engine places labels, icons and
// masks even when the chart does not load extrusion or routing extras.
const MULTI_IMPORT_GZIP_BUDGET = 342.3 * 1024

const MULTI_IMPORT_SOURCE = `
export { LineChart } from "semiotic/xy"
export { SankeyDiagram } from "semiotic/network"
export { ChoroplethMap } from "semiotic/geo"
export { RealtimeLineChart } from "semiotic/realtime"
export { suggestCharts, describeChart } from "semiotic/ai"
`

const EXTERNAL = [
  "react",
  "react-dom",
  "react/jsx-runtime",
  "react/jsx-dev-runtime",
  "world-atlas",
  "roughjs",
  "matter-js",
  "@dimforge/rapier2d-compat",
]

function linkWorkspaceNodeModules(consumerNodeModules) {
  const workspaceNm = join(REPO_ROOT, "node_modules")
  for (const name of readdirSync(workspaceNm)) {
    if (name.startsWith(".")) continue
    try {
      symlinkSync(join(workspaceNm, name), join(consumerNodeModules, name))
    } catch {
      // Skip collisions / non-linkable entries.
    }
  }
}

async function measureMultiImportGzip() {
  const pkg = JSON.parse(readFileSync(join(REPO_ROOT, "package.json"), "utf8"))
  const consumerRoot = mkdtempSync(join(tmpdir(), "semiotic-multi-import-consumer-"))
  // Install inside the consumer so module paths relative to its working
  // directory do not contain a second random temporary-directory name.
  const consumerNm = join(consumerRoot, "node_modules")
  const packageRoot = join(consumerNm, "semiotic")

  try {
    mkdirSync(packageRoot, { recursive: true })
    cpSync(join(REPO_ROOT, "dist"), join(packageRoot, "dist"), { recursive: true })
    writeFileSync(
      join(packageRoot, "package.json"),
      JSON.stringify(
        {
          name: "semiotic",
          version: pkg.version,
          type: "module",
          sideEffects: false,
          exports: pkg.exports,
          dependencies: pkg.dependencies,
        },
        null,
        2
      )
    )

    linkWorkspaceNodeModules(consumerNm)

    writeFileSync(join(consumerRoot, "entry.js"), MULTI_IMPORT_SOURCE)
    const outDir = join(consumerRoot, "out")
    mkdirSync(outDir)

    const buildResult = await build({
      entryPoints: [join(consumerRoot, "entry.js")],
      bundle: true,
      minify: true,
      format: "esm",
      splitting: true,
      outdir: outDir,
      absWorkingDir: consumerRoot,
      nodePaths: [consumerNm, join(REPO_ROOT, "node_modules")],
      external: EXTERNAL,
      logLevel: "silent",
      metafile: analyze,
    })

    // Count the initial import graph, rather than every output file. Dynamic
    // imports are deliberately used for opt-in custom-layout painters and
    // direct-StreamXYFrame plugin recovery; a consumer importing only these
    // public HOCs does not download those chunks at startup. Summing the whole
    // outdir would turn that deferred work into a false cold-load regression.
    const files = new Set()
    const collectStaticImports = (name) => {
      if (files.has(name)) return
      files.add(name)
      const source = readFileSync(join(outDir, name), "utf8")
      const staticImport = /(?:from|import)\s*["'](\.\/[^"']+\.js)["']/g
      let match
      while ((match = staticImport.exec(source))) {
        collectStaticImports(match[1].slice(2))
      }
    }
    collectStaticImports("entry.js")

    let totalGzip = 0
    let totalRaw = 0
    const outputFiles = []
    for (const name of files) {
      const buf = readFileSync(join(outDir, name))
      const gzipBytes = gzipSync(buf, {
        level: zlibConstants.Z_BEST_COMPRESSION
      }).length
      totalRaw += buf.length
      totalGzip += gzipBytes
      outputFiles.push([name, buf.length, gzipBytes])
    }

    const inputBytes = new Map()
    if (buildResult.metafile) {
      for (const [outputPath, output] of Object.entries(
        buildResult.metafile.outputs
      )) {
        if (!files.has(outputPath.split("/").pop())) continue
        for (const [inputPath, input] of Object.entries(output.inputs)) {
          inputBytes.set(
            inputPath,
            (inputBytes.get(inputPath) ?? 0) + input.bytesInOutput
          )
        }
      }
    }

    return {
      totalGzip,
      totalRaw,
      fileCount: files.size,
      outputFiles: outputFiles.sort((a, b) => b[1] - a[1]),
      inputBytes: [...inputBytes].sort((a, b) => b[1] - a[1])
    }
  } finally {
    rmSync(consumerRoot, { recursive: true, force: true })
  }
}

function formatKb(bytes) {
  return `${(bytes / 1024).toFixed(1)} KB`
}

const result = await measureMultiImportGzip()
const { totalGzip, totalRaw, fileCount } = result

console.log("Multi-subpath consumer (ai + xy + network + geo + realtime):")
console.log(`  files: ${fileCount}`)
console.log(`  raw:   ${formatKb(totalRaw)}`)
console.log(`  gzip:  ${formatKb(totalGzip)} (${totalGzip} bytes)`)
console.log(`  budget: ${formatKb(MULTI_IMPORT_GZIP_BUDGET)}`)
if (analyze) {
  console.log("  initial output files:")
  for (const [name, rawBytes, gzipBytes] of result.outputFiles) {
    console.log(
      `    ${formatKb(rawBytes).padStart(9)} raw / ${formatKb(gzipBytes).padStart(8)} gzip  ${name}`
    )
  }
  console.log("  largest retained inputs:")
  for (const [name, bytes] of result.inputBytes.slice(0, 40)) {
    console.log(`    ${formatKb(bytes).padStart(9)}  ${name}`)
  }
}

if (printOnly) process.exit(0)

if (totalGzip > MULTI_IMPORT_GZIP_BUDGET) {
  console.error(
    `\n✗ multi-import gzip ${formatKb(totalGzip)} exceeds budget ${formatKb(MULTI_IMPORT_GZIP_BUDGET)}.\n` +
      "  Shared ESM chunks may have regressed to fat per-entry bundling.\n" +
      "  Check scripts/build.mjs multi-entry groups and dist/chunk-*.module.min.js."
  )
  process.exit(1)
}

console.log("\n✓ multi-import size within budget")
