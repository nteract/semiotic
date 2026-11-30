import { test, expect } from "@playwright/test"
import { createRequire } from "node:module"
import { JSDOM } from "jsdom"
import type { ConsumerContract } from "../consumer-contracts/types"
import { contractFailures } from "../consumer-contracts/assertions"
import * as React from "react"
import { waitForChartReady } from "./helpers"
import { compareCurrentPanels } from "./helpers/ssrParity"
import { makeAtlasStoryParityCases } from "./atlas-story-parity-fixtures"
import {
  makeFlowCircuitParityCases,
  type FlowCircuitEvidence,
} from "./flow-circuit-parity-fixtures"
import { assertFlowCircuitSurface } from "./flow-circuit-parity-assertions"
import {
  makeDependencyXRayParityCases,
  type DependencyXRayEvidence,
} from "./dependency-xray-parity-fixtures"
import { makeNetworkPerspectiveParityCases } from "./network-perspective-parity-fixtures"

/**
 * SSR / CSR visual parity gate.
 *
 * Two SSR code paths exist in v3:
 *
 *   1. **`renderChart`** (`semiotic/server`) — exercised by the spec
 *      below in Node, output injected into a fresh page via
 *      `page.setContent`. This is the path manual-placeholder /
 *      MCP / static-render consumers go through.
 *   2. **In-frame canvas pipeline** — the same chart rendered via the
 *      live HOC component in the browser fixture. This is the path
 *      auto-hydrating consumers see after the SSR → canvas swap.
 *
 * For each chart in the matrix we compare the current SSR SVG directly with
 * the current CSR canvas, then baseline one side-by-side sheet. The direct
 * comparison uses a two-pixel, color-aware tolerance because SVG and canvas
 * rasterize edges differently; the composite baseline remains the human-
 * reviewable record of intentional rendering changes.
 *
 * Update baselines after intentional rendering changes:
 *   npx playwright test integration-tests/ssr-parity.spec.ts --update-snapshots
 */

interface ParityCase {
  id: string
  component: string
  props: Record<string, unknown>
  package?: "geo"
  theme?: string
  comparison?: "pixel" | "structural"
  /** Legend text that must remain fully inside both fixed chart viewports. */
  visibleLegendLabel?: string
  /** Every match (and its count) must stay inside the chart and clear the legend. */
  containedSelector?: { selector: string; count: number }
  dependencyEvidence?: DependencyXRayEvidence
  circuitEvidence?: FlowCircuitEvidence
  /** The bottom axis must show the same tick labels on both paths. */
  compareXTickLabels?: boolean
}

interface RenderEvidence {
  frameType: "xy" | "ordinal" | "network" | "geo" | "physics"
  status: "ok" | "empty"
  empty: boolean
  markCount: number
  markCountByType: Record<string, number>
  nodeCount?: number
  edgeCount?: number
  yDomain?: [number, number]
}

// SVG and layered canvas/SVG frames differ substantially at individual ink
// pixels (text antialiasing, simulation jitter, and canvas glyph coverage).
// This is a coarse current-output alarm for large layout/theme/orientation
// divergence; the fixture-specific SVG assertions and composite baselines are
// the precise gates. Calibrated below every aligned fixture and well below the
// 77–98% ratios produced by the real Likert/geo/dark-theme regressions. The
// aligned Chromium matrix currently tops out at 17.3%, so 25% leaves room for
// browser rasterization while still catching the former 30% default-line-
// color divergence.
const MAX_CURRENT_INK_DIFFERENCE = 0.25

const cjsRequire = createRequire(__filename)
const consumerContracts = new Map(
  (cjsRequire("../consumer-contracts/manifest.json").contracts as ConsumerContract[])
    .map(contract => [contract.id, {
      contract,
      config: cjsRequire(`../consumer-contracts/${contract.file}`)
    }])
)

const { makeSsrParityCases } = cjsRequire("./ssr-parity-fixtures.js") as {
  makeSsrParityCases: (
    ReactModule: typeof React,
    recipes?: Record<string, unknown>,
  ) => ParityCase[]
}
const recipes = cjsRequire("../dist/semiotic-recipes.min.js") as Record<string, unknown>
const cases: ParityCase[] = [
  ...makeAtlasStoryParityCases(),
  ...makeSsrParityCases(React, recipes),
  ...makeDependencyXRayParityCases(),
  ...makeFlowCircuitParityCases(),
  ...makeNetworkPerspectiveParityCases(recipes),
]
for (const id of consumerContracts.keys()) {
  if (cases.filter(c => c.id === id).length !== 1) {
    throw new Error(`Consumer contract ${id} must occur exactly once in browser parity`)
  }
}

// Lazy-load `renderChartWithEvidence` from the built server bundle via the CJS
// variant. Playwright's TS loader runs spec files as CJS, and the
// dist/ folder has no `type: "module"` package.json — so Node refuses
// to load the `.module.min.js` ESM bundle from a CJS context. The
// CJS variant (`.min.js`) loads cleanly via a local createRequire loader. Cached after
// first load to keep the per-test cost down.
let renderChartWithEvidence:
  | ((component: string, props: Record<string, unknown>) => { svg: string; evidence: RenderEvidence })
  | null = null
function getRenderChartWithEvidence() {
  if (renderChartWithEvidence) return renderChartWithEvidence
  const server = cjsRequire("../dist/server.min.js") as {
    renderChartWithEvidence?: typeof renderChartWithEvidence
  }
  renderChartWithEvidence = server.renderChartWithEvidence ?? null
  if (!renderChartWithEvidence) {
    throw new Error("renderChartWithEvidence not found on semiotic/server")
  }
  return renderChartWithEvidence
}

