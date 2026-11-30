import { createElement, useEffect, useRef } from "react"
import { attachScatterplot, type FrameworkScatter, type ScatterplotInputs } from "@semiotic-experiment/scatter-host/framework"

export interface ScatterplotProps extends ScatterplotInputs {
  onChartChange?: (chart: FrameworkScatter | null) => void
  onChartError?: (error: unknown) => void
}

/** Render a chart container on the server and attach its owner after client commit. */
export function Scatterplot({ request, runtime, source, execution, renderer, autoResize, onChartChange, onChartError }: ScatterplotProps) {
  const container = useRef<HTMLDivElement>(null)
  const listeners = useRef({ onChartChange, onChartError })
  useEffect(() => { listeners.current = { onChartChange, onChartError } }, [onChartChange, onChartError])
  useEffect(() => {
    const element = container.current
    if (!element) return
    return attachScatterplot(element, { request, runtime, source, execution, renderer, autoResize },
      chart => listeners.current.onChartChange?.(chart),
      error => listeners.current.onChartError?.(error))
  }, [request, runtime, source, execution, renderer, autoResize])
  return createElement("div", { ref: container })
}
