import { createElement, useEffect, useRef } from "react"
import type { ChartAttachment, ChartFields } from "./framework-types.js"

export type ChartProps<I, H> = I & { onChartChange?(chart: H | null): void; onChartError?(error: unknown): void }

export function ordinaryComponent<I extends ChartFields, H>(kind: string, attach: ChartAttachment<I, H>) {
  return function OrdinaryChart(props: ChartProps<I, H>) {
    const host = useRef<HTMLDivElement>(null)
    const callbacks = useRef(props)
    useEffect(() => { callbacks.current = props })
    useEffect(() => {
      if (!host.current) return
      return attach(host.current, props, chart => callbacks.current.onChartChange?.(chart),
        error => callbacks.current.onChartError?.(error))
    }, [props.request, props.data, props.source, props.animation, props.animationSource])
    return createElement("div", { ref: host, "data-semiotic-chart": kind })
  }
}
