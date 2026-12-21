import { createElement, memo } from "react"
import { StaticChart, type StaticChartProps } from "./static.js"
import { fromV3Chart, type ProfileOptions, type SeriesOptions, type V3LineProps, type V3BarProps } from "./v3-profile.js"

export { fromV3Chart, prepareV3Bars, V3ProfileError } from "./v3-profile.js"
export type { ProfileOptions, SeriesOptions, ScatterOptions, BarTrace, BarTraceOptions, V3ScatterProps, V3ScatterRequest, V3LineProps, V3BarProps, V3StackedBarProps, V3GroupedBarProps, MatrixOptions, BarReduction, BarSource } from "./v3-profile.js"

export type PortableOptions = ProfileOptions & Pick<StaticChartProps, "renderer" | "source" | "fallback" | "onChartError" | "tooltip"> &
  Pick<StaticChartProps["request"], "fitWidth">

function inputs(portable: PortableOptions) {
  const { renderer, source, fallback, onChartError, tooltip, fitWidth, ...options } = portable
  const mount = (request: StaticChartProps["request"]) => createElement(StaticChart, {
    renderer, source, fallback, onChartError, tooltip, request: fitWidth === undefined ? request : { ...request, fitWidth }
  })
  return { mount, options }
}

export const LineChart = memo(function LineChart({ portable = {}, ...props }: V3LineProps & { portable?: PortableOptions & SeriesOptions }) {
  const { mount, options } = inputs(portable)
  return mount(fromV3Chart("LineChart", props, options))
})

export const BarChart = memo(function BarChart({ portable = {}, ...props }: V3BarProps & { portable?: PortableOptions }) {
  const { mount, options } = inputs(portable)
  return mount(fromV3Chart("BarChart", props, options))
})
