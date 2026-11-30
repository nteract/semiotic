import React, { useState } from "react"
import type { CustomLayout } from "semiotic/xy"
import * as XY from "../../dist/xy.module.min.js"
import * as Realtime from "../../dist/realtime.module.min.js"
import { adaptiveTimeTicks } from "../../dist/semiotic-utils.module.min.js"
import { renderChartWithEvidence } from "../../dist/server.module.min.js"

const start = Date.UTC(2026, 10, 29, 18)
const step = 6 * 3_600_000
const times = Array.from({ length: 5 }, (_, i) => start + i * step)
const extent = [times[0], times[4]]
const data = times.map((time, i) => ({
  time, iso: new Date(time).toISOString(), value: i + 1, other: 5 - i, series: "A",
  low: i, high: i + 3, open: i + 1, close: i + 2,
}))
const format = adaptiveTimeTicks(undefined, { includeYear: "never", deltaStyle: "clock" })
const axis = { orient: "bottom", tickValues: [times[0], times[3], times[1], times[4], times[2]] }
const xyProps = { xAccessor: "time", yAccessor: "value", xFormat: format, frameProps: { axes: [axis], xExtent: extent } }
const stepProps = { xAccessor: "iso", yAccessor: "value", xFormat: format }
const realtimeProps = {
  timeAccessor: "iso", valueAccessor: "value", timeExtent: extent, axisExtent: "exact",
  tickFormatTime: format,
}
const histogramProps = { ...realtimeProps, axes: [axis], binSize: step, showTimeAxis: true }
const layout: CustomLayout = ({ data, scales, resolveColor }) => ({
  nodes: data.map(datum => ({
    type: "point", x: scales.x(datum.time), y: scales.y(datum.value), r: 4,
    style: { fill: resolveColor(datum.series) }, datum,
  })),
})

const cases = [
  ["LineChart", XY.LineChart, xyProps],
  ["AreaChart", XY.AreaChart, xyProps],
  ["StackedAreaChart", XY.StackedAreaChart, { ...xyProps, areaBy: "series" }],
  ["Scatterplot", XY.Scatterplot, xyProps],
  ["ConnectedScatterplot", XY.ConnectedScatterplot, { ...xyProps, orderAccessor: "time" }],
  ["BubbleChart", XY.BubbleChart, { ...xyProps, sizeBy: "value" }],
  ["DifferenceChart", XY.DifferenceChart, { ...xyProps, seriesAAccessor: "value", seriesBAccessor: "other" }],
  ["CandlestickChart", XY.CandlestickChart, { ...xyProps, highAccessor: "high", lowAccessor: "low", openAccessor: "open", closeAccessor: "close" }],
  ["QuadrantChart", XY.QuadrantChart, xyProps],
  ["MinimapChart", XY.MinimapChart, xyProps],
  ["XYCustomChart", XY.XYCustomChart, {
    layout, xExtent: extent, xFormat: format,
    frameProps: { axes: [axis], xAccessor: "time", yAccessor: "value" },
  }],
  ["MultiAxisLineChart", XY.MultiAxisLineChart, { ...xyProps, series: [{ label: "A", yAccessor: "value" }, { label: "B", yAccessor: "other" }] }],
  ["WaterfallChart", XY.WaterfallChart, stepProps],
  ["BumpChart", XY.BumpChart, { ...stepProps, lineBy: "series" }],
  ["Heatmap", XY.Heatmap, { ...stepProps, yAccessor: "series", valueAccessor: "value",
    frameProps: { axes: [{ orient: "bottom", tickValues: data.map(row => row.iso) }] } }],
  ["TemporalHistogram", Realtime.TemporalHistogram, histogramProps],
  ["RealtimeHistogram", Realtime.RealtimeHistogram, histogramProps],
  ["RealtimeLineChart", Realtime.RealtimeLineChart, realtimeProps],
  ["RealtimeHeatmap", Realtime.RealtimeHeatmap, realtimeProps],
  ["RealtimeSwarmChart", Realtime.RealtimeSwarmChart, realtimeProps],
  ["RealtimeWaterfallChart", Realtime.RealtimeWaterfallChart, realtimeProps],
] as const

export function ExplicitTicksFixture() {
  const [width, setWidth] = useState(640)
  return <main>
    <select aria-label="Chart width" value={width} onChange={event => setWidth(Number(event.target.value))}>
      {[640, 382, 230].map(size => <option key={size} value={size}>{size} px</option>)}
    </select>
    {cases.map(([name, Chart, options]) => {
      const props = {
        data, width, height: 200, margin: { left: 30, right: 30, top: 20, bottom: 35 },
        showLegend: false, showAxes: true, animate: false, ...options,
      }
      const { svg, evidence } = renderChartWithEvidence(name, props)
      return <section key={name} data-chart={name}>
        <div data-renderer="live">{React.createElement(Chart as React.ComponentType<typeof props>, props)}</div>
        <div data-renderer="static" data-marks={evidence.markCount} dangerouslySetInnerHTML={{ __html: svg }} />
      </section>
    })}
  </main>
}
