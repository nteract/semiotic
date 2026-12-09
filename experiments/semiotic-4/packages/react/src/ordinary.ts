import { createElement, useEffect, useMemo, useRef, useState } from "react"
import { liveOptions, optionShape, replaceData, valueKey } from "./framework-data.js"
import type { ChartAttachment, ChartFields, ChartState } from "./framework-types.js"

export type { ChartState, ObservedMark } from "./framework-types.js"

export type ChartProps<I, H> = I & {
  onChartChange?(chart: H | null): void
  onChartError?(error: unknown): void
  /** Hears the chart's `state()` after the hovered, focused or selected mark, or the data, changed. */
  onChartState?(state: ChartState): void
}

/**
 * A chart is mounted once per request. A request that says the same thing in
 * a new object keeps the chart, and changed `data` is handed to the mounted
 * chart, so its table, focus and tooltip survive a re-render. So does a
 * `tooltip`, `format` or `onChartState` function written inline: the mounted
 * chart calls whichever one the latest render gave.
 */
export function ordinaryComponent<I extends ChartFields, H>(kind: string, attach: ChartAttachment<I, H>) {
  return function OrdinaryChart(props: ChartProps<I, H>) {
    const host = useRef<HTMLDivElement>(null)
    const callbacks = useRef(props)
    useEffect(() => { callbacks.current = props })
    const chart = useRef<H | null>(null)
    // The data the mounted chart holds, and whether its mount failed.
    const held = useRef<unknown>(undefined)
    const broken = useRef(false)
    const [mount, remount] = useState(0)
    const requestKey = useMemo(() => valueKey(props.request), [props.request])
    const animationKey = useMemo(() => valueKey(props.animation), [props.animation])
    const optionKey = optionShape(props)
    const failed = (error: unknown) => callbacks.current.onChartError?.(error)
    function replace(published: H, data: unknown) {
      held.current = data
      if (data === undefined || !replaceData(published, data, failed)) remount(count => count + 1)
    }
    useEffect(() => {
      if (!host.current) return
      held.current = props.data
      broken.current = false
      const live = liveOptions(() => callbacks.current, state => callbacks.current.onChartState?.(state))
      const detach = attach(host.current, { ...props, ...live }, published => {
        chart.current = published
        // Data can change while the chart loads.
        if (published && callbacks.current.data !== held.current) replace(published, callbacks.current.data)
        callbacks.current.onChartChange?.(published)
      }, error => {
        broken.current = true
        failed(error)
      })
      return () => { chart.current = null; detach() }
    }, [requestKey, props.renderer, props.source, props.viewSource, animationKey, props.animationSource, optionKey, props.annotations, mount])
    useEffect(() => {
      if (props.data === held.current) return
      if (chart.current) replace(chart.current, props.data)
      // A chart that could not be mounted is tried again with the new data.
      else if (broken.current) remount(count => count + 1)
    }, [props.data])
    return createElement("div", { ref: host, "data-semiotic-chart": kind })
  }
}
