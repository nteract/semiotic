// @vitest-environment node
import "../../test-utils/provideOrdinalTransitionEngine"
import "../../test-utils/provideNetworkIntroEngine"
import * as React from "react"
import { renderToString } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { BarChart } from "../charts/ordinal/BarChart"
import { StackedBarChart } from "../charts/ordinal/StackedBarChart"
import { PieChart } from "../charts/ordinal/PieChart"
import { FunnelChart } from "../charts/ordinal/FunnelChart"
import { BoxPlot } from "../charts/ordinal/BoxPlot"
import { ViolinPlot } from "../charts/ordinal/ViolinPlot"
import { DotPlot } from "../charts/ordinal/DotPlot"
import { SankeyDiagram } from "../charts/network/SankeyDiagram"
import { Treemap } from "../charts/network/Treemap"
import { CirclePack } from "../charts/network/CirclePack"
import { ForceDirectedGraph } from "../charts/network/ForceDirectedGraph"
import { ChordDiagram } from "../charts/network/ChordDiagram"
import type { AnimateProp } from "../stream/pipelineTransitionUtils"

// An intro starts from a synthesized state: zero-height bars, collapsed
// wedges, transparent boxes and cells, a Sankey with no thickness. A server
// render has no canvas to animate on, so whatever the intro is, the markup
// must be the finished chart. The engines are installed here on purpose: a
// browser that has already loaded them takes the same SVG path while it
// hydrates, synthesizes the intro, and has to cancel it completely.
const bars = [
  { category: "A", value: 10, part: "x" },
  { category: "B", value: 30, part: "x" },
  { category: "A", value: 5, part: "y" },
  { category: "B", value: 12, part: "y" }
]
const samples = ["A", "B"].flatMap((category, c) =>
  [1, 2, 3, 4, 5, 6, 7, 8].map((value) => ({ category, value: value * (c + 1) }))
)
const steps = [
  { step: "Visit", value: 100 },
  { step: "Cart", value: 60 },
  { step: "Buy", value: 20 }
]
const nodes = [{ id: "A" }, { id: "B" }, { id: "C" }]
const edges = [
  { source: "A", target: "B", value: 10 },
  { source: "A", target: "C", value: 5 },
  { source: "B", target: "C", value: 8 }
]
const hierarchy = {
  name: "root",
  children: [
    { name: "a", value: 5 },
    { name: "b", value: 10 },
    { name: "c", value: 20 }
  ]
}
const size = { width: 300, height: 200 }

const intros: Array<[string, AnimateProp]> = [
  ["the default intro", true],
  ["a fade", { intro: "fade" }],
  ["grow with stagger", { duration: 900, intro: { kind: "grow", stagger: 0.3 } }],
  ["scale by index", { intro: { kind: "scale", stagger: 0.5, order: "index" } }],
  ["a reveal with a delay", { intro: { kind: "reveal", delay: 200 } }],
  ["a replay key", { intro: { replayKey: "run-2" } }]
]

const charts: Array<[string, (animate: AnimateProp | undefined) => React.ReactElement]> = [
  ["BarChart", (animate) => <BarChart data={bars} categoryAccessor="category" valueAccessor="value" {...size} animate={animate} />],
  ["StackedBarChart", (animate) => <StackedBarChart data={bars} categoryAccessor="category" valueAccessor="value" stackBy="part" {...size} animate={animate} />],
  ["PieChart", (animate) => <PieChart data={bars} categoryAccessor="category" valueAccessor="value" {...size} animate={animate} />],
  ["FunnelChart", (animate) => <FunnelChart data={steps} stepAccessor="step" valueAccessor="value" {...size} animate={animate} />],
  ["BoxPlot", (animate) => <BoxPlot data={samples} categoryAccessor="category" valueAccessor="value" {...size} animate={animate} />],
  ["ViolinPlot", (animate) => <ViolinPlot data={samples} categoryAccessor="category" valueAccessor="value" {...size} animate={animate} />],
  ["DotPlot", (animate) => <DotPlot data={bars.slice(0, 2)} categoryAccessor="category" valueAccessor="value" {...size} animate={animate} />],
  ["SankeyDiagram", (animate) => <SankeyDiagram nodes={nodes} edges={edges} {...size} animate={animate} />],
  ["Treemap", (animate) => <Treemap data={hierarchy} {...size} animate={animate} />],
  ["CirclePack", (animate) => <CirclePack data={hierarchy} {...size} animate={animate} />],
  ["ForceDirectedGraph", (animate) => <ForceDirectedGraph nodes={nodes} edges={edges} {...size} animate={animate} />],
  ["ChordDiagram", (animate) => <ChordDiagram nodes={nodes} edges={edges} {...size} animate={animate} />]
]

// Cancelling an ordinal intro writes the resolved target opacity back onto the
// mark (`opacity="1"`), which is the same visible result as leaving it unset.
const normalize = (markup: string) => markup.replaceAll(' opacity="1"', "")

describe.each(charts)("%s server markup", (_name, make) => {
  const still = normalize(renderToString(make(undefined)))

  it("draws marks without animate", () => {
    expect(still).toMatch(/<(rect|path|circle)\b/)
  })

  it.each(intros)("is the finished chart with %s", (_label, animate) => {
    expect(normalize(renderToString(make(animate)))).toBe(still)
  })
})
