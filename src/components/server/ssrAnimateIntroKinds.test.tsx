// @vitest-environment node
import * as React from "react"
import { renderToString } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { Scatterplot } from "../charts/xy/Scatterplot"
import { LineChart } from "../charts/xy/LineChart"
import { Heatmap } from "../charts/xy/Heatmap"
import { TemporalHistogram } from "../charts/realtime/RealtimeHistogram"
import { RealtimeLineChart } from "../charts/realtime/RealtimeLineChart"
import { RealtimeSwarmChart } from "../charts/realtime/RealtimeSwarmChart"
import { RealtimeWaterfallChart } from "../charts/realtime/RealtimeWaterfallChart"
import { RealtimeHeatmap } from "../charts/realtime/RealtimeHeatmap"
import type { AnimateProp } from "../stream/pipelineTransitionUtils"

// Every intro starts from a synthesized state: zero-height bars, r=0 points,
// transparent cells, a clipped plot. A server render has no canvas to animate
// on, so whatever the intro is, it must serialize the finished chart.
const xy = [
  { x: 1, y: 2 },
  { x: 2, y: 5 },
  { x: 3, y: 3 }
]
const cells = [
  { x: "a", y: "p", value: 1 },
  { x: "b", y: "p", value: 4 },
  { x: "a", y: "q", value: 2 },
  { x: "b", y: "q", value: 3 }
]
const stream = [
  { time: 0, value: 3 },
  { time: 1000, value: 5 },
  { time: 2000, value: 2 }
]
const size = { width: 300, height: 200 }

const intros: Array<[string, AnimateProp]> = [
  ["a kind", { intro: "fade" }],
  ["grow with stagger", { duration: 900, intro: { kind: "grow", stagger: 0.3 } }],
  ["scale by index", { intro: { kind: "scale", stagger: 0.5, order: "index" } }],
  ["a reveal with a delay", { intro: { kind: "reveal", delay: 200 } }],
  ["a replay key", { intro: { replayKey: "run-2" } }]
]

const charts: Array<[string, (animate: AnimateProp | undefined) => React.ReactElement]> = [
  ["Scatterplot", (animate) => <Scatterplot data={xy} {...size} animate={animate} />],
  ["LineChart", (animate) => <LineChart data={xy} {...size} animate={animate} />],
  ["Heatmap", (animate) => <Heatmap data={cells} {...size} animate={animate} />],
  ["TemporalHistogram", (animate) => <TemporalHistogram data={stream} binSize={1000} {...size} animate={animate} />],
  ["RealtimeLineChart", (animate) => <RealtimeLineChart data={stream} {...size} animate={animate} />],
  ["RealtimeSwarmChart", (animate) => <RealtimeSwarmChart data={stream} {...size} animate={animate} />],
  ["RealtimeWaterfallChart", (animate) => <RealtimeWaterfallChart data={stream} {...size} animate={animate} />],
  [
    "RealtimeHeatmap",
    (animate) => <RealtimeHeatmap data={stream} heatmapXBins={3} heatmapYBins={3} {...size} animate={animate} />
  ]
]

describe.each(charts)("%s server markup", (_name, make) => {
  const still = renderToString(make(undefined))

  it("draws marks without animate", () => {
    expect(still).toContain("<svg")
  })

  it.each(intros)("is the finished chart with %s", (_label, animate) => {
    expect(renderToString(make(animate))).toBe(still)
  })
})
