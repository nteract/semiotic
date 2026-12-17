/** Test-only executable observables. Kept out of the source-only inventory. */
import React from "react"
import { expect, vi } from "vitest"
import type { LoadedContract } from "./types"
import type { ServerPropContract } from "./server-props"
import { renderChartWithEvidence } from "../src/components/server/renderToStaticSVG"
import { fillPatternAssertions } from "./fill-pattern-assertions"
import { dataStateAssertions } from "./data-state-assertions"
import { histogramZonesAssertions } from "./histogram-zones-assertions"

import { prepareNetworkAtlas, admitCircuitEdition, readCircuitEdition } from "../src/components/semiotic-atlas-core"
import { atlasStory } from "../scripts/network-atlas/stories/atlasStories"

interface Context {
  contract: ServerPropContract
  seed?: LoadedContract
}
const render = (component: string, props: Record<string, unknown>) => {
  const result = renderChartWithEvidence(component, props)
  const doc = new DOMParser().parseFromString(result.svg, "image/svg+xml")
  expect(doc.querySelector("parsererror")).toBeNull()
  return { ...result, doc }
}
const propsFor = ({ seed }: Context) => structuredClone(seed!.config.props)
const filledPaths = (doc: Document) => [
  ...doc.querySelectorAll('path[fill]:not([fill="none"])')
]
const text = (doc: Document) =>
  [...doc.querySelectorAll("text")].map((node) => node.textContent)
const opacity = (node: Element) =>
  Number(
    node.getAttribute("fill-opacity") ?? (node as SVGElement).style.fillOpacity
  )

function treemapNodeIcons() {
  const props = {
    data: {
      name: "root",
      children: [
        { name: "A", children: [{ name: "A1", value: 10 }, { name: "A2", value: 6 }] },
        { name: "B", children: [{ name: "B1", value: 8 }, { name: "tiny", value: 0.01 }] }
      ]
    },
    width: 400,
    height: 300,
    nodeIcon: () => ({ paths: ["M0 0h24v24H0z"], color: "#123456" })
  }
  const icons = (doc: Document) => [...doc.querySelectorAll("[data-mark-icon]")]
  const { doc } = render("Treemap", props)
  expect(icons(doc), "one icon per leaf with room for one").toHaveLength(3)
  expect(icons(doc).every((icon) => icon.getAttribute("fill") === "#123456")).toBe(true)
  const { nodeIcon: _omitted, ...plain } = props
  expect(icons(render("Treemap", plain).doc)).toHaveLength(0)
}

const fitTree = {
  name: "root",
  children: [
    { name: "A", children: [{ name: "A1", value: 10 }, { name: "A2", value: 6 }] },
    { name: "B", children: [{ name: "B1", value: 8 }] }
  ]
}
const fitEdges = [
  { source: "a", target: "b", value: 3 },
  { source: "b", target: "c", value: 2 },
  { source: "c", target: "d", value: 1 }
]
const perspectiveFitFixtures: Record<string, () => Record<string, unknown>> = {
  MotifBraidChart: () => atlasStory("checkout").props,
  DependencyForestChart: () => atlasStory("supplier").props,
  FlowCircuitChart: () => ({ ...atlasStory("etl").props, height: 900 }),
  ForceDirectedGraph: () => ({ nodes: ["a", "b", "c", "d"].map((id) => ({ id })), edges: fitEdges }),
  SankeyDiagram: () => ({ edges: fitEdges }),
  ProcessSankey: () => ({
    nodes: [{ id: "Intake" }, { id: "Queue" }],
    edges: [{ source: "Intake", target: "Queue", startTime: 5, endTime: 15, value: 3 }],
    domain: [0, 100]
  }),
  ChordDiagram: () => ({ edges: fitEdges }),
  TreeDiagram: () => ({ data: fitTree }),
  Treemap: () => ({ data: fitTree }),
  CirclePack: () => ({ data: fitTree }),
  OrbitDiagram: () => ({ data: fitTree })
}

// Charts whose contain fit already fills the plot at natural size or below.
const fillsPlot = new Set([
  "MotifBraidChart", "DependencyForestChart", "FlowCircuitChart", "SankeyDiagram", "ProcessSankey", "Treemap"
])