/**
 * Absolute y of the first `<text>` whose content is exactly `label`,
 * accumulating enclosing `translate()`s. Axis ticks and the legend live in
 * different groups, so their raw `y` attributes are not comparable — this is
 * what lets a fixture assert "the legend sits below the axis labels".
 */
function absoluteTextY(svg: string, label: string): number {
  const stack: number[] = [0]
  const token = /<g\b[^>]*?>|<\/g>|<text\b[^>]*?>([^<]*)</g
  let match: RegExpExecArray | null
  while ((match = token.exec(svg))) {
    if (match[0] === "</g>") {
      stack.pop()
      continue
    }
    const top = stack[stack.length - 1]
    if (match[0].startsWith("<g")) {
      const translate = /transform="translate\((-?[\d.]+)[, ]\s*(-?[\d.]+)\)"/.exec(match[0])
      stack.push(top + (translate ? Number(translate[2]) : 0))
      continue
    }
    if (match[1] === label) {
      return top + Number(/\by="(-?[\d.]+)"/.exec(match[0])?.[1] ?? 0)
    }
  }
  return NaN
}

function assertCustomRenderEvidence(id: string, evidence: RenderEvidence, svg: string) {
  expect(evidence.status).toBe("ok")
  expect(evidence.empty).toBe(false)
  expect(evidence.markCount).toBeGreaterThan(0)
  if (id.startsWith("perspective-")) {
    // The projection reached the static SVG: area marks, bands and routes
    // are projected paths, never axis-aligned rects.
    expect(svg).toMatch(/<path\b[^>]*d="M/)
    expect(svg).not.toMatch(/<rect\b[^>]*class="[^"]*network-node/)
  }
  if (id === "perspective-infrastructure") {
    expect(svg).toContain("INTERNET FACING")
    expect(svg).toContain("PRIVATE SUBNET")
    expect(svg).toMatch(/<text\b[^>]*transform="rotate\(/)
    expect(evidence.markCountByType?.["node:glyph"]).toBe(8)
    expect(evidence.markCountByType?.["edge:curved"]).toBe(7)
  }
  if (id === "perspective-treemap-extrude") {
    // Prism side faces are shaded from each leaf's fill.
    expect(svg).toMatch(/fill="rgb\(\d+,\d+,\d+\)"/)
  }
  if (id === "area") {
    expect(svg).toMatch(/<path[^>]*d="M[^"]*C/)
    expect(svg).toContain("<linearGradient")
    expect(svg).toMatch(/fill="url\(#/)
    expect(svg.match(/<path[^>]*d="[^"]*Z"[^>]*>/)?.[0]).toContain('stroke="none"')
  }
  if (id === "xy-custom-waffle") {
    expect(evidence.frameType).toBe("xy")
    expect(evidence.markCountByType.rect).toBeGreaterThanOrEqual(100)
    expect(svg).toContain("Custom waffle layout")
  }
  if (id === "temporal-histogram") {
    expect(evidence.frameType).toBe("xy")
    expect(evidence.markCountByType.rect).toBeGreaterThan(0)
    expect(svg).toContain("#d62728")
    expect(svg).toContain("#f59e0b")
  }
  if (id === "ordinal-custom-isotype-glyphs") {
    expect(evidence.frameType).toBe("ordinal")
    expect(evidence.markCountByType.glyph).toBeGreaterThan(0)
    expect(evidence.markCountByType.rect).toBeGreaterThanOrEqual(3)
    expect(svg).toContain("PARTIAL SIGNS USE GLYPH FRACTION")
    expect(svg).toContain("<clipPath")
  }
  if (id === "network-custom-glyph-layout") {
    expect(evidence.frameType).toBe("network")
    expect(evidence.markCountByType["node:glyph"]).toBeGreaterThanOrEqual(4)
    expect(evidence.markCountByType["edge:curved"]).toBeGreaterThan(0)
    expect(svg).toContain("stroke-dasharray")
    expect(svg).toContain("M-7 -5 L5 0 L-7 5")
  }
  if (id === "network-custom-transit-modes") {
    expect(evidence.frameType).toBe("network")
    expect(evidence.markCountByType["node:circle"]).toBe(18)
    expect(evidence.markCountByType["node:arc"]).toBe(8)
    expect(evidence.markCountByType["edge:curved"]).toBe(24)
    expect(svg).toContain('data-transit-mode="primary"')
    expect(svg).toContain('data-transit-mode="compact"')
    expect(svg).toContain('data-transit-mode="minimap"')
    expect(svg).toContain('class="transit-diagram-stations"')
    expect(svg).toContain('data-transit-glyph="interchange"')
    expect(svg).toContain("#d1495b")
    expect(svg).toContain("#277da1")
    expect(svg).toContain("#43aa8b")
  }
  if (id === "network-custom-lineage-hulls") {
    expect(evidence.frameType).toBe("network")
    expect(evidence.markCountByType["node:rect"]).toBe(7)
    expect(evidence.markCountByType["edge:curved"]).toBe(6)
    expect(svg.match(/data-lineage-hull=/g)).toHaveLength(3)
    expect(svg).toContain('class="lineage-dag-hulls"')
    expect(svg).toContain("Sub-topology ingest")
    expect(svg).toContain("Sub-topology enrich")
    expect(svg).toContain("Sub-topology output")
    expect(svg).toContain("pointer-events:none")
    expect(svg.indexOf('data-lineage-hull="enrich"')).toBeLessThan(
      svg.indexOf('data-lineage-hull="ingest"'),
    )
    expect(svg.indexOf('data-lineage-hull="ingest"')).toBeLessThan(
      svg.indexOf('data-lineage-hull="output"'),
    )
  }
  if (id === "network-custom-motif-braid") {
    expect(evidence.frameType).toBe("network")
    expect(evidence.markCountByType["node:glyph"]).toBe(36)
    expect(evidence.markCountByType["edge:curved"]).toBe(46)
    expect(svg).toContain("control")
    expect(svg).toContain("treatment")
    expect(svg).toContain('fill="none"')
    expect(svg).toContain("stroke-width")
    expect(svg).toContain(" Q")
    for (const step of ["home", "catalog", "cart", "redirect", "help", "email", "landing", "Step 6"]) {
      expect(svg).toContain(step)
    }
    // Verify filled tapers as well as transitions at the 1 px visibility floor.
    expect(svg).toMatch(/<path[^>]*d="M[^"\n]* Z"[^>]*fill="#[^>]+/)
    expect(svg).toContain('stroke-width="1"')
  }
  if (id === "orbit") {
    expect(evidence.frameType).toBe("network")
    expect(evidence.markCountByType["node:circle"]).toBeGreaterThanOrEqual(4)
    expect(evidence.markCountByType["edge:line"]).toBeGreaterThan(0)
  }
  if (id === "geo-custom-isotype-glyphs") {
    expect(evidence.frameType).toBe("geo")
    expect(evidence.markCountByType.glyph).toBeGreaterThanOrEqual(4)
    expect(svg).toContain("Projected geo glyphs")
    expect(svg).toContain("<clipPath")
  }
  // Regression checks for props that used to be silently dropped on the SSR
  // (renderChart) path. These assert the prop actually reached the SSR SVG /
  // scene, not just that the screenshot looks plausible — a stale/blank
  // baseline can otherwise "pass" a screenshot diff if it was bootstrapped
  // from the same broken output.
  if (id === "bar-gradient") {
    expect(svg).toContain("<linearGradient")
    expect(svg).toMatch(/fill="url\(#/)
  }
  // Top-level `stroke`/`strokeWidth`/`opacity` are resolved last by every
  // shape-drawing HOC (`mergeShapeStyle`), so they must beat the chart's base
  // style in SSR too. Server configs that built a style function without that
  // overlay dropped the whole channel and returned an SVG byte-identical to an
  // unstyled render. Assert the painted values, not just that marks exist.
  if (id === "heatmap-cell-borders") {
    expect(evidence.markCountByType.heatcell).toBe(9)
    // cellBorderColor/cellBorderWidth reach the cells (were dropped entirely).
    expect(svg).toContain('stroke="#1B1F3B"')
    expect(svg).toContain('stroke-width="3"')
  }
  if (id === "line-bottom-legend-axis-gutter") {
    // The legend labels must sit strictly below the axis title, which itself
    // sits below the tick labels. Before the gutter the legend shared the
    // tick-label baseline exactly.
    const axisTitle = absoluteTextY(svg, "Week")
    const legendLabel = absoluteTextY(svg, "A")
    expect(Number.isFinite(axisTitle)).toBe(true)
    expect(Number.isFinite(legendLabel)).toBe(true)
    expect(legendLabel).toBeGreaterThan(axisTitle)
  }
  if (id === "treemap-tile-primitives") {
    expect(evidence.frameType).toBe("network")
    expect(evidence.markCountByType["node:rect"]).toBeGreaterThanOrEqual(4)
    expect(svg).toContain('stroke="#12143A"')
    expect(svg).toContain('stroke-width="5"')
    expect(svg).toContain('opacity="0.55"')
  }
  if (id === "chord-primitives") {
    expect(evidence.markCountByType["node:arc"]).toBeGreaterThan(0)
    expect(evidence.markCountByType["edge:ribbon"]).toBeGreaterThan(0)
    // Arcs used to always paint the hardcoded black fallback.
    expect(svg).toContain('stroke="#F5B301"')
    expect(svg).not.toContain('stroke="black"')
    expect(svg).toContain('stroke-width="4"')
  }
  if (id === "likert-primitives-bottom-legend") {
    expect(evidence.frameType).toBe("ordinal")
    expect(evidence.markCountByType.rect).toBeGreaterThanOrEqual(10)
    expect(svg).toContain('stroke="#12143A"')
    expect(svg).toContain('stroke-width="2"')
    // The legend labels must sit strictly below the bottom axis's category
    // tick labels. Before the axis-chrome gutter both landed on the same
    // baseline and the legend drew straight through the tick text.
    const lowestTick = Math.max(absoluteTextY(svg, "Clarity"), absoluteTextY(svg, "Trust"))
    const legendLabel = absoluteTextY(svg, "Agree")
    expect(Number.isFinite(lowestTick)).toBe(true)
    expect(Number.isFinite(legendLabel)).toBe(true)
    expect(legendLabel).toBeGreaterThan(lowestTick)
  }
  // Gauge gradients are arc-length sampled into colored radial slices (not a
  // linear SVG gradient). Assert multiple painted colors plus the unfilled
  // band before taking the side-by-side sheet, so the fixture cannot silently
  // regress to a flat/threshold-only SSR gauge while retaining valid marks.
  if (id === "gauge-gradient") {
    const fills = new Set<string>()
    for (const match of svg.matchAll(/<path\b[^>]*fill="([^"]+)"/g)) {
      fills.add(match[1])
    }
    expect(svg).toContain("#d1d5db")
    expect(fills.size).toBeGreaterThan(3)
  }
  // axisExtent:"exact" pins the value axis to the data max (47); the padded
  // "nice" default never emits that tick label.
  if (id === "bar-axis-exact" || id === "line-axis-exact") {
    expect(svg).toContain(">47<")
  }
  // symbolBy makes each mark a d3-shape glyph (scene "symbol" node) instead
  // of a plain circle/point.
  if (id === "swarm-symbol" || id === "scatter-symbol") {
    expect(evidence.markCountByType.symbol).toBeGreaterThan(0)
    expect(evidence.markCountByType.point ?? 0).toBe(0)
  }
  // connectorOpacity reaches the horizontal funnel's between-step connectors.
  if (id === "funnel-connector-opacity") {
    expect(svg).toContain("0.66")
  }
  // trackFill paints the lane background behind each swimlane.
  if (id === "swimlane-track") {
    expect(svg).toContain("#c9d6ea")
  }
  // fillArea:[names] fills one series as an area (gradient) while the other
  // stays a line — SSR used to draw every series as a bare line.
  if (id === "line-mixed-area") {
    expect(svg).toContain("<linearGradient")
    expect(svg).toMatch(/<path\b[^>]*fill="url\(#/)
  }
  // Value-anchored semanticGradient resolves to a colorStops gradient; SSR
  // used to drop it and paint a flat area.
  if (id === "area-semantic-gradient") {
    expect(svg).toContain("<linearGradient")
    expect(svg).toContain("#E5A800")
  }
  // AreaChart semanticLine: the new value-banded top stroke. The fill is a
  // semantic gradient AND the top stroke is split into hard color bands at the
  // semanticGradient offsets — SSR must emit both the gradient fill and the
  // three fill:none stroke segments (one per band color), or it has silently
  // dropped the new stroke-band path.
  if (id === "area-semantic-line") {
    expect(svg).toContain("<linearGradient")
    expect(svg).toMatch(/fill="url\(#/)
    expect(svg).toContain('stroke="#0E9AA7"')
    expect(svg).toContain('stroke="#E5A800"')
    expect(svg).toContain('stroke="#FF7077"')
    expect((svg.match(/<path\b[^>]*fill="none"/g) ?? []).length).toBeGreaterThanOrEqual(3)
  }
  // AreaChart gradientFill via the new unified `{ stops }` config. The gradient
  // must reach SSR (not just the boolean/legacy shorthand) and carry the
  // requested stop color.
  if (id === "area-gradient-stops") {
    expect(svg).toContain("<linearGradient")
    expect(svg).toMatch(/fill="url\(#/)
    expect(svg).toContain("#6C4EE8")
  }
  // BumpChart line mode: one constant-width ribbon (area mark) per team plus a
  // point per team-period. SSR must emit the same area/point marks the canvas
  // draws from the shared bump layout.
  if (id === "bump") {
    expect(evidence.frameType).toBe("xy")
    expect(evidence.markCountByType.area).toBe(4)
    expect(evidence.markCountByType.point).toBe(12)
  }
  // BumpChart ribbon mode — the "bump area chart". Magnitude is encoded as a
  // variable-width perpendicular ribbon (still four area marks, no points),
  // and the SSR ribbon boundaries must match the canvas.
  if (id === "bump-ribbon") {
    expect(evidence.frameType).toBe("xy")
    expect(evidence.markCountByType.area).toBe(4)
    expect(evidence.markCountByType.point ?? 0).toBe(0)
  }
  // highlightTop: neutral trajectories fade to 0.58 on both backends.
  if (id === "bump-highlight" || id === "bump-ribbon-highlight") {
    expect(evidence.markCountByType.area).toBe(4)
    expect(svg).toMatch(/fill-opacity="1" opacity="0\.58"/)
  }
  // band draws a filled envelope that follows the line's curve. SSR dropped
  // the band; the ribbon also used to ignore the curve (straight edges).
  if (id === "line-band") {
    // A filled ribbon path (lines are fill:none) that carries cubic curve
    // commands — proves both that the band rendered AND that it curved.
    expect(svg).toMatch(/<path\b[^>]*d="M[^"]*C[^"]*"[^>]*fill="(?!none)/)
  }
  // valueExtent pins the value axis; the single 40-of-100 segment must not
  // fill the whole lane. yDomain is ground truth from the resolved scale.
  if (id === "swimlane-value-extent") {
    expect(evidence.yDomain).toEqual([0, 100])
  }
  // colorBy paints leaf tiles with distinct categorical fills and
  // labelMode:"all" labels every tier. SSR used to collapse to one fill and
  // drop parent labels.
  if (id === "treemap-colorby-labels") {
    expect(svg).toContain("#0E9AA7")
    expect(svg).toContain("#C2185B")
    expect(svg).toContain(">Group A<")
  }
  // hideRoot nodeStyle must compose with colorBy (not replace it) and keep
  // nested header-band geometry (paddingTop bands + parent labels).
  if (id === "treemap-hideroot") {
    expect(svg).toContain("transparent")
    expect(svg).toContain("#0E9AA7")
    expect(svg).toContain("#C2185B")
    expect(svg).toContain(">Group A<")
  }
  // Range/dumbbell candlestick: endpoint bulbs (2 per point), no body rect.
  // SSR used to draw a filled body rect for high/low-only data.
  if (id === "range-dumbbell") {
    expect((svg.match(/<circle/g) ?? []).length).toBe(rangeDumbbellPoints * 2)
  }
  // Custom middleAccessor bulb+pill via svgAnnotationRules — SSR used to drop
  // the entire custom rule path even after the native dumbbell was fixed.
  if (id === "range-middle-overlay") {
    // The chart ID also contains the marker class; count the overlay groups.
    expect(svg.match(/<g\b[^>]*\bclass="range-middle-overlay"/g) ?? []).toHaveLength(rangeMiddlePoints)
    expect(svg).toContain("#DB2777")
    // Native dumbbell bulbs still present (2 endpoints × N points).
    expect((svg.match(/<circle/g) ?? []).length).toBeGreaterThanOrEqual(rangeMiddlePoints * 2)
  }
  // A declarative HatchFill segment resolves to an SVG <pattern> server-side.
  if (id === "swimlane-hatch") {
    expect(svg).toContain("<pattern")
    expect(svg).toMatch(/fill="url\(#/)
  }
  // Native x-band (region fill) + x-threshold (dashed line + label) both
  // serialize server-side; a bespoke vertical-annotation implementation used
  // to drop them from SSR.
  if (id === "line-vertical-bands") {
    expect(svg).toContain("Catch-up window")
    expect(svg).toContain("Caught up")
    expect(svg).toMatch(/stroke-dasharray/)
  }
  // Geo svgAnnotationRules: custom pin glyphs + fall-through built-in callout.
  // GeoSVGOverlay previously hard-coded `undefined` for the user rule.
  if (id === "geo-custom-annotation") {
    expect(svg.match(/<g\b[^>]*\bclass="geo-custom-pin"/g) ?? []).toHaveLength(2)
    expect(svg).toContain("#DB2777")
    expect(svg).toContain("#0E9AA7")
    // Built-in callout still rendered (rule returned null for type:"callout").
    expect(svg).toContain("Delta")
  }
  // Fill patterns: every case must reach the server SVG as cells laid over an
  // unfilled (or tinted) mark. A blank or solid baseline cannot pass these.
  if (id.startsWith("fill-pattern-")) {
    const patterned = svg.match(/<g\b[^>]*data-semiotic-fill-pattern=""/g) ?? []
    const expected: Record<string, number> = {
      "fill-pattern-projected-bars": 2,
      "fill-pattern-stacked-bars": 2,
      "fill-pattern-area-split": 1,
      "fill-pattern-stacked-area-split": 2,
      "fill-pattern-density-ramp": 1,
      "fill-pattern-donut": 1,
      "fill-pattern-treemap": 2,
      "fill-pattern-choropleth": 2,
      "fill-pattern-scatter": 2,
      "fill-pattern-pictograms": 3,
      "fill-pattern-tint-bars": 3,
      "fill-pattern-tint-stacked-area": 2,
      "fill-pattern-tint-donut": 3,
      "fill-pattern-tint-circle-pack": 3,
      "fill-pattern-tint-chord": 3,
      "fill-pattern-tint-choropleth": 2,
      "fill-pattern-tint-symbols": 4,
    }
    expect(patterned, `${id}: patterned marks`).toHaveLength(expected[id])
    // Cells take pointer events from nothing: the mark beneath stays the target.
    expect(svg).toMatch(/data-semiotic-fill-pattern=""[^>]*pointer-events="none"/)
  }
  // Data states: each mark type's look must reach the server SVG.
  if (id === "data-state-bars") {
    // Two projected outlines; three shaded grids, faint at the top.
    expect(svg.match(/stroke-dasharray="4 4"/g) ?? []).toHaveLength(2)
    expect(svg.match(/<g\b[^>]*data-semiotic-fill-pattern=""/g) ?? []).toHaveLength(3)
    expect(svg).toContain('opacity="0.4"')
  }
  if (id === "data-state-line-split") {
    // Two series, two clipped parts each; the later part dashed.
    expect(svg.match(/<use\b[^>]*clip-path="url\(#[^)]*line-clip-\d+\)"/g) ?? []).toHaveLength(4)
    expect(svg.match(/stroke-dasharray="4 4"/g) ?? []).toHaveLength(2)
  }
  if (id === "data-state-points") {
    expect(svg.match(/<circle\b[^>]*stroke-dasharray="2 2"/g) ?? []).toHaveLength(2)
  }
  if (id === "data-state-donut") {
    expect(svg.match(/stroke-dasharray="4 4"/g) ?? []).toHaveLength(1)
    expect(svg.match(/<g\b[^>]*data-semiotic-fill-pattern=""/g) ?? []).toHaveLength(2)
  }
  if (id === "data-state-custom-looks") {
    // The theme's looks, not the defaults: diamond and triangle tiles, its own dash.
    expect(svg.match(/stroke-dasharray="1 3"/g) ?? []).toHaveLength(2)
    expect(svg).not.toContain('stroke-dasharray="4 4"')
    expect(svg.match(/<pattern\b/g)?.length ?? 0).toBeGreaterThanOrEqual(2)
  }
  if (id === "temporal-histogram-rounded-bands") {
    // Rounded bars are paths; their bands sit inside a clip of the same outline.
    expect(svg).toMatch(/<clipPath id="[^"]+-shape"><path d="M[^"]*A/)
    expect(svg).toContain(`fill="${"#255f7d"}"`)
  }
  if (id === "temporal-histogram-zones") {
    expect(svg.match(/class="semiotic-zone-separator"/g) ?? []).toHaveLength(2)
    for (const label of ["Earlier", "Recent", "Ahead", "limit", "Now"]) expect(svg).toContain(`>${label}<`)
    expect(svg.match(/<g\b[^>]*data-semiotic-fill-pattern=""/g)?.length ?? 0).toBeGreaterThan(4)
  }
  if (id.startsWith("fill-pattern-tint-")) {
    // Each patterned mark sits on a 25% fill of its own dot color: the element
    // drawn just before its cells (or the painted shape inside it) is the tint.
    const dom = new JSDOM(svg)
    try {
      const groups = Array.from(
        dom.window.document.querySelectorAll("[data-semiotic-fill-pattern]")
      )
      const pairs = groups.map((group) => {
        const backdrop = group.previousElementSibling
        const tint = backdrop?.hasAttribute("fill-opacity")
          ? backdrop
          : backdrop?.querySelector("[fill-opacity]")
        return {
          dots: group.querySelector("path")?.getAttribute("stroke"),
          tint: tint?.getAttribute("fill"),
          opacity: tint?.getAttribute("fill-opacity"),
        }
      })
      for (const pair of pairs) {
        expect(pair.dots, `${id}: dot color`).toMatch(/^#[0-9a-f]{6}$/i)
        expect(pair, `${id}: tint matches its dots`).toEqual({
          dots: pair.dots,
          tint: pair.dots,
          opacity: "0.25",
        })
      }
      // Several shapes, several colors: each takes its own, not a shared one.
      expect(new Set(pairs.map((pair) => pair.dots)).size, `${id}: distinct colors`)
        .toBeGreaterThanOrEqual(2)
    } finally {
      dom.window.close()
    }
  }
  if (id === "fill-pattern-projected-bars") {
    // The grid preset: 3 px squares on a 4 px pitch, as one dashed stroke per row.
    expect(svg).toContain('stroke-dasharray="3 1"')
    expect(svg).toContain('stroke-linecap="butt"')
    // Dashed outlines reach the bars themselves.
    expect(svg.match(/<rect\b[^>]*stroke-dasharray="4 3"/g) ?? []).toHaveLength(2)
  }
  if (id === "fill-pattern-stacked-bars") {
    // The projected pieces keep a faint tint of their own color under the cells.
    expect(svg).toMatch(/fill="#3366ff"[^>]*fill-opacity="0\.12"/)
  }
  if (id === "fill-pattern-area-split" || id === "fill-pattern-density-ramp") {
    // One series, two parts: each clipped to its side of the threshold.
    expect(evidence.markCountByType.area).toBe(2)
    expect((svg.match(/<clipPath\b/g) ?? []).length).toBeGreaterThanOrEqual(3)
  }
  if (id === "fill-pattern-area-split") {
    // Only the projected part dashes its top line.
    expect(svg.match(/stroke-dasharray="6 4"/g) ?? []).toHaveLength(1)
  }
  if (id === "fill-pattern-stacked-area-split") {
    expect(evidence.markCountByType.area).toBe(4)
    expect(svg.match(/stroke-dasharray="6 4"/g) ?? []).toHaveLength(2)
    expect(svg).toContain("#255f7d")
  }
  if (id === "fill-pattern-density-ramp") {
    // A thinned pattern is one short segment per kept cell, not a dashed run.
    const cells = svg.match(/data-semiotic-fill-pattern=""[\s\S]*?<path\b[^>]*\bd="([^"]+)"/)![1]
    expect((cells.match(/M/g) ?? []).length).toBeGreaterThan(40)
    expect(cells).toMatch(/h0\.01/)
  }
  if (id === "fill-pattern-scatter") {
    // Square cells are butt-capped dashes the width of one mark.
    expect(svg).toContain('stroke-linecap="butt"')
    expect(svg.match(/<circle\b[^>]*stroke-dasharray="3 3"/g) ?? []).toHaveLength(2)
  }
  if (id === "fill-pattern-pictograms") {
    // Pictogram cells repeat through an SVG pattern over whole-cell rects.
    expect(svg.match(/<pattern\b[^>]*\bid="[^"]*sfp/g) ?? []).toHaveLength(3)
    expect(svg).toMatch(/fill="url\(#[^)]*sfp/)
  }
  if (id === "radar") {
    expect(evidence.frameType).toBe("ordinal")
    expect(evidence.markCountByType.point).toBe(8)
    expect(evidence.markCountByType.connector).toBeGreaterThanOrEqual(8)
    expect(svg).toContain("<circle")
    expect(svg).toMatch(/<(line|polygon)/)
  }
  if (id === "waterfall") {
    expect(evidence.frameType).toBe("xy")
    expect(evidence.markCountByType.rect).toBe(5)
    expect(svg).toContain("Opening")
    expect(svg).toContain("<rect")
  }
  if (id === "heatmap-auto-bin") {
    expect(evidence.frameType).toBe("xy")
    expect(evidence.markCountByType.heatcell).toBeGreaterThan(0)
    expect(evidence.markCountByType.heatcell).toBeLessThanOrEqual(400)
  }
  if (id === "multi-axis") {
    expect(evidence.frameType).toBe("xy")
    expect(evidence.markCount).toBeGreaterThan(0)
    expect(svg).toContain("<path")
    expect(svg).toContain("Temp")
    expect(svg).toContain("Humidity")
  }
  if (id === "distance-cartogram") {
    expect(evidence.frameType).toBe("geo")
    expect(evidence.markCount).toBeGreaterThan(0)
    expect(svg).toContain("<circle")
  }
  if (id === "minimap-composite-styled") {
    expect(svg.match(/data-semiotic-brush-part="mask"/g)).toHaveLength(2)
    expect(svg.match(/class="semiotic-brush-handle"/g)).toHaveLength(3)
    expect(svg).toContain("<tspan")
  }
  if (id === "minimap-composite") {
    expect(evidence.frameType).toBe("xy")
    expect(evidence.markCountByType.line).toBe(2)
    expect(evidence.empty).toBe(false)
    expect(svg).toContain('data-semiotic-composite-part="detail"')
    expect(svg).toContain('data-semiotic-composite-part="overview"')
    expect((svg.match(/<svg\b/g) ?? []).length).toBe(3)
  }
  if (id === "scatterplot-matrix-composite") {
    expect(evidence.frameType).toBe("xy")
    expect(evidence.markCountByType.point).toBe(24)
    expect(evidence.markCountByType.histogram).toBeGreaterThan(0)
    expect(svg).toContain('data-semiotic-composite-part="diagonal-speed"')
    expect((svg.match(/<svg\b/g) ?? []).length).toBe(10)
  }
  if (id === "chain-reaction-static-projection") {
    expect(evidence.frameType).toBe("physics")
    expect(evidence.markCountByType.task).toBe(4)
    expect(evidence.markCountByType.dependency).toBe(3)
    expect(evidence.nodeCount).toBe(4)
    expect(evidence.edgeCount).toBe(3)
    expect(svg).toContain("Privacy review")
    expect(svg).toContain("blocked")
    expect(svg).toContain("affects 2 unfinished tasks across 1 lanes")
  }
}

/** Point count for the range-dumbbell fixture (kept in sync with the fixture). */
const rangeDumbbellPoints = 5
/** Point count for the range-middle-overlay fixture (kept in sync with the fixture). */
const rangeMiddlePoints = 5


/** Cases whose canvas would move without reduced motion: live data states. */
const MOVING_TEXTURE_CASES = new Set(["data-state-bars", "data-state-donut", "data-state-points", "data-state-custom-looks", "temporal-histogram-zones"])

test.describe("SSR / CSR parity", () => {
  for (const c of cases) {
    test(`SSR / CSR sheet — ${c.id}`, async ({ page }) => {
      // Exact SVG comparisons require caller-owned IDs; default IDs are unique
      // to each render so multiple charts can share a document safely.
      const ssrProps = {
        ...c.props,
        animate: false,
        chartId: `ssr-parity-${c.id}`,
        ...(c.theme ? { theme: c.theme } : {}),
      }
      const { svg: ssrSvg, evidence } = getRenderChartWithEvidence()(c.component, ssrProps)
      assertCustomRenderEvidence(c.id, evidence, ssrSvg)
      const consumer = consumerContracts.get(c.id)
      if (consumer) {
        expect({ component: c.component, props: c.props }).toEqual(consumer.config)
        const dom = new JSDOM(ssrSvg)
        try {
          expect(contractFailures(consumer.contract, evidence, dom.window.document)).toEqual([])
        } finally {
          dom.window.close()
        }
      }
      if (c.circuitEvidence) {
        expect(evidence.frameType).toBe("physics")
        expect(evidence.markCount).toBe(c.circuitEvidence.nodeCount)
        expect(getRenderChartWithEvidence()(c.component, ssrProps).svg).toBe(ssrSvg)
      }
      if (c.dependencyEvidence) {
        expect(evidence.frameType).toBe("network")
        expect(evidence.markCountByType["node:glyph"]).toBe(c.dependencyEvidence.nodeCount)
        expect(evidence.markCountByType["edge:curved"]).toBe(c.dependencyEvidence.edges.length)
      }
      if (c.id === "network-custom-transit-modes") {
        expect(getRenderChartWithEvidence()(c.component, ssrProps).svg).toBe(ssrSvg)
      }

      // Render only this fixture's CSR chart. Mounting the full matrix for
      // every screenshot multiplies browser startup work by 52 and makes
      // visual-review runs needlessly slow.
      // A live data state moves on canvas; reduced motion holds the still frame
      // the server draws, so the two can be compared cell for cell.
      if (MOVING_TEXTURE_CASES.has(c.id)) await page.emulateMedia({ reducedMotion: "reduce" })
      await page.goto(`/ssr-parity-examples/?case=${encodeURIComponent(c.id)}`)
      if (c.id === "chain-reaction-static-projection") {
        // ChainReaction's settled reading is authored SVG chrome over an
        // intentionally empty physics body canvas. Waiting for non-blank
        // canvas pixels would reject the very server contract this fixture
        // proves, so wait for a semantic task mark instead.
        await expect(
          page
            .locator(`[data-testid="csr-${c.id}"]`)
            .getByText("Privacy review", { exact: true })
        ).toBeVisible()
      } else {
        await waitForChartReady(page, `csr-${c.id}`)
      }
      if (c.id.startsWith("minimap-composite")) {
        // Canvas readiness does not include the asynchronously loaded brush.
        // Compare the complete controlled selection, including its overlay.
        await expect(
          page.locator(`[data-testid="csr-${c.id}"] [data-semiotic-brush-part="selection"]`)
        ).toBeVisible()
      }

      // Keep the live CSR chart exactly as it rendered in the browser, then
      // place the standalone server SVG beside it. Moving the CSR fixture
      // node (rather than recreating it) retains its settled canvas pixels.
      await page.evaluate(({ id, component, svg }) => {
        const csrCase = document.querySelector<HTMLElement>(`[data-testid="csr-${id}"]`)
        if (!csrCase) throw new Error(`Missing CSR fixture for ${id}`)

        csrCase.querySelector("h2")?.remove()
        const sheet = document.createElement("section")
        sheet.className = "ssr-csr-sheet"
        sheet.dataset.testid = `ssr-csr-${id}`

        const title = document.createElement("h1")
        title.textContent = `${component} — ${id}`
        sheet.append(title)

        const columns = document.createElement("div")
        columns.className = "ssr-csr-columns"
        for (const [label, content] of [["SSR", null], ["CSR", csrCase]] as const) {
          const panel = document.createElement("article")
          panel.className = "ssr-csr-panel"
          const heading = document.createElement("h2")
          heading.textContent = label
          panel.append(heading)

          if (label === "SSR") {
            const ssrCase = document.createElement("div")
            ssrCase.className = "test-case"
            ssrCase.innerHTML = svg
            panel.append(ssrCase)
          } else if (content) {
            panel.append(content)
          }
          columns.append(panel)
        }
        sheet.append(columns)
        document.body.append(sheet)
      }, { id: c.id, component: c.component, svg: ssrSvg })

      const target = page.locator(`[data-testid="ssr-csr-${c.id}"]`)
      const chartPanels = target.locator(".ssr-csr-panel .test-case")
      // Compare the chart surfaces themselves. The CSR fixture wrapper also
      // contains accessibility/table controls that are intentionally outside
      // the fixed-size visual frame and would make wrapper crops differ.
      const ssrVisual = chartPanels.nth(0).locator("svg").first()
      const csrVisual = chartPanels.nth(1).locator('[role="group"]').first()
      if (c.circuitEvidence) {
        for (const visual of [ssrVisual, csrVisual]) {
          await assertFlowCircuitSurface(visual, c.circuitEvidence)
        }
      }
      if (c.compareXTickLabels) {
        // Tick labels only: the axis title sits directly in the axis group.
        const tickLabels = (visual: typeof ssrVisual) =>
          visual.locator(".semiotic-axis-bottom > g > text").allTextContents()
        const ssrTicks = await tickLabels(ssrVisual)
        expect(ssrTicks.length).toBeGreaterThan(2)
        if (c.id === "waterfall") {
          expect(ssrTicks).toEqual(["Opening", "New sales", "Returns", "Discounts", "Other"])
        }
        expect(await tickLabels(csrVisual)).toEqual(ssrTicks)
      }
      if (c.dependencyEvidence) {
        for (const visual of [ssrVisual, csrVisual]) {
          for (const label of c.dependencyEvidence.labels) {
            await expect(visual.getByText(label, { exact: true })).toBeVisible()
          }
          await expect(visual.locator('[data-kind="dominator-bracket"]')).toHaveCount(
            c.dependencyEvidence.brackets,
          )
          const edges = await visual.locator("[data-dependency-edge]").evaluateAll((paths) =>
            paths.map((path) => ({
              id: path.getAttribute("data-dependency-edge"),
              source: path.getAttribute("data-source"),
              target: path.getAttribute("data-target"),
            })),
          )
          expect(edges).toEqual(c.dependencyEvidence.edges.map(({ id, source, target }) =>
            ({ id, source, target }),
          ))
        }
      }
      if (c.visibleLegendLabel) {
        for (const visual of [ssrVisual, csrVisual]) {
          const visualBox = await visual.boundingBox()
          const labelBox = await visual.getByText(c.visibleLegendLabel, { exact: true }).first().boundingBox()
          expect(visualBox, `${c.id}: chart viewport must be measurable`).not.toBeNull()
          expect(labelBox, `${c.id}: legend label ${c.visibleLegendLabel} must render`).not.toBeNull()
          expect(labelBox!.x).toBeGreaterThanOrEqual(visualBox!.x)
          expect(labelBox!.x + labelBox!.width).toBeLessThanOrEqual(visualBox!.x + visualBox!.width + 0.5)
        }
      }
      if (c.containedSelector) {
        const { selector, count } = c.containedSelector
        const boxesOf = (locator: typeof ssrVisual) =>
          locator.evaluateAll((elements) =>
            elements.map((element) => {
              const rect = element.getBoundingClientRect()
              return { x: rect.x, y: rect.y, right: rect.right, bottom: rect.bottom }
            }),
          )
        for (const visual of [ssrVisual, csrVisual]) {
          const bounds = (await visual.boundingBox())!
          const boxes = await boxesOf(visual.locator(selector))
          const legends = await boxesOf(visual.locator(".legend-item, .semiotic-legend"))
          expect(boxes, `${c.id}: every ${selector} must render`).toHaveLength(count)
          for (const box of boxes) {
            expect(box.x).toBeGreaterThanOrEqual(bounds.x - 0.5)
            expect(box.right).toBeLessThanOrEqual(bounds.x + bounds.width + 0.5)
            for (const legend of legends) {
              const overlaps = box.x < legend.right && legend.x < box.right &&
                box.y < legend.bottom && legend.y < box.bottom
              expect(overlaps, `${c.id}: ${selector} must clear the legend`).toBe(false)
            }
          }
        }
      }
      const currentDiff = await compareCurrentPanels(page, ssrVisual, csrVisual)
      if (process.env.SSR_PARITY_DIAGNOSTICS === "1") {
        console.log(`${c.id}: ${(currentDiff.differenceRatio * 100).toFixed(2)}%`)
      }
      expect(currentDiff.sameSize, `${c.id}: SSR/CSR panels must have the same dimensions`).toBe(true)
      if (c.comparison !== "structural") {
        expect(
          currentDiff.differenceRatio,
          `${c.id}: current SSR/CSR ink differs by ${(currentDiff.differenceRatio * 100).toFixed(1)}% ` +
            `(${currentDiff.differingPixels}/${currentDiff.inkPixels} painted pixels); ` +
            `dominant colors ${JSON.stringify(currentDiff.dominantColors)}; ` +
            `ink bounds ${JSON.stringify(currentDiff.inkBounds)}`,
        ).toBeLessThanOrEqual(MAX_CURRENT_INK_DIFFERENCE)
      }
      await expect(target).toHaveScreenshot(`ssr-csr-${c.id}.png`, { maxDiffPixels: 250 })
    })
  }
})
