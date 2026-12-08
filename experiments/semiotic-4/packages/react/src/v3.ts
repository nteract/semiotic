import { createElement, memo } from "react"
import { StaticChart, type StaticChartProps } from "./static.js"
import { fromV3Chart, type ProfileOptions, type V3LineProps, type V3BarProps } from "./v3-profile.js"

export { fromV3Chart, V3ProfileError } from "./v3-profile.js"
export type { ProfileOptions, V3LineProps, V3BarProps } from "./v3-profile.js"

export type PortableOptions = ProfileOptions & Pick<StaticChartProps, "renderer" | "source" | "fallback" | "onChartError">

function inputs(portable: PortableOptions) {
  const { renderer, source, fallback, onChartError, ...options } = portable
  return { renderer, source, fallback, onChartError, options }
}

export const LineChart = memo(function LineChart({ portable, ...props }: V3LineProps & { portable: PortableOptions }) {
  const { options, ...host } = inputs(portable)
  return createElement(StaticChart, { ...host, request: fromV3Chart("LineChart", props, options) })
})

export const BarChart = memo(function BarChart({ portable, ...props }: V3BarProps & { portable: PortableOptions }) {
  const { options, ...host } = inputs(portable)
  return createElement(StaticChart, { ...host, request: fromV3Chart("BarChart", props, options) })
})