// The x span of the data area's paths, circles and rects, in plot coordinates.
function markSpan(doc: Document): [number, number] {
  const area = doc.querySelector('g[id$="-data-area"]')!
  const xs: number[] = []
  for (const node of area.querySelectorAll("path[d]")) {
    const numbers = (node.getAttribute("d")!.match(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi) ?? []).map(Number)
    for (let i = 0; i + 1 < numbers.length; i += 2) xs.push(numbers[i])
  }
  for (const node of area.querySelectorAll("circle")) xs.push(Number(node.getAttribute("cx")))
  for (const node of area.querySelectorAll("rect[x]")) xs.push(Number(node.getAttribute("x")))
  const finite = xs.filter(Number.isFinite)
  return [Math.min(...finite), Math.max(...finite)]
}

function edgePorts({ contract: { component } }: Context) {
  const props = { ...perspectiveFitFixtures[component](), showRings: false }
  const original = render(component, props)
  const routed = render(component, { ...props, edgePortGap: 30 })
  const cubics = (doc: Document) => doc.querySelectorAll('path[d*=" C"]').length
  expect(cubics(original.doc)).toBe(0)
  expect(cubics(routed.doc)).toBe(component === "OrbitDiagram" ? 5 : 3)
  expect(routed.evidence.markCount).toBe(original.evidence.markCount)
}

function perspectiveFitMaxScale({ contract }: Context) {
  const props = { width: 600, height: 400, ...perspectiveFitFixtures[contract.component]() }
  const draw = (perspective: Record<string, unknown>) =>
    render(contract.component, { ...props, perspective })
  const contained = draw({ type: "isometric" })
  expect(draw({ type: "isometric", fitMaxScale: 1 }).svg, "a cap of 1 is the default").toBe(contained.svg)
  const hidden = draw({ type: "isometric", labels: { fit: "hide" } })
  expect(hidden.svg).toBe(contained.svg)
  const overflow = draw({ type: "isometric", labels: { fit: "overflow" } })
  expect(overflow.evidence.markCount).toBeGreaterThan(0)
  expect(overflow.evidence.markCountByType).toEqual(contained.evidence.markCountByType)
  expect(text(overflow.doc).length).toBeGreaterThanOrEqual(text(hidden.doc).length)
  if (["Treemap", "CirclePack"].includes(contract.component)) {
    const label = "Too long to fit on the surface of this leaf"
    const crowded = (fit: string) => render(contract.component, {
      ...props, width: 220, height: 160, nodeLabel: () => label,
      perspective: { type: "isometric", labels: { fit } }
    })
    expect(text(crowded("hide").doc)).not.toContain(label)
    expect(text(crowded("overflow").doc)).toContain(label)
  }
  const enlarged = draw({ type: "isometric", fitMaxScale: 3 })
  if (fillsPlot.has(contract.component)) {
    expect(enlarged.svg, "a scene that fills its plot keeps its size").toBe(contained.svg)
    return
  }
  const [lo, hi] = markSpan(contained.doc)
  const [enlargedLo, enlargedHi] = markSpan(enlarged.doc)
  expect(enlargedHi - enlargedLo, "a scene smaller than its plot draws larger").toBeGreaterThan((hi - lo) * 1.05)
}

function processSankeyCurves() {
  const props = {
    nodes: [{ id: "Intake" }, { id: "Queue" }, { id: "Done" }],
    edges: [
      { id: "first", source: "Intake", target: "Queue", startTime: 5, endTime: 15, value: 3 },
      { id: "second", source: "Intake", target: "Queue", startTime: 25, endTime: 40, value: 7 },
      { id: "exit", source: "Queue", target: "Done", startTime: 75, endTime: 85, value: 10 }
    ],
    domain: [0, 100],
    width: 500,
    height: 280
  }
  const paths = (curves?: string) =>
    filledPaths(render("ProcessSankey", { ...props, curves }).doc)
      .map(path => path.getAttribute("d")!)
  const original = paths()
  const smooth = paths("smooth")
  expect(paths("straight")).toEqual(original)
  expect(smooth).toHaveLength(original.length)
  const ribbons = original.filter(d => d.includes("C"))
  expect(ribbons).toHaveLength(3)
  expect(smooth).toEqual(expect.arrayContaining(ribbons))
  expect(smooth.some(d => d.includes("C") && !original.includes(d))).toBe(true)
}

