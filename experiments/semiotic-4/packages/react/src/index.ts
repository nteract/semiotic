import { createElement, useEffect, useMemo, useRef } from "react"
import { liveOptions, optionShape, valueKey } from "./framework-data.js"
import type { ChartState } from "./framework-types.js"
import { attachScatterplot, type FrameworkScatter, type ScatterplotAttachment, type ScatterplotInputs } from "@semiotic-experiment/scatter-host/framework"

export interface ScatterplotProps extends Omit<ScatterplotInputs, "onChange"> {
  onChartChange?: (chart: FrameworkScatter | null) => void
  onChartError?: (error: unknown) => void
  /** Hears the chart's `state()` after the hovered, focused or selected point, or the data, changed. */
  onChartState?: (state: ChartState) => void
}

/** Render a chart container on the server and attach its owner after client commit. */
export function Scatterplot({ request, data, runtime, source, execution, renderer, autoResize, annotations, tooltip, animation, animationSource, onChartChange, onChartError, onChartState }: ScatterplotProps) {
  const container = useRef<HTMLDivElement>(null)
  const attached = useRef<ScatterplotAttachment | null>(null)
  const latest = useRef(data)
  // The mounted chart calls whichever function the latest render gave.
  const listeners = useRef({ onChartChange, onChartError, onChartState, tooltip })
  useEffect(() => { listeners.current = { onChartChange, onChartError, onChartState, tooltip } }, [onChartChange, onChartError, onChartState, tooltip])
  const optionKey = optionShape({ tooltip })
  useEffect(() => {
    latest.current = data
    attached.current?.setData(data)
  }, [data])
  useEffect(() => { attached.current?.setAnimation(animation, animationSource) }, [animation, animationSource])
  // A request that says the same thing in a new object keeps the chart.
  const requestKey = useMemo(() => valueKey(request), [request])
  useEffect(() => {
    const element = container.current
    if (!element) return
    const attachment = attachScatterplot(element, { request, data: latest.current, runtime, source, execution, renderer, autoResize, annotations, animation, animationSource,
      tooltip, ...liveOptions(() => listeners.current, state => listeners.current.onChartState?.(state)) },
      chart => listeners.current.onChartChange?.(chart),
      error => listeners.current.onChartError?.(error))
    attached.current = attachment
    return () => {
      attached.current = null
      attachment()
    }
  }, [requestKey, runtime, source, execution, renderer, autoResize, annotations, optionKey])
  return createElement("div", { ref: container })
}
