import { createElement, useEffect, useMemo, useRef } from "react"
import { valueKey } from "./framework-data.js"
import { attachScatterplot, type FrameworkScatter, type ScatterplotAttachment, type ScatterplotInputs } from "@semiotic-experiment/scatter-host/framework"

export interface ScatterplotProps extends ScatterplotInputs {
  onChartChange?: (chart: FrameworkScatter | null) => void
  onChartError?: (error: unknown) => void
}

/** Render a chart container on the server and attach its owner after client commit. */
export function Scatterplot({ request, data, runtime, source, execution, renderer, autoResize, annotations, animation, animationSource, onChartChange, onChartError }: ScatterplotProps) {
  const container = useRef<HTMLDivElement>(null)
  const attached = useRef<ScatterplotAttachment | null>(null)
  const latest = useRef(data)
  const listeners = useRef({ onChartChange, onChartError })
  useEffect(() => { listeners.current = { onChartChange, onChartError } }, [onChartChange, onChartError])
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
    const attachment = attachScatterplot(element, { request, data: latest.current, runtime, source, execution, renderer, autoResize, annotations, animation, animationSource },
      chart => listeners.current.onChartChange?.(chart),
      error => listeners.current.onChartError?.(error))
    attached.current = attachment
    return () => {
      attached.current = null
      attachment()
    }
  }, [requestKey, runtime, source, execution, renderer, autoResize, annotations])
  return createElement("div", { ref: container })
}