function lineArea(context: Context) {
  const props: Record<string, unknown> = {
    ...propsFor(context),
    frameProps: {}
  }
  for (const value of [0, 0.23, 0.3]) {
    const result = render("LineChart", { ...props, areaOpacity: value })
    expect(
      result.evidence.markCountByType,
      "fillArea must produce one area and one line"
    ).toEqual({ area: 1, line: 1 })
    expect(filledPaths(result.doc)).toHaveLength(1)
    expect(
      opacity(filledPaths(result.doc)[0]),
      "areaOpacity must reach the painted area"
    ).toBe(value)
  }
  const defaultProps = { ...props }
  delete defaultProps.areaOpacity
  expect(opacity(filledPaths(render("LineChart", defaultProps).doc)[0])).toBe(
    0.3
  )
  for (const fillArea of [false, undefined]) {
    const result = render("LineChart", { ...props, fillArea })
    expect(result.evidence.markCountByType).toEqual({ line: 2 })
    expect(filledPaths(result.doc)).toHaveLength(0)
  }
}

function lineBand(context: Context) {
  const props = propsFor(context)
  const withBand = render("LineChart", props)
  const without = render("LineChart", { ...props, band: undefined })
  expect(
    withBand.evidence.markCountByType,
    "band must produce envelope marks"
  ).toEqual({ area: 2, line: 2 })
  expect(without.evidence.markCountByType).toEqual({ line: 2 })
  expect(withBand.evidence.yDomain![0]).toBeLessThan(
    without.evidence.yDomain![0]
  )
  expect(withBand.evidence.yDomain![1]).toBeGreaterThan(
    without.evidence.yDomain![1]
  )
}

