import { createElement as h, useEffect, useMemo, useRef, useState } from "react"
import { mountChart, staticFallback, type MountedChart, type StaticChartInputs } from "@semiotic-experiment/static-host"
import { liveOptions, optionShape, replacing, valueKey, wasDisposed } from "./framework-data.js"

export type { StaticChartInputs as StaticChartProps } from "@semiotic-experiment/static-host"

/**
 * The chart is mounted once per engine source and chart type. A changed
 * request is shown in the mounted chart, and a request that says the same
 * thing in a new object changes nothing, so the table, focus and tooltip
 * survive a re-render. So does a `tooltip` or `onChartState` function
 * written inline: the mounted chart calls whichever one the latest render gave.
 */
export function StaticChart({ request, fallback, source, renderer, animation, animationSource, tooltip, onChartChange, onChartError, onChartState }: StaticChartInputs) {
  const live = useRef<HTMLDivElement>(null)
  const server = useRef<HTMLDivElement>(null)
  const attached = useRef<MountedChart | null>(null)
  const callbacks = useRef({ onChartChange, onChartError, onChartState, tooltip })
  useEffect(() => { callbacks.current = { onChartChange, onChartError, onChartState, tooltip } })
  const optionKey = optionShape({ tooltip })
  const keys = useRef(new Set<string>())
  // The request the mounted chart was last given, and the one a failed mount was given.
  const given = useRef(request)
  const failedWith = useRef<unknown>(undefined)
  // The chart answers an equal request with the promise it gave before, which is reported once.
  const answered = useRef<Promise<unknown> | null>(null)
  const [mount, remount] = useState(0)
  const data = useMemo(() => staticFallback(fallback), [fallback])
  useEffect(() => {
    if (!live.current || !server.current) return
    given.current = request
    keys.current = new Set(Object.keys(request))
    failedWith.current = undefined
    const chart = mountChart(live.current, request, { source, renderer, animation, animationSource, fallbackElement: server.current,
      tooltip, ...liveOptions(() => callbacks.current, state => callbacks.current.onChartState?.(state)),
      onChartChange: chart => callbacks.current.onChartChange?.(chart),
      onChartError: error => {
        failedWith.current = valueKey(request)
        callbacks.current.onChartError?.(error)
      } })
    attached.current = chart
    // A change of nothing gives the promise the chart answers an equal request with.
    answered.current = chart.update({})
    return () => { attached.current = null; chart.dispose() }
  }, [source, renderer, request.chart, optionKey, mount])
  useEffect(() => {
    const chart = attached.current
    const before = given.current
    if (!chart || before === request) return
    given.current = request
    if (failedWith.current !== undefined) {
      // A chart that could not be mounted is tried again once its request says something else.
      if (valueKey(request) !== failedWith.current) remount(count => count + 1)
      return
    }
    const answer = chart.update(replacing(keys.current, request))
    if (answer === answered.current) return
    answered.current = answer
    answer.catch(error => {
      if (attached.current === chart && !wasDisposed(error)) callbacks.current.onChartError?.(error)
    })
  }, [request])
  useEffect(() => { attached.current?.setAnimation(animation, animationSource) }, [animation, animationSource])
  return h("div", { "data-static-chart": "" },
    h("div", { ref: server, "data-static-fallback": "" }, data && [
      h("img", { key: "plot", src: data.image, width: data.width, height: data.height, alt: data.title, style: { maxWidth: "100%", height: "auto" } }),
      h("table", { key: "data" },
        h("caption", null, data.caption),
        h("thead", null, h("tr", null, data.columns.map((column, i) => h("th", { key: i, scope: "col" }, column)))),
        h("tbody", null, data.rows.map(row => h("tr", { key: row.id }, row.cells.map((cell, i) => h("td", { key: i }, cell))))))
    ]),
    h("div", { ref: live, "data-static-live": "" }))
}