function areaGradient(context: Context) {
  const props = propsFor(context)
  const gradient = render("AreaChart", props)
  expect(gradient.evidence.markCountByType).toEqual({ area: 1 })
  expect(
    [...gradient.doc.querySelectorAll("stop")].map((node) =>
      node.getAttribute("stop-color")
    )
  ).toEqual(["#FF7077", "#FF8000", "#E5A800"])
  expect(filledPaths(gradient.doc)[0].getAttribute("fill")).toMatch(/^url\(#/)
  // semanticGradient owns stop opacities; areaOpacity governs ordinary fills.
  for (const value of [undefined, 0, 0.21, 0.7]) {
    const plain = render("AreaChart", {
      ...props,
      semanticGradient: undefined,
      areaOpacity: value
    })
    expect(plain.doc.querySelector("linearGradient")).toBeNull()
    expect(opacity(filledPaths(plain.doc)[0])).toBe(value ?? 0.7)
  }
}

function radial(context: Context) {
  const { component } = context.contract
  const props = { ...propsFor(context), cornerRadius: 0 }
  const angleOf = (doc: Document) => {
    const start = filledPaths(doc)[0]
      .getAttribute("d")!
      .match(/^M([\d.e+-]+),([\d.e+-]+)/i)!
    return (
      ((Math.atan2(Number(start[1]), -Number(start[2])) * 180) / Math.PI +
        360) %
      360
    )
  }
  for (const angle of [0, 45, 90, undefined]) {
    const result = render(component, { ...props, startAngle: angle })
    expect(result.evidence.markCountByType).toEqual({ wedge: 3 })
    expect(angleOf(result.doc)).toBeCloseTo(angle ?? 0, 2)
  }
  for (const showLegend of [true, false]) {
    const result = render(component, { ...props, showLegend })
    expect(result.doc.querySelectorAll(".semiotic-legend text")).toHaveLength(
      showLegend ? 3 : 0
    )
  }
}

function bars(context: Context) {
  const { component } = context.contract
  const props = {
    ...propsFor(context),
    orientation: "vertical",
    margin: 0,
    showLegend: false,
    frameProps: { showAxes: false },
    trackFill: undefined,
    color: "#123abc",
    colorScheme: ["#123abc"],
    barPadding: 0,
    roundedTop: 0,
    valueExtent: [0, 100]
  }
  const square = render(component, props)
  expect(
    square.evidence.yDomain,
    "valueExtent must pin the ordinal value domain"
  ).toEqual([0, 100])
  const marks = square.doc.querySelectorAll('rect[fill="#123abc"]')
  expect(marks.length).toBeGreaterThan(0)
  const width = Number(marks[0].getAttribute("width"))
  expect(width).toBeGreaterThan(0)
  const padded = render(component, { ...props, barPadding: 20 })
  const thinner = padded.doc.querySelector('rect[fill="#123abc"]')!
  // Padding is converted to the ordinal scale's band ratio, not subtracted
  // once from each bar (grouped charts also reserve their inner group gap).
  expect(Number(thinner.getAttribute("width"))).toBeGreaterThan(0)
  expect(Number(thinner.getAttribute("width"))).toBeLessThan(width)
  expect(
    render(component, { ...props, valueExtent: undefined }).evidence.yDomain![1]
  ).toBeLessThan(100)
  const rounded = render(component, { ...props, roundedTop: 6 })
  const paths = rounded.doc.querySelectorAll('path[fill="#123abc"]')
  expect(
    paths.length,
    "roundedTop must create curved bar tips"
  ).toBeGreaterThan(0)
  expect(paths[0].getAttribute("d")).toMatch(/(?:A6,6|Q)/)
  const radius = vi.fn((_width: number) => 6)
  const callback = render(component, { ...props, roundedTop: radius })
  expect(radius).toHaveBeenCalled()
  expect(
    radius.mock.calls.every(([value]) => typeof value === "number" && value > 0)
  ).toBe(true)
  expect(
    callback.doc.querySelector('path[fill="#123abc"]')?.getAttribute("d")
  ).toBe(paths[0].getAttribute("d"))
}

function axes(context: Context) {
  const props = propsFor(context)
  const selector = ".ordinal-axes, .stream-axes"
  const { component } = context.contract
  const visible = render(component, {
    ...props,
    frameProps: { showAxes: true }
  })
  expect(visible.doc.querySelectorAll(`${selector}`).length).toBeGreaterThan(0)
  expect(text(visible.doc).length).toBeGreaterThan(0)
  for (const showAxes of [undefined, true, false]) {
    const hidden = render(component, {
      ...props,
      showAxes,
      frameProps: { showAxes: false }
    })
    expect(hidden.doc.querySelector(selector)).toBeNull()
    expect(hidden.evidence.markCount).toBe(visible.evidence.markCount)
  }
  const forced = render(component, {
    ...props,
    mode: "sparkline",
    showAxes: false,
    frameProps: { showAxes: true }
  })
  expect(forced.doc.querySelector(selector)).not.toBeNull()
  expect(
    render(component, {
      ...props,
      mode: "sparkline",
      frameProps: {}
    }).doc.querySelector(selector)
  ).toBeNull()
}

function ordinalLabels(context: Context) {
  const props = propsFor(context)
  const format = vi.fn((value: number) => `units:${value}`)
  const labeled = render("BarChart", {
    ...props,
    categoryLabel: "Regions",
    valueLabel: "Revenue",
    valueFormat: format
  })
  expect(text(labeled.doc)).toContain("Regions")
  expect(text(labeled.doc)).toContain("Revenue")
  expect(text(labeled.doc)).toContain("units:47")
  expect(format).toHaveBeenCalledWith(47)
  const plain = text(render("BarChart", props).doc)
  expect(plain).toContain("47")
  expect(plain).not.toContain("Regions")
  expect(plain).not.toContain("Revenue")
  expect(
    render("BarChart", {
      ...props,
      categoryLabel: "Regions",
      valueLabel: "Revenue",
      frameProps: { showAxes: false }
    }).doc.querySelector(".ordinal-axes")
  ).toBeNull()
}

function gauge() {
  const props = {
    value: 140,
    min: 10,
    max: 80,
    centerLabel: "CPU",
    width: 360,
    height: 300,
    thresholds: [
      { value: 40, color: "#2a2", label: "Low" },
      { value: 80, color: "#a22", label: "High" }
    ]
  }
  const format = vi.fn((value: number) => `${value}%`)
  const result = render("GaugeChart", { ...props, valueFormat: format })
  expect(result.evidence.markCount).toBeGreaterThan(0)
  expect(text(result.doc)).toContain("80%")
  expect(text(result.doc)).toContain("CPU")
  expect(text(result.doc)).toContain("10 – 80")
  expect(text(result.doc)).toContain("Low")
  expect(result.doc.querySelector('line[stroke-width="2.5"]')).not.toBeNull()
  const hidden = render("GaugeChart", {
    ...props,
    showNeedle: false,
    showScaleLabels: false,
    centerLabel: undefined
  })
  expect(hidden.doc.querySelector('line[stroke-width="2.5"]')).toBeNull()
  expect(text(hidden.doc)).not.toContain("Low")
  expect(text(hidden.doc)).not.toContain("CPU")
  expect(text(hidden.doc)).toContain("80")
  expect(text(render("GaugeChart", { ...props, value: -20 }).doc)).toContain(
    "10"
  )
  expect(text(render("GaugeChart", { value: 64 }).doc)).toContain("64")
  expect(text(render("GaugeChart", { value: 64 }).doc)).toContain("0 – 100")
}

function accessibility(context: Context) {
  const props = propsFor(context)
  for (const data of [props.data, []]) {
    const result = render("LineChart", {
      ...props,
      data,
      title: "Service demand",
      description: "Volume and latency over time"
    })
    expect(result.doc.querySelector("title")?.textContent).toBe(
      "Service demand"
    )
    expect(result.doc.querySelector("desc")?.textContent).toBe(
      "Volume and latency over time"
    )
    expect(result.evidence.ariaLabel).toBe("Volume and latency over time")
    expect(result.evidence.empty).toBe(Array.isArray(data) && data.length === 0)
    if (result.evidence.empty) expect(result.evidence.markCount).toBe(0)
  }
  const titleOnly = render("LineChart", { ...props, title: "Service demand" })
  expect(titleOnly.evidence.ariaLabel).toBe("Service demand")
  expect(titleOnly.doc.querySelector("desc")).toBeNull()
  const onClick = vi.fn()
  for (const data of [props.data, []]) {
    const result = render("LineChart", {
      ...props,
      data,
      onClick,
      enableHover: true,
      emptyContent: <text>Client empty state</text>
    })
    expect(result.doc.documentElement.textContent).not.toContain(
      "Client empty state"
    )
    expect(result.doc.querySelector(".stream-frame-tooltip")).toBeNull()
  }
  expect(onClick).not.toHaveBeenCalled()
}

function cursorTarget({ contract }: Context) {
  const props: Record<string, unknown> = {
    data: [
      { x: 1, y: 3 },
      { x: 2, y: 9 },
      { x: 3, y: 5 },
      { x: 4, y: 7 }
    ],
    xAccessor: "x",
    yAccessor: "y",
    ...(contract.component === "LineChart" ? { fillArea: true } : {}),
    frameProps: { areaStyle: () => ({ fill: "#888", cursor: "pointer" }) }
  }
  const targets = (input: Record<string, unknown>) => [
    ...render(contract.component, input).doc.querySelectorAll(
      '[data-semiotic-cursor-hit-target="area-top-path"]'
    )
  ]
  const width = (hoverRadius?: number) => {
    const found = targets(
      hoverRadius === undefined ? props : { ...props, hoverRadius }
    )
    expect(
      found,
      "a cursor-styled area must emit one hit target"
    ).toHaveLength(1)
    return Number(found[0].getAttribute("stroke-width"))
  }
  expect(width(), "the default hit target is 60px wide").toBe(60)
  expect(width(12), "hoverRadius must set the hit target width").toBe(24)
  expect(width(0), "a zero radius clamps to a 1px target").toBe(1)
  // Without a cursor style there is no hit target for hoverRadius to size.
  expect(targets({ ...props, frameProps: {}, hoverRadius: 12 })).toHaveLength(0)
}

function atlasComparison({ contract }: Context) {
  const story = atlasStory(
    contract.component === "MotifBraidChart"
      ? "checkout"
      : contract.component === "DependencyForestChart"
        ? "supplier"
        : "etl"
  )
  const props = story.props
  const original = props.atlas ?? props.forest?.atlas ?? props.circuit!.atlas
  const partitions = original.spec.comparison?.partitions ?? [
    "reference",
    "other"
  ]
  const measure = { unitKind: "stock", countUnit: "entity" } as const
  const source = {
    ...original.source,
    measureValues: [
      ...original.source.measureValues,
      ...partitions.flatMap((subjectId, index) => [
        {
          subjectId,
          measureId: "readers",
          value: 10,
          status: "exact" as const
        },
        {
          subjectId,
          measureId: "completions",
          value: 2 + index,
          status: "exact" as const
        }
      ])
    ]
  }
  const draw = (selected: boolean) => {
    const result = prepareNetworkAtlas(
      {
        ...original.spec,
        measures: {
          ...original.spec.measures,
          readers: measure,
          completions: measure
        },
        comparison: {
          partitions,
          denominatorMeasureId: "readers",
          outcomeMeasureIds: selected ? ["completions"] : [],
          motifTemplates: selected ? ["fan-out"] : []
        }
      },
      source
    )
    if (!result.ok) throw new Error(JSON.stringify(result.issues))
    const { atlas } = result
    expect(atlas.comparison?.outcomeMeasureIds).toEqual(
      selected ? ["completions"] : []
    )
    expect(atlas.comparison?.motifTemplates).toEqual(
      selected ? ["fan-out"] : []
    )
    let input: Record<string, unknown> = { ...props, atlas }
    if (props.forest) input = { ...props, forest: { ...props.forest, atlas } }
    if (props.circuit && props.edition) {
      const circuit = { ...props.circuit, atlas }
      const edition = admitCircuitEdition(circuit, { ...props.edition, analysisRevision: atlas.analysisRevision })
      input = { ...props, circuit, edition, reading: readCircuitEdition(edition, "observed-snapshot", 60) }
    }
    const { doc, evidence } = render(contract.component, input)
    expect(evidence.markCount).toBeGreaterThan(0)
    return {
      marks: evidence.markCountByType,
      paths: [...doc.querySelectorAll("path[d]")].map((path) =>
        path.getAttribute("d")
      )
    }
  }
  expect(draw(true)).toEqual(draw(false))
}

// Source inventory parses these keys without loading React, Vitest, or a renderer.
// The test runner also checks exact agreement before executing every contract.
export const serverPropAssertions: Record<string, (context: Context) => void> =
  {
    "process-sankey-curves": processSankeyCurves,
    "treemap-node-icons": treemapNodeIcons,
    "MotifBraidChart-perspective-fit-max-scale": perspectiveFitMaxScale,
    "DependencyForestChart-perspective-fit-max-scale": perspectiveFitMaxScale,
    "FlowCircuitChart-perspective-fit-max-scale": perspectiveFitMaxScale,
    "ForceDirectedGraph-edge-ports": edgePorts,
    "OrbitDiagram-edge-ports": edgePorts,
    "ForceDirectedGraph-perspective-fit-max-scale": perspectiveFitMaxScale,
    "SankeyDiagram-perspective-fit-max-scale": perspectiveFitMaxScale,
    "ProcessSankey-perspective-fit-max-scale": perspectiveFitMaxScale,
    "ChordDiagram-perspective-fit-max-scale": perspectiveFitMaxScale,
    "TreeDiagram-perspective-fit-max-scale": perspectiveFitMaxScale,
    "Treemap-perspective-fit-max-scale": perspectiveFitMaxScale,
    "CirclePack-perspective-fit-max-scale": perspectiveFitMaxScale,
    "OrbitDiagram-perspective-fit-max-scale": perspectiveFitMaxScale,
    "braid-step-cards": () => {
      const story = atlasStory("checkout")
      const { doc } = render("MotifBraidChart", {
        ...story.props,
        stepStyle: () => ({ width: 64, height: 28, fill: "#f0b366" }),
        stepLabel: ({ node }: { node: { id: string } }) => "Visit " + node.id,
        renderStep: ({ width, height, fill }: { width: number; height: number; fill: string }) =>
          <rect x={-width / 2} y={-height / 2} width={width} height={height} fill={fill} />,
      })
      expect(doc.querySelector('rect[width="64"][height="28"][fill="#f0b366"]')).toBeTruthy()
      expect(doc.documentElement.textContent).toContain("Visit home")
    },
    "MotifBraidChart-comparison": atlasComparison,
    "DependencyForestChart-comparison": atlasComparison,
    "FlowCircuitChart-comparison": atlasComparison,
    "line-area": lineArea,
    "line-band": lineBand,
    "area-gradient": areaGradient,
    "PieChart-angle": radial,
    "DonutChart-angle": radial,
    "BarChart-bars": bars,
    "StackedBarChart-bars": bars,
    "GroupedBarChart-bars": bars,
    "SwimlaneChart-bars": bars,
    "LineChart-axes": axes,
    "SwimlaneChart-axes": axes,
    "ordinal-labels": ordinalLabels,
    "gauge-readout": gauge,
    "line-accessibility": accessibility,
    "AreaChart-cursor-target": cursorTarget,
    "LineChart-cursor-target": cursorTarget,
    ...fillPatternAssertions,
    ...dataStateAssertions,
    ...histogramZonesAssertions
  }
